import { app } from 'electron';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { MCP_PORT_BASE, PROXY_PORT_BASE } from '../../shared/constants';
import type { MockRule, Settings } from '../../shared/types';

interface StoreData {
  settings: Settings;
  mocks: MockRule[];
}

const DEFAULTS: StoreData = {
  settings: { adbPath: '', port: PROXY_PORT_BASE, caInstalledOn: [], mcpEnabled: true, mcpPort: MCP_PORT_BASE, checkUpdates: true, scopeMode: 'all', scopeHosts: [] },
  mocks: [],
};

const file = () => path.join(app.getPath('userData'), 'gatekeeper.json');

let cache: StoreData | null = null;

const load = (): StoreData => {
  if (cache) return cache;
  let raw: Partial<StoreData> = {};
  try {
    raw = JSON.parse(fs.readFileSync(file(), 'utf8')) as Partial<StoreData>;
  } catch (e) {
    // A missing file is normal on first run. A corrupt one is kept aside so nothing is lost silently.
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
      try {
        fs.copyFileSync(file(), `${file()}.corrupt-${Date.now()}`);
      } catch {
        // nothing more to do
      }
      console.error('gatekeeper.json could not be read, starting fresh (a copy was kept)', e);
    }
  }
  cache = {
    settings: { ...DEFAULTS.settings, ...(raw.settings ?? {}) },
    mocks: raw.mocks ?? [],
  };
  // The MCP access token is created once and then kept.
  if (!cache.settings.mcpToken) {
    cache.settings.mcpToken = randomBytes(24).toString('hex');
    persist();
  }
  return cache;
};

// Write to a temporary file and rename it, so a crash can never leave a half-written file behind.
const persist = () => {
  try {
    const target = file();
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const tmp = `${target}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(cache, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, target);
  } catch (e) {
    console.error('store persist failed', e);
  }
};

export const getSettings = (): Settings => load().settings;

export const updateSettings = (patch: Partial<Settings>): Settings => {
  const data = load();
  data.settings = { ...data.settings, ...patch };
  persist();
  return data.settings;
};

export const getMocks = (): MockRule[] => load().mocks;

export const setMocks = (mocks: MockRule[]): MockRule[] => {
  load().mocks = mocks;
  persist();
  return mocks;
};

export const upsertMock = (rule: MockRule): MockRule[] => {
  const mocks = load().mocks;
  const i = mocks.findIndex((m) => m.id === rule.id);
  if (i >= 0) mocks[i] = rule;
  else mocks.unshift(rule);
  persist();
  return mocks;
};

export const removeMock = (id: string): MockRule[] => {
  const data = load();
  data.mocks = data.mocks.filter((m) => m.id !== id);
  persist();
  return data.mocks;
};
