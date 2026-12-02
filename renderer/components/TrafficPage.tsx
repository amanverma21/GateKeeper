import { useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react';
import type { MockRule, TrafficEntry } from '../../shared/types';
import type { useGateKeeper } from '../hooks/useGateKeeper';
import { COLUMNS, DEFAULT_COLUMNS, type ColId, type Prefs, type StatusFilter } from '../lib/prefs';
import { contentType, formatClock, formatSize, formatTime, fromHar, isLocalHost, mod, statusClass } from '../lib/utils';
import { DetailPanel } from './DetailPanel';
import { EmptyHero } from './EmptyHero';
import { Icon } from './Icon';
import { SplitPane } from './SplitPane';

type T = ReturnType<typeof useGateKeeper>;
type SortKey = 'time' | 'status' | 'method' | 'name' | 'size' | 'duration' | 'host';

interface Props {
  t: T;
  prefs: Prefs;
  update: (p: Partial<Prefs>) => void;
  mocks: MockRule[];
  serial: string;
  connected: boolean;
  searchRef: RefObject<HTMLInputElement | null>;
  onMock: (e: TrafficEntry) => void;
  onReplay: (e: TrafficEntry) => void;
  onExport: () => void;
}

const STATUS: { id: StatusFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: '2xx', label: '2xx' },
  { id: '3xx', label: '3xx' },
  { id: '4xx', label: '4xx' },
  { id: '5xx', label: '5xx' },
  { id: 'failed', label: 'Failed' },
];

const SORT_FOR: Partial<Record<ColId, SortKey>> = { status: 'status', method: 'method', name: 'name', host: 'host', size: 'size', time: 'duration', started: 'time' };

const matchStatus = (e: TrafficEntry, f: StatusFilter): boolean => {
  if (f === 'all') return true;
  if (f === 'failed') return !!e.error;
  const s = e.status ?? 0;
  return s >= parseInt(f[0], 10) * 100 && s < (parseInt(f[0], 10) + 1) * 100;
};

