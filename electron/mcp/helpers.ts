import type { NetworkConditions, TrafficEntry } from '../../shared/types';
import type { Json, ToolResult } from './types';

export const obj = (properties: Json, required: string[] = []): Json => ({ type: 'object', properties, required, additionalProperties: false });
export const str = (description: string): Json => ({ type: 'string', description });
export const num = (description: string): Json => ({ type: 'number', description });
export const bool = (description: string): Json => ({ type: 'boolean', description });
export const dict = (description: string): Json => ({ type: 'object', description, additionalProperties: { type: 'string' } });

export const text = (v: unknown): ToolResult => ({ content: [{ type: 'text', text: typeof v === 'string' ? v : JSON.stringify(v, null, 2) }] });
export const fail = (message: string): ToolResult => ({ content: [{ type: 'text', text: message }], isError: true });

export const NETWORK_PRESETS: Record<string, NetworkConditions> = {
  online: { preset: 'online', latencyMs: 0, failRate: 0 },
  fast3g: { preset: 'fast3g', latencyMs: 150, failRate: 0 },
  slow3g: { preset: 'slow3g', latencyMs: 800, failRate: 0 },
  flaky: { preset: 'flaky', latencyMs: 200, failRate: 20 },
  offline: { preset: 'offline', latencyMs: 0, failRate: 0 },
};

export const HOP = /^(connection|keep-alive|transfer-encoding|content-length|content-encoding|date|server|via)$/i;
// Android package names and iOS bundle ids: dot separated, letters, digits, underscore and hyphen.
export const PKG = /^[A-Za-z][A-Za-z0-9_-]*(\.[A-Za-z0-9_-]+)+$/;
// Device serials and simulator UDIDs. Must not start with '-', so they can never be read as an option.
export const SERIAL = /^[A-Za-z0-9][A-Za-z0-9:._-]*$/;
export const intArg = (v: unknown, fallback: number, min: number, max: number): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
};
export const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
export const KEYS: Record<string, number> = { back: 4, home: 3, enter: 66, recents: 187, menu: 82, delete: 67, tab: 61, up: 19, down: 20, left: 21, right: 22, volume_up: 24, volume_down: 25, power: 26 };

export const row = (e: TrafficEntry) => ({
  id: e.id,
  time: new Date(e.startedAt).toISOString(),
  method: e.method,
  status: e.status ?? (e.error ? 'error' : 'pending'),
  url: e.url,
  ms: e.durationMs,
  size: e.resSize,
  mocked: !!e.mockId || undefined,
  error: e.error,
});

export const clip = (s: string | undefined, max: number) => (s && s.length > max ? `${s.slice(0, max)}\n… (${s.length - max} more characters)` : s);

export const matchStatus = (e: TrafficEntry, f: string): boolean => {
  if (f === 'error') return !!e.error || (e.status ?? 0) >= 400;
  if (f === 'pending') return e.status === undefined && !e.error;
  const m = /^([1-5])xx$/i.exec(f);
  if (m) return Math.floor((e.status ?? 0) / 100) === Number(m[1]);
  return String(e.status) === f;
};

export const toHarEntries = (entries: TrafficEntry[], version: string) => {
  const pairs = (h?: Record<string, string>) => Object.entries(h ?? {}).map(([name, value]) => ({ name, value }));
  return {
    log: {
      version: '1.2',
      creator: { name: 'GateKeeper', version },
      entries: entries
        .filter((e) => e.status !== undefined || e.error)
        .map((e) => ({
          startedDateTime: new Date(e.startedAt).toISOString(),
          time: e.durationMs ?? 0,
          request: {
            method: e.method, url: e.url, httpVersion: 'HTTP/1.1', cookies: [], headers: pairs(e.reqHeaders), queryString: [],
            headersSize: -1, bodySize: e.reqBody?.length ?? 0,
            ...(e.reqBody ? { postData: { mimeType: e.reqHeaders['content-type'] ?? '', text: e.reqBody } } : {}),
          },
          response: {
            status: e.status ?? 0, statusText: '', httpVersion: 'HTTP/1.1', cookies: [], headers: pairs(e.resHeaders),
            content: { size: e.resSize ?? 0, mimeType: e.resHeaders?.['content-type'] ?? '', text: e.resBody ?? '' },
            redirectURL: '', headersSize: -1, bodySize: e.resSize ?? 0,
          },
          cache: {}, timings: { send: 0, wait: e.durationMs ?? 0, receive: 0 },
        })),
    },
  };
};

export const toCurl = (e: TrafficEntry): string => {
  const parts = [`curl -X ${e.method} ${shq(e.url)}`];
  for (const [k, v] of Object.entries(e.reqHeaders)) if (!/^(host|content-length|accept-encoding|connection)$/i.test(k)) parts.push(`-H ${shq(`${k}: ${v}`)}`);
  if (e.reqBody) parts.push(`--data-raw ${shq(e.reqBody)}`);
  return parts.join(' \\\n  ');
};
