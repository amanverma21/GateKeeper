import type { MockRule, TrafficEntry } from '../../shared/types';

export const prettyBody = (text: string | undefined, headers?: Record<string, string>): string => {
  if (!text) return '';
  const ct = (headers?.['content-type'] ?? '').toLowerCase();
  if (ct.includes('json') || /^[\s]*[{[]/.test(text)) {
    try {
      return JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      return text;
    }
  }
  return text;
};

export const formatSize = (n?: number): string => {
  if (n === undefined) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
};

export const formatTime = (ms?: number): string => {
  if (ms === undefined) return '';
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(2)} s`;
};

export const statusClass = (e: TrafficEntry): string => {
  if (e.error) return 'bad';
  if (e.status === undefined) return 'pending';
  if (e.status >= 500) return 'bad';
  if (e.status >= 400) return 'warn';
  if (e.status >= 300) return 'info';
  return 'ok';
};

export const toCurl = (e: TrafficEntry): string => {
  const parts = [`curl -X ${e.method} '${e.url.replace(/'/g, "'\\''")}'`];
  for (const [k, v] of Object.entries(e.reqHeaders)) {
    if (/^(host|content-length|accept-encoding|connection)$/i.test(k)) continue;
    parts.push(`-H '${k}: ${v.replace(/'/g, "'\\''")}'`);
  }
  if (e.reqBody) parts.push(`--data-raw '${e.reqBody.replace(/'/g, "'\\''")}'`);
  return parts.join(' \\\n  ');
};

const HOP = /^(content-length|content-encoding|transfer-encoding|connection|keep-alive)$/i;

export const mockFromEntry = (e: TrafficEntry): MockRule => {
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(e.resHeaders ?? {})) if (!HOP.test(k)) headers[k] = v;
  return {
    id: crypto.randomUUID(),
    name: `${e.method} ${e.path.split('?')[0]}`,
    enabled: true,
    method: e.method,
    matchType: 'exact',
    pattern: e.url.split('?')[0],
    action: 'reply',
    status: e.status ?? 200,
    headers,
    body: prettyBody(e.resBody, e.resHeaders),
    delayMs: 0,
    redirectTo: '',
    reqHeaders: {},
  };
};

export const blankMock = (): MockRule => ({
  id: crypto.randomUUID(),
  name: 'New mock',
  enabled: true,
  method: 'ANY',
  matchType: 'contains',
  pattern: '',
  action: 'reply',
  status: 200,
  headers: { 'content-type': 'application/json' },
  body: '{\n  \n}',
  delayMs: 0,
  redirectTo: '',
  reqHeaders: {},
});

export const toFetch = (e: TrafficEntry): string => {
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(e.reqHeaders)) {
    if (/^(host|content-length|accept-encoding|connection)$/i.test(k)) continue;
    headers[k] = v;
  }
  const opts: Record<string, unknown> = { method: e.method, headers };
  if (e.reqBody) opts.body = e.reqBody;
  return `fetch(${JSON.stringify(e.url)}, ${JSON.stringify(opts, null, 2)});`;
};

