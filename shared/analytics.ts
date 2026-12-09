import type { TrafficEntry } from './types';

// Turns the HTTP calls of analytics SDKs into readable events. Pure functions, used by the Analytics page.

export type ProviderId = 'mixpanel' | 'clevertap' | 'appsflyer' | 'posthog' | 'amplitude' | 'segment' | 'firebase' | 'ga4' | 'facebook';

export const PROVIDERS: Record<ProviderId, { name: string; color: string }> = {
  mixpanel: { name: 'Mixpanel', color: '#7856ff' },
  clevertap: { name: 'CleverTap', color: '#e5483d' },
  appsflyer: { name: 'AppsFlyer', color: '#12a5e0' },
  posthog: { name: 'PostHog', color: '#f9a62b' },
  amplitude: { name: 'Amplitude', color: '#1e61f0' },
  segment: { name: 'Segment', color: '#52bd94' },
  firebase: { name: 'Firebase', color: '#f57c00' },
  ga4: { name: 'Google Analytics', color: '#e37400' },
  facebook: { name: 'Facebook', color: '#1877f2' },
};

export interface AnalyticsEvent {
  id: string;
  entryId: string;
  time: number;
  provider: ProviderId;
  kind: 'event' | 'profile' | 'screen' | 'raw'; // raw: an SDK call that could not be read
  name: string;
  props: Record<string, unknown>;
  host: string;
  status?: number;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

const json = (text: string | undefined): unknown => {
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const b64decode = (s: string): string | undefined => {
  try {
    const bin = atob(decodeURIComponent(s).replace(/-/g, '+').replace(/_/g, '/'));
    return decodeURIComponent(escape(bin));
  } catch {
    try {
      return atob(s);
    } catch {
      return undefined;
    }
  }
};

const form = (text: string | undefined): Record<string, string> => {
  const out: Record<string, string> = {};
  if (!text) return out;
  for (const part of text.split('&')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    try {
      out[decodeURIComponent(part.slice(0, i))] = decodeURIComponent(part.slice(i + 1).replace(/\+/g, ' '));
    } catch {
      out[part.slice(0, i)] = part.slice(i + 1);
    }
  }
  return out;
};

const query = (url: string): Record<string, string> => {
  const i = url.indexOf('?');
  return i < 0 ? {} : form(url.slice(i + 1));
};

const asList = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined ? [] : [v]);

// ---------- providers ----------

const mixpanel = (e: TrafficEntry): Partial<AnalyticsEvent>[] => {
  const f = form(e.reqBody);
  let payload: unknown = json(e.reqBody);
  if (f.data) payload = json(f.data) ?? json(b64decode(f.data));
  const q = query(e.url);
  if (payload === undefined && q.data) payload = json(q.data) ?? json(b64decode(q.data));
  const profile = /\/engage|\/groups/.test(e.path);
  return asList(payload).filter(isObj).map((it) => {
    if (profile) {
      const op = Object.keys(it).find((k) => k.startsWith('$') && !['$token', '$distinct_id', '$time', '$ip', '$group_key', '$group_id'].includes(k)) ?? 'update';
      return { kind: 'profile', name: `Profile ${op}`, props: (isObj(it[op]) ? (it[op] as Obj) : { value: it[op] }) as Obj };
    }
    return { kind: 'event', name: String(it.event ?? '(event)'), props: isObj(it.properties) ? (it.properties as Obj) : {} };
  });
};

const clevertap = (e: TrafficEntry): Partial<AnalyticsEvent>[] => {
  const payload = json(e.reqBody);
  const items = Array.isArray(payload) ? payload : isObj(payload) && Array.isArray(payload.batch) ? payload.batch : [];
  const out: Partial<AnalyticsEvent>[] = [];
  for (const it of items) {
    if (!isObj(it)) continue;
    switch (it.type) {
      case 'event':
        out.push({ kind: 'event', name: String(it.evtName ?? '(event)'), props: isObj(it.evtData) ? it.evtData : {} });
        break;
      case 'profile':
        out.push({ kind: 'profile', name: 'Profile update', props: isObj(it.profile) ? it.profile : {} });
        break;
      case 'page':
        out.push({ kind: 'screen', name: 'Page view', props: it });
        break;
      case 'raised':
        out.push({ kind: 'event', name: 'Notification event', props: it });
        break;
      default:
        break; // meta, ping and other housekeeping
    }
  }
  return out;
};

const appsflyer = (e: TrafficEntry): Partial<AnalyticsEvent>[] => {
  const p = json(e.reqBody);
  if (!isObj(p)) return [];
  const value = typeof p.eventValue === 'string' ? (json(p.eventValue) ?? { value: p.eventValue }) : (p.eventValue ?? {});
  const props: Obj = isObj(value) ? { ...value } : { value };
  if (typeof p.appsflyerKey === 'string') delete p.appsflyerKey;
  if (p.eventName) return [{ kind: 'event', name: String(p.eventName), props }];
  if (/attr|conversion/.test(e.path)) return [{ kind: 'event', name: 'Attribution request', props: {} }];
  if (/androidevent|iosevent|\/events|\/launch|\/sessions/.test(e.path)) return [{ kind: 'event', name: 'Session / launch', props: {} }];
  return [];
};

const posthogItem = (it: Obj): Partial<AnalyticsEvent> => ({
  kind: it.event === '$screen' ? 'screen' : it.event === '$identify' ? 'profile' : 'event',
  name: String(it.event ?? '(event)'),
  props: isObj(it.properties) ? it.properties : {},
});
const posthog = (e: TrafficEntry): Partial<AnalyticsEvent>[] => {
  let p = json(e.reqBody);
  const f = form(e.reqBody);
  if (p === undefined && f.data) p = json(f.data) ?? json(b64decode(f.data));
  if (isObj(p) && Array.isArray(p.batch)) return p.batch.filter(isObj).map(posthogItem);
  if (isObj(p) && p.event) return [posthogItem(p)];
  if (Array.isArray(p)) return p.filter(isObj).map(posthogItem);
  return [];
};

const amplitude = (e: TrafficEntry): Partial<AnalyticsEvent>[] => {
  let p = json(e.reqBody);
  const f = form(e.reqBody);
  if (!isObj(p) && f.e) p = { events: json(f.e) };
  if (!isObj(p)) return [];
  return asList(p.events)
    .filter(isObj)
    .map((it) => ({ kind: 'event' as const, name: String(it.event_type ?? '(event)'), props: { ...(isObj(it.event_properties) ? it.event_properties : {}), ...(isObj(it.user_properties) ? { user_properties: it.user_properties } : {}) } }));
};

const segment = (e: TrafficEntry): Partial<AnalyticsEvent>[] => {
  const p = json(e.reqBody);
  if (!isObj(p)) return [];
  const items = Array.isArray(p.batch) ? p.batch.filter(isObj) : [p];
  return items.map((it) => {
    const type = String(it.type ?? e.path.split('/').pop() ?? 'track');
    const kind = type === 'screen' || type === 'page' ? 'screen' : type === 'identify' ? 'profile' : 'event';
    return { kind, name: String(it.event ?? it.name ?? (type === 'identify' ? 'Identify' : type)), props: isObj(it.properties) ? it.properties : isObj(it.traits) ? it.traits : {} };
  });
};

const ga4 = (e: TrafficEntry): Partial<AnalyticsEvent>[] => {
  // Each event is one line of the body (or the query string): en=name&ep.key=value&epn.key=number
  const lines = (e.reqBody ?? '').split('\n').filter((l) => l.trim());
  const sources = lines.length > 0 ? lines.map((l) => ({ ...query(e.url), ...form(l) })) : [query(e.url)];
  return sources
    .filter((s) => s.en)
    .map((s) => {
      const props: Obj = {};
      for (const [k, v] of Object.entries(s)) {
        if (k.startsWith('ep.')) props[k.slice(3)] = v;
        else if (k.startsWith('epn.')) props[k.slice(4)] = Number(v);
      }
      return { kind: s.en === 'screen_view' ? 'screen' : 'event', name: s.en, props };
    });
};

const facebook = (e: TrafficEntry): Partial<AnalyticsEvent>[] => {
  const f = form(e.reqBody);
  return asList(json(f.custom_events))
    .filter(isObj)
    .map((it) => {
      const { _eventName, _logTime, ...rest } = it;
      void _logTime;
      return { kind: 'event' as const, name: String(_eventName ?? '(event)'), props: rest };
    });
};

// ---------- Firebase (protobuf, decoded without a schema) ----------

interface PbField {
  num: number;
  wt: number;
  value: number | bigint | Uint8Array;
}

const readVarint = (b: Uint8Array, p: number): [bigint, number] | null => {
  let result = 0n;
  let shift = 0n;
  for (let i = p; i < b.length && i < p + 10; i++) {
    result |= BigInt(b[i] & 0x7f) << shift;
    if ((b[i] & 0x80) === 0) return [result, i + 1];
    shift += 7n;
  }
  return null;
};

const parsePb = (b: Uint8Array): PbField[] | null => {
  const fields: PbField[] = [];
  let p = 0;
  while (p < b.length) {
    const tag = readVarint(b, p);
    if (!tag) return null;
    p = tag[1];
    const num = Number(tag[0] >> 3n);
    const wt = Number(tag[0] & 7n);
    if (num === 0) return null;
    if (wt === 0) {
      const v = readVarint(b, p);
      if (!v) return null;
      fields.push({ num, wt, value: v[0] });
      p = v[1];
    } else if (wt === 1) {
      if (p + 8 > b.length) return null;
      fields.push({ num, wt, value: b.slice(p, p + 8) });
      p += 8;
    } else if (wt === 2) {
      const len = readVarint(b, p);
      if (!len) return null;
      const n = Number(len[0]);
      p = len[1];
      if (p + n > b.length) return null;
      fields.push({ num, wt, value: b.slice(p, p + n) });
      p += n;
    } else if (wt === 5) {
      if (p + 4 > b.length) return null;
      fields.push({ num, wt, value: b.slice(p, p + 4) });
      p += 4;
    } else return null;
  }
  return fields;
};

const utf8 = (b: Uint8Array): string | null => {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b);
  } catch {
    return null;
  }
};

