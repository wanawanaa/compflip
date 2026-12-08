/* global process, fetch */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
const service = process.cwd().split('/').at(-1);
test('health endpoint responds', async () => {
  const port = 32000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/main.ts'], { env: { ...process.env, DATABASE_URL: '', PORT: String(port) }, stdio: 'ignore' });
  try {
    let response;
    for (let i = 0; i < 100; i++) { try { response = await fetch(`http://127.0.0.1:${port}/health`); break; } catch { await delay(100); } }
    assert.ok(response, 'server did not start');
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: 'ok', service });
    const ready = await fetch(`http://127.0.0.1:${port}/ready`);
    assert.equal(ready.status, 503);
    assert.deepEqual(await ready.json(), { status: 'unavailable', service, checks: { postgres: 'unavailable' } });
  } finally { child.kill('SIGTERM'); }
});
