import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Adb } from './android/adb';
import { friendlyXcodeError, iosSupported } from './ios/simctl';
import type { CreateEmulatorRequest, CreateEmulatorResult, EmulatorInfo, EmulatorList } from '../../shared/types';

const isWin = process.platform === 'win32';
const exe = (n: string) => (isWin ? `${n}.exe` : n);
const bat = (n: string) => (isWin ? `${n}.bat` : n);

// Windows cannot start .bat files (avdmanager, sdkmanager) directly any more; they have to go through cmd.exe.
const needsShell = (cmd: string) => isWin && /\.(bat|cmd)$/i.test(cmd);

const run = (cmd: string, args: string[], opts: { timeout?: number; env?: NodeJS.ProcessEnv; input?: string } = {}): Promise<string> =>
  new Promise((resolve, reject) => {
    const [file, argv] = needsShell(cmd) ? ['cmd.exe', ['/d', '/s', '/c', `"${[cmd, ...args].map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' ')}"`]] : [cmd, args];
    const p = execFile(file, argv, { timeout: opts.timeout ?? 30000, maxBuffer: 64 * 1024 * 1024, env: opts.env ?? process.env, windowsVerbatimArguments: needsShell(cmd) }, (err, stdout, stderr) => {
      if (err) reject(new Error((stderr || stdout || err.message).toString().trim()));
      else resolve(stdout.toString());
    });
    if (opts.input !== undefined) p.stdin?.end(opts.input);
  });

const exists = (p: string) => {
  try {
    return fs.existsSync(p);
  } catch {
    return false;
  }
};

// ---------- Android ----------

