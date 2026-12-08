import { createServer } from 'node:http';
import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import { probeRedis, probeS3Bucket, probeS3Transport } from './dependencies';

const redisUrl = process.env.REDIS_URL;
const redis = redisUrl ? new IORedis(redisUrl, {
  maxRetriesPerRequest: 1,
  commandTimeout: 2000,
  connectTimeout: 2000,
  enableOfflineQueue: false,
  retryStrategy: (attempt) => Math.min(attempt * 500, 5000),
}) : undefined;
// Errors must be handled without printing connection URLs or credentials.
redis?.on('error', () => console.error('Redis connection unavailable'));
const queue = redis ? new Queue('catalog-import', { connection: redis, skipMetasUpdate: true }) : undefined;
queue?.on('error', () => console.error('Import queue unavailable'));

const server = createServer(async (req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ status: 'ok', service: 'import-worker' }));
    return;
  }
  if (req.url === '/ready') {
    const [redisStatus, s3Transport, s3Bucket] = await Promise.all([
      redis ? probeRedis(() => redis.ping()) : Promise.resolve('not_configured' as const),
      probeS3Transport(process.env.S3_ENDPOINT),
      probeS3Bucket({ endpoint: process.env.S3_ENDPOINT, region: process.env.S3_REGION,
        bucket: process.env.S3_BUCKET, accessKeyId: process.env.S3_ACCESS_KEY_ID,
        secretAccessKey: process.env.S3_SECRET_ACCESS_KEY }),
    ]);
    const ready = redisStatus === 'ok' && s3Transport === 'ok' && s3Bucket === 'ok';
    res.writeHead(ready ? 200 : 503, { 'content-type': 'application/json' }).end(JSON.stringify({
      status: ready ? 'ready' : 'not_ready', service: 'import-worker',
      dependencies: { redis: redisStatus, s3Transport, s3Bucket },
      imports: 'disabled',
    }));
    return;
  }
  res.writeHead(404).end();
});
server.listen(Number(process.env.PORT || 3000), '0.0.0.0');
let stopping = false;
async function shutdown() {
  if (stopping) return;
  stopping = true;
  server.close();
  await queue?.close();
  redis?.disconnect();
}
process.on('SIGTERM', () => { void shutdown(); });
process.on('SIGINT', () => { void shutdown(); });
