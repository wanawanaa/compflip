/* global process, fetch, URL */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';

// This suite must only target a freshly created, migrated, disposable test database.
// Ordinary unit-test runs need no database; CI explicitly supplies this URL.
const databaseUrl = process.env.CATALOG_TEST_DATABASE_URL;

test('catalog API enforces publication, source verification, pagination and isolation', { skip: databaseUrl ? false : 'CATALOG_TEST_DATABASE_URL is not set' }, async () => {
  const parsedUrl = new URL(databaseUrl);
  assert.match(parsedUrl.pathname, /\/_test$|\/[^/]+_test$/, 'Refusing to use a database whose name does not end in _test');
  const database = new pg.Client({ connectionString: databaseUrl });
  await database.connect();
  let child;
  try {
    const empty = await database.query('SELECT (SELECT COUNT(*) FROM "Device")::int AS devices, (SELECT COUNT(*) FROM "Source")::int AS sources');
    assert.deepEqual(empty.rows[0], { devices: 0, sources: 0 }, 'Refusing to use a non-empty test database');

    const port = 32000 + Math.floor(Math.random() * 20000);
    child = spawn(process.execPath, ['--import', 'tsx', 'src/main.ts'], {
      env: { ...process.env, DATABASE_URL: databaseUrl, PORT: String(port) },
      stdio: 'ignore',
    });
    const base = `http://127.0.0.1:${port}`;
    let started = false;
    for (let i = 0; i < 100; i++) {
      try { started = (await fetch(`${base}/ready`)).ok; if (started) break; } catch { /* still starting */ }
      await delay(100);
    }
    assert.ok(started, 'catalog did not start or could not connect to test database');
    const request = async (path, status = 200) => {
      const response = await fetch(`${base}${path}`);
      assert.equal(response.status, status, `${path}: unexpected HTTP status`);
      return response.json();
    };
    const initial = await request('/v1/devices');
    assert.deepEqual(initial, { items: [], page: 1, limit: 20, total: 0 });
    await request('/v1/devices/GPU/absent-test-device', 404);
    const openapi = await request('/docs-json');
    for (const [path, statuses] of [
      ['/v1/devices', ['200', '400']],
      ['/v1/devices/{kind}/{slug}', ['200', '400', '404']],
    ]) {
      const operation = openapi.paths?.[path]?.get;
      assert.ok(operation, `missing OpenAPI operation ${path}`);
      assert.ok(operation.summary || operation.description, `missing OpenAPI description for ${path}`);
      for (const status of statuses) assert.ok(operation.responses?.[status], `missing OpenAPI ${status} for ${path}`);
    }

    async function device(kind, slug, name, status = 'PUBLISHED') {
      const id = randomUUID();
      await database.query('INSERT INTO "Device" (id,kind,slug,name,manufacturer,status,"createdAt","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,NOW(),NOW())', [id, kind, slug, name, 'Test manufacturer', status]);
      return id;
    }
    async function source(deviceId, state, suffix) {
      const id = randomUUID();
      await database.query('INSERT INTO "Source" (id,url,"retrievedAt","verificationStatus") VALUES ($1,$2,NOW(),$3)', [id, `https://example.invalid/${suffix}`, state]);
      await database.query('INSERT INTO "DeviceSource" ("deviceId","sourceId") VALUES ($1,$2)', [deviceId, id]);
    }
    const gpuA = await device('GPU', 'test-gpu-a', 'Test GPU A');
    await source(gpuA, 'VERIFIED', 'verified-gpu-a');
    await source(gpuA, 'PENDING', 'pending-gpu-a');
    await source(gpuA, 'REJECTED', 'rejected-gpu-a');
    const gpuB = await device('GPU', 'test-gpu-b', 'Test GPU B');
    await source(gpuB, 'VERIFIED', 'verified-gpu-b');
    const cpu = await device('CPU', 'test-cpu', 'Test CPU');
    await source(cpu, 'VERIFIED', 'verified-cpu');
    const draft = await device('GPU', 'test-draft', 'Test Draft', 'DRAFT');
    await source(draft, 'VERIFIED', 'verified-draft');
    const pending = await device('GPU', 'test-pending', 'Test Pending');
    await source(pending, 'PENDING', 'pending-only');
    const rejected = await device('GPU', 'test-rejected', 'Test Rejected');
    await source(rejected, 'REJECTED', 'rejected-only');
    await device('GPU', 'test-no-source', 'Test Without Source');

    const all = await request('/v1/devices');
    assert.equal(all.total, 3);
    assert.deepEqual(all.items.map((item) => item.slug), ['test-cpu', 'test-gpu-a', 'test-gpu-b']);
    for (const item of all.items) {
      assert.ok(item.sources.length > 0);
      assert.ok(item.sources.every((record) => record.verificationStatus === 'VERIFIED'));
    }
    const gpus = await request('/v1/devices?kind=GPU&page=2&limit=1');
    assert.equal(gpus.total, 2);
    assert.equal(gpus.page, 2);
    assert.equal(gpus.limit, 1);
    assert.deepEqual(gpus.items.map((item) => item.slug), ['test-gpu-b']);
    const cpus = await request('/v1/devices?kind=CPU');
    assert.equal(cpus.total, 1);
    assert.deepEqual(cpus.items.map((item) => item.slug), ['test-cpu']);
    const detail = await request('/v1/devices/GPU/test-gpu-a');
    assert.equal(detail.id, gpuA);
    assert.deepEqual(detail.sources.map((record) => record.url), ['https://example.invalid/verified-gpu-a']);
    for (const slug of ['test-draft', 'test-pending', 'test-rejected', 'test-no-source', 'test-cpu']) {
      await request(`/v1/devices/GPU/${slug}`, 404);
    }
    for (const path of [
      '/v1/devices?kind=cpu', '/v1/devices?kind=other', '/v1/devices?page=0',
      '/v1/devices?page=01', '/v1/devices?page=10001', '/v1/devices?limit=0',
      '/v1/devices?limit=101', '/v1/devices?limit=1.5', '/v1/devices/other/test',
      '/v1/devices/GPU/Not-A-Slug',
    ]) await request(path, 400);
  } finally {
    if (child) child.kill('SIGTERM');
    await database.end();
  }
});