export const sdkRoot = (adbBin: string): string => {
  const roots: string[] = [];
  if (adbBin) roots.push(path.dirname(path.dirname(adbBin)));
  for (const v of [process.env.ANDROID_SDK_ROOT, process.env.ANDROID_HOME]) if (v) roots.push(v);
  if (process.platform === 'darwin') roots.push(path.join(os.homedir(), 'Library/Android/sdk'));
  if (isWin && process.env.LOCALAPPDATA) roots.push(path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk'));
  if (process.platform === 'linux') roots.push(path.join(os.homedir(), 'Android/Sdk'));
  return roots.find((r) => exists(path.join(r, 'emulator', exe('emulator')))) ?? '';
};

const cmdlineTool = (root: string, name: string): string => {
  const dirs = [path.join(root, 'cmdline-tools', 'latest', 'bin')];
  try {
    for (const d of fs.readdirSync(path.join(root, 'cmdline-tools'))) dirs.push(path.join(root, 'cmdline-tools', d, 'bin'));
  } catch {
    // no cmdline-tools folder
  }
  dirs.push(path.join(root, 'tools', 'bin'));
  for (const d of dirs) if (exists(path.join(d, bat(name)))) return path.join(d, bat(name));
  return '';
};

// avdmanager and sdkmanager are Java programs.
const javaEnv = (): NodeJS.ProcessEnv => {
  const env = { ...process.env };
  const candidates = [
    env.JAVA_HOME,
    '/Applications/Android Studio.app/Contents/jbr/Contents/Home',
    '/Applications/Android Studio Preview.app/Contents/jbr/Contents/Home',
    'C:\\Program Files\\Android\\Android Studio\\jbr',
    '/opt/android-studio/jbr',
  ].filter(Boolean) as string[];
  const home = candidates.find((c) => exists(path.join(c, 'bin', exe('java'))));
  if (home) env.JAVA_HOME = home;
  return env;
};

interface InstalledImage {
  id: string;
  api: number;
  label: string;
}

const hostAbi = () => (process.arch === 'arm64' ? 'arm64-v8a' : 'x86_64');

const installedImages = (root: string): InstalledImage[] => {
  const out: InstalledImage[] = [];
  const base = path.join(root, 'system-images');
  try {
    for (const apiDir of fs.readdirSync(base)) {
      const m = /^android-(\d+)/.exec(apiDir);
      if (!m) continue;
      for (const tag of fs.readdirSync(path.join(base, apiDir))) {
        for (const abi of fs.readdirSync(path.join(base, apiDir, tag))) {
          if (abi !== hostAbi()) continue;
          out.push({ id: `system-images;${apiDir};${tag};${abi}`, api: Number(m[1]), label: `Android API ${m[1]}` });
        }
      }
    }
  } catch {
    // none installed
  }
  // Newest first. Google APIs images (no 16k page size, no TV/Wear) are the safest default.
  const score = (i: InstalledImage) => (/;google_apis_playstore;/.test(i.id) ? 3 : /;google_apis;/.test(i.id) ? 2 : /;default;/.test(i.id) ? 1 : 0);
  return out.filter((i) => score(i) > 0).sort((a, b) => b.api - a.api || score(b) - score(a));
};

const DOWNLOAD_API = 35;
const DOWNLOAD_IMAGE = () => `system-images;android-${DOWNLOAD_API};google_apis_playstore;${hostAbi()}`;

const androidDeviceChoices = async (root: string): Promise<{ id: string; name: string }[]> => {
  const avdmanager = cmdlineTool(root, 'avdmanager');
  const fallback = [
    { id: 'pixel_8', name: 'Pixel 8' },
    { id: 'pixel_7', name: 'Pixel 7' },
    { id: 'pixel_6', name: 'Pixel 6' },
  ];
  if (!avdmanager) return fallback;
  try {
    const ids = (await run(avdmanager, ['list', 'device', '-c'], { env: javaEnv() })).split('\n').map((l) => l.trim());
    const rank = (i: string) => (/^pixel_\d+/.test(i) ? 1000 - Number(/\d+/.exec(i)![0]) : 2000);
    const phones = ids.filter((i) => /^(pixel_\d+(_pro)?|pixel_fold|pixel_tablet|medium_phone|small_phone)$/.test(i)).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
    const nice = (i: string) => i.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    return phones.length ? phones.map((i) => ({ id: i, name: nice(i) })) : fallback;
  } catch {
    return fallback;
  }
};

const listAndroid = async (adb: Adb): Promise<{ list: EmulatorInfo[]; issue?: string; root: string }> => {
  const root = sdkRoot(adb.bin);
  if (!root) return { list: [], root, issue: 'The Android emulator was not found. Install Android Studio (it includes the emulator), then reopen this panel.' };
  let names: string[] = [];
  try {
    names = (await run(path.join(root, 'emulator', exe('emulator')), ['-list-avds'])).split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('INFO') && !/\s/.test(l));
  } catch {
    names = [];
  }
  const running = new Set<string>();
  if (adb.bin) {
    try {
      for (const d of await adb.devices()) {
        if (!d.isEmulator) continue;
        const n = (await adb.run(['-s', d.serial, 'emu', 'avd', 'name'], 5000).catch(() => '')).split('\n')[0].trim();
        if (n) running.add(n);
      }
    } catch {
      // adb not ready
    }
  }
  return { root, list: names.map((n) => ({ id: n, name: n.replace(/_/g, ' '), platform: 'android' as const, detail: 'Android virtual device', running: running.has(n) })) };
};

// ---------- iOS ----------

const simctl = (args: string[], timeout?: number) => run('xcrun', ['simctl', ...args], { timeout });

const iosRuntimes = async (): Promise<{ id: string; name: string; version: number[]; types: string[] }[]> => {
  const raw = JSON.parse(await simctl(['list', 'runtimes', '-j'])) as { runtimes: { identifier: string; name: string; version: string; isAvailable: boolean; supportedDeviceTypes?: { identifier: string }[] }[] };
  return raw.runtimes
    .filter((r) => r.isAvailable && /iOS/.test(r.identifier))
    .map((r) => ({ id: r.identifier, name: r.name, version: r.version.split('.').map(Number), types: (r.supportedDeviceTypes ?? []).map((t) => t.identifier) }))
    .sort((a, b) => b.version[0] - a.version[0] || (b.version[1] ?? 0) - (a.version[1] ?? 0));
};

