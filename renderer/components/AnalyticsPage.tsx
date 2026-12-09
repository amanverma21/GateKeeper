import { useMemo, useRef, useState } from 'react';
import { eventsFromEntry, PROVIDERS, type AnalyticsEvent, type ProviderId } from '../../shared/analytics';
import type { TrafficEntry } from '../../shared/types';
import type { useGateKeeper } from '../hooks/useGateKeeper';
import type { Prefs } from '../lib/prefs';
import { formatClock } from '../lib/utils';
import { Icon } from './Icon';
import { JsonTree } from './JsonTree';
import { SplitPane } from './SplitPane';

type T = ReturnType<typeof useGateKeeper>;

// Parsing is repeated only for calls that changed.
const useEvents = (traffic: TrafficEntry[]): AnalyticsEvent[] => {
  const cache = useRef(new Map<string, AnalyticsEvent[]>());
  return useMemo(() => {
    const next = new Map<string, AnalyticsEvent[]>();
    const all: AnalyticsEvent[] = [];
    for (const e of traffic) {
      const key = `${e.id}|${e.status ?? ''}|${e.reqBody?.length ?? 0}|${e.reqBodyB64?.length ?? 0}`;
      const hit = cache.current.get(key) ?? eventsFromEntry(e);
      next.set(key, hit);
      all.push(...hit);
    }
    cache.current = next;
    return all.sort((a, b) => b.time - a.time || (a.id < b.id ? 1 : -1));
  }, [traffic]);
};

export const AnalyticsPage = ({ t, prefs, update }: { t: T; prefs: Prefs; update: (p: Partial<Prefs>) => void }) => {
  const events = useEvents(t.traffic);
  const [query, setQuery] = useState('');
  const [providers, setProviders] = useState<ProviderId[]>([]);
  const [showRaw, setShowRaw] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const visible = useMemo(() => events.filter((e) => showRaw || e.kind !== 'raw'), [events, showRaw]);
  const counts = useMemo(() => {
    const m = new Map<ProviderId, number>();
    for (const e of visible) m.set(e.provider, (m.get(e.provider) ?? 0) + 1);
    return m;
  }, [visible]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return visible.filter((e) => (providers.length === 0 || providers.includes(e.provider)) && (!q || `${e.name} ${JSON.stringify(e.props)}`.toLowerCase().includes(q)));
  }, [visible, providers, query]);

  const selected = rows.find((e) => e.id === selectedId) ?? null;
  const toggle = (p: ProviderId) => setProviders((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]));

  const list = (
    <div className="tbl">
      <div className="tbody" tabIndex={0} role="listbox" aria-label="Analytics events">
        {rows.length === 0 && (
          <div className="empty">
            <Icon name="chart" size={28} />
            <h3>{events.length === 0 ? 'No analytics events yet' : 'No events match these filters'}</h3>
            <p>
              {events.length === 0
                ? 'Start capturing and use the app. Events sent to Mixpanel, CleverTap, AppsFlyer, PostHog, Firebase, Amplitude, Segment and Google Analytics appear here. If you decrypt only selected hosts, add the SDK hosts.'
                : 'Clear a filter to see more.'}
            </p>
          </div>
        )}
        {rows.map((e) => (
          <div key={e.id} role="option" aria-selected={selectedId === e.id} className={`trow arow ${selectedId === e.id ? 'sel' : ''}`} onClick={() => setSelectedId(e.id)}>
            <span className="c-time dim">{formatClock(e.time)}</span>
            <span className="ptag" style={{ background: PROVIDERS[e.provider].color }}>{PROVIDERS[e.provider].name}</span>
            <span className="aname" title={e.name}>
              {e.kind !== 'event' && <i className={`akind ${e.kind}`}>{e.kind}</i>}
              {e.name}
            </span>
            <span className="dim">{Object.keys(e.props).length} {Object.keys(e.props).length === 1 ? 'property' : 'properties'}</span>
          </div>
        ))}
      </div>
    </div>
  );

  const detail = selected && (
    <div className="detail">
      <div className="detail-head">
        <div>
          <h3>{selected.name}</h3>
          <p className="dim">
            {PROVIDERS[selected.provider].name} · {selected.host} · {formatClock(selected.time)}
            {selected.status !== undefined ? ` · HTTP ${selected.status}` : ''}
          </p>
        </div>
        <div className="grow" />
        <button className="btn sm" onClick={() => void window.gatekeeper.copy(JSON.stringify({ event: selected.name, properties: selected.props }, null, 2))}>
          <Icon name="copy" size={13} /> Copy
        </button>
        <button className="icon-btn" onClick={() => setSelectedId(null)} aria-label="Close">
          <Icon name="x" size={14} />
        </button>
      </div>
      <div className="detail-body">
        {Object.keys(selected.props).length === 0 ? <p className="hint">No properties.</p> : <JsonTree text={JSON.stringify(selected.props)} />}
      </div>
    </div>
  );

  return (
    <div className="page analytics">
      <div className="toolbar">
        <div className="searchbox">
          <Icon name="search" size={14} />
          <input placeholder="Filter by event name or property" value={query} onChange={(e) => setQuery(e.target.value)} spellCheck={false} />
          {query && (
            <button className="icon-btn sm" onClick={() => setQuery('')} aria-label="Clear filter">
              <Icon name="x" size={12} />
            </button>
          )}
        </div>
        {(Object.keys(PROVIDERS) as ProviderId[]).filter((p) => counts.has(p) || providers.includes(p)).map((p) => (
          <button key={p} className={providers.includes(p) ? 'chip on' : 'chip'} onClick={() => toggle(p)} title={`Show only ${PROVIDERS[p].name}`}>
            <i className="pdot" style={{ background: PROVIDERS[p].color }} /> {PROVIDERS[p].name} {counts.get(p) ?? 0}
          </button>
        ))}
        <div className="grow" />
        <button className={showRaw ? 'chip on' : 'chip'} onClick={() => setShowRaw(!showRaw)} title="Show SDK calls that carry no readable event (heartbeats, attribution, encrypted batches)">
          SDK housekeeping
        </button>
        <button className="btn sm" onClick={async () => {
          const r = await window.gatekeeper.saveText('gatekeeper-analytics.json', JSON.stringify(rows.map((e) => ({ time: new Date(e.time).toISOString(), provider: e.provider, name: e.name, kind: e.kind, properties: e.props })), null, 2));
          if (r.ok) t.toast('Events saved');
        }} disabled={rows.length === 0}>
          <Icon name="download" size={14} /> Export
        </button>
      </div>
      <SplitPane pct={prefs.splitPct} onChange={(splitPct) => update({ splitPct })} showRight={!!selected} left={list} right={detail} />
      <footer className="statusbar">
        <span>{rows.length} {rows.length === 1 ? 'event' : 'events'}{rows.length !== visible.length ? ` of ${visible.length}` : ''}</span>
        <span>{counts.size} {counts.size === 1 ? 'SDK' : 'SDKs'} seen</span>
        <span className="grow" />
        <span>Read from the traffic the SDKs send. Needs HTTPS capture.</span>
      </footer>
    </div>
  );
};
