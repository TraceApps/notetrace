import { Router } from 'express';
import { requireAuth, userMgmtActive } from '../middleware/auth.js';
import { wrap } from '../logger.js';
import { getAiConfig } from '../ai.js';
import { makeRateLimiter } from '../middleware/rate-limit.js';
import { getOpenAIChatParams, openAIBase } from '../lib/openai-chat-params.js';
import { REPLY_MAX_TOKENS, sendForReply, stoppedShort, stoppedShortError, contentText } from '../lib/trace-reply.js';
import { createToolSupportMemory, sendWithToolFallback } from '../lib/tool-support.js';
import db from '../db.js';
import multer from 'multer';
import { transcribeAudio, transcribeFile, readImageText } from '../lib/ai-extract.js';
import { uploadFilePath } from './upload.js';
import os from 'node:os';

const router = Router();
const aiChatLimit = makeRateLimiter({ max: 30, windowMs: 60_000, label: 'ai' });
// The relay carries every round of one answer, and one answer can take up to
// 13 (12 rounds of tools and the last): the same answers a minute as before.
const aiRelayLimit = makeRateLimiter({ max: 60, windowMs: 60_000, label: 'ai-relay' });

const uid = req => userMgmtActive() ? req.user.id : null;
const MAX_HISTORY = 200; // rows kept per user

// ── GET /api/ai/history ───────────────────────────────────────────────────────
router.get('/history', requireAuth, wrap((req, res) => {
  const u = uid(req);
  // The newest 100, oldest first. id breaks ties: a question and its
  // answer are often saved in the same second.
  const rows = u == null
    ? db.prepare(`SELECT role, content, created_at FROM (SELECT id, role, content, created_at FROM ai_chat_history WHERE user_id IS NULL ORDER BY created_at DESC, id DESC LIMIT 100) ORDER BY created_at ASC, id ASC`).all()
    : db.prepare(`SELECT role, content, created_at FROM (SELECT id, role, content, created_at FROM ai_chat_history WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 100) ORDER BY created_at ASC, id ASC`).all(u);
  res.json(rows);
}));

// ── POST /api/ai/history ──────────────────────────────────────────────────────
router.post('/history', requireAuth, wrap((req, res) => {
  const { role, content } = req.body;
  if (!role || !content) return res.status(400).json({ error: 'role and content required' });
  const u = uid(req);

  if (u == null) {
    db.prepare(`INSERT INTO ai_chat_history (user_id, role, content) VALUES (NULL, ?, ?)`).run(role, content);
    // Trim oldest beyond MAX_HISTORY
    db.prepare(`DELETE FROM ai_chat_history WHERE user_id IS NULL AND id NOT IN (SELECT id FROM ai_chat_history WHERE user_id IS NULL ORDER BY created_at DESC LIMIT ?)`).run(MAX_HISTORY);
  } else {
    db.prepare(`INSERT INTO ai_chat_history (user_id, role, content) VALUES (?, ?, ?)`).run(u, role, content);
    db.prepare(`DELETE FROM ai_chat_history WHERE user_id = ? AND id NOT IN (SELECT id FROM ai_chat_history WHERE user_id = ? ORDER BY created_at DESC LIMIT ?)`).run(u, u, MAX_HISTORY);
  }
  res.json({ ok: true });
}));

// ── DELETE /api/ai/history ────────────────────────────────────────────────────
router.delete('/history', requireAuth, wrap((req, res) => {
  const u = uid(req);
  if (u == null) {
    db.prepare(`DELETE FROM ai_chat_history WHERE user_id IS NULL`).run();
  } else {
    db.prepare(`DELETE FROM ai_chat_history WHERE user_id = ?`).run(u);
  }
  res.json({ ok: true });
}));

// Kept identical to src/lib/aiChat.js (scripts/ai-models.test.js checks).
// Used when no model is chosen; an admin who set one keeps it.
const AI_DEFAULT_MODELS = {
  claude: 'claude-haiku-5-5',
  openai: 'gpt-5.6-luna',
  gemini: 'gemini-3.8-flash',
};

