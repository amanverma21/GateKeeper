import { spawn, type ChildProcess } from 'node:child_process';
import type { Adb } from '../platform/android/adb';
import type { LogLine } from '../../shared/types';
import { send } from '../window';

// Live device logs: `adb logcat` for Android, `simctl spawn log stream` for the iOS Simulator.
const MAX_LINES = 50000; // a phone logs a lot; Clear frees memory
const FLUSH_MS = 100;

let child: ChildProcess | null = null;
let current = '';
let lines: LogLine[] = [];
let pending: LogLine[] = [];
let timer: NodeJS.Timeout | null = null;
let seq = 0;

const ANDROID = /^(\d\d-\d\d)\s+(\d\d:\d\d:\d\d\.\d+)\s+(\d+)\s+(\d+)\s+([VDIWEF])\s+(.*?)\s*:\s?(.*)$/;
const IOS = /^(\d{4}-\d\d-\d\d)\s+(\d\d:\d\d:\d\d\.\d+)\s+(\S+)\s+(.+?)\[(\d+):[0-9a-fx]+\]\s*(.*)$/i;

export const parseAndroid = (raw: string): LogLine | null => {
  const m = ANDROID.exec(raw);
  if (!m) return null;
  return { id: ++seq, time: m[2], level: m[5] as LogLine['level'], tag: m[6].trim(), pid: Number(m[3]), text: m[7] };
};

const iosLevel = (code: string): LogLine['level'] => {
  const c = code.toLowerCase();
  if (c.startsWith('f')) return 'F';
  if (c === 'e' || c === 'er') return 'E';
  if (c === 'db' || c === 'df') return 'D';
  if (c === 'i' || c === 'in') return 'I';
  return 'I';
};

export const parseIos = (raw: string): LogLine | null => {
  const m = IOS.exec(raw);
  if (!m) return null;
  let text = m[6];
  let tag = m[4].trim();
  const sub = /^\[([^\]]+)\]\s*(.*)$/.exec(text);
  if (sub) {
    text = sub[2];
    // React Native logs arrive with the subsystem com.facebook.react.log:javascript
    if (/facebook\.react/.test(sub[1])) tag = 'ReactNativeJS';
  }
  return { id: ++seq, time: m[2], level: iosLevel(m[3]), tag, pid: Number(m[5]), text };
};

const push = (l: LogLine) => {
  lines.push(l);
  if (lines.length > MAX_LINES) lines = lines.slice(-MAX_LINES);
  pending.push(l);
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    const batch = pending;
    pending = [];
    send('console', batch);
  }, FLUSH_MS);
};

const pipeLines = (c: ChildProcess, parse: (raw: string) => LogLine | null) => {
  let carry = '';
  c.stdout?.setEncoding('utf8');
  c.stdout?.on('data', (chunk: string) => {
    const parts = (carry + chunk).split('\n');
    carry = parts.pop() ?? '';
    for (const raw of parts) {
      const line = raw.replace(/\r$/, '');
      if (!line.trim() || line.startsWith('---------')) continue;
      const l = parse(line);
      if (l) push(l);
    }
  });
};

export const stopConsole = (): void => {
  const c = child;
  child = null;
  current = '';
  if (c && !c.killed) c.kill();
};

export const clearConsole = (): void => {
  lines = [];
  pending = [];
};

export const consoleLines = (): LogLine[] => lines;
export const consoleDevice = (): string => current;

/** Starts streaming logs from a device. Replaces any earlier stream. Returns the lines kept so far. */
export const startConsole = (adb: Adb, serial: string, platform: 'android' | 'ios'): { ok: boolean; error?: string; lines: LogLine[] } => {
  if (current === serial && child) return { ok: true, lines };
  stopConsole();
  clearConsole();
  try {
    let c: ChildProcess;
    if (platform === 'ios') {
      // Only apps the person installed (their bundle containers) plus React Native's own logger, not the whole system.
      const predicate = 'subsystem BEGINSWITH "com.facebook.react" OR processImagePath CONTAINS "/Containers/Bundle/Application/"';
      c = spawn('xcrun', ['simctl', 'spawn', serial, 'log', 'stream', '--style', 'compact', '--level', 'debug', '--predicate', predicate], { stdio: ['ignore', 'pipe', 'pipe'] });
      pipeLines(c, parseIos);
    } else {
      c = spawn(adb.bin, ['-s', serial, 'logcat', '-v', 'threadtime', '-T', '300'], { stdio: ['ignore', 'pipe', 'pipe'] });
      pipeLines(c, parseAndroid);
    }
    c.on('error', () => {
      if (child === c) stopConsole();
    });
    c.on('exit', () => {
      if (child === c) {
        child = null;
        current = '';
        send('consoleState', '');
      }
    });
    child = c;
    current = serial;
    return { ok: true, lines };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e), lines: [] };
  }
};
