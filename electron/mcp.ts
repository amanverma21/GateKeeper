import http from 'node:http';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import type { Adb } from './adb';
import type { Simctl } from './ios';
import type { CreateEmulatorRequest, CreateEmulatorResult, DeviceInfo, EmulatorList, MockRule, NetworkConditions, ProxyStatus, ReplayRequest, TrafficEntry } from '../shared/types';

// A small Model Context Protocol server (Streamable HTTP, JSON responses) so an AI assistant can drive GateKeeper.
// It listens on 127.0.0.1 only and refuses browser origins, so web pages cannot reach it.

export interface McpHost {
  version: string;
  status(): ProxyStatus;
  listDevices(): Promise<DeviceInfo[]>;
  adb(): Adb;
  ios(): Simctl;
  listEmulators(): Promise<EmulatorList>;
  bootEmulator(platform: 'android' | 'ios', id: string): Promise<{ ok: boolean; error?: string }>;
  createEmulator(req: CreateEmulatorRequest): Promise<CreateEmulatorResult>;
  platformOf(serial: string): Promise<'android' | 'ios'>;
  connect(serial: string): Promise<{ ok: boolean; error?: string }>;
  disconnect(): Promise<{ ok: boolean; error?: string }>;
  installCA(serial: string): Promise<{ ok: boolean; error?: string }>;
  traffic(): TrafficEntry[];
  clearTraffic(): void;
  subscribe(cb: (e: TrafficEntry) => void): () => void;
  mocks(): MockRule[];
  saveMock(rule: MockRule): MockRule[];
  deleteMock(id: string): MockRule[];
  setConditions(c: NetworkConditions): void;
  replay(r: ReplayRequest): Promise<{ ok: boolean; error?: string; id?: string }>;
  caPath(): Promise<string>;
}

type Json = Record<string, unknown>;
type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };
interface ToolResult {
  content: Content[];
  isError?: boolean;
}
interface Tool {
  name: string;
  description: string;
  inputSchema: Json;
  run(args: Json): Promise<ToolResult | unknown>;
}

const obj = (properties: Json, required: string[] = []): Json => ({ type: 'object', properties, required, additionalProperties: false });
const str = (description: string): Json => ({ type: 'string', description });
const num = (description: string): Json => ({ type: 'number', description });
const bool = (description: string): Json => ({ type: 'boolean', description });
const dict = (description: string): Json => ({ type: 'object', description, additionalProperties: { type: 'string' } });

const text = (v: unknown): ToolResult => ({ content: [{ type: 'text', text: typeof v === 'string' ? v : JSON.stringify(v, null, 2) }] });
const fail = (message: string): ToolResult => ({ content: [{ type: 'text', text: message }], isError: true });

const NETWORK_PRESETS: Record<string, NetworkConditions> = {
  online: { preset: 'online', latencyMs: 0, failRate: 0 },
  fast3g: { preset: 'fast3g', latencyMs: 150, failRate: 0 },
  slow3g: { preset: 'slow3g', latencyMs: 800, failRate: 0 },
  flaky: { preset: 'flaky', latencyMs: 200, failRate: 20 },
  offline: { preset: 'offline', latencyMs: 0, failRate: 0 },
};

const HOP = /^(connection|keep-alive|transfer-encoding|content-length|content-encoding|date|server|via)$/i;
const PKG = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/;
const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
const KEYS: Record<string, number> = { back: 4, home: 3, enter: 66, recents: 187, menu: 82, delete: 67, tab: 61, up: 19, down: 20, left: 21, right: 22, volume_up: 24, volume_down: 25, power: 26 };

