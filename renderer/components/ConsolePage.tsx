import { useEffect, useMemo, useRef, useState } from 'react';
import type { LogLine } from '../../shared/types';
import type { useGateKeeper } from '../hooks/useGateKeeper';
import { Icon } from './Icon';

type T = ReturnType<typeof useGateKeeper>;
type Level = LogLine['level'];

const ORDER: Record<Level, number> = { V: 0, D: 1, I: 2, W: 3, E: 4, F: 5 };
const FILTERS: { id: 'all' | 'I' | 'W' | 'E'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'I', label: 'Info' },
  { id: 'W', label: 'Warn' },
  { id: 'E', label: 'Error' },
];

export const ConsolePage = ({ t, serial }: { t: T; serial: string }) => {
  const [min, setMin] = useState<'all' | 'I' | 'W' | 'E'>('all');
  const [jsOnly, setJsOnly] = useState(false);
  const [query, setQuery] = useState('');
  const [follow, setFollow] = useState(true);
  const body = useRef<HTMLDivElement>(null);
  const running = t.logDevice !== '' && t.logDevice === serial;

  // Reading the log is passive, so start it as soon as the page opens with a device.
  useEffect(() => {
    if (serial && t.logDevice !== serial) void t.startConsole(serial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serial]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const floor = min === 'all' ? 0 : ORDER[min];
    return t.logs.filter((l) => ORDER[l.level] >= floor && (!jsOnly || l.tag === 'ReactNativeJS') && (!q || `${l.tag} ${l.text}`.toLowerCase().includes(q)));
  }, [t.logs, min, jsOnly, query]);

  useEffect(() => {
    if (follow && body.current) body.current.scrollTop = body.current.scrollHeight;
  }, [rows, follow]);

  const onScroll = () => {
    const el = body.current;
    if (!el) return;
    setFollow(el.scrollHeight - el.scrollTop - el.clientHeight < 24);
  };

  const text = () => rows.map((l) => `${l.time} ${l.level} ${l.tag}: ${l.text}`).join('\n');
  const errors = rows.filter((l) => ORDER[l.level] >= ORDER.E).length;

  return (
    <div className="page console">
      <div className="toolbar">
        <div className="searchbox">
          <Icon name="search" size={14} />
          <input placeholder="Filter the log" value={query} onChange={(e) => setQuery(e.target.value)} spellCheck={false} />
          {query && (
            <button className="icon-btn sm" onClick={() => setQuery('')} aria-label="Clear filter">
              <Icon name="x" size={12} />
            </button>
          )}
        </div>
        <div className="seg" role="group" aria-label="Level">
          {FILTERS.map((f) => (
            <button key={f.id} className={min === f.id ? 'on' : ''} onClick={() => setMin(f.id)}>
              {f.label}
            </button>
          ))}
        </div>
        <button className={jsOnly ? 'chip on' : 'chip'} onClick={() => setJsOnly(!jsOnly)} title="Only React Native console.log / warn / error">
          JS only
        </button>
        <div className="grow" />
        <button className={follow ? 'btn sm on' : 'btn sm'} onClick={() => setFollow(!follow)} title="Keep the newest line in view">
          Follow
        </button>
        {running ? (
          <button className="btn sm" onClick={() => void t.stopConsole()}>
            <Icon name="pause" size={13} /> Stop
          </button>
        ) : (
          <button className="btn sm primary" disabled={!serial} onClick={() => void t.startConsole(serial)}>
            <Icon name="play" size={13} fill /> Start
          </button>
        )}
        <button className="btn sm" onClick={() => void window.gatekeeper.copy(text())} disabled={rows.length === 0}>
          <Icon name="copy" size={13} /> Copy
        </button>
        <button className="btn sm" onClick={async () => {
          const r = await window.gatekeeper.saveText('gatekeeper-console.log', text());
          if (r.ok) t.toast('Log saved');
        }} disabled={rows.length === 0}>
          <Icon name="download" size={14} /> Save
        </button>
        <button className="btn sm" onClick={t.clearConsole} disabled={t.logs.length === 0}>
          <Icon name="trash" size={14} /> Clear
        </button>
      </div>
      <div className="logbody" ref={body} onScroll={onScroll} tabIndex={0}>
        {rows.length === 0 && (
          <div className="empty">
            <Icon name="terminal" size={28} />
            <h3>{!serial ? 'No device' : t.logError ? 'Could not read the log' : running ? 'Waiting for log lines' : 'Log is stopped'}</h3>
            <p>{!serial ? 'Start an emulator, plug in a phone or boot a simulator.' : t.logError || (running ? 'Use the app. Its console.log, warnings and native logs show up here.' : 'Press Start to stream the device log.')}</p>
          </div>
        )}
        {rows.map((l) => (
          <div key={l.id} className={`logrow lv-${l.level}`}>
            <span className="lt">{l.time}</span>
            <span className="ll">{l.level}</span>
            <span className="ltag" title={l.tag}>{l.tag}</span>
            <span className="lm">{l.text}</span>
          </div>
        ))}
      </div>
      <footer className="statusbar">
        <span>{rows.length} {rows.length === 1 ? 'line' : 'lines'}{rows.length !== t.logs.length ? ` of ${t.logs.length}` : ''}</span>
        <span className={errors ? 'bad' : ''}>{errors} {errors === 1 ? 'error' : 'errors'}</span>
        {running && <span className="pausedtag live-tag">Live: {serial}</span>}
        <span className="grow" />
        <span>Android: adb logcat · iOS: apps and React Native only</span>
      </footer>
    </div>
  );
};
