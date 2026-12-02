import { randomUUID } from 'node:crypto';
import type { ReplayRequest, TrafficEntry } from '../../shared/types';
import { queueTraffic } from './traffic';

const MAX_BODY = 512 * 1024;

/** Send a request from this computer (not through a device) and record it in Traffic. */
export const replay = async (req: ReplayRequest): Promise<{ ok: boolean; error?: string; id?: string }> => {
  const id = `replay-${randomUUID()}`;
  const started = Date.now();
  let u: URL;
  try {
    u = new URL(req.url);
  } catch {
    return { ok: false, error: 'Invalid URL' };
  }
  const entry: TrafficEntry = {
    id, method: req.method, url: req.url, scheme: u.protocol.replace(':', ''), host: u.host, path: u.pathname + u.search,
    startedAt: started, reqHeaders: req.headers, reqBody: req.body, replayOf: req.replayOf,
  };
  queueTraffic(entry);
  try {
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.headers)) if (!/^(host|content-length|connection|accept-encoding)$/i.test(k)) headers[k] = v;
    const hasBody = !['GET', 'HEAD'].includes(req.method.toUpperCase()) && !!req.body;
    const res = await fetch(req.url, { method: req.method, headers, body: hasBody ? req.body : undefined, signal: AbortSignal.timeout(30000) });
    const text = await res.text();
    const resHeaders: Record<string, string> = {};
    res.headers.forEach((v, k) => (resHeaders[k] = v));
    queueTraffic({ ...entry, status: res.status, resHeaders, resBody: text.slice(0, MAX_BODY), resSize: Buffer.byteLength(text), durationMs: Date.now() - started });
    return { ok: true, id };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    queueTraffic({ ...entry, error, durationMs: Date.now() - started });
    return { ok: false, error, id };
  }
};
