import { run } from './simctl';
import { PROXY_PORT_BASE, PROXY_PORT_SPAN } from '../../../shared/constants';
import type { SavedProxy } from '../../../shared/types';

// The iOS Simulator has no proxy setting of its own: it follows the Mac's network proxy.
// So while capturing, GateKeeper points the Mac at itself, and puts the old values back afterwards.
const parseProxy = (out: string): SavedProxy => ({
  enabled: /Enabled:\s*Yes/i.test(out),
  server: /Server:\s*(\S*)/.exec(out)?.[1] ?? '',
  port: Number(/Port:\s*(\d+)/.exec(out)?.[1] ?? 0),
});

export type ProxyBackup = Record<string, { web: SavedProxy; secure: SavedProxy }>;

export class MacProxy {
  private async services(): Promise<string[]> {
    const out = await run('networksetup', ['-listallnetworkservices']);
    return out
      .split('\n')
      .slice(1)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('*'));
  }

  async snapshot(): Promise<ProxyBackup> {
    const backup: ProxyBackup = {};
    for (const svc of await this.services()) {
      backup[svc] = {
        web: parseProxy(await run('networksetup', ['-getwebproxy', svc])),
        secure: parseProxy(await run('networksetup', ['-getsecurewebproxy', svc])),
      };
    }
    return backup;
  }

  async point(backup: ProxyBackup, port: number): Promise<void> {
    for (const svc of Object.keys(backup)) {
      await run('networksetup', ['-setwebproxy', svc, '127.0.0.1', String(port)]);
      await run('networksetup', ['-setsecurewebproxy', svc, '127.0.0.1', String(port)]);
    }
  }

  /** Put the saved values back. Returns one message per service that could not be restored. */
  async restore(backup: ProxyBackup): Promise<string[]> {
    const errors: string[] = [];
    for (const [svc, b] of Object.entries(backup)) {
      for (const [kind, prev] of [['web', b.web], ['secure', b.secure]] as const) {
        const setCmd = kind === 'web' ? '-setwebproxy' : '-setsecurewebproxy';
        const stateCmd = kind === 'web' ? '-setwebproxystate' : '-setsecurewebproxystate';
        // A leftover GateKeeper value (a crash while capturing) is switched off, not restored.
        const wasOurs = prev.server === '127.0.0.1' && prev.port >= PROXY_PORT_BASE && prev.port < PROXY_PORT_BASE + PROXY_PORT_SPAN;
        try {
          if (prev.enabled && prev.server && !wasOurs) await run('networksetup', [setCmd, svc, prev.server, String(prev.port)]);
          else await run('networksetup', [stateCmd, svc, 'off']);
        } catch (e) {
          errors.push(`${svc}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    }
    return errors;
  }
}
