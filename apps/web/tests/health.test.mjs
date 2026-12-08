import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GET } from '../app/api/health/route.ts';
test('health returns web status', async () => { const response = GET(); assert.equal(response.status, 200); assert.deepEqual(await response.json(), { status: 'ok', service: 'web' }); });
