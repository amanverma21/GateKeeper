import type { TrafficEntry } from '../../shared/types';
import { send } from '../window';

// Everything captured is kept here until you press Clear (there is no entry limit; each body is capped in size), so the MCP server and a reloaded window can read it,
// and updates to the interface are coalesced so a chatty app does not flood it.
const history = new Map<string, TrafficEntry>();
const listeners = new Set<(e: TrafficEntry) => void>();
const pending = new Map<string, TrafficEntry>();
let flushTimer: NodeJS.Timeout | null = null;

export const queueTraffic = (e: TrafficEntry): void => {
  history.set(e.id, e);
  for (const l of listeners) l(e);

  pending.set(e.id, e);
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    for (const entry of pending.values()) send('traffic', entry);
    pending.clear();
  }, 80);
};

export const allTraffic = (): TrafficEntry[] => [...history.values()];

export const clearTraffic = (): void => {
  history.clear();
  pending.clear();
};

export const onTraffic = (cb: (e: TrafficEntry) => void): (() => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};
