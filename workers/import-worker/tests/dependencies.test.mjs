import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { probeRedis, probeS3Bucket, probeS3Transport } from '../src/dependencies.ts';

test('Redis probe rejects failed or unexpected replies', async () => {
  assert.equal(await probeRedis(async () => 'PONG'), 'ok');
  assert.equal(await probeRedis(async () => 'NO'), 'unavailable');
  assert.equal(await probeRedis(async () => { throw new Error('offline'); }), 'unavailable');
});

test('S3 readiness requires an authenticated successful HEAD bucket', async () => {
  assert.equal(await probeS3Transport(undefined), 'not_configured');
  assert.equal(await probeS3Transport('file:///tmp/x'), 'unavailable');
  assert.equal(await probeS3Bucket({}), 'not_configured');
  const requests = [];
  const server = createServer((req, res) => {
    requests.push({ method: req.method, path: req.url, auth: req.headers.authorization });
    res.writeHead(req.url?.startsWith('/denied') ? 403 : 200).end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const endpoint = `http://127.0.0.1:${server.address().port}`;
    const config = { endpoint, region: 'garage', bucket: 'test-bucket', accessKeyId: 'test-key', secretAccessKey: 'test-secret' };
    assert.equal(await probeS3Transport(endpoint), 'ok');
    assert.equal(await probeS3Bucket(config), 'ok');
    assert.equal(await probeS3Bucket({ ...config, bucket: 'denied' }), 'unavailable');
    const signed = requests.find((req) => req.method === 'HEAD' && req.path?.startsWith('/test-bucket'));
    assert.ok(signed?.auth?.startsWith('AWS4-HMAC-SHA256 '));
    assert.ok(!signed.auth.includes(config.secretAccessKey));
  } finally { await new Promise((resolve) => server.close(resolve)); }
});
