import * as mockttp from 'mockttp';
import { randomUUID } from 'node:crypto';
import net from 'node:net';
import zlib from 'node:zlib';
import type { MockRule, NetworkConditions, TrafficEntry } from '../../shared/types';
import type { CaPair } from '../security/ca';

const MAX_BODY = 512 * 1024;
// Only local dev servers may use self-signed certificates. Ignoring errors for every host breaks Electron's TLS stack.
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '10.0.2.2'];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const flatHeaders = (h: Record<string, string | string[] | undefined>): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(h)) {
    if (v === undefined) continue;
    out[k] = Array.isArray(v) ? v.join(', ') : v;
  }
  return out;
};

const isTextual = (headers: Record<string, string>): boolean => {
  const ct = (headers['content-type'] ?? '').toLowerCase();
  if (!ct) return true;
  return /(json|text|xml|html|javascript|x-www-form-urlencoded|graphql)/.test(ct);
};

interface BodyLike {
  getDecodedBuffer(): Promise<Buffer | undefined>;
}

// Analytics SDKs that send binary batches. The raw bytes are kept (base64) so the Analytics page can decode them.
const RAW_HOSTS = /app-measurement\.com/i;

const readBody = async (body: BodyLike, headers: Record<string, string>, keepRaw = false): Promise<{ text?: string; binary: boolean; size: number; image?: string; raw?: string }> => {
  try {
    let buf = await body.getDecodedBuffer();
    if (!buf || buf.length === 0) return { binary: false, size: 0 };
    // Some SDKs gzip the body themselves without saying so in the headers (for example PostHog's gzip-js).
    if (buf.length > 2 && buf[0] === 0x1f && buf[1] === 0x8b) {
      try {
        buf = zlib.gunzipSync(buf);
      } catch {
        // not gzip after all
      }
    }
    if (keepRaw && buf.length < 256 * 1024) {
      const text = buf.toString('utf8');
      // Binary when it is not clean text.
      if (text.includes('\uFFFD') || text.includes('\u0000')) return { binary: true, size: buf.length, raw: buf.toString('base64') };
    }
    if (!isTextual(headers) && !(buf.length > 2 && buf[0] === 0x7b)) {
      const ct = (headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
      const image = ct.startsWith('image/') && buf.length < 1.5 * 1024 * 1024 ? `data:${ct};base64,${buf.toString('base64')}` : undefined;
      return { binary: true, size: buf.length, image };
    }
    const text = buf.subarray(0, MAX_BODY).toString('utf8');
    return { text: buf.length > MAX_BODY ? `${text}\n… (truncated)` : text, binary: false, size: buf.length };
  } catch {
    return { binary: false, size: 0 };
  }
};

const matches = (rule: MockRule, method: string, url: string): boolean => {
  if (!rule.enabled) return false;
  if (rule.method !== 'ANY' && rule.method.toUpperCase() !== method.toUpperCase()) return false;
  try {
    switch (rule.matchType) {
      case 'exact':
        return url.split('?')[0] === rule.pattern.split('?')[0] && (!rule.pattern.includes('?') || url === rule.pattern);
      case 'regex':
        return new RegExp(rule.pattern).test(url);
      default:
        return url.includes(rule.pattern);
    }
  } catch {
    return false;
  }
};

// mockttp listens on every network interface and has no option to change that. The proxy would then be usable by anyone on
// the same Wi-Fi. Devices reach it through this computer's loopback address (emulator 10.0.2.2, adb reverse, simulator), so
// bind to 127.0.0.1 only, for the duration of the start call.
const listenOnLoopback = async <T>(start: () => Promise<T>): Promise<T> => {
  const original = net.Server.prototype.listen;
  net.Server.prototype.listen = function (this: net.Server, ...args: unknown[]) {
    const call = original as (...a: unknown[]) => net.Server;
    if (args.length === 1 && typeof args[0] === 'number') return call.call(this, args[0], '127.0.0.1');
    return call.apply(this, args);
  } as typeof net.Server.prototype.listen;
  try {
    return await start();
  } finally {
    net.Server.prototype.listen = original;
  }
};

export interface ProxyEvents {
  onTraffic(entry: TrafficEntry): void;
  onPassthroughHost(host: string): void;
  onHttpsDecrypted(): void;
  onTlsError(host?: string): void;
}

export class ProxyService {
  private server: mockttp.Mockttp | null = null;
  private mocks: MockRule[] = [];
  private entries = new Map<string, TrafficEntry>();
  private mockHits = new Map<string, string>();
  private notes = new Map<string, string>();
  private respRules = new Map<string, MockRule>();
  private conditions: NetworkConditions = { preset: 'online', latencyMs: 0, failRate: 0 };
  port = 0;

  constructor(private ca: CaPair, private events: ProxyEvents) {}

  get running(): boolean {
    return this.server !== null;
  }

  setMocks(mocks: MockRule[]): void {
    this.mocks = mocks;
  }

  setConditions(c: NetworkConditions): void {
    this.conditions = c;
  }

  // The per-request bookkeeping is only needed until the response is done.
  private forget(id: string): void {
    this.entries.delete(id);
    this.mockHits.delete(id);
    this.notes.delete(id);
    this.respRules.delete(id);
  }

  private emit(e: TrafficEntry): void {
    this.events.onTraffic({ ...e });
  }

  /** `inspectHosts`: when given, only these hosts (wildcards allowed, e.g. *.example.com) are decrypted; every other HTTPS host is tunnelled untouched, so browsers and other apps keep working. */
  async start(port: number, inspectHosts: string[] = []): Promise<void> {
    if (this.server) return;
    const server = mockttp.getLocal({
      https: {
        key: this.ca.key,
        cert: this.ca.cert,
        ...(inspectHosts.length > 0 ? { tlsInterceptOnly: inspectHosts.map((hostname) => ({ hostname })) } : {}),
      },
    });

    await server.on('request-initiated', (req) => {
      const url = req.url;
      let host = '';
      let path = url;
      try {
        const u = new URL(url);
        host = u.host;
        path = u.pathname + u.search;
      } catch {
        // relative or odd URL
      }
      const entry: TrafficEntry = {
        id: req.id,
        method: req.method,
        url,
        scheme: req.protocol,
        host,
        path,
        startedAt: Date.now(),
        reqHeaders: flatHeaders(req.headers),
      };
      if (req.protocol === 'https') this.events.onHttpsDecrypted();
      const hit = this.mockHits.get(req.id);
      if (hit) entry.mockId = hit;
      entry.ruleNote = this.notes.get(req.id);
      this.entries.set(req.id, entry);
      this.emit(entry);
    });

    await server.on('request', async (req) => {
      const e = this.entries.get(req.id);
      if (!e) return;
      const b = await readBody(req.body, e.reqHeaders, RAW_HOSTS.test(e.host));
      e.reqBody = b.text;
      e.reqBodyB64 = b.raw;
      e.reqBodyBinary = b.binary;
      this.emit(e);
    });

    await server.on('response', async (res) => {
      const e = this.entries.get(res.id);
      if (!e) return;
      const headers = flatHeaders(res.headers);
      const b = await readBody(res.body, headers);
      const hit = this.mockHits.get(res.id);
      if (hit) e.mockId = hit;
      e.ruleNote = this.notes.get(res.id) ?? e.ruleNote;
      e.status = res.statusCode;
      e.resHeaders = headers;
      e.resBody = b.text;
      e.resBodyBinary = b.binary;
      e.resImage = b.image;
      e.resSize = b.size;
      e.durationMs = Date.now() - e.startedAt;
      this.emit(e);
      this.forget(res.id);
    });

    await server.on('abort', (req) => {
      const e = this.entries.get(req.id);
      if (!e) return;
      e.error = e.error ?? 'Connection aborted';
      e.durationMs = Date.now() - e.startedAt;
      this.emit(e);
      this.forget(req.id);
    });

    await server.on('tls-passthrough-opened', (ev) => {
      const host = (ev as { hostname?: string }).hostname;
      if (host) this.events.onPassthroughHost(host);
    });

    await server.on('tls-client-error', (err) => {
      this.events.onTlsError(err.tlsMetadata?.sniHostname ?? err.destination?.hostname);
    });

    const mockFor = (method: string, url: string): MockRule | undefined => this.mocks.find((m) => matches(m, method, url));

    // From the emulator, 10.0.2.2 is this computer (Metro, local backends). The proxy runs here, so map it to localhost.
    const toLocalhost = {
      matchReplaceHost: { replacements: [[/^10\.0\.2\.2/, 'localhost']] as [RegExp, string][], updateHostHeader: true },
    };

    await server.forAnyRequest().thenPassThrough({
      // Dev servers often use self-signed certificates; do not fail those calls.
      ignoreHostHttpsErrors: LOCAL_HOSTS,
      beforeRequest: async (req) => {
        const c = this.conditions;
        const drop = c.preset === 'offline' || (c.failRate > 0 && Math.random() * 100 < c.failRate);
        if (c.latencyMs > 0 && c.preset !== 'offline') {
          const e0 = this.entries.get(req.id);
          if (e0) e0.throttledMs = c.latencyMs;
          await sleep(c.latencyMs);
        }
        if (drop) return { response: 'close' as const };
        const rule = mockFor(req.method, req.url);
        if (!rule) {
          // Callbacks and transformRequest cannot be combined, so rewrite the host here.
          return /^https?:\/\/10\.0\.2\.2([:/]|$)/.test(req.url) ? { url: req.url.replace('10.0.2.2', 'localhost') } : undefined;
        }
        // The request event can arrive after this callback, so remember the hit by id.
        this.mockHits.set(req.id, rule.id);
        const e = this.entries.get(req.id);
        if (e) {
          e.mockId = rule.id;
          this.emit(e);
        }
        if (rule.delayMs > 0) await sleep(rule.delayMs);
        switch (rule.action) {
          case 'close':
            return { response: 'close' as const };
          case 'redirect': {
            try {
              const u = new URL(req.url);
              const t = new URL(rule.redirectTo ?? '');
              u.protocol = t.protocol;
              u.host = t.host;
              const base = t.pathname.replace(/\/$/, '');
              if (base) u.pathname = base + u.pathname;
              this.notes.set(req.id, `Redirected to ${u.origin}`);
              return { url: u.toString(), headers: { ...req.headers, host: u.host } };
            } catch {
              return undefined;
            }
          }
          case 'headers': {
            const headers: Record<string, string | string[]> = {};
            for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers[k] = v;
            for (const [k, v] of Object.entries(rule.reqHeaders ?? {})) {
              const key = k.toLowerCase();
              if (v === '') delete headers[key];
              else headers[key] = v;
            }
            this.respRules.set(req.id, rule);
            this.notes.set(req.id, 'Headers rewritten by a rule');
            return { headers };
          }
          default:
            return {
              response: {
                statusCode: rule.status,
                headers: rule.headers,
                body: rule.body,
              },
            };
        }
      },
      beforeResponse: (res) => {
        const rule = this.respRules.get(res.id);
        this.respRules.delete(res.id);
        if (!rule || Object.keys(rule.headers).length === 0) return undefined;
        const headers: Record<string, string | string[]> = {};
        for (const [k, v] of Object.entries(res.headers)) if (v !== undefined) headers[k] = v;
        for (const [k, v] of Object.entries(rule.headers)) {
          const key = k.toLowerCase();
          if (v === '') delete headers[key];
          else headers[key] = v;
        }
        return { headers };
      },
    });
    await server.forAnyWebSocket().thenPassThrough({ ignoreHostHttpsErrors: LOCAL_HOSTS, transformRequest: toLocalhost });

    await listenOnLoopback(() => server.start(port));
    this.server = server;
    this.port = server.port;
  }

  async stop(): Promise<void> {
    const s = this.server;
    this.server = null;
    if (s) await s.stop().catch(() => undefined);
    this.entries.clear();
    this.mockHits.clear();
    this.notes.clear();
    this.respRules.clear();
  }

  static newRuleId(): string {
    return randomUUID();
  }
}