const listIos = async (): Promise<{ list: EmulatorInfo[]; issue?: string; types: { id: string; name: string }[]; runtime?: string }> => {
  if (!iosSupported) return { list: [], types: [] };
  try {
    const raw = JSON.parse(await simctl(['list', 'devices', 'available', '-j'])) as { devices: Record<string, { udid: string; name: string; state: string }[]> };
    const list: EmulatorInfo[] = Object.entries(raw.devices)
      .filter(([rt]) => /iOS/.test(rt))
      .flatMap(([rt, ds]) =>
        ds.map((d) => ({
          id: d.udid,
          name: d.name,
          platform: 'ios' as const,
          detail: rt.replace(/^.*SimRuntime\./, '').replace(/-/g, '.').replace(/^iOS\./, 'iOS '),
          running: d.state === 'Booted',
        })),
      );
    const runtimes = await iosRuntimes();
    const usable = new Set(runtimes.flatMap((r) => r.types));
    const types = (JSON.parse(await simctl(['list', 'devicetypes', '-j'])) as { devicetypes: { identifier: string; name: string }[] }).devicetypes
      .filter((t) => /^(iPhone|iPad)/.test(t.name) && usable.has(t.identifier))
      .map((t) => ({ id: t.identifier, name: t.name }));
    return { list, types, runtime: runtimes.find((r) => r.types.length > 5)?.name };
  } catch (e) {
    return { list: [], types: [], issue: friendlyXcodeError(e instanceof Error ? e.message : String(e)) };
  }
};

// ---------- public API ----------

export const listEmulators = async (adb: Adb): Promise<EmulatorList> => {
  const [a, i] = await Promise.all([listAndroid(adb), listIos()]);
  const images = a.root ? installedImages(a.root) : [];
  const canCreateAndroid = !!a.root && !!cmdlineTool(a.root, 'avdmanager');
  return {
    android: a.list,
    ios: i.list,
    androidIssue: a.issue,
    iosIssue: i.issue,
    iosSupported,
    create: {
      android: {
        available: canCreateAndroid,
        devices: canCreateAndroid ? await androidDeviceChoices(a.root) : [],
        image: images[0]?.label,
        downloadLabel: images[0] ? undefined : `Android API ${DOWNLOAD_API}`,
        downloadSize: images[0] ? undefined : '1.5 GB',
        note: a.root && !canCreateAndroid ? 'Creating emulators needs the Android command-line tools. In Android Studio: Settings → Android SDK → SDK Tools → Android SDK Command-line Tools.' : undefined,
      },
      ios: { available: iosSupported && i.types.length > 0, devices: i.types, runtime: i.runtime },
    },
  };
};