// Model IDs that changed name: a saved old name is sent as the new one.
const AI_MODEL_RENAMES = {
  'gemini-3.1-pro': 'gemini-3.1-pro-preview',
  'gemini-3-pro-preview': 'gemini-3.1-pro-preview',
  'gpt-5.6': 'gpt-5.6-sol',
  'gpt-4o': 'gpt-6-luna',
  'gpt-4o-mini': 'gpt-6-luna',
};
const renamedModel = (model) => AI_MODEL_RENAMES[model] || model;

// Models Google has shut down (404). Saved env-locked configs pointing at any
// of these are remapped to the current default so the proxy doesn't 404
// against a dead endpoint. Shut down per ai.google.dev/gemini-api/docs/deprecations (2026-10-09).
const GEMINI_RETIRED = new Set([
  'gemini-1.5-flash', 'gemini-1.5-pro',
  'gemini-2.0-flash', 'gemini-2.0-flash-001', 'gemini-2.0-flash-lite', 'gemini-2.0-flash-lite-001',
  'gemini-2.0-flash-lite-preview', 'gemini-2.0-flash-lite-preview-02-05',
  'gemini-2.5-pro-preview-03-25', 'gemini-2.5-pro-preview-05-06', 'gemini-2.5-pro-preview-06-05',
  'gemini-2.5-flash-preview-05-20', 'gemini-2.5-flash-preview-09-25', 'gemini-2.5-flash-lite-preview-09-2025',
  'gemini-3.1-flash-lite-preview',
]);
function geminiModelFor(model) {
  const m = renamedModel(model || AI_DEFAULT_MODELS.gemini);
  return GEMINI_RETIRED.has(m) ? AI_DEFAULT_MODELS.gemini : m;
}
/** The model to send on a vendor's own API; OpenAI-compatible ones keep theirs. */
function modelFor(provider, model) {
  if (provider === 'openai') return renamedModel(model);
  if (provider === 'gemini') return geminiModelFor(model);
  return model;
}

/**
 * POST /api/ai/chat
 * Server-side proxy for AI calls — used when AI config is env-locked.
 * The API key never leaves the server; clients send only messages + systemPrompt.
 */
// Payload caps to bound a misbehaving client (or compromised account) from
// burning through the admin's AI API budget with one giant request.
const AI_MAX_MESSAGES   = 60;
const AI_MAX_BYTES      = 200_000; // ~200 KB combined messages + system prompt

// Normalise any image content part on an incoming message to the OpenAI
// wire shape `{type:'image_url', image_url:{url:'data:...'}}` so the
// oai-compat forward path never sees Anthropic-shape (which LiteLLM /
// strict schema proxies reject with `invalid content type=image`).
// Idempotent; non-array content untouched. Defense-in-depth against
// NT #114-class client drift.
function _normaliseImagePartsToOpenAI(msg) {
  if (!msg || !Array.isArray(msg.content)) return msg;
  const normalised = msg.content.map(part => {
    if (!part || typeof part !== 'object') return part;
    if (part.type === 'image' && part.source?.type === 'base64' && part.source.media_type && part.source.data) {
      return {
        type: 'image_url',
        image_url: { url: `data:${part.source.media_type};base64,${part.source.data}` },
      };
    }
    if (part.type === 'image' && typeof part.dataUrl === 'string') {
      return { type: 'image_url', image_url: { url: part.dataUrl } };
    }
    return part;
  });
  return { ...msg, content: normalised };
}

// Transcription and image text through the server's provider, for installs
// where Trace is set by environment variables. The browser calls the user's
// own provider directly otherwise (src/lib/ai-extract.js).
function _serverCfg() {
  const cfg = getAiConfig();
  const provider = cfg.ai_provider || 'claude';
  return {
    provider,
    apiKey: cfg.ai_api_key,
    model: modelFor(provider, cfg.ai_model || AI_DEFAULT_MODELS[provider] || ''),
    baseUrl: openAIBase(cfg.ai_base_url),
    transcribeModel: process.env.AI_TRANSCRIBE_MODEL || '',
  };
}
const _audioUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