const row = (e: TrafficEntry) => ({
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

const clip = (s: string | undefined, max: number) => (s && s.length > max ? `${s.slice(0, max)}\n… (${s.length - max} more characters)` : s);

const matchStatus = (e: TrafficEntry, f: string): boolean => {
  if (f === 'error') return !!e.error || (e.status ?? 0) >= 400;
  if (f === 'pending') return e.status === undefined && !e.error;
  const m = /^([1-5])xx$/i.exec(f);
  if (m) return Math.floor((e.status ?? 0) / 100) === Number(m[1]);
  return String(e.status) === f;
};

const toHarEntries = (entries: TrafficEntry[]) => {
  const pairs = (h?: Record<string, string>) => Object.entries(h ?? {}).map(([name, value]) => ({ name, value }));
  return {
    log: {
      version: '1.2',
      creator: { name: 'GateKeeper', version: '0.1.0' },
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

const toCurl = (e: TrafficEntry): string => {
  const parts = [`curl -X ${e.method} ${shq(e.url)}`];
  for (const [k, v] of Object.entries(e.reqHeaders)) if (!/^(host|content-length|accept-encoding|connection)$/i.test(k)) parts.push(`-H ${shq(`${k}: ${v}`)}`);
  if (e.reqBody) parts.push(`--data-raw ${shq(e.reqBody)}`);
  return parts.join(' \\\n  ');
};

export const createTools = (h: McpHost): Tool[] => {
  const pickSerial = async (given?: unknown): Promise<string> => {
    if (typeof given === 'string' && given) return given;
    const connected = h.status().connectedSerial;
    if (connected) return connected;
    const ready = (await h.listDevices()).filter((d) => d.state === 'device');
    if (ready.length === 1) return ready[0].serial;
    throw new Error(ready.length ? 'More than one device is attached. Pass "serial" (see list_devices).' : 'No Android device is attached. Start an emulator or plug in a phone.');
  };
  const NO_IOS = 'GateKeeper cannot tap, type or press keys in the iOS Simulator. Use an iOS UI automation tool for that (it can still capture traffic, launch apps, open links and take screenshots).';
  const isIos = async (serial: string) => (await h.platformOf(serial)) === 'ios';
  const adb = () => {
    const a = h.adb();
    if (!a.bin) throw new Error('adb was not found. Open GateKeeper and use "Download Android tools", or set the adb path in Settings.');
    return a;
  };
  const findEntry = (id: unknown): TrafficEntry => {
    const e = h.traffic().find((t) => t.id === id);
    if (!e) throw new Error(`No captured request with id ${String(id)}. Use list_traffic to see ids.`);
    return e;
  };
  const body = (v: unknown): string => (typeof v === 'string' ? v : v === undefined ? '' : JSON.stringify(v, null, 2));

  const mockFrom = (a: Json, base?: MockRule): MockRule => {
    const action = (a.action as MockRule['action']) ?? base?.action ?? 'reply';
    const m: MockRule = {
      id: base?.id ?? randomUUID(),
      name: (a.name as string) ?? base?.name ?? `${(a.method as string) ?? 'ANY'} ${(a.pattern as string) ?? ''}`.trim(),
      enabled: (a.enabled as boolean) ?? base?.enabled ?? true,
      method: ((a.method as string) ?? base?.method ?? 'ANY').toUpperCase(),
      matchType: (a.matchType as MockRule['matchType']) ?? base?.matchType ?? 'contains',
      pattern: (a.pattern as string) ?? base?.pattern ?? '',
      action,
      status: (a.status as number) ?? base?.status ?? 200,
      headers: (a.headers as Record<string, string>) ?? base?.headers ?? { 'content-type': 'application/json' },
      body: a.body !== undefined ? body(a.body) : base?.body ?? '',
      delayMs: (a.delayMs as number) ?? base?.delayMs ?? 0,
      redirectTo: (a.redirectTo as string) ?? base?.redirectTo ?? '',
      reqHeaders: (a.requestHeaders as Record<string, string>) ?? base?.reqHeaders ?? {},
    };
    if (!m.pattern) throw new Error('"pattern" is required (part of the URL to match).');
    if (m.matchType === 'regex') new RegExp(m.pattern);
    if (action === 'redirect' && !m.redirectTo) throw new Error('action "redirect" needs "redirectTo", for example http://localhost:3000');
    return m;
  };

  const mockProps: Json = {
    name: str('Label shown in the Mocks page.'),
    method: str('HTTP method to match, or ANY (default).'),
    matchType: { type: 'string', enum: ['contains', 'exact', 'regex'], description: 'How "pattern" is compared with the full URL. Default contains.' },
    pattern: str('Text or regex to look for in the URL, for example /v1/orders.'),
    action: { type: 'string', enum: ['reply', 'close', 'redirect', 'headers'], description: 'reply = return a fake response (default), close = drop the connection, redirect = send the call to redirectTo, headers = set or remove request headers and pass through.' },
    status: num('Response status for action reply. Default 200.'),
    headers: dict('Response headers for action reply. Default content-type: application/json.'),
    body: { description: 'Response body. A string, or any JSON value which is stringified.' },
    delayMs: num('Wait this long before replying.'),
    redirectTo: str('Server to send the call to, for action redirect.'),
    requestHeaders: dict('Request headers to set for action headers. An empty value removes the header.'),
    enabled: bool('Turn the mock on or off.'),
  };

  const tools: Tool[] = [
    {
      name: 'get_status',
      description: 'Overview of GateKeeper: proxy state, connected device, HTTPS trust, network conditions, attached devices, mock count and captured request count. Call this first.',
      inputSchema: obj({}),
      run: async () => ({
        app: `GateKeeper ${h.version}`,
        proxy: h.status(),
        adbFound: !!h.adb().bin,
        devices: await h.listDevices(),
        mocks: h.mocks().length,
        capturedRequests: h.traffic().length,
      }),
    },
    {
      name: 'list_devices',
      description: 'List Android emulators and phones (via adb) and booted iOS simulators (macOS only). Each has a platform field.',
      inputSchema: obj({}),
      run: async () => h.listDevices(),
    },
    {
      name: 'list_emulators',
      description: 'List Android virtual devices and iOS simulators that can be started (running ones are marked), and which device models can be used to create a new one.',
      inputSchema: obj({}),
      run: async () => h.listEmulators(),
    },
    {
      name: 'boot_emulator',
      description: 'Start an Android virtual device (id = its name) or an iOS simulator (id = its UDID) from list_emulators. It appears in list_devices after a short boot.',
      inputSchema: obj({ platform: { type: 'string', enum: ['android', 'ios'] }, id: str('Emulator name or simulator UDID.') }, ['platform', 'id']),
      run: async (a) => {
        const r = await h.bootEmulator(a.platform as 'android' | 'ios', String(a.id));
        return r.ok ? { ok: true, note: 'Booting. Call list_devices in about 30 seconds.' } : fail(r.error ?? 'Could not start it');
      },
    },
    {
      name: 'create_emulator',
      description: 'Create a new emulator when none exists. Android may need to download a system image (about 1.5 GB); that only happens with allowDownload true, so ask the user first.',
      inputSchema: obj({ platform: { type: 'string', enum: ['android', 'ios'] }, deviceId: str('Device model from list_emulators create.*.devices. Optional.'), name: str('Optional name.'), allowDownload: bool('Allow the 1.5 GB Android image download.') }, ['platform']),
      run: async (a) => {
        const r = await h.createEmulator({ platform: a.platform as 'android' | 'ios', deviceId: a.deviceId as string | undefined, name: a.name as string | undefined, allowDownload: !!a.allowDownload });
        if (r.needsDownload) return fail(`A system image is needed first: ${r.needsDownload.label}, about ${r.needsDownload.size}. Ask the user, then call again with allowDownload true.`);
        return r.ok ? r : fail(r.error ?? 'Could not create it');
      },
    },
    {
      name: 'start_capture',
      description: 'One-click start: start the proxy, install the HTTPS certificate if needed, and point the device at GateKeeper. Uses the only attached device when serial is omitted.',
      inputSchema: obj({ serial: str('Device serial from list_devices.') }),
      run: async (a) => {
        const r = await h.connect(await pickSerial(a.serial));
        return r.ok ? { ok: true, status: h.status() } : fail(r.error ?? 'Could not connect');
      },
    },
    {
      name: 'stop_capture',
      description: 'One-click restore: remove the proxy from the device and stop capturing. The device goes back to normal.',
      inputSchema: obj({}),
      run: async () => {
        const r = await h.disconnect();
        return r.ok ? { ok: true } : fail(r.error ?? 'Could not restore the device');
      },
    },
    {
      name: 'install_certificate',
      description: 'Install the GateKeeper HTTPS certificate on a device by driving its Settings app. Needed once per device before HTTPS can be read.',
      inputSchema: obj({ serial: str('Device serial.') }),
      run: async (a) => {
        const r = await h.installCA(await pickSerial(a.serial));
        return r.ok ? { ok: true } : fail(r.error ?? 'Certificate install failed');
      },
    },
    {
      name: 'list_traffic',
      description: 'List captured requests, newest first. Returns compact rows; use get_request for headers and bodies. All filters are optional and combine with AND.',
      inputSchema: obj({
        host: str('Only hosts containing this text.'),
        urlContains: str('Only URLs containing this text.'),
        method: str('GET, POST, ...'),
        status: str('200, 404, 2xx, 4xx, 5xx, error (failed or >= 400) or pending.'),
        search: str('Text to find in the URL, request body or response body.'),
        mockedOnly: bool('Only requests answered by a mock.'),
        sinceMinutes: num('Only requests from the last N minutes.'),
        limit: num('Rows to return. Default 50, max 500.'),
      }),
      run: async (a) => {
        const limit = Math.min(500, Math.max(1, Number(a.limit ?? 50)));
        const since = a.sinceMinutes ? Date.now() - Number(a.sinceMinutes) * 60000 : 0;
        const needle = typeof a.search === 'string' ? a.search.toLowerCase() : '';
        const all = h.traffic().filter((e) => {
          if (a.host && !e.host.toLowerCase().includes(String(a.host).toLowerCase())) return false;
          if (a.urlContains && !e.url.includes(String(a.urlContains))) return false;
          if (a.method && e.method.toUpperCase() !== String(a.method).toUpperCase()) return false;
          if (a.status && !matchStatus(e, String(a.status))) return false;
          if (a.mockedOnly && !e.mockId) return false;
          if (since && e.startedAt < since) return false;
          if (needle && !`${e.url}\n${e.reqBody ?? ''}\n${e.resBody ?? ''}`.toLowerCase().includes(needle)) return false;
          return true;
        });
        const rows = all.slice(-limit).reverse().map(row);
        return { total: all.length, returned: rows.length, requests: rows };
      },
    },
    {
      name: 'get_request',
      description: 'Full detail of one captured request: headers, query, request and response bodies, timing, mock and error info.',
      inputSchema: obj({ id: str('Request id from list_traffic.'), maxBodyChars: num('Cut each body at this length. Default 20000.') }, ['id']),
      run: async (a) => {
        const e = findEntry(a.id);
        const max = Number(a.maxBodyChars ?? 20000);
        let query: Record<string, string> = {};
        try {
          query = Object.fromEntries(new URL(e.url).searchParams.entries());
        } catch {
          // not parseable
        }
        const { resImage: _img, ...rest } = e;
        return { ...rest, query, reqBody: clip(e.reqBody, max), resBody: e.resBodyBinary ? `(binary, ${e.resSize ?? '?'} bytes)` : clip(e.resBody, max), resImage: e.resImage ? '(image, not included)' : undefined };
      },
    },
    {
      name: 'wait_for_request',
      description: 'Wait until a request matching the filter finishes, then return it. Start waiting, then trigger the action in the app. Times out after timeoutSeconds.',
      inputSchema: obj({ urlContains: str('Text the URL must contain.'), method: str('Optional method.'), timeoutSeconds: num('Default 20, max 120.') }, ['urlContains']),
      run: async (a) => {
        const limit = Math.min(120, Number(a.timeoutSeconds ?? 20)) * 1000;
        const ok = (e: TrafficEntry) =>
          e.url.includes(String(a.urlContains)) && (!a.method || e.method.toUpperCase() === String(a.method).toUpperCase()) && (e.status !== undefined || !!e.error);
        return new Promise<ToolResult>((resolve) => {
          const done = (v: ToolResult) => {
            clearTimeout(timer);
            off();
            resolve(v);
          };
          const off = h.subscribe((e) => {
            if (ok(e)) done(text(row(e)));
          });
          const timer = setTimeout(() => done(fail(`No matching request within ${limit / 1000}s.`)), limit);
        });
      },
    },
    {
      name: 'clear_traffic',
      description: 'Forget all captured requests (the list in the app is cleared too).',
      inputSchema: obj({}),
      run: async () => {
        h.clearTraffic();
        return { ok: true };
      },
    },
    {
      name: 'get_curl',
      description: 'A curl command that repeats a captured request.',
      inputSchema: obj({ id: str('Request id.') }, ['id']),
      run: async (a) => toCurl(findEntry(a.id)),
    },
    {
      name: 'export_har',
      description: 'Export captured requests as HAR. Pass "path" to save to a file, otherwise the HAR is returned inline (can be large).',
      inputSchema: obj({ path: str('Absolute file path to write, for example /Users/me/Downloads/session.har.'), urlContains: str('Only include matching URLs.') }),
      run: async (a) => {
        const entries = h.traffic().filter((e) => !a.urlContains || e.url.includes(String(a.urlContains)));
        const har = JSON.stringify(toHarEntries(entries), null, 2);
        if (typeof a.path === 'string' && a.path) {
          fs.writeFileSync(a.path, har);
          return { ok: true, path: a.path, entries: entries.length };
        }
        return har;
      },
    },
    {
      name: 'replay_request',
      description: 'Send a captured request again, optionally changing parts of it. The new call shows up in Traffic as a replay. Returns its result.',
      inputSchema: obj({ id: str('Request id to replay.'), url: str('Replace the URL.'), method: str('Replace the method.'), headers: dict('Headers to add or override.'), body: { description: 'Replace the request body (string or JSON).' } }, ['id']),
      run: async (a) => {
        const e = findEntry(a.id);
        const r = await h.replay({
          method: (a.method as string) ?? e.method,
          url: (a.url as string) ?? e.url,
          headers: { ...e.reqHeaders, ...((a.headers as Record<string, string>) ?? {}) },
          body: a.body !== undefined ? body(a.body) : e.reqBody,
          replayOf: e.id,
        });
        if (!r.ok) return fail(r.error ?? 'Request failed');
        const res = h.traffic().find((t) => t.id === r.id);
        return res ? { ...row(res), resBody: clip(res.resBody, 8000) } : { ok: true };
      },
    },
    {
      name: 'send_request',
      description: 'Send a brand new HTTP request from the computer (not through the device) and record it in Traffic.',
      inputSchema: obj({ url: str('Full URL.'), method: str('Default GET.'), headers: dict('Request headers.'), body: { description: 'Request body (string or JSON).' } }, ['url']),
      run: async (a) => {
        const r = await h.replay({ method: String(a.method ?? 'GET').toUpperCase(), url: String(a.url), headers: (a.headers as Record<string, string>) ?? {}, body: a.body !== undefined ? body(a.body) : undefined });
        if (!r.ok) return fail(r.error ?? 'Request failed');
        const res = h.traffic().find((t) => t.id === r.id);
        return res ? { ...row(res), resBody: clip(res.resBody, 8000) } : { ok: true };
      },
    },
    {
      name: 'list_mocks',
      description: 'List all mocks with their match rules and replies.',
      inputSchema: obj({}),
      run: async () => h.mocks(),
    },
    {
      name: 'create_mock',
      description: 'Create a mock. Takes effect immediately for new requests and appears in the Mocks page. Example: pattern "/v1/orders", status 500, body {"error":"boom"} to test an error screen.',
      inputSchema: obj(mockProps, ['pattern']),
      run: async (a) => {
        const m = mockFrom(a);
        h.saveMock(m);
        return m;
      },
    },
    {
      name: 'create_mock_from_traffic',
      description: 'Turn a captured response into a mock that replays it, optionally overriding the status or body. The quickest way to freeze or tweak a real response.',
      inputSchema: obj({ id: str('Request id.'), status: num('Override the status.'), body: { description: 'Override the body (string or JSON).' }, matchType: { type: 'string', enum: ['contains', 'exact', 'regex'] }, name: str('Mock name.') }, ['id']),
      run: async (a) => {
        const e = findEntry(a.id);
        const headers: Record<string, string> = {};
        for (const [k, v] of Object.entries(e.resHeaders ?? {})) if (!HOP.test(k)) headers[k] = v;
        const m = mockFrom({
          name: a.name ?? `${e.method} ${e.path.split('?')[0]}`,
          method: e.method,
          matchType: a.matchType ?? 'exact',
          pattern: e.url.split('?')[0],
          status: a.status ?? e.status ?? 200,
          headers,
          body: a.body !== undefined ? a.body : e.resBody ?? '',
        });
        h.saveMock(m);
        return m;
      },
    },
    {
      name: 'update_mock',
      description: 'Change fields of an existing mock. Only the fields you pass are changed.',
      inputSchema: obj({ id: str('Mock id from list_mocks.'), ...mockProps }, ['id']),
      run: async (a) => {
        const base = h.mocks().find((m) => m.id === a.id);
        if (!base) throw new Error(`No mock with id ${String(a.id)}.`);
        const m = mockFrom(a, base);
        h.saveMock(m);
        return m;
      },
    },
    {
      name: 'toggle_mock',
      description: 'Turn a mock on or off without deleting it.',
      inputSchema: obj({ id: str('Mock id.'), enabled: bool('true to enable, false to disable.') }, ['id', 'enabled']),
      run: async (a) => {
        const base = h.mocks().find((m) => m.id === a.id);
        if (!base) throw new Error(`No mock with id ${String(a.id)}.`);
        h.saveMock({ ...base, enabled: !!a.enabled });
        return { ok: true, id: base.id, enabled: !!a.enabled };
      },
    },
    {
      name: 'delete_mock',
      description: 'Delete a mock.',
      inputSchema: obj({ id: str('Mock id.') }, ['id']),
      run: async (a) => {
        h.deleteMock(String(a.id));
        return { ok: true, remaining: h.mocks().length };
      },
    },
    {
      name: 'set_network_conditions',
      description: 'Simulate a bad network for everything going through GateKeeper. Use a preset, or custom latency and failure rate.',
      inputSchema: obj({ preset: { type: 'string', enum: ['online', 'fast3g', 'slow3g', 'flaky', 'offline', 'custom'] }, latencyMs: num('For custom: added delay per call.'), failRate: num('For custom: percent of calls dropped, 0 to 100.') }, ['preset']),
      run: async (a) => {
        const p = String(a.preset);
        const c = p === 'custom' ? ({ preset: 'custom', latencyMs: Math.max(0, Number(a.latencyMs ?? 0)), failRate: Math.min(100, Math.max(0, Number(a.failRate ?? 0))) } as NetworkConditions) : NETWORK_PRESETS[p];
        if (!c) throw new Error('Unknown preset.');
        h.setConditions(c);
        return c;
      },
    },
    {
      name: 'get_certificate',
      description: 'Path of the GateKeeper CA certificate file, for installing on other devices by hand.',
      inputSchema: obj({}),
      run: async () => ({ path: await h.caPath() }),
    },
    {
      name: 'launch_app',
      description: 'Open an app by Android package name or iOS bundle id, for example com.pronto.partners.',
      inputSchema: obj({ package: str('Android package name.'), serial: str('Device serial.') }, ['package']),
      run: async (a) => {
        if (!PKG.test(String(a.package))) throw new Error('Invalid package name.');
        const sid = await pickSerial(a.serial);
        if (await isIos(sid)) {
          await h.ios().launch(sid, String(a.package));
          return { ok: true };
        }
        const out = await adb().shell(sid, `monkey -p ${a.package} -c android.intent.category.LAUNCHER 1`);
        return /No activities found/.test(out) ? fail(`${a.package} is not installed or has no launcher activity.`) : { ok: true };
      },
    },
    {
      name: 'stop_app',
      description: 'Force-stop an app.',
      inputSchema: obj({ package: str('Android package name.'), serial: str('Device serial.') }, ['package']),
      run: async (a) => {
        if (!PKG.test(String(a.package))) throw new Error('Invalid package name.');
        const sid = await pickSerial(a.serial);
        if (await isIos(sid)) await h.ios().terminate(sid, String(a.package));
        else await adb().shell(sid, `am force-stop ${a.package}`);
        return { ok: true };
      },
    },
    {
      name: 'clear_app_data',
      description: 'Wipe an app\'s data and cache (like a fresh install, signs the user out). Destructive for that app\'s local data.',
      inputSchema: obj({ package: str('Android package name.'), serial: str('Device serial.') }, ['package']),
      run: async (a) => {
        if (!PKG.test(String(a.package))) throw new Error('Invalid package name.');
        const sid = await pickSerial(a.serial);
        if (await isIos(sid)) throw new Error('Not available on the iOS Simulator. Delete the app and reinstall it instead.');
        return text((await adb().shell(sid, `pm clear ${a.package}`)).trim());
      },
    },
    {
      name: 'list_packages',
      description: 'List installed apps on the device (third-party only by default).',
      inputSchema: obj({ filter: str('Only packages containing this text.'), includeSystem: bool('Include system apps.'), serial: str('Device serial.') }),
      run: async (a) => {
        const sid = await pickSerial(a.serial);
        if (await isIos(sid)) {
          const apps = await h.ios().apps(sid);
          return apps.filter((p) => (a.includeSystem || p.user) && (!a.filter || p.id.includes(String(a.filter)) || p.name.toLowerCase().includes(String(a.filter).toLowerCase()))).map((p) => `${p.id} (${p.name})`).sort();
        }
        const out = await adb().shell(sid, `pm list packages${a.includeSystem ? '' : ' -3'}`);
        return out.split('\n').map((l) => l.replace('package:', '').trim()).filter((p) => p && (!a.filter || p.includes(String(a.filter)))).sort();
      },
    },
    {
      name: 'open_url',
      description: 'Open a URL or deep link on the device, for example myapp://orders/42 or https://example.com.',
      inputSchema: obj({ url: str('URL or deep link.'), serial: str('Device serial.') }, ['url']),
      run: async (a) => {
        const sid = await pickSerial(a.serial);
        if (await isIos(sid)) await h.ios().openUrl(sid, String(a.url));
        else await adb().shell(sid, `am start -a android.intent.action.VIEW -d ${shq(String(a.url))}`);
        return { ok: true };
      },
    },
    {
      name: 'screenshot',
      description: 'Take a screenshot of the device screen and return it as an image.',
      inputSchema: obj({ serial: str('Device serial.') }),
      run: async (a): Promise<ToolResult> => {
        const sid = await pickSerial(a.serial);
        const png = (await isIos(sid)) ? await h.ios().screenshot(sid) : await adb().screenshot(sid);
        return { content: [{ type: 'image', data: png.toString('base64'), mimeType: 'image/png' }] };
      },
    },
    {
      name: 'read_screen',
      description: 'Read the visible text and tappable elements on the device screen, with tap coordinates. Cheaper and more exact than a screenshot for finding buttons.',
      inputSchema: obj({ serial: str('Device serial.') }),
      run: async (a) => {
        if (await isIos(await pickSerial(a.serial))) throw new Error(NO_IOS);
        const nodes = await adb().uiNodes(await pickSerial(a.serial));
        return nodes.filter((n) => n.text || n.desc).map((n) => ({ text: n.text || n.desc, x: n.x, y: n.y, clickable: n.clickable }));
      },
    },
    {
      name: 'tap',
      description: 'Tap the device screen at pixel coordinates (take them from read_screen).',
      inputSchema: obj({ x: num('X in pixels.'), y: num('Y in pixels.'), serial: str('Device serial.') }, ['x', 'y']),
      run: async (a) => {
        if (await isIos(await pickSerial(a.serial))) throw new Error(NO_IOS);
        await adb().tap(await pickSerial(a.serial), Math.round(Number(a.x)), Math.round(Number(a.y)));
        return { ok: true };
      },
    },
    {
      name: 'type_text',
      description: 'Type text into the focused field on the device.',
      inputSchema: obj({ text: str('Text to type.'), serial: str('Device serial.') }, ['text']),
      run: async (a) => {
        if (await isIos(await pickSerial(a.serial))) throw new Error(NO_IOS);
        await adb().shell(await pickSerial(a.serial), `input text ${shq(String(a.text).replace(/ /g, '%s'))}`);
        return { ok: true };
      },
    },
    {
      name: 'press_key',
      description: `Press a hardware key on the device: ${Object.keys(KEYS).join(', ')}.`,
      inputSchema: obj({ key: { type: 'string', enum: Object.keys(KEYS) }, serial: str('Device serial.') }, ['key']),
      run: async (a) => {
        const code = KEYS[String(a.key)];
        if (!code) throw new Error('Unknown key.');
        if (await isIos(await pickSerial(a.serial))) throw new Error(NO_IOS);
        await adb().shell(await pickSerial(a.serial), `input keyevent ${code}`);
        return { ok: true };
      },
    },
  ];
  return tools;
};

export class McpServer {
  private server: http.Server | null = null;
  port = 0;

  constructor(private host: McpHost) {}

  get running(): boolean {
    return this.server !== null;
  }

  async start(port: number): Promise<void> {
    if (this.server) return;
    const tools = createTools(this.host);
    const byName = new Map(tools.map((t) => [t.name, t]));

    const reply = (res: http.ServerResponse, code: number, payload?: unknown) => {
      res.writeHead(code, { 'content-type': 'application/json' });
      res.end(payload === undefined ? '' : JSON.stringify(payload));
    };

    const handle = async (msg: { id?: string | number; method?: string; params?: Json }): Promise<unknown | undefined> => {
      const { id, method, params } = msg;
      if (id === undefined || id === null) return undefined; // notification
      const ok = (result: unknown) => ({ jsonrpc: '2.0', id, result });
      const err = (code: number, message: string) => ({ jsonrpc: '2.0', id, error: { code, message } });
      switch (method) {
        case 'initialize':
          return ok({
            protocolVersion: (params?.protocolVersion as string) ?? '2025-03-26',
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: 'gatekeeper', version: this.host.version },
            instructions:
              'GateKeeper captures and mocks the HTTP(S) traffic of an Android emulator, an Android phone or an iOS Simulator. Start with get_status. Use start_capture to begin, list_traffic / get_request to inspect, create_mock to fake responses, stop_capture to restore the device.',
          });
        case 'ping':
          return ok({});
        case 'tools/list':
          return ok({ tools: tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })) });
        case 'tools/call': {
          const tool = byName.get(String(params?.name));
          if (!tool) return err(-32602, `Unknown tool ${String(params?.name)}`);
          try {
            const out = (await tool.run((params?.arguments as Json) ?? {})) as ToolResult;
            return ok(out && Array.isArray(out.content) ? out : text(out ?? { ok: true }));
          } catch (e) {
            return ok(fail(e instanceof Error ? e.message : String(e)));
          }
        }
        default:
          return err(-32601, `Method not found: ${String(method)}`);
      }
    };

    this.server = http.createServer((req, res) => {
      // Block web pages (DNS rebinding and cross-site requests): browsers always send Origin, MCP clients do not.
      const hostHeader = (req.headers.host ?? '').toLowerCase();
      if (req.headers.origin || !/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(hostHeader)) return reply(res, 403, { error: 'Forbidden' });
      if ((req.url ?? '').split('?')[0] !== '/mcp') return reply(res, 404, { error: 'Use /mcp' });
      if (req.method === 'DELETE') return reply(res, 200, {});
      if (req.method !== 'POST') {
        res.writeHead(405, { allow: 'POST' });
        return res.end();
      }
      const chunks: Buffer[] = [];
      let size = 0;
      req.on('data', (c: Buffer) => {
        size += c.length;
        if (size > 8 * 1024 * 1024) req.destroy();
        else chunks.push(c);
      });
      req.on('end', () => {
        void (async () => {
          let parsed: unknown;
          try {
            parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          } catch {
            return reply(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
          }
          const batch = Array.isArray(parsed);
          const list = (batch ? parsed : [parsed]) as Parameters<typeof handle>[0][];
          const results = (await Promise.all(list.map((m) => handle(m)))).filter((r) => r !== undefined);
          if (results.length === 0) {
            res.writeHead(202);
            return res.end();
          }
          reply(res, 200, batch ? results : results[0]);
        })();
      });
    });

    await new Promise<void>((resolve, reject) => {
      this.server!.once('error', reject);
      this.server!.listen(port, '127.0.0.1', () => {
        this.port = port;
        resolve();
      });
    }).catch((e) => {
      this.server = null;
      throw e;
    });
  }

  async stop(): Promise<void> {
    const s = this.server;
    this.server = null;
    if (s) await new Promise<void>((r) => s.close(() => r()));
  }
}
