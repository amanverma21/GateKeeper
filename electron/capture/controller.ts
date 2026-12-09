import { app } from 'electron';
import path from 'node:path';
import { Adb, findAdb } from '../platform/android/adb';
import { installCAOnDevice, isCAInstalledOnDevice } from '../platform/android/ca-install';
import { Simctl } from '../platform/ios/simctl';
import { MacProxy } from '../platform/ios/mac-proxy';
import { caCertPath, loadOrCreateCA } from '../security/ca';
import { ProxyService } from '../proxy/proxy-service';
import { getMocks, getSettings, removeMock, setMocks, updateSettings, upsertMock } from '../storage/store';
import { PROXY_PORT_BASE, PROXY_PORT_SPAN } from '../../shared/constants';
import { send } from '../window';
import { queueTraffic } from './traffic';
import type { DeviceInfo, MockRule, NetworkConditions, ProxyStatus, Snapshot, StepProgress } from '../../shared/types';

// This module owns the capture session: which device is connected, the proxy, and how to put everything back.

let adb = new Adb('');
let proxy: ProxyService | null = null;
export const simctl = new Simctl();
const macProxy = new MacProxy();

let connectedSerial: string | undefined;
let connectedPlatform: 'android' | 'ios' = 'android';
let proxyAddress: string | undefined;
let httpsTrusted: boolean | null = null;
const otherHosts = new Set<string>();
let otherTimer: NodeJS.Timeout | null = null;
let tlsErrors = 0;
let conditions: NetworkConditions = { preset: 'online', latencyMs: 0, failRate: 0 };

// What this session changed, so a failure can undo exactly that and nothing else.
let deviceProxyOn: string | undefined;
let reverseRule: { serial: string; port: number } | undefined;
let macProxyApplied = false;

export const getAdb = (): Adb => adb;
export const isConnected = (): boolean => !!connectedSerial;
export const toolsDir = (): string => path.join(app.getPath('userData'), 'android-tools');
export const initAdb = (): void => {
  adb = new Adb(findAdb(getSettings().adbPath, toolsDir()));
};

export const status = (): ProxyStatus => ({
  running: !!proxy?.running,
  port: proxy?.port ?? getSettings().port,
  connectedSerial,
  proxyAddress,
  httpsTrusted,
  trustedSerials: getSettings().caInstalledOn,
  scopeMode: getSettings().scopeMode,
  scopeHosts: getSettings().scopeHosts,
  otherHosts: [...otherHosts].sort(),
  tlsErrors,
  conditions,
});
export const pushStatus = (): void => send('status', status());
export const progress = (p: StepProgress): void => send('progress', p);

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ---------- devices ----------

const isStaleProxy = (value: string): boolean => {
  const m = /^(?:10\.0\.2\.2|127\.0\.0\.1):(\d+)$/.exec(value);
  return !!m && Number(m[1]) >= PROXY_PORT_BASE && Number(m[1]) < PROXY_PORT_BASE + PROXY_PORT_SPAN;
};
const checkedForStale = new Set<string>();

// A crash or force-quit can leave a device pointing at a proxy that no longer exists (no internet).
const cleanStaleProxies = async (devices: DeviceInfo[]) => {
  for (const d of devices) {
    if (d.state !== 'device' || checkedForStale.has(d.serial) || d.serial === connectedSerial) continue;
    checkedForStale.add(d.serial);
    try {
      if (isStaleProxy(await adb.getProxy(d.serial))) {
        await adb.clearProxy(d.serial);
        progress({ step: `Cleaned up a leftover proxy on ${d.model}`, detail: 'It was left behind by an earlier session.', state: 'info' });
      }
    } catch {
      checkedForStale.delete(d.serial); // device busy or gone: look again when it reappears
    }
  }
};

export const listDevices = async (): Promise<DeviceInfo[]> => {
  let android: DeviceInfo[] = [];
  if (adb.bin) {
    try {
      android = (await adb.devices()).map((d) => ({ ...d, platform: 'android' as const }));
      void cleanStaleProxies(android);
    } catch {
      android = [];
    }
  }
  return [...android, ...(await simctl.devices())];
};

// A crash can leave the Mac pointing at a proxy that is gone, which breaks its internet. Put the old values back.
export const restoreMacProxy = async (): Promise<void> => {
  const backup = getSettings().iosProxyBackup;
  if (!backup) return;
  const errors = await macProxy.restore(backup);
  if (errors.length) {
    // Keep the backup so the next launch can try again.
    throw new Error(`Could not restore the Mac proxy (${errors.join('; ')}). Check System Settings → Network → Proxies.`);
  }
  updateSettings({ iosProxyBackup: undefined });
};