const IDENT = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/;

const parseParam = (b: Uint8Array): [string, unknown] | null => {
  const f = parsePb(b);
  if (!f) return null;
  const nameF = f.find((x) => x.num === 1 && x.wt === 2);
  const name = nameF ? utf8(nameF.value as Uint8Array) : null;
  if (!name || !/^[A-Za-z_][A-Za-z0-9_]{0,39}$/.test(name)) return null;
  const s = f.find((x) => x.num === 2 && x.wt === 2);
  if (s) return [name, utf8(s.value as Uint8Array) ?? ''];
  const i = f.find((x) => x.num === 3 && x.wt === 0);
  if (i) return [name, Number(BigInt.asIntN(64, i.value as bigint))];
  const d = f.find((x) => x.num === 4 && x.wt === 1);
  if (d) return [name, new DataView((d.value as Uint8Array).buffer, (d.value as Uint8Array).byteOffset, 8).getFloat64(0, true)];
  return [name, null];
};

const findEvents = (b: Uint8Array, depth = 0, out: Partial<AnalyticsEvent>[] = []): Partial<AnalyticsEvent>[] => {
  if (depth > 6) return out;
  const f = parsePb(b);
  if (!f) return out;
  const nameF = f.find((x) => x.num === 2 && x.wt === 2);
  const name = nameF ? utf8(nameF.value as Uint8Array) : null;
  const ts = f.find((x) => x.num === 3 && x.wt === 0);
  if (name && IDENT.test(name) && ts && (ts.value as bigint) > 1_000_000_000_000n) {
    const props: Obj = {};
    for (const p of f.filter((x) => x.num === 1 && x.wt === 2)) {
      const kv = parseParam(p.value as Uint8Array);
      if (kv) props[kv[0]] = kv[1];
    }
    out.push({ kind: name === 'screen_view' ? 'screen' : 'event', name, props });
    return out;
  }
  for (const x of f) if (x.wt === 2 && (x.value as Uint8Array).length > 2) findEvents(x.value as Uint8Array, depth + 1, out);
  return out;
};

