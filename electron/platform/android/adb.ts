import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DeviceInfo } from '../../../shared/types';

const isWin = process.platform === 'win32';
const adbName = isWin ? 'adb.exe' : 'adb';

export const findAdb = (custom?: string, bundledDir?: string): string => {
  const candidates: string[] = [];
  if (custom) candidates.push(custom);
  if (bundledDir) candidates.push(path.join(bundledDir, 'platform-tools', adbName));
  const roots = [process.env.ANDROID_SDK_ROOT, process.env.ANDROID_HOME].filter(Boolean) as string[];
  if (process.platform === 'darwin') roots.push(path.join(os.homedir(), 'Library/Android/sdk'));
  if (isWin && process.env.LOCALAPPDATA) roots.push(path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk'));
  if (process.platform === 'linux') roots.push(path.join(os.homedir(), 'Android/Sdk'));
  for (const r of roots) candidates.push(path.join(r, 'platform-tools', adbName));
  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
    if (dir) candidates.push(path.join(dir, adbName));
  }
  for (const c of candidates) {
    try {
      if (fs.statSync(c).isFile()) return c;
    } catch {
      // keep looking
    }
  }
  return '';
};

export class Adb {
  constructor(public bin: string) {}

  run(args: string[], timeout = 15000): Promise<string> {
    return new Promise((resolve, reject) => {
      execFile(this.bin, args, { timeout, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
        if (err) reject(new Error((stderr || err.message).toString().trim()));
        else resolve(stdout.toString());
      });
    });
  }

  screenshot(serial: string): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      execFile(this.bin, ['-s', serial, 'exec-out', 'screencap', '-p'], { encoding: 'buffer', timeout: 20000, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
        if (err) reject(new Error(stderr.toString().trim() || err.message));
        else resolve(stdout);
      });
    });
  }

  shell(serial: string, cmd: string, timeout = 15000): Promise<string> {
    return this.run(['-s', serial, 'shell', cmd], timeout);
  }

  async devices(): Promise<DeviceInfo[]> {
    const out = await this.run(['devices', '-l']);
    const list: DeviceInfo[] = [];
    for (const line of out.split('\n').slice(1)) {
      const m = line.trim().match(/^(\S+)\s+(device|offline|unauthorized)\b(.*)$/);
      if (!m) continue;
      const model = /model:(\S+)/.exec(m[3])?.[1]?.replace(/_/g, ' ') ?? m[1];
      list.push({ serial: m[1], state: m[2], model, isEmulator: m[1].startsWith('emulator-') });
    }
    return list;
  }

  async reverse(serial: string, port: number): Promise<void> {
    await this.run(['-s', serial, 'reverse', `tcp:${port}`, `tcp:${port}`]);
  }

  async removeReverse(serial: string, port: number): Promise<void> {
    await this.run(['-s', serial, 'reverse', '--remove', `tcp:${port}`]).catch(() => undefined);
  }

  async getProxy(serial: string): Promise<string> {
    const v = (await this.shell(serial, 'settings get global http_proxy')).trim();
    return v === 'null' ? '' : v;
  }

  async setProxy(serial: string, hostPort: string): Promise<void> {
    await this.shell(serial, `settings put global http_proxy ${hostPort}`);
  }

  async clearProxy(serial: string): Promise<void> {
    // ":0" is the documented "no proxy" value; delete removes the key where allowed.
    await this.shell(serial, 'settings put global http_proxy :0');
    await this.shell(serial, 'settings delete global http_proxy').catch(() => undefined);
  }

  async push(serial: string, local: string, remote: string): Promise<void> {
    await this.run(['-s', serial, 'push', local, remote], 30000);
  }

  // Returns the current UI as a list of tappable/visible text nodes.
  async uiNodes(serial: string): Promise<UiNode[]> {
    let xml = '';
    for (let i = 0; i < 3 && !xml.includes('<node'); i++) {
      xml = await this.run(['-s', serial, 'exec-out', 'uiautomator', 'dump', '/dev/tty'], 20000).catch(() => '');
      if (!xml.includes('<node')) await new Promise((r) => setTimeout(r, 600));
    }
    const nodes: UiNode[] = [];
    const re = /<node [^>]*>/g;
    for (const tag of xml.match(re) ?? []) {
      const attr = (name: string) => new RegExp(`${name}="([^"]*)"`).exec(tag)?.[1] ?? '';
      const b = /\[(\d+),(\d+)\]\[(\d+),(\d+)\]/.exec(attr('bounds'));
      if (!b) continue;
      const decode = (s: string) =>
        s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
      nodes.push({
        text: decode(attr('text')),
        desc: decode(attr('content-desc')),
        x: Math.round((+b[1] + +b[3]) / 2),
        y: Math.round((+b[2] + +b[4]) / 2),
        clickable: attr('clickable') === 'true',
      });
    }
    return nodes;
  }

  tap(serial: string, x: number, y: number): Promise<string> {
    return this.shell(serial, `input tap ${x} ${y}`);
  }

  async swipeUp(serial: string): Promise<void> {
    const size = /(\d+)x(\d+)/.exec(await this.shell(serial, 'wm size'));
    const w = size ? +size[1] : 1080;
    const h = size ? +size[2] : 2400;
    await this.shell(serial, `input swipe ${w / 2} ${Math.round(h * 0.75)} ${w / 2} ${Math.round(h * 0.3)} 300`);
  }
}

export interface UiNode {
  text: string;
  desc: string;
  x: number;
  y: number;
  clickable: boolean;
}
