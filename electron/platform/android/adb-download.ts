import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { StepProgress } from '../../../shared/types';

const MAX_BYTES = 200 * 1024 * 1024;
let inFlight: Promise<{ ok: boolean; error?: string }> | null = null;

/** Download Google's platform-tools (adb) into `dir`. Only one download runs at a time. */
export const downloadPlatformTools = (dir: string, progress: (p: StepProgress) => void): Promise<{ ok: boolean; error?: string }> => {
  if (inFlight) return inFlight;
  inFlight = run(dir, progress).finally(() => {
    inFlight = null;
  });
  return inFlight;
};

const run = async (dir: string, progress: (p: StepProgress) => void): Promise<{ ok: boolean; error?: string }> => {
  const os = process.platform;
  const slug = os === 'darwin' ? 'darwin' : os === 'win32' ? 'windows' : 'linux';
  const url = `https://dl.google.com/android/repository/platform-tools-latest-${slug}.zip`;
  const step = 'Downloading Android platform-tools from Google';
  try {
    progress({ step, detail: 'About 12 MB, one time.', state: 'running' });
    const res = await fetch(url, { signal: AbortSignal.timeout(5 * 60 * 1000) });
    if (!res.ok) throw new Error(`Download failed (${res.status})`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_BYTES) throw new Error('The download was larger than expected');
    fs.mkdirSync(dir, { recursive: true });
    const zip = path.join(dir, 'platform-tools.zip');
    fs.writeFileSync(zip, buf);
    progress({ step, state: 'done' });
    progress({ step: 'Unpacking', state: 'running' });
    await new Promise<void>((resolve, reject) => {
      const cmd = os === 'win32' ? 'tar' : 'unzip';
      const args = os === 'win32' ? ['-xf', zip, '-C', dir] : ['-q', '-o', zip, '-d', dir];
      execFile(cmd, args, (err) => (err ? reject(err) : resolve()));
    });
    fs.rmSync(zip, { force: true });
    progress({ step: 'Unpacking', state: 'done' });
    return { ok: true };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    progress({ step: 'Could not download Android tools', detail: `${error}. You can also install Android Studio, or set the adb path in Settings.`, state: 'error' });
    return { ok: false, error };
  }
};
