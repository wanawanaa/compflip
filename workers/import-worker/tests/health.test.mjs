/* global process, fetch */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

test('liveness works and readiness reports unchecked dependencies', async () => {
  const port = 32000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/main.ts'], {
    env: { ...process.env, PORT: String(port), REDIS_URL: '', S3_ENDPOINT: '', S3_BUCKET: '', S3_REGION: '', S3_ACCESS_KEY_ID: '', S3_SECRET_ACCESS_KEY: '' }, stdio: 'ignore',
  });
  try {
    let response;
    for (let i = 0; i < 100; i++) { try { response = await fetch(`http://127.0.0.1:${port}/health`); break; } catch { await delay(100); } }
    assert.ok(response, 'server did not start');
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: 'ok', service: 'import-worker' });
    const readiness = await fetch(`http://127.0.0.1:${port}/ready`);
    assert.equal(readiness.status, 503);
    assert.deepEqual(await readiness.json(), {
      status: 'not_ready', service: 'import-worker',
      dependencies: { redis: 'not_configured', s3Transport: 'not_configured', s3Bucket: 'not_configured' }, imports: 'disabled',
    });
    assert.equal((await fetch(`http://127.0.0.1:${port}/other`)).status, 404);
  } finally { child.kill('SIGTERM'); }
});