export const contentType = (e: TrafficEntry): string => {
  const ct = (e.resHeaders?.['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  if (!ct) return '';
  if (ct.includes('json')) return 'json';
  if (ct.startsWith('image/')) return 'image';
  if (ct.includes('html')) return 'html';
  if (ct.includes('javascript')) return 'js';
  if (ct.includes('css')) return 'css';
  if (ct.includes('xml')) return 'xml';
  if (ct.startsWith('text/')) return 'text';
  return ct.split('/')[1] ?? ct;
};

export const toHar = (entries: TrafficEntry[]): string => {
  const pairs = (h?: Record<string, string>) => Object.entries(h ?? {}).map(([name, value]) => ({ name, value }));
  const har = {
    log: {
      version: '1.2',
      creator: { name: 'GateKeeper', version: '0.1.0' },
      entries: entries
        .filter((e) => e.status !== undefined || e.error)
        .map((e) => {
          let query: { name: string; value: string }[] = [];
          try {
            query = [...new URL(e.url).searchParams.entries()].map(([name, value]) => ({ name, value }));
          } catch {
            // not a parseable URL
          }
          return {
            startedDateTime: new Date(e.startedAt).toISOString(),
            time: e.durationMs ?? 0,
            request: {
              method: e.method,
              url: e.url,
              httpVersion: 'HTTP/1.1',
              cookies: [],
              headers: pairs(e.reqHeaders),
              queryString: query,
              headersSize: -1,
              bodySize: e.reqBody ? e.reqBody.length : 0,
              ...(e.reqBody ? { postData: { mimeType: e.reqHeaders['content-type'] ?? '', text: e.reqBody } } : {}),
            },
            response: {
              status: e.status ?? 0,
              statusText: '',
              httpVersion: 'HTTP/1.1',
              cookies: [],
              headers: pairs(e.resHeaders),
              content: { size: e.resSize ?? 0, mimeType: e.resHeaders?.['content-type'] ?? '', text: e.resBody ?? '' },
              redirectURL: e.resHeaders?.location ?? '',
              headersSize: -1,
              bodySize: e.resSize ?? 0,
            },
            cache: {},
            timings: { send: 0, wait: e.durationMs ?? 0, receive: 0 },
          };
        }),
    },
  };
  return JSON.stringify(har, null, 2);
};

export const fuzzy = (q: string, text: string): boolean => {
  const t = text.toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((part) => t.includes(part));
};

export const isLocalHost = (host: string): boolean => /^(10\.0\.2\.2|localhost|127\.0\.0\.1)(:|$)/.test(host);

export const mod = (): string => (navigator.platform.toLowerCase().includes('mac') ? '⌘' : 'Ctrl');

export const formatClock = (ms: number): string => new Date(ms).toLocaleTimeString([], { hour12: false });

export interface Jwt {
  header: unknown;
  payload: Record<string, unknown>;
  expires?: string;
}

const b64json = (part: string): unknown => {
  const pad = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
  return JSON.parse(decodeURIComponent(escape(atob(pad))));
};

export const parseJwt = (value: string): Jwt | null => {
  const token = value.replace(/^Bearer\s+/i, '').trim();
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[0].startsWith('eyJ')) return null;
  try {
    const header = b64json(parts[0]);
    const payload = b64json(parts[1]) as Record<string, unknown>;
    let expires: string | undefined;
    if (typeof payload.exp === 'number') {
      const diff = payload.exp * 1000 - Date.now();
      const mins = Math.round(Math.abs(diff) / 60000);
      const span = mins >= 1440 ? `${Math.round(mins / 1440)} d` : mins >= 60 ? `${Math.round(mins / 60)} h` : `${mins} min`;
      expires = diff > 0 ? `expires in ${span}` : `expired ${span} ago`;
    }
    return { header, payload, expires };
  } catch {
    return null;
  }
};

export const fromHar = (text: string): TrafficEntry[] => {
  const har = JSON.parse(text) as { log?: { entries?: any[] } };
  const list = har.log?.entries;
  if (!Array.isArray(list)) throw new Error('This file is not a HAR capture');
  const toMap = (arr?: { name: string; value: string }[]): Record<string, string> => {
    const m: Record<string, string> = {};
    for (const h of arr ?? []) m[h.name.toLowerCase()] = h.value;
    return m;
  };
  return list.map((x) => {
    let host = '';
    let path = x.request.url as string;
    let scheme = 'https';
    try {
      const u = new URL(x.request.url);
      host = u.host;
      path = u.pathname + u.search;
      scheme = u.protocol.replace(':', '');
    } catch {
      // keep raw url
    }
    const resHeaders = toMap(x.response?.headers);
    const text = x.response?.content?.text as string | undefined;
    return {
      id: `har-${crypto.randomUUID()}`,
      method: x.request.method,
      url: x.request.url,
      scheme,
      host,
      path,
      startedAt: Date.parse(x.startedDateTime) || Date.now(),
      durationMs: Math.round(x.time ?? 0),
      status: x.response?.status || undefined,
      reqHeaders: toMap(x.request.headers),
      reqBody: x.request.postData?.text,
      resHeaders,
      resBody: text,
      resSize: x.response?.content?.size ?? text?.length,
    } as TrafficEntry;
  });
};
