/**
 * What Trace says when a request through the server's relay is refused
 * (Trace set by environment variables; found with TraceApps/cooktrace#117).
 * A provider's 401 used to reach the app as it was, which reads a 401 as
 * the person being signed out.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import test from 'node:test';

globalThis.BroadcastChannel = undefined;
const client = await import('../src/lib/aiChat.js');
const req = createRequire(new URL('../server/package.json', import.meta.url));
let sqlite = true;
try { req('better-sqlite3'); } catch { sqlite = false; /* not built for this Node */ }
const skip = sqlite ? false : 'better-sqlite3 is not built for this Node';
let db = null, dir = null, app = null, base = null;
if (sqlite) {
  dir = mkdtempSync(join(tmpdir(), 'relay-errors-'));
  process.env.DB_PATH = join(dir, 'test.db');
  db = (await import('../server/db.js')).default;
  const { default: routes } = await import('../server/routes/ai.js');
  const express = req('express');
  const web = express();
  web.use(express.json());
  web.use('/api/ai', routes);
  app = web.listen(0);
  base = `http://127.0.0.1:${app.address().port}`;
  const set = db.prepare('INSERT INTO app_config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  for (const [k, v] of Object.entries({ ai_enabled: 'true', ai_env_locked: 'true', ai_api_key: 'wrong-key' })) set.run(k, v);
}
test.after(() => { app?.close(); try { db?.close(); } catch {} if (dir) rmSync(dir, { recursive: true, force: true }); });

const json = (data, status) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const ask = (provider, model) => client.callAI({ provider, apiKey: '', model, baseUrl: '', relay: true,
  messages: [{ role: 'user', content: 'hi' }], systemPrompt: 'You are Trace.', tools: client.TOOLS });

test("a wrong AI_API_KEY says the key was refused, not that you're signed out", { skip }, async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  const set = db.prepare('INSERT INTO app_config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  for (const [provider, model, status] of [['openai', 'gpt-4o-mini', 401], ['claude', 'claude-haiku-5-5', 401], ['gemini', 'gemini-3.1-flash-lite', 403]]) {
    set.run('ai_provider', provider); set.run('ai_model', model);
    globalThis.fetch = async (url, init) => (String(url).startsWith('/api/')
      ? real(base + url, init)
      : json({ error: { message: 'Incorrect API key provided.' } }, status));
    await assert.rejects(ask(provider, model), (e) => /refused the server's key: Incorrect API key provided\. Check AI_API_KEY/.test(e.message), provider);
  }
});

test('someone signed out is still told so', async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  globalThis.fetch = async () => json({ error: 'Unauthorized' }, 401);
  await assert.rejects(ask('openai', 'gpt-4o-mini'), /Not signed in/);
});

test("the server's own refusals keep their words", async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  globalThis.fetch = async () => json({ error: 'Too many requests. Try again in 12s.' }, 429);
  await assert.rejects(ask('openai', 'gpt-4o-mini'), /Try again in 12s/);
});
