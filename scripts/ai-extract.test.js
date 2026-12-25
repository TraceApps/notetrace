/**
 * Server-side transcription and image text (server/lib/ai-extract.js)
 * against a local stand-in for an OpenAI-compatible provider.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import http from 'node:http';
import { transcribeAudio, readImageText, cleanExtracted, canTranscribe } from '../server/lib/ai-extract.js';

async function fakeProvider(handler) {
  const seen = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      seen.push({ url: req.url, auth: req.headers.authorization, type: req.headers['content-type'] || '', accept: req.headers.accept || '', body });
      const out = handler(req.url, body);
      res.writeHead(out.status || 200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(out.json));
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { base: `http://127.0.0.1:${server.address().port}`, seen, close: () => server.close() };
}

test('transcription posts the audio as multipart with the model and key', async () => {
  const p = await fakeProvider((url) => url.endsWith('/v1/audio/transcriptions') ? { json: { text: ' Buy stamps. ' } } : { status: 404, json: {} });
  const { text, segments } = await transcribeAudio({ provider: 'oai-compat', baseUrl: p.base, apiKey: 'k1' }, { buffer: Buffer.from('fake audio'), mime: 'audio/webm' });
  p.close();
  assert.equal(text, 'Buy stamps.');
  assert.equal(segments, null);
  assert.equal(p.seen[0].auth, 'Bearer k1');
  assert.match(p.seen[0].type, /multipart\/form-data/);
  assert.match(p.seen[0].body.toString(), /whisper-1/);
  // Whisper-style models are asked for timestamps.
  assert.match(p.seen[0].body.toString(), /verbose_json/);
});

test('timestamps from verbose_json, and a server that refuses it falls back to text', async () => {
  const p = await fakeProvider((url, body) => /verbose_json/.test(body.toString())
    ? { json: { text: 'One. Two.', segments: [{ start: 0, end: 1.4, text: 'One.' }, { start: 1.4, end: 3, text: 'Two.' }] } }
    : { json: { text: 'plain' } });
  const r = await transcribeAudio({ provider: 'oai-compat', baseUrl: p.base }, { buffer: Buffer.from('x'), mime: 'audio/webm' });
  assert.deepEqual(r.segments.map(s => s.start), [0, 1.4]);
  const gpt = await transcribeAudio({ provider: 'oai-compat', baseUrl: p.base, transcribeModel: 'gpt-4o-mini-transcribe' }, { buffer: Buffer.from('x'), mime: 'audio/webm' });
  assert.deepEqual(gpt, { text: 'plain', segments: null });
  p.close();
  const refuse = await fakeProvider((url, body) => /verbose_json/.test(body.toString()) ? { status: 400, json: { error: 'no' } } : { json: { text: 'fallback' } });
  assert.deepEqual(await transcribeAudio({ provider: 'oai-compat', baseUrl: refuse.base }, { buffer: Buffer.from('x'), mime: 'audio/webm' }), { text: 'fallback', segments: null });
  refuse.close();
});

test('image text sends a vision message and treats NONE as no text', async () => {
  let reply = 'Total: $12';
  const p = await fakeProvider(() => ({ json: { choices: [{ message: { content: reply } }] } }));
  const cfg = { provider: 'oai-compat', baseUrl: p.base, model: 'vision' };
  try {
    assert.equal(await readImageText(cfg, { base64: 'AAAA', mime: 'image/png' }), 'Total: $12');
    const sent = JSON.parse(p.seen[0].body.toString());
    assert.equal(sent.messages[0].content[0].image_url.url, 'data:image/png;base64,AAAA');
    // One JSON answer, never a stream (TraceApps/nutritrace#258).
    assert.equal(sent.stream, false);
    assert.equal(p.seen[0].accept, 'application/json');
    reply = 'NONE';
    assert.equal(await readImageText(cfg, { base64: 'AAAA', mime: 'image/png' }), '');
    // A reply made of content blocks: the text, not the thinking (nutritrace#372).
    reply = [{ type: 'thinking', thinking: [{ type: 'text', text: 'A receipt.' }] }, { type: 'text', text: 'Total: $12' }];
    assert.equal(await readImageText(cfg, { base64: 'AAAA', mime: 'image/png' }), 'Total: $12');
  } finally {
    p.close();
  }
});

test('Claude: the text of a picture, with room to think first, and a reply cut off is not kept', async () => {
  const real = globalThis.fetch;
  let answer; const asked = [];
  globalThis.fetch = async (url, o) => { asked.push(JSON.parse(o.body)); return new Response(JSON.stringify(answer), { status: 200 }); };
  const read = () => readImageText({ provider: 'claude', apiKey: 'k', model: 'claude-opus-5-6' }, { base64: 'AAAA', mime: 'image/png' });
  try {
    answer = { content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text: 'Total: $12' }], stop_reason: 'end_turn' };
    assert.equal(await read(), 'Total: $12');
    assert.equal(asked[0].max_tokens, 16384);
    answer = { content: [{ type: 'text', text: 'Tot' }], stop_reason: 'max_tokens' };
    await assert.rejects(read(), (e) => e.code === 'trace_stopped_length');
    answer = { content: [{ type: 'text', text: 'NONE' }], stop_reason: 'end_turn' };
    assert.equal(await read(), '');
  } finally { globalThis.fetch = real; }
});

test('provider support and errors', async () => {
  assert.equal(canTranscribe('claude'), false);
  await assert.rejects(transcribeAudio({ provider: 'claude' }, { buffer: Buffer.from('x'), mime: 'audio/webm' }), /can't transcribe/);
  const p = await fakeProvider(() => ({ status: 401, json: { error: { message: 'bad key' } } }));
  await assert.rejects(readImageText({ provider: 'oai-compat', baseUrl: p.base, model: 'm' }, { base64: 'A', mime: 'image/png' }), /bad key/);
  p.close();
  assert.equal(cleanExtracted('```\nhello\n```'), 'hello');
});