// Body: a file (multipart), or { url, mime } for a voice note already uploaded,
// which may be any length: long ones are split and transcribed in pieces.
// Replies { text, segments }.
router.post('/transcribe', requireAuth, aiChatLimit, (req, res, next) => {
  if (req.is('application/json')) {
    return (async () => {
      try {
        const file = uploadFilePath(req.body?.url);
        if (!file) return res.status(400).json({ error: 'An uploaded voice note is required' });
        res.json(await transcribeFile(_serverCfg(), file, { mime: String(req.body?.mime || 'audio/webm'), splitDir: os.tmpdir() }));
      } catch (e) {
        res.status(502).json({ error: e.message || 'Transcription failed' });
      }
    })();
  }
  _audioUpload.single('file')(req, res, async (err) => {
    try {
      if (err) return res.status(413).json({ error: 'Voice notes up to 25 MB can be transcribed.' });
      if (!req.file || !/^audio\//.test(req.file.mimetype)) return res.status(400).json({ error: 'An audio file is required' });
      res.json(await transcribeAudio(_serverCfg(), { buffer: req.file.buffer, mime: req.file.mimetype, filename: req.file.originalname || 'voice-note.webm' }));
    } catch (e) {
      res.status(502).json({ error: e.message || 'Transcription failed' });
    }
  });
});

// ── POST /api/ai/relay ────────────────────────────────────────────────────────
// Trace's tool loop when Trace is set by environment variables. The client
// builds the provider's own request (tools and all) and runs the tools on
// the device, exactly as with a personal key; the server only adds the key,
// forces the configured model, and forwards to the configured provider.
// Body fields are allowlisted per provider and token limits are capped.
const RELAY_FIELDS = {
  claude: ['system', 'messages', 'tools', 'tool_choice', 'max_tokens'],
  openai: ['messages', 'tools', 'tool_choice', 'max_tokens', 'max_completion_tokens', 'reasoning_effort', 'temperature'],
  gemini: ['systemInstruction', 'contents', 'tools', 'toolConfig', 'generationConfig'],
};
// As long as the app asks for (lib/trace-reply.js).
const RELAY_MAX_TOKENS = REPLY_MAX_TOKENS;

export function relayRequest(cfg, body) {
  const kind = cfg.provider === 'claude' ? 'claude' : cfg.provider === 'gemini' ? 'gemini' : 'openai';
  const out = {};
  for (const k of RELAY_FIELDS[kind]) if (body[k] !== undefined) out[k] = body[k];
  for (const k of ['max_tokens', 'max_completion_tokens']) {
    if (out[k] !== undefined) out[k] = Math.min(RELAY_MAX_TOKENS, Math.max(1, Number(out[k]) || 1024));
  }
  if (kind === 'claude') {
    out.model = cfg.model;
    out.max_tokens = out.max_tokens || 4096;
    return { url: 'https://api.anthropic.com/v1/messages', headers: { 'Content-Type': 'application/json', 'x-api-key': cfg.apiKey, 'anthropic-version': '2023-06-01' }, body: out };
  }
  if (kind === 'gemini') {
    return { url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent?key=${encodeURIComponent(cfg.apiKey || '')}`, headers: { 'Content-Type': 'application/json' }, body: out };
  }
  out.model = cfg.model;
  // The relay passes back one JSON reply, never a stream (TraceApps/nutritrace#258).
  out.stream = false;
  const base = cfg.provider === 'openai' ? 'https://api.openai.com' : String(cfg.baseUrl || '').replace(/\/+$/, '');
  const headers = { 'Content-Type': 'application/json', 'Accept': 'application/json' };
  if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
  return { url: `${base}/v1/chat/completions`, headers, body: out };
}

// Models the relay found can't use tools, by endpoint and model
// (TraceApps/nutritrace#259).
const relayToolSupport = createToolSupportMemory();

/**
 * A signal that fires when the app stops waiting for this answer (Cancel in
 * Ask Trace, a closed page), so the request to the provider is closed too
 * (TraceApps/notetrace#35); with `ms`, also after that long. Made before
 * anything else in the handler, so an app that leaves early is caught.
 */
export function _whileWaited(res, ms) {
  const gone = new AbortController();
  res.on('close', () => { if (!res.writableFinished) gone.abort(); });
  if (!ms) return gone.signal;
  const late = AbortSignal.timeout(ms);
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([gone.signal, late]);
  late.addEventListener('abort', () => gone.abort(late.reason), { once: true });
  return gone.signal;
}
const _gone = (res) => res.destroyed || res.writableFinished;

router.post('/relay', requireAuth, aiRelayLimit, wrap(async (req, res) => {
  const signal = _whileWaited(res, 300_000);
  const body = req.body?.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) return res.status(400).json({ error: { message: 'body object required' } });
  const cfg = _serverCfg();
  const local = cfg.provider === 'oai-compat' || cfg.provider === 'custom';
  if (!cfg.apiKey && !local) return res.status(503).json({ error: { message: 'AI not configured on server. Set AI_API_KEY in environment.' } });
  if (local && (!cfg.baseUrl || !cfg.model)) return res.status(503).json({ error: { message: 'AI_PROVIDER=oai-compat requires AI_BASE_URL and AI_MODEL in environment.' } });
  const r = relayRequest(cfg, body);
  const send = async (b) => {
    const upstream = await fetch(r.url, { method: 'POST', headers: r.headers, body: JSON.stringify(b), signal });
    const data = await upstream.json().catch(() => ({ error: { message: `AI provider error ${upstream.status}` } }));
    return { ok: upstream.ok, status: upstream.status, data };
  };
  // An OpenAI-compatible model that can't use tools gets the request again
  // without them, so older apps get an answer too; trace_tools_unsupported
  // lets the app say so.
  const openai = cfg.provider !== 'claude' && cfg.provider !== 'gemini';
  let out;
  try {
    out = openai
      ? await sendWithToolFallback(r.body, send, { memory: relayToolSupport, baseUrl: r.url, model: r.body.model })
      : await send(r.body);
  } catch (e) {
    if (_gone(res)) return; // the app stopped waiting: nobody to answer
    return res.status(502).json({ error: { message: e?.name === 'TimeoutError' ? 'The AI provider didn\'t answer in time.' : 'Couldn\'t reach the AI provider.' } });
  }
  if (out.toolsDropped && out.data && typeof out.data === 'object' && !Array.isArray(out.data)) {
    out.data.trace_tools_unsupported = true;
    // The refusal named another model than the one asked for (a gateway
    // that routes one name to many models).
    if (out.toolsRouted) out.data.trace_tools_routed = true;
  }
  // The provider refusing the server's key isn't the person signed out: a
  // 401 or 403 from it is sent on as 502, with the provider's words.
  if (out.status === 401 || out.status === 403) {
    const said = out.data?.error?.message || (typeof out.data?.error === 'string' ? out.data.error : '');
    return res.status(502).json({ error: { message: `The AI provider refused the server's key${said ? `: ${said}` : '.'} Check AI_API_KEY.` } });
  }
  res.status(out.status).json(out.data);
}));