const firebase = (e: TrafficEntry): Partial<AnalyticsEvent>[] => {
  if (!e.reqBodyB64) return [];
  try {
    const bin = atob(e.reqBodyB64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return findEvents(bytes);
  } catch {
    return [];
  }
};

// ---------- detection ----------

const detect = (host: string, path: string): ProviderId | null => {
  const h = host.toLowerCase().replace(/:\d+$/, '');
  if (/(^|\.)mixpanel\.com$/.test(h)) return /\/(track|engage|groups|import)/.test(path) ? 'mixpanel' : null;
  if (/(^|\.)(wzrkt\.com|clevertap-prod\.com|clevertap\.com)$/.test(h)) return 'clevertap';
  if (/(^|\.)(appsflyer\.com|appsflyersdk\.com)$/.test(h)) return 'appsflyer';
  if (/posthog\.com$/.test(h)) return /\/(batch|e|capture|i\/v0\/e)\b/.test(path) ? 'posthog' : null;
  if (/(^|\.)amplitude\.com$/.test(h)) return /\/(2\/httpapi|batch|identify)/.test(path) ? 'amplitude' : null;
  if (/(^|\.)segment\.(io|com)$/.test(h)) return /\/v1\//.test(path) ? 'segment' : null;
  if (/(^|\.)app-measurement\.com$/.test(h)) return 'firebase';
  if (/(google-analytics|analytics\.google)\.com$/.test(h)) return /\/(g\/collect|collect)/.test(path) ? 'ga4' : null;
  if (/graph\.facebook\.com$/.test(h)) return /\/activities/.test(path) ? 'facebook' : null;
  return null;
};

const PARSERS: Record<ProviderId, (e: TrafficEntry) => Partial<AnalyticsEvent>[]> = { mixpanel, clevertap, appsflyer, posthog, amplitude, segment, firebase, ga4, facebook };

/** True when the host belongs to a known analytics SDK (used to pre-select hosts). */
export const isAnalyticsHost = (host: string): boolean => detect(host, '/track') !== null || /(wzrkt|clevertap|appsflyer|posthog|app-measurement|amplitude|segment\.io|google-analytics|mixpanel)/i.test(host);

export const eventsFromEntry = (e: TrafficEntry): AnalyticsEvent[] => {
  if (e.method === 'GET' && !/google-analytics|analytics\.google/.test(e.host) && !/mixpanel/.test(e.host)) return [];
  const provider = detect(e.host, e.path);
  if (!provider) return [];
  let parsed: Partial<AnalyticsEvent>[] = [];
  try {
    parsed = PARSERS[provider](e);
  } catch {
    parsed = [];
  }
  if (parsed.length === 0) {
    if (e.status === undefined && !e.reqBody && !e.reqBodyB64) return []; // still in flight
    const raw: Partial<AnalyticsEvent> = { kind: 'raw', name: `${e.method} ${e.path.split('?')[0]}`, props: e.reqBodyBinary ? { note: 'Binary body that could not be decoded' } : {} };
    return [finish(e, provider, raw, 0)];
  }
  return parsed.map((p, i) => finish(e, provider, p, i));
};

const finish = (e: TrafficEntry, provider: ProviderId, p: Partial<AnalyticsEvent>, i: number): AnalyticsEvent => ({
  id: `${e.id}:${i}`,
  entryId: e.id,
  time: e.startedAt,
  provider,
  kind: p.kind ?? 'event',
  name: p.name ?? '(event)',
  props: p.props ?? {},
  host: e.host,
  status: e.status,
});
