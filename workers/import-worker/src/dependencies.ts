import { HeadBucketCommand, S3Client } from '@aws-sdk/client-s3';

export type ProbeState = 'ok' | 'unavailable' | 'not_configured';
export interface S3Configuration {
  endpoint?: string;
  region?: string;
  bucket?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
}

export async function probeRedis(ping: () => Promise<string>): Promise<ProbeState> {
  try {
    return await ping() === 'PONG' ? 'ok' : 'unavailable';
  } catch {
    return 'unavailable';
  }
}

export async function probeS3Transport(endpoint: string | undefined): Promise<ProbeState> {
  if (!endpoint) return 'not_configured';
  try {
    const url = new URL(endpoint);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return 'unavailable';
    const response = await fetch(url, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(2000) });
    await response.body?.cancel();
    return response.status < 500 ? 'ok' : 'unavailable';
  } catch {
    return 'unavailable';
  }
}

// An authenticated HEAD confirms this identity can access the configured bucket.
export async function probeS3Bucket(config: S3Configuration): Promise<ProbeState> {
  const { endpoint, region, bucket, accessKeyId, secretAccessKey } = config;
  if (!endpoint || !region || !bucket || !accessKeyId || !secretAccessKey) return 'not_configured';
  let client: S3Client | undefined;
  try {
    const url = new URL(endpoint);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return 'unavailable';
    client = new S3Client({ endpoint, region, credentials: { accessKeyId, secretAccessKey }, forcePathStyle: true, maxAttempts: 1 });
    await client.send(new HeadBucketCommand({ Bucket: bucket }), { abortSignal: AbortSignal.timeout(2000) });
    return 'ok';
  } catch {
    return 'unavailable';
  } finally {
    client?.destroy();
  }
}