export const TrafficPage = ({ t, prefs, update, mocks, serial, connected, searchRef, onMock, onReplay, onExport }: Props) => {
  const [query, setQuery] = useState('');
  const [method, setMethod] = useState('ALL');
  const [host, setHost] = useState('ALL');
  const [mockedOnly, setMockedOnly] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'time', dir: -1 });
  const [colsOpen, setColsOpen] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  const cols = useMemo(() => COLUMNS.filter((c) => c.locked || prefs.columns[c.id]), [prefs.columns]);
  const gridStyle = { '--cols': cols.map((c) => c.width).join(' ') } as CSSProperties;
  const showHost = prefs.columns.host;

  const visibleBase = useMemo(() => (prefs.hideLocal ? t.traffic.filter((e) => !isLocalHost(e.host)) : t.traffic), [t.traffic, prefs.hideLocal]);
  const hosts = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of visibleBase) m.set(e.host, (m.get(e.host) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [visibleBase]);
  const methods = useMemo(() => [...new Set(visibleBase.map((e) => e.method))].sort(), [visibleBase]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = visibleBase.filter((e) => {
      if (!matchStatus(e, prefs.statusFilter)) return false;
      if (method !== 'ALL' && e.method !== method) return false;
      if (host !== 'ALL' && e.host !== host) return false;
      if (mockedOnly && !e.mockId) return false;
      if (!q) return true;
      return `${e.method} ${e.url} ${e.status ?? ''} ${e.reqBody ?? ''} ${e.resBody ?? ''}`.toLowerCase().includes(q);
    });
    const val = (e: TrafficEntry): string | number => {
      switch (sort.key) {
        case 'status': return e.status ?? 0;
        case 'method': return e.method;
        case 'name': return e.path;
        case 'host': return e.host;
        case 'size': return e.resSize ?? 0;
        case 'duration': return e.durationMs ?? 0;
        default: return e.startedAt;
      }
    };
    return list.sort((a, b) => {
      const x = val(a);
      const y = val(b);
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
    });
  }, [visibleBase, query, method, host, mockedOnly, prefs.statusFilter, sort]);

  const selected = t.traffic.find((e) => e.id === selectedId) ?? null;
  const errors = rows.filter((e) => e.error || (e.status ?? 0) >= 400).length;
  const bytes = rows.reduce((n, e) => n + (e.resSize ?? 0), 0);
  const span = useMemo(() => {
    let min = Infinity;
    let max = 0;
    for (const e of rows) {
      min = Math.min(min, e.startedAt);
      max = Math.max(max, e.startedAt + (e.durationMs ?? 0));
    }
    return { min: Number.isFinite(min) ? min : 0, total: Math.max(1, max - (Number.isFinite(min) ? min : 0)) };
  }, [rows]);

  useEffect(() => {
    if (selectedId && !t.traffic.some((e) => e.id === selectedId)) setSelectedId(null);
  }, [t.traffic, selectedId]);

  useEffect(() => {
    if (selectedId) listRef.current?.querySelector('.trow.sel')?.scrollIntoView({ block: 'nearest' });
  }, [selectedId]);

  const onKey = (ev: React.KeyboardEvent) => {
    if (ev.key === 'Escape') return setSelectedId(null);
    if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
    ev.preventDefault();
    const i = rows.findIndex((r) => r.id === selectedId);
    const next = ev.key === 'ArrowDown' ? Math.min(rows.length - 1, i + 1) : Math.max(0, i === -1 ? 0 : i - 1);
    if (rows[next]) setSelectedId(rows[next].id);
  };

  const sortBy = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: (s.dir * -1) as 1 | -1 } : { key, dir: key === 'time' ? -1 : 1 }));

  const openHar = async () => {
    const r = await window.gatekeeper.openText();
    if (!r.ok || !r.content) return;
    try {
      const entries = fromHar(r.content);
      t.importTraffic(entries);
      t.toast(`Opened ${entries.length} calls from the file`);
    } catch (e) {
      t.toast((e as Error).message, 'error');
    }
  };

  const toggleCol = (id: ColId) => update({ columns: { ...prefs.columns, [id]: !prefs.columns[id] } });

  const cell = (c: ColId, e: TrafficEntry) => {
    switch (c) {
      case 'status':
        return <span key={c} className={`c-status status ${statusClass(e)}`}>{e.error ? 'ERR' : e.status ?? '···'}</span>;
      case 'method':
        return <span key={c} className={`c-method method m-${e.method.toLowerCase()}`}>{e.method}</span>;
      case 'name': {
        const path = e.path.split('?')[0] || '/';
        return (
          <span key={c} className="c-name name" title={e.url}>
            <b>{path}</b>
            {!showHost && <i>{e.host}</i>}
            {e.mockId && <em className="tag mock">mock</em>}
            {e.replayOf && <em className="tag">resent</em>}
          </span>
        );
      }
      case 'host':
        return <span key={c} className="c-host dim" title={e.host}>{e.host}</span>;
      case 'type':
        return <span key={c} className="c-type dim">{contentType(e)}</span>;
      case 'size':
        return <span key={c} className="c-size dim">{formatSize(e.resSize)}</span>;
      case 'time': {
        const d = e.durationMs ?? 0;
        return <span key={c} className={`c-time dim ${d > 3000 ? 'slow2' : d > 1000 ? 'slow' : ''}`}>{formatTime(e.durationMs)}</span>;
      }
      case 'started':
        return <span key={c} className="c-started dim">{formatClock(e.startedAt)}</span>;
      case 'timeline': {
        const left = ((e.startedAt - span.min) / span.total) * 100;
        const width = Math.max(1.5, ((e.durationMs ?? 0) / span.total) * 100);
        return (
          <span key={c} className="c-wf wf">
            <i className={statusClass(e)} style={{ left: `${left}%`, width: `${width}%` }} />
          </span>
        );
      }
    }
  };

  if (t.traffic.length === 0 && !connected) return <EmptyHero t={t} serial={serial} />;

  const filtersActive = query || method !== 'ALL' || host !== 'ALL' || mockedOnly || prefs.statusFilter !== 'all';

  const list = (
    <div className="tablewrap" style={gridStyle}>
      <div className="thead">
        {cols.map((c) => {
          const k = SORT_FOR[c.id];
          const right = c.id === 'size' || c.id === 'time';
          if (!k) return <span key={c.id} className="th">{c.label}</span>;
          return (
            <button key={c.id} className={`th ${right ? 'r' : ''}`} onClick={() => sortBy(k)} aria-sort={sort.key === k ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
              {c.label}
              {sort.key === k && <span className="sortmark">{sort.dir === 1 ? '↑' : '↓'}</span>}
            </button>
          );
        })}
      </div>
      <div className="tbody" ref={listRef} tabIndex={0} onKeyDown={onKey} role="listbox" aria-label="Captured requests">
        {rows.length === 0 && (
          <div className="empty">
            <Icon name="activity" size={28} />
            <h3>{filtersActive ? 'No calls match these filters' : t.paused ? 'Capture is paused' : 'Waiting for calls'}</h3>
            <p>{filtersActive ? 'Clear a filter to see more.' : t.paused ? 'Resume to see new calls.' : 'Use the app on your emulator. Calls appear here as they happen.'}</p>
          </div>
        )}
        {rows.slice(0, 1500).map((e) => (
          <div key={e.id} role="option" aria-selected={selectedId === e.id} className={`trow ${selectedId === e.id ? 'sel' : ''}`} onClick={() => setSelectedId(e.id)}>
            {cols.map((c) => cell(c.id, e))}
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <div className="page traffic">
      <div className="toolbar">
        <div className="searchbox">
          <Icon name="search" size={14} />
          <input ref={searchRef} placeholder={`Filter by URL, status or body  (${mod()}F)`} value={query} onChange={(e) => setQuery(e.target.value)} spellCheck={false} />
          {query && (
            <button className="icon-btn sm" onClick={() => setQuery('')} aria-label="Clear filter">
              <Icon name="x" size={12} />
            </button>
          )}
        </div>
        <div className="seg" role="group" aria-label="Status filter">
          {STATUS.map((s) => (
            <button key={s.id} className={prefs.statusFilter === s.id ? 'on' : ''} onClick={() => update({ statusFilter: s.id })}>
              {s.label}
            </button>
          ))}
        </div>
        <select className="field sm" value={method} onChange={(e) => setMethod(e.target.value)} aria-label="Method">
          <option value="ALL">All methods</option>
          {methods.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        <select className="field sm hostsel" value={host} onChange={(e) => setHost(e.target.value)} aria-label="Host">
          <option value="ALL">All hosts ({hosts.length})</option>
          {hosts.map(([h, n]) => (
            <option key={h} value={h}>
              {h} ({n})
            </option>
          ))}
        </select>
        <button className={mockedOnly ? 'chip on' : 'chip'} onClick={() => setMockedOnly(!mockedOnly)} title="Only calls handled by a mock">
          Mocked
        </button>
        <button className={prefs.hideLocal ? 'chip on' : 'chip'} onClick={() => update({ hideLocal: !prefs.hideLocal })} title="Hide Metro, localhost and 10.0.2.2 traffic">
          Hide local
        </button>
        <div className="grow" />
        <div className="menu-wrap">
          <button className="btn sm" onClick={() => setColsOpen(!colsOpen)} aria-haspopup="menu" aria-expanded={colsOpen}>
            <Icon name="columns" size={14} /> Columns
          </button>
          {colsOpen && (
            <div className="menu right" role="menu" onMouseLeave={() => setColsOpen(false)}>
              {COLUMNS.map((c) => (
                <label key={c.id} className={c.locked ? 'menuitem locked' : 'menuitem'}>
                  <input type="checkbox" checked={c.locked || prefs.columns[c.id]} disabled={c.locked} onChange={() => toggleCol(c.id)} />
                  {c.label}
                </label>
              ))}
              <button role="menuitem" className="menureset" onClick={() => update({ columns: DEFAULT_COLUMNS })}>
                Reset to default
              </button>
            </div>
          )}
        </div>
        <div className="seg" role="group" aria-label="Row density">
          {(['compact', 'standard', 'comfortable'] as const).map((d) => (
            <button key={d} className={prefs.density === d ? 'on' : ''} onClick={() => update({ density: d })} title={`${d} rows`} aria-label={`${d} rows`}>
              {d === 'compact' ? 'S' : d === 'standard' ? 'M' : 'L'}
            </button>
          ))}
        </div>
        <button className={t.paused ? 'btn sm warn' : 'btn sm'} onClick={() => t.setPaused(!t.paused)} title="Stop recording new calls without disconnecting">
          <Icon name={t.paused ? 'play' : 'pause'} size={13} fill={t.paused} /> {t.paused ? 'Resume' : 'Pause'}
        </button>
        <button className="btn sm" onClick={() => void openHar()} title="Open a .har capture">
          <Icon name="upload" size={14} /> Open
        </button>
        <button className="btn sm" onClick={onExport} disabled={t.traffic.length === 0} title={`Export as HAR (${mod()}E)`}>
          <Icon name="download" size={14} /> HAR
        </button>
        <button className="btn sm" onClick={t.clear} disabled={t.traffic.length === 0} title={`Clear (${mod()}L)`}>
          <Icon name="trash" size={14} /> Clear
        </button>
      </div>
      <SplitPane
        pct={prefs.splitPct}
        onChange={(splitPct) => update({ splitPct })}
        showRight={!!selected}
        left={list}
        right={selected && <DetailPanel e={selected} mocks={mocks} onMock={onMock} onReplay={onReplay} onClose={() => setSelectedId(null)} notify={(x) => t.toast(x)} />}
      />
      <footer className="statusbar">
        <span>{rows.length} {rows.length === 1 ? 'request' : 'requests'}{filtersActive ? ` of ${t.traffic.length}` : ''}</span>
        <span className={errors ? 'bad' : ''}>{errors} {errors === 1 ? 'error' : 'errors'}</span>
        <span>{formatSize(bytes) || '0 B'} transferred</span>
        {t.paused && <span className="pausedtag">Paused</span>}
        <span className="grow" />
        <span>↑↓ navigate · Esc closes details</span>
      </footer>
    </div>
  );
};