router.post('/read-image', requireAuth, aiChatLimit, wrap(async (req, res) => {
  const { base64, mime } = req.body || {};
  if (typeof base64 !== 'string' || !/^image\/[a-z0-9.+-]+$/i.test(String(mime))) return res.status(400).json({ error: 'base64 and an image mime are required' });
  try {
    res.json({ text: await readImageText(_serverCfg(), { base64, mime }) });
  } catch (e) {
    res.status(502).json({ error: e.message || 'Reading the image failed' });
  }
}));

router.post('/chat', requireAuth, aiChatLimit, wrap(async (req, res) => {
  const signal = _whileWaited(res);
  const { messages: rawMessages, systemPrompt } = req.body;
  if (!Array.isArray(rawMessages)) return res.status(400).json({ error: 'messages array required' });
  const messages = rawMessages.map(_normaliseImagePartsToOpenAI);
  if (messages.length > AI_MAX_MESSAGES) {
    return res.status(413).json({ error: `Too many messages (max ${AI_MAX_MESSAGES})` });
  }
  const payloadBytes = JSON.stringify(messages).length + (typeof systemPrompt === 'string' ? systemPrompt.length : 0);
  if (payloadBytes > AI_MAX_BYTES) {
    return res.status(413).json({ error: `Payload too large (${payloadBytes} bytes; max ${AI_MAX_BYTES})` });
  }

  const cfg = getAiConfig();
  const provider = cfg.ai_provider || 'claude';
  const model    = modelFor(provider, cfg.ai_model || AI_DEFAULT_MODELS[provider] || '');
  const apiKey   = cfg.ai_api_key;
  const baseUrl  = openAIBase(cfg.ai_base_url);

  // API key required for cloud providers; oai-compat local endpoints
  // (Ollama, LM Studio, etc.) often don't need one — mirror callAI().
  if (!apiKey && provider !== 'oai-compat') {
    return res.status(503).json({ error: 'AI not configured on server. Set AI_API_KEY in environment.' });
  }
  if (provider === 'oai-compat') {
    if (!baseUrl) return res.status(503).json({ error: 'AI_PROVIDER=oai-compat requires AI_BASE_URL in environment.' });
    if (!model)   return res.status(503).json({ error: 'AI_PROVIDER=oai-compat requires AI_MODEL in environment.' });
  }

  let text;
  try {
    switch (provider) {
      case 'claude':     text = await _callClaude(apiKey, model, messages, systemPrompt, signal); break;
      case 'openai':     text = await _callOpenAI(apiKey, model, messages, systemPrompt, 'https://api.openai.com', signal); break;
      case 'gemini':     text = await _callGemini(apiKey, model, messages, systemPrompt, signal); break;
      case 'oai-compat': text = await _callOpenAI(apiKey || 'no-key', model, messages, systemPrompt, baseUrl.replace(/\/+$/, ''), signal); break;
      default: return res.status(400).json({ error: `Unknown provider: ${provider}` });
    }
  } catch (e) {
    if (_gone(res)) return; // the app stopped waiting: nobody to answer
    // A reply that stopped short: said, with a code the app says in its
    // language (422, not 5xx: a proxy may put its own page in place of those).
    if (/^trace_stopped_/.test(e?.code || '')) return res.status(422).json({ error: e.message, code: e.code });
    throw e;
  }
  res.json({ text });
}));

