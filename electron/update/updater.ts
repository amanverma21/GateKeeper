import { app, shell } from 'electron';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from '../../shared/constants';
import type { UpdateDownload, UpdateInfo } from '../../shared/types';
import { send } from '../window';

const API = `https://api.github.com/repos/${REPO}/releases/latest`;
const DOWNLOAD_PREFIX = `https://github.com/${REPO}/releases/download/`;
const MAX_BYTES = 500 * 1024 * 1024;

interface GhAsset {
  name: string;
  size: number;
  browser_download_url: string;
}
interface GhRelease {
  tag_name: string;
  html_url: string;
  body?: string;
  assets: GhAsset[];
}

const parse = (v: string): number[] => v.replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);

/** True when `a` is a newer version than `b`. */
export const isNewer = (a: string, b: string): boolean => {
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < 3; i++) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  }
  return false;
};

/** The installer that fits this computer, or undefined when there is none (for example on Linux). */
const pickAsset = (assets: GhAsset[]): GhAsset | undefined => {
  if (process.platform === 'darwin') return assets.find((a) => a.name.endsWith(`-mac-${process.arch === 'arm64' ? 'arm64' : 'x64'}.dmg`));
  if (process.platform === 'win32') return assets.find((a) => a.name.endsWith('-win-x64-setup.exe'));
  return undefined;
};

let pending: { asset: GhAsset; sums?: GhAsset; version: string } | null = null;
let downloaded: string | null = null;

export const checkForUpdate = async (): Promise<UpdateInfo> => {
  const current = app.getVersion();
  const base: UpdateInfo = { current, available: false };
  try {
    const res = await fetch(API, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'GateKeeper' }, signal: AbortSignal.timeout(15000) });
    if (!res.ok) return { ...base, error: `GitHub answered ${res.status}` };
    const rel = (await res.json()) as GhRelease;
    const latest = rel.tag_name.replace(/^v/, '');
    if (!isNewer(latest, current)) return { ...base, latest };
    const asset = pickAsset(rel.assets);
    const sums = rel.assets.find((a) => a.name === 'SHA256SUMS.txt');
    pending = asset && asset.browser_download_url.startsWith(DOWNLOAD_PREFIX) ? { asset, sums, version: latest } : null;
    return { current, latest, available: true, releaseUrl: rel.html_url, notes: (rel.body ?? '').slice(0, 1500), fileName: pending?.asset.name, size: pending?.asset.size };
  } catch (e) {
    return { ...base, error: e instanceof Error ? e.message : String(e) };
  }
};

const emit = (p: UpdateDownload) => send('updateDownload', p);

/** Downloads the installer for the update found by the last check into Downloads, and checks it against the published SHA-256. */
export const downloadUpdate = async (): Promise<UpdateDownload> => {
  if (!pending) return { state: 'error', error: 'Check for updates first.' };
  const { asset, sums } = pending;
  const target = path.join(app.getPath('downloads'), path.basename(asset.name));
  try {
    if (!sums || !sums.browser_download_url.startsWith(DOWNLOAD_PREFIX)) throw new Error('This release has no checksum file, so the download cannot be verified');
    if (asset.size > MAX_BYTES) throw new Error('The download is larger than expected');
    emit({ state: 'downloading', percent: 0 });
    const res = await fetch(asset.browser_download_url, { headers: { 'user-agent': 'GateKeeper' }, signal: AbortSignal.timeout(15 * 60 * 1000) });
    if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`);
    const hash = createHash('sha256');
    const tmp = `${target}.part`;
    const out = fs.createWriteStream(tmp, { mode: 0o644 });
    let got = 0;
    let lastPct = -1;
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      got += chunk.length;
      if (got > MAX_BYTES) throw new Error('The download was larger than expected');
      hash.update(chunk);
      if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
      const pct = asset.size ? Math.min(99, Math.floor((got / asset.size) * 100)) : 0;
      if (pct !== lastPct) {
        lastPct = pct;
        emit({ state: 'downloading', percent: pct });
      }
    }
    await new Promise<void>((resolve, reject) => out.end((e?: Error | null) => (e ? reject(e) : resolve())));

    const sumsText = await (await fetch(sums.browser_download_url, { headers: { 'user-agent': 'GateKeeper' }, signal: AbortSignal.timeout(30000) })).text();
    const line = sumsText.split('\n').find((l) => l.trim().endsWith(asset.name));
    const expected = line?.trim().split(/\s+/)[0]?.toLowerCase();
    if (!expected || expected !== hash.digest('hex')) {
      fs.rmSync(tmp, { force: true });
      throw new Error('The download does not match its published checksum, so it was deleted');
    }
    fs.renameSync(tmp, target);
    downloaded = target;
    const done: UpdateDownload = { state: 'done', path: target };
    emit(done);
    return done;
  } catch (e) {
    fs.rmSync(`${target}.part`, { force: true });
    const err: UpdateDownload = { state: 'error', error: e instanceof Error ? e.message : String(e) };
    emit(err);
    return err;
  }
};

/** Shows the downloaded installer in Finder / Explorer. Only the file this app downloaded can be opened. */
export const revealUpdate = (): boolean => {
  if (!downloaded || !fs.existsSync(downloaded)) return false;
  shell.showItemInFolder(downloaded);
  return true;
};

/** Opens the downloaded installer (the disk image on macOS, the setup program on Windows). */
export const openUpdate = async (): Promise<boolean> => {
  if (!downloaded || !fs.existsSync(downloaded)) return false;
  return (await shell.openPath(downloaded)) === '';
};
