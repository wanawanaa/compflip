import 'server-only';

export type Device = {
  id: string;
  kind: 'GPU' | 'CPU';
  slug: string;
  name: string;
  manufacturer: string;
  sources: DeviceSource[];
};

export type DeviceSource = {
  id: string;
  url: string;
  retrievedAt: string;
  verificationStatus: 'VERIFIED';
};

type DeviceList =
  | { status: 'ok'; items: Device[]; total: number; page: number; limit: number }
  | { status: 'unavailable' };

const LIMIT = 20;

function isSource(value: unknown): value is DeviceSource {
  if (!value || typeof value !== 'object') return false;
  const source = value as Record<string, unknown>;
  if (typeof source.id !== 'string' || source.id.length === 0 ||
      typeof source.url !== 'string' || source.verificationStatus !== 'VERIFIED' ||
      typeof source.retrievedAt !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(source.retrievedAt)) return false;
  const date = new Date(source.retrievedAt);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 19) !== source.retrievedAt.slice(0, 19)) return false;
  try {
    const url = new URL(source.url);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}

function isDevice(value: unknown, kind: Device['kind']): value is Device {
  if (!value || typeof value !== 'object') return false;
  const device = value as Record<string, unknown>;
  return (
    device.kind === kind &&
    typeof device.id === 'string' && device.id.length > 0 &&
    typeof device.slug === 'string' && device.slug.length <= 160 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(device.slug) &&
    typeof device.name === 'string' && device.name.length > 0 &&
    typeof device.manufacturer === 'string' && device.manufacturer.length > 0 &&
    Array.isArray(device.sources) && device.sources.length > 0 && device.sources.every(isSource)
  );
}

// Only server configuration determines the destination; request input cannot select a host.
export async function getDevices(kind: Device['kind'], page = 1): Promise<DeviceList> {
  if ((kind !== 'GPU' && kind !== 'CPU') || !Number.isSafeInteger(page) || page < 1 || page > 10000) {
    return { status: 'unavailable' };
  }
  const base = process.env.CATALOG_SERVICE_URL;
  if (!base) return { status: 'unavailable' };

  try {
    const url = new URL('/v1/devices', base);
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password) {
      return { status: 'unavailable' };
    }
    url.searchParams.set('kind', kind);
    url.searchParams.set('page', String(page));
    url.searchParams.set('limit', String(LIMIT));
    const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(3000) });
    if (!response.ok) return { status: 'unavailable' };

    const body: unknown = await response.json();
    if (!body || typeof body !== 'object') return { status: 'unavailable' };
    const data = body as Record<string, unknown>;
    if (
      !Array.isArray(data.items) || data.items.length > LIMIT || !data.items.every((item: unknown) => isDevice(item, kind)) ||
      !Number.isSafeInteger(data.total) || (data.total as number) < data.items.length ||
      data.page !== page || data.limit !== LIMIT
    ) return { status: 'unavailable' };

    return { status: 'ok', items: data.items as Device[], total: data.total as number, page, limit: LIMIT };
  } catch {
    return { status: 'unavailable' };
  }
}
