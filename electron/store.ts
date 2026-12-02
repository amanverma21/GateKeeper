import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { MockRule, Settings } from '../shared/types';

interface StoreData {
  settings: Settings;
  mocks: MockRule[];
}

const DEFAULTS: StoreData = {
  settings: { adbPath: '', port: 8877, caInstalledOn: [], mcpEnabled: true, mcpPort: 8890 },
  mocks: [],
};

const file = () => path.join(app.getPath('userData'), 'gatekeeper.json');

let cache: StoreData | null = null;

const load = (): StoreData => {
  if (cache) return cache;
  try {
    const raw = JSON.parse(fs.readFileSync(file(), 'utf8')) as Partial<StoreData>;
    cache = {
      settings: { ...DEFAULTS.settings, ...(raw.settings ?? {}) },
      mocks: raw.mocks ?? [],
    };
  } catch {
    cache = structuredClone(DEFAULTS);
  }
  return cache;
};

const persist = () => {
  try {
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    fs.writeFileSync(file(), JSON.stringify(cache, null, 2));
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