export default router;
// For the test that keeps these identical to the client's (scripts/ai-models.test.js).
export const _models = { AI_DEFAULT_MODELS, AI_MODEL_RENAMES, GEMINI_RETIRED, geminiModelFor, modelFor };

// ── Provider implementations (server-side) ────────────────────────────────────

async function _callClaude(apiKey, model, messages, systemPrompt, signal) {
  // The app's limit (it was 1,024 here, which cut a long rewrite off); a
  // model that can't write that many is asked again as before (lib/trace-reply.js).
  const body = { model, max_tokens: REPLY_MAX_TOKENS, system: systemPrompt, messages };
  // An empty reply is asked for once more (lib/trace-reply.js).
  const { ok, status, data } = await sendForReply('claude', body, async (b) => {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(b),
      signal,
    });
    return { ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) };
  });
  if (!ok) throw new Error(data.error?.message || `Claude API error ${status}`);
  const short = stoppedShort('claude', data);
  if (short) throw stoppedShortError(short);
  // The text only: newer models think first, and that's a block of its own.
  return data.content.filter(b => b.type === 'text').map(b => b.text).join('\n');
}

// The app's limit (it was 1,024 here, which cut a long rewrite off); a
// server or model that won't take that many is asked again as before
// (lib/trace-reply.js).
async function _callOpenAI(apiKey, model, messages, systemPrompt, baseUrl = 'https://api.openai.com', signal) {
  const body = {
    model,
    messages: [{ role: 'system', content: systemPrompt }, ...messages],
    ...getOpenAIChatParams({ baseUrl, model, hasTools: false, maxTokens: REPLY_MAX_TOKENS }),
  };
  // An empty reply is asked for once more (lib/trace-reply.js).
  const { ok, status, data } = await sendForReply('openai', body, async (b) => {
    const res = await fetch(`${baseUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body: JSON.stringify(b),
      signal,
    });
    return { ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) };
  });
  if (!ok) throw new Error(data.error?.message || data.message || `OpenAI API error ${status}`);
  const short = stoppedShort('openai', data);
  if (short) throw stoppedShortError(short);
  return contentText(data.choices[0].message.content);
}

async function _callGemini(apiKey, model, messages, systemPrompt, signal) {
  const m = geminiModelFor(model);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${apiKey}`;
  const contents = messages.map(msg => ({
    role: msg.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: msg.content }],
  }));
  const body = {
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents,
  };
  // An empty reply is asked for once more (lib/trace-reply.js).
  const sent = await sendForReply('gemini', body, async (b) => {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(b),
      signal,
    });
    return { ok: res.ok, status: res.status, data: await res.json() };
  });
  const data = sent.data;
  if (!sent.ok) throw new Error(data.error?.message || `Gemini API error ${sent.status}`);
  const short = stoppedShort('gemini', data);
  if (short) throw stoppedShortError(short);
  return data.candidates[0].content.parts[0].text;
}
