import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { cp, mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import process from 'node:process';

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(webRoot, '../..');

async function listen(server) {
  await new Promise((resolveListen, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolveListen);
  });
  return server.address().port;
}

// This suite uses a disposable Next project and a fake HTTP API. The fixture
// names below are test-only and are never inserted into a real catalog.
test('localized catalog navigation, empty, unavailable and paginated states', { timeout: 120_000 }, async (t) => {
  const temp = await mkdtemp(join(tmpdir(), 'compflip-web-test-'));
  let server;
  let next;
  let output = '';
  try {
    const project = join(temp, 'apps', 'web');
    await cp(webRoot, project, {
      recursive: true,
      filter: (source) => !['node_modules', '.next', 'tests'].includes(basename(source)) && !basename(source).startsWith('.env') && !source.endsWith('.tsbuildinfo'),
    });
    await cp(join(repoRoot, 'tsconfig.base.json'), join(temp, 'tsconfig.base.json'));
    await symlink(join(webRoot, 'node_modules'), join(project, 'node_modules'), 'dir');
    await symlink(join(repoRoot, 'node_modules'), join(temp, 'node_modules'), 'dir');

    let mode = 'empty';
    const requests = [];
    server = createServer((request, response) => {
      const url = new URL(request.url, 'http://127.0.0.1');
      requests.push(url);
      if (mode === 'error') {
        response.writeHead(503).end();
        return;
      }
      const page = Number(url.searchParams.get('page'));
      const kind = url.searchParams.get('kind');
      const items = mode === 'populated'
        ? [{ id: `test-${kind}-${page}`, kind, slug: `test-${kind.toLowerCase()}-${page}`, name: `Test fixture ${kind} page ${page}`, manufacturer: 'Test fixture manufacturer' }]
        : [];
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ items, page, limit: 20, total: mode === 'populated' ? 21 : 0 }));
    });
    const mockPort = await listen(server);
    const portHolder = createServer();
    const webPort = await listen(portHolder);
    await new Promise((done, reject) => portHolder.close((error) => error ? reject(error) : done()));
    next = spawn(process.execPath, [join(project, 'node_modules/next/dist/bin/next'), 'dev', '--webpack', '-H', '127.0.0.1', '-p', String(webPort)], {
      cwd: project,
      env: { ...process.env, CATALOG_SERVICE_URL: `http://127.0.0.1:${mockPort}`, NEXT_TELEMETRY_DISABLED: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    next.stdout.on('data', (chunk) => { output += chunk; });
    next.stderr.on('data', (chunk) => { output += chunk; });
    const origin = `http://127.0.0.1:${webPort}`;
    let ready = false;
    for (let attempt = 0; attempt < 400; attempt++) {
      if (next.exitCode !== null) throw new Error(`Next exited early: ${output}`);
      try {
        const response = await globalThis.fetch(`${origin}/api/health`, { signal: globalThis.AbortSignal.timeout(1000) });
        if (response.ok) { ready = true; break; }
      } catch { /* Wait for the disposable server to start. */ }
      await delay(100);
    }
    assert.ok(ready, `Next did not start: ${output}`);
    const get = async (path) => {
      const response = await globalThis.fetch(`${origin}${path}`);
      return { status: response.status, html: await response.text() };
    };

    await t.test('both home pages link to the localized GPU and CPU catalogs', async () => {
      for (const locale of ['ru', 'en']) {
        const { status, html } = await get(`/${locale}`);
        assert.equal(status, 200);
        for (const category of ['gpu', 'cpu']) assert.match(html, new RegExp(`href="/${locale}/${category}"`));
      }
    });
    await t.test('empty catalogs are available in both languages and request the correct kind', async () => {
      for (const locale of ['ru', 'en']) {
        for (const category of ['gpu', 'cpu']) {
          const before = requests.length;
          const { status, html } = await get(`/${locale}/${category}`);
          assert.equal(status, 200);
          assert.ok(html.includes(locale === 'ru' ? 'Пока нет опубликованных моделей' : 'No published models yet'));
          const request = requests.slice(before).find((url) => url.pathname === '/v1/devices');
          assert.ok(request, 'catalog API was called');
          assert.equal(request.searchParams.get('kind'), category.toUpperCase());
          assert.equal(request.searchParams.get('page'), '1');
        }
      }
    });
    await t.test('upstream failure is visibly distinct from an empty catalog', async () => {
      mode = 'error';
      const { status, html } = await get('/ru/gpu');
      assert.equal(status, 200);
      assert.ok(html.includes('Каталог временно недоступен'));
      assert.ok(!html.includes('Пока нет опубликованных моделей'));
    });
    await t.test('test-only fixtures and pagination follow the selected category and page', async () => {
      mode = 'populated';
      const first = await get('/en/cpu');
      assert.equal(first.status, 200);
      assert.ok(first.html.includes('Test fixture CPU page 1'));
      assert.match(first.html, /href="\/en\/cpu\?page=2"/);
      const second = await get('/en/cpu?page=2');
      assert.equal(second.status, 200);
      assert.ok(second.html.includes('Test fixture CPU page 2'));
      assert.match(second.html, /href="\/en\/cpu"/);
      assert.ok(requests.some((url) => url.searchParams.get('kind') === 'CPU' && url.searchParams.get('page') === '2'));
    });
    await t.test('unknown catalog and locale return 404', async () => {
      assert.equal((await get('/ru/unknown')).status, 404);
      assert.equal((await get('/xx/gpu')).status, 404);
    });
  } finally {
    if (next && next.exitCode === null) {
      next.kill('SIGTERM');
      await Promise.race([new Promise((done) => next.once('exit', done)), delay(3000)]);
      if (next.exitCode === null) next.kill('SIGKILL');
    }
    if (server?.listening) await new Promise((done) => server.close(done));
    await rm(temp, { recursive: true, force: true });
  }
});
