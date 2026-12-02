import { useCallback, useState } from 'react';
import type { AccentId, ThemeId } from './themes';

export type Density = 'compact' | 'standard' | 'comfortable';
export type ColId = 'status' | 'method' | 'name' | 'host' | 'type' | 'size' | 'time' | 'timeline' | 'started';

export interface ColumnDef {
  id: ColId;
  label: string;
  width: string;
  locked?: boolean; // cannot be hidden
}

export const COLUMNS: ColumnDef[] = [
  { id: 'status', label: 'Status', width: '56px' },
  { id: 'method', label: 'Method', width: '60px' },
  { id: 'name', label: 'Name', width: 'minmax(140px, 1fr)', locked: true },
  { id: 'host', label: 'Host', width: 'minmax(110px, 200px)' },
  { id: 'type', label: 'Type', width: '56px' },
  { id: 'size', label: 'Size', width: '68px' },
  { id: 'time', label: 'Time', width: '68px' },
  { id: 'started', label: 'Started', width: '84px' },
  { id: 'timeline', label: 'Timeline', width: 'minmax(84px, 120px)' },
];

export type StatusFilter = 'all' | '2xx' | '3xx' | '4xx' | '5xx' | 'failed';

export interface Prefs {
  density: Density;
  sidebarCollapsed: boolean;
  sidebarWidth: number; // px, when expanded
  splitPct: number; // width of the list pane
  hideLocal: boolean;
  statusFilter: StatusFilter;
  columns: Record<ColId, boolean>;
  theme: ThemeId;
  accent: AccentId;
  colsVersion?: number;
  themeVersion?: number;
}

export const DEFAULT_COLUMNS: Record<ColId, boolean> = { status: true, method: true, name: true, host: false, type: false, size: false, time: false, started: true, timeline: false };

const DEFAULTS: Prefs = { density: 'compact', sidebarCollapsed: false, sidebarWidth: 260, splitPct: 52, hideLocal: true, statusFilter: 'all', columns: DEFAULT_COLUMNS, theme: 'paper', accent: 'green', colsVersion: 2, themeVersion: 2 };
const KEY = 'gatekeeper.prefs.v1';

const load = (): Prefs => {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>;
    const columns = { ...DEFAULT_COLUMNS, ...(saved.columns ?? {}) };
    // v2: "Started" became a default column. Turn it on once for people who saved their layout earlier.
    if (saved.colsVersion !== 2) columns.started = true;
    // Paper became the default theme. Apply it once, then respect whatever the person picks afterwards.
    const theme = saved.themeVersion === 2 ? (saved.theme ?? DEFAULTS.theme) : DEFAULTS.theme;
    return { ...DEFAULTS, ...saved, columns, theme, colsVersion: 2, themeVersion: 2 };
  } catch {
    return DEFAULTS;
  }
};

export const usePrefs = () => {
  const [prefs, setPrefs] = useState<Prefs>(load);
  const update = useCallback((patch: Partial<Prefs>) => {
    setPrefs((p) => {
      const next = { ...p, ...patch };
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        // storage unavailable: keep in memory
      }
      return next;
    });
  }, []);
  const reset = useCallback(() => {
    setPrefs(DEFAULTS);
    try {
      localStorage.removeItem(KEY);
    } catch {
      // ignore
    }
  }, []);
  return { prefs, update, reset };
};