export const snapshot = async (mcpInfo: Snapshot['mcp']): Promise<Snapshot> => ({
  mcp: mcpInfo,
  iosIssue: simctl.issue || undefined,
  adbFound: !!adb.bin,
  adbPath: adb.bin,
  devices: await listDevices(),
  status: status(),
  settings: { ...getSettings(), mcpToken: '' },
  mocks: getMocks(),
});

// ---------- mocks and conditions ----------

export const saveMockRule = (rule: MockRule): MockRule[] => {
  const mocks = upsertMock(rule);
  proxy?.setMocks(mocks);
  send('mocks', [...mocks]);
  return mocks;
};
export const deleteMockRule = (id: string): MockRule[] => {
  const mocks = removeMock(id);
  proxy?.setMocks(mocks);
  send('mocks', [...mocks]);
  return mocks;
};
export const replaceMocks = (mocks: MockRule[]): MockRule[] => {
  setMocks(mocks);
  proxy?.setMocks(mocks);
  return mocks;
};
export const setConditions = (c: NetworkConditions): void => {
  conditions = c;
  proxy?.setConditions(c);
  pushStatus();
};

// ---------- certificate ----------

/** Make a device trust the GateKeeper certificate. Android is driven through Settings, the iOS Simulator through simctl. */
export const installCert = async (serial: string, device?: DeviceInfo): Promise<{ ok: boolean; error?: string }> => {
  await loadOrCreateCA();
  const dev = device ?? (await listDevices()).find((d) => d.serial === serial);
  if (!dev) return { ok: false, error: 'That device is not available. Refresh and try again.' };
  let r: { ok: boolean; error?: string };
  if (dev.platform === 'ios') {
    try {
      progress({ step: 'Trusting the certificate in the simulator', state: 'running' });
      await simctl.trustCA(serial, caCertPath());
      progress({ step: 'Trusting the certificate in the simulator', state: 'done' });
      r = { ok: true };
    } catch (e) {
      r = { ok: false, error: msg(e) };
    }
  } else {
    // Only emulators may get a screen-lock PIN set for them. A real phone is never touched that way.
    r = await installCAOnDevice(adb, serial, progress, dev.isEmulator === true);
  }
  if (r.ok) {
    updateSettings({ caInstalledOn: [...new Set([...getSettings().caInstalledOn, serial])] });
    pushStatus();
  }
  return r;
};

/** Which HTTPS hosts GateKeeper decrypts. Takes effect the next time capturing starts (the proxy is created then). */
export const setScope = (mode: 'all' | 'selected', hosts: string[]): void => {
  const clean = [...new Set(hosts.map((h) => String(h).trim().toLowerCase()).filter((h) => /^[a-z0-9.*-]+(:\d+)?$/.test(h)))].slice(0, 200);
  updateSettings({ scopeMode: mode === 'selected' ? 'selected' : 'all', scopeHosts: clean });
  pushStatus();
};

/** Asks an Android device whether it already trusts the certificate, and remembers the answer. iOS is tracked from installs only. */
export const checkCert = async (serial: string): Promise<boolean | null> => {
  const dev = (await listDevices()).find((d) => d.serial === serial);
  if (!dev || dev.platform === 'ios') return getSettings().caInstalledOn.includes(serial);
  const found = await isCAInstalledOnDevice(adb, serial);
  if (found === null) return null;
  const list = getSettings().caInstalledOn.filter((s) => s !== serial);
  updateSettings({ caInstalledOn: found ? [...list, serial] : list });
  pushStatus();
  return found;
};

// ---------- connect / disconnect ----------

const startProxy = async (): Promise<void> => {
  if (proxy?.running) return;
  const ca = await loadOrCreateCA();
  proxy = new ProxyService(ca, {
    onTraffic: queueTraffic,
    onHttpsDecrypted: () => {
      if (httpsTrusted === true) return;
      httpsTrusted = true;
      if (connectedSerial) {
        const s = getSettings();
        if (!s.caInstalledOn.includes(connectedSerial)) updateSettings({ caInstalledOn: [...s.caInstalledOn, connectedSerial] });
      }
      pushStatus();
    },
    onPassthroughHost: (host) => {
      if (otherHosts.has(host)) return;
      otherHosts.add(host);
      if (otherTimer) return;
      otherTimer = setTimeout(() => {
        otherTimer = null;
        pushStatus();
      }, 400);
    },
    onTlsError: () => {
      tlsErrors += 1;
      if (httpsTrusted === null) httpsTrusted = false;
      pushStatus();
    },
  });
  proxy.setMocks(getMocks());
  proxy.setConditions(conditions);
  const base = getSettings().port;
  for (let i = 0; i < PROXY_PORT_SPAN; i++) {
    try {
      await proxy.start(base + i, getSettings().scopeMode === 'selected' ? getSettings().scopeHosts : []);
      return;
    } catch (e) {
      if (!/EADDRINUSE/.test(String(e)) || i === PROXY_PORT_SPAN - 1) throw e;
    }
  }
};

