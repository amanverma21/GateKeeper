import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DeviceInfo } from '../../../shared/types';

export const iosSupported = process.platform === 'darwin';

export const run = (cmd: string, args: string[], timeout = 20000): Promise<string> =>
  new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, maxBuffer: 32 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error((stderr || err.message).toString().trim()));
      else resolve(stdout.toString());
    });
  });

// Turn the raw xcrun failure into something a person can act on.
export const friendlyXcodeError = (message: string): string => {
  if (/license/i.test(message)) return 'Xcode needs its license accepted. Run "sudo xcodebuild -license accept" once in Terminal.';
  if (/xcrun: error|unable to find utility|no developer tools|xcode-select/i.test(message)) return 'Xcode is not set up. Install Xcode, then run "sudo xcode-select -s /Applications/Xcode.app".';
  return message;
};

export class Simctl {
  issue = '';

  private simctl(args: string[], timeout?: number) {
    return run('xcrun', ['simctl', ...args], timeout);
  }

  // Booted iOS simulators. Never throws: a missing or unlicensed Xcode just means no simulators.
  async devices(): Promise<DeviceInfo[]> {
    if (!iosSupported) return [];
    try {
      const raw = JSON.parse(await this.simctl(['list', 'devices', 'booted', '-j'])) as { devices: Record<string, { udid: string; name: string; state: string }[]> };
      this.issue = '';
      return Object.entries(raw.devices).flatMap(([runtime, list]) =>
        list
          .filter((d) => d.state === 'Booted')
          .map((d) => ({ serial: d.udid, state: 'device', model: d.name, isEmulator: true, platform: 'ios' as const, detail: runtime.replace(/^.*SimRuntime\./, '').replace(/-/g, '.').replace(/^iOS\./, 'iOS ') })),
      );
    } catch (e) {
      this.issue = friendlyXcodeError(e instanceof Error ? e.message : String(e));
      return [];
    }
  }

  // The simulator then trusts the certificate like any system root.
  async trustCA(udid: string, certPath: string): Promise<void> {
    try {
      await this.simctl(['keychain', udid, 'add-root-cert', certPath], 60000);
    } catch (e) {
      throw new Error(friendlyXcodeError(e instanceof Error ? e.message : String(e)));
    }
  }

  async launch(udid: string, bundleId: string): Promise<void> {
    await this.simctl(['launch', udid, bundleId]);
  }
  async terminate(udid: string, bundleId: string): Promise<void> {
    await this.simctl(['terminate', udid, bundleId]);
  }
  async openUrl(udid: string, url: string): Promise<void> {
    await this.simctl(['openurl', udid, url]);
  }

  async screenshot(udid: string): Promise<Buffer> {
    const file = path.join(os.tmpdir(), `gatekeeper-shot-${Date.now()}.png`);
    try {
      await this.simctl(['io', udid, 'screenshot', '--type=png', file], 30000);
      return fs.readFileSync(file);
    } finally {
      fs.rmSync(file, { force: true });
    }
  }

  // Installed apps as bundle ids. listapps prints an old-style plist, so let plutil turn it into JSON.
  async apps(udid: string): Promise<{ id: string; name: string; user: boolean }[]> {
    const plist = await this.simctl(['listapps', udid], 30000);
    const json = await new Promise<string>((resolve, reject) => {
      const p = spawn('plutil', ['-convert', 'json', '-o', '-', '-']);
      let out = '';
      p.stdout.on('data', (d: Buffer) => (out += d.toString()));
      p.on('error', reject);
      p.on('close', () => resolve(out));
      p.stdin.end(plist);
    });
    const parsed = JSON.parse(json) as Record<string, { CFBundleDisplayName?: string; CFBundleName?: string; ApplicationType?: string }>;
    return Object.entries(parsed).map(([id, a]) => ({ id, name: a.CFBundleDisplayName ?? a.CFBundleName ?? id, user: a.ApplicationType === 'User' }));
  }
}