export const bootEmulator = async (adb: Adb, platform: 'android' | 'ios', id: string): Promise<{ ok: boolean; error?: string }> => {
  try {
    if (platform === 'android') {
      const root = sdkRoot(adb.bin);
      if (!root) throw new Error('The Android emulator was not found.');
      if (!/^[A-Za-z0-9_.-]+$/.test(id)) throw new Error('Invalid emulator name.');
      const child = spawn(path.join(root, 'emulator', exe('emulator')), ['-avd', id], { detached: true, stdio: 'ignore' });
      child.unref();
      return { ok: true };
    }
    if (!/^[0-9A-Fa-f-]{36}$/.test(id)) throw new Error('Invalid simulator id.');
    try {
      await simctl(['boot', id], 60000);
    } catch (e) {
      if (!/current state: Booted|already booted/i.test(String(e))) throw new Error(friendlyXcodeError(e instanceof Error ? e.message : String(e)));
    }
    // Show the window. The Simulator app lives inside Xcode, so ask Xcode where it is when the plain name fails.
    await run('open', ['-a', 'Simulator', '--args', '-CurrentDeviceUDID', id]).catch(async () => {
      const dev = (await run('xcode-select', ['-p'])).trim();
      await run('open', ['-a', path.join(dev, 'Applications', 'Simulator.app'), '--args', '-CurrentDeviceUDID', id]);
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
};

export const stopEmulator = async (adb: Adb, platform: 'android' | 'ios', id: string): Promise<{ ok: boolean; error?: string }> => {
  try {
    if (platform === 'ios') {
      await simctl(['shutdown', id]);
      return { ok: true };
    }
    for (const d of await adb.devices()) {
      if (!d.isEmulator) continue;
      const n = (await adb.run(['-s', d.serial, 'emu', 'avd', 'name'], 5000).catch(() => '')).split('\n')[0].trim();
      if (n === id) {
        await adb.run(['-s', d.serial, 'emu', 'kill'], 8000);
        return { ok: true };
      }
    }
    return { ok: false, error: 'That emulator is not running.' };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
};

const uniqueName = (base: string, taken: string[]): string => {
  let n = base;
  for (let i = 2; taken.includes(n); i++) n = `${base} ${i}`;
  return n;
};

export const createEmulator = async (adb: Adb, req: CreateEmulatorRequest, progress: (step: string, detail?: string, state?: 'running' | 'done' | 'error') => void): Promise<CreateEmulatorResult> => {
  try {
    if (req.platform === 'ios') {
      if (!iosSupported) throw new Error('iOS simulators need a Mac with Xcode.');
      const i = await listIos();
      const type = i.types.find((t) => t.id === req.deviceId) ?? i.types[0];
      // The newest runtime that actually supports this device model.
      const runtime = type ? (await iosRuntimes()).find((r) => r.types.includes(type.id)) : undefined;
      if (!type || !runtime) throw new Error(i.issue ?? 'No iOS runtime is installed. In Xcode: Settings → Components, download an iOS runtime.');
      const name = req.name?.trim() || uniqueName(type.name, i.list.map((d) => d.name));
      progress('Creating the simulator', name, 'running');
      const udid = (await simctl(['create', name, type.id, runtime.id])).trim();
      progress('Creating the simulator', name, 'done');
      return { ok: true, id: udid, name };
    }

    const root = sdkRoot(adb.bin);
    if (!root) throw new Error('The Android SDK was not found. Install Android Studio first.');
    const avdmanager = cmdlineTool(root, 'avdmanager');
    if (!avdmanager) throw new Error('The Android command-line tools are missing. In Android Studio: Settings → Android SDK → SDK Tools → Android SDK Command-line Tools.');
    const env = javaEnv();

    let image = installedImages(root)[0]?.id;
    if (!image) {
      if (!req.allowDownload) return { ok: false, needsDownload: { label: `Android API ${DOWNLOAD_API}`, size: '1.5 GB' } };
      const sdkmanager = cmdlineTool(root, 'sdkmanager');
      if (!sdkmanager) throw new Error('sdkmanager was not found, so the system image cannot be downloaded.');
      progress('Downloading an Android system image', `About 1.5 GB, one time. This can take several minutes.`, 'running');
      // Accepting the license is part of the user's explicit "Download" click in the panel.
      await run(sdkmanager, ['--licenses'], { env, input: 'y\n'.repeat(30), timeout: 120000 }).catch(() => undefined);
      await run(sdkmanager, ['--install', DOWNLOAD_IMAGE()], { env, timeout: 45 * 60 * 1000, input: 'y\n' });
      progress('Downloading an Android system image', undefined, 'done');
      image = DOWNLOAD_IMAGE();
    }

    const existing = (await listAndroid(adb)).list.map((d) => d.id);
    const name = (req.name?.trim() || `GateKeeper_${(req.deviceId || 'pixel_8').replace(/[^A-Za-z0-9]/g, '_')}`).replace(/[^A-Za-z0-9_.-]/g, '_');
    const finalName = existing.includes(name) ? uniqueName(name, existing).replace(/ /g, '_') : name;
    progress('Creating the emulator', finalName, 'running');
    // avdmanager asks whether to create a custom hardware profile; answer no.
    await run(avdmanager, ['create', 'avd', '-n', finalName, '-k', image, '-d', req.deviceId || 'pixel_8'], { env, input: 'no\n', timeout: 120000 });
    progress('Creating the emulator', finalName, 'done');
    return { ok: true, id: finalName, name: finalName };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    progress('Could not create the emulator', error, 'error');
    return { ok: false, error };
  }
};