/** Undo everything this session changed. Returns an error message if something could not be put back. */
const cleanup = async (): Promise<string | undefined> => {
  let error: string | undefined;
  if (macProxyApplied) {
    try {
      await restoreMacProxy();
      macProxyApplied = false;
    } catch (e) {
      error = msg(e);
    }
  }
  if (deviceProxyOn) {
    const serial = deviceProxyOn;
    try {
      await adb.clearProxy(serial);
      deviceProxyOn = undefined;
    } catch (e) {
      error = msg(e);
      checkedForStale.delete(serial); // check it again as soon as it is back
    }
  }
  if (reverseRule) {
    await adb.removeReverse(reverseRule.serial, reverseRule.port).catch(() => undefined);
    reverseRule = undefined;
  }
  await proxy?.stop().catch(() => undefined);
  proxy = null;
  connectedSerial = undefined;
  proxyAddress = undefined;
  httpsTrusted = null;
  tlsErrors = 0;
  return error;
};

// connect and disconnect can be triggered from the window, a keyboard shortcut and MCP at the same time. Run them one by one.
let chain: Promise<unknown> = Promise.resolve();
const serialize = <T>(fn: () => Promise<T>): Promise<T> => {
  const next = chain.then(fn, fn);
  chain = next.catch(() => undefined);
  return next;
};

const connectInner = async (serial: string): Promise<{ ok: boolean; error?: string }> => {
  try {
    if (connectedSerial === serial) return { ok: true };
    if (connectedSerial) await disconnectInner();
    const device = (await listDevices()).find((d) => d.serial === serial);
    if (!device) throw new Error('That device is not available any more. Refresh and try again.');
    const ios = device.platform === 'ios';
    if (!ios && !adb.bin) throw new Error('adb not found. Set its path in Settings.');
    httpsTrusted = null;
    tlsErrors = 0;

    progress({ step: 'Starting the capture proxy', state: 'running' });
    await startProxy();
    progress({ step: 'Starting the capture proxy', state: 'done' });
    const port = proxy!.port;

    if (ios) {
      if (!getSettings().caInstalledOn.includes(serial)) {
        const r = await installCert(serial, device);
        if (!r.ok) throw new Error(r.error ?? 'Could not trust the certificate in the simulator');
      }
      progress({ step: 'Pointing this Mac at GateKeeper', detail: 'The iOS Simulator follows the Mac network proxy. It is restored when you stop.', state: 'running' });
      // Save the old values to disk before changing anything, so a crash can still be undone.
      if (!getSettings().iosProxyBackup) updateSettings({ iosProxyBackup: await macProxy.snapshot() });
      macProxyApplied = true;
      await macProxy.point(getSettings().iosProxyBackup!, port);
      proxyAddress = `127.0.0.1:${port}`;
      connectedPlatform = 'ios';
      connectedSerial = serial;
      progress({ step: 'Connected. Use the app in the simulator and watch the traffic.', state: 'done' });
      pushStatus();
      return { ok: true };
    }

    if (device.isEmulator) {
      proxyAddress = `10.0.2.2:${port}`;
    } else {
      // Real phones reach this computer through the USB/Wi-Fi debug link, no LAN setup or firewall prompt needed.
      await adb.reverse(serial, port);
      reverseRule = { serial, port };
      proxyAddress = `127.0.0.1:${port}`;
    }
    if (!getSettings().caInstalledOn.includes(serial) && (await checkCert(serial)) !== true) await installCert(serial, device);

    progress({ step: 'Pointing the device at GateKeeper', state: 'running' });
    await adb.setProxy(serial, proxyAddress);
    deviceProxyOn = serial;
    connectedPlatform = 'android';
    connectedSerial = serial;
    progress({ step: 'Connected. Use the app and watch the traffic.', state: 'done' });
    pushStatus();
    return { ok: true };
  } catch (e) {
    const error = msg(e);
    const leftover = await cleanup();
    progress({ step: 'Could not connect', detail: leftover ? `${error} (also: ${leftover})` : error, state: 'error' });
    pushStatus();
    return { ok: false, error };
  }
};

const disconnectInner = async (): Promise<{ ok: boolean; error?: string }> => {
  const error = await cleanup();
  progress({ step: error ? 'Disconnected, but restoring the proxy failed' : 'Disconnected. Device is back to normal.', detail: error, state: error ? 'error' : 'done' });
  pushStatus();
  return { ok: !error, error };
};

export const connect = (serial: string) => serialize(() => connectInner(serial));
export const disconnect = () => serialize(disconnectInner);
