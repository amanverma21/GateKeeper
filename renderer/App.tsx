import { useEffect, useMemo, useRef, useState } from 'react';
import type { MockRule, TrafficEntry } from '../shared/types';
import { useGateKeeper } from './hooks/useGateKeeper';
import { usePrefs } from './lib/prefs';
import { Sidebar, type Page } from './components/Sidebar';
import { TrafficPage } from './components/TrafficPage';
import { MocksPage } from './components/MocksPage';
import { ConsolePage } from './components/ConsolePage';
import { AnalyticsPage } from './components/AnalyticsPage';
import { NetworkPage } from './components/NetworkPage';
import { EmulatorPanel } from './components/EmulatorPanel';
import { Icon } from './components/Icon';
import { SettingsPage } from './components/SettingsPage';
import { MockEditor } from './components/MockEditor';
import { Composer } from './components/Composer';
import { CommandPalette, type Command } from './components/CommandPalette';
import { Activity, ShortcutsOverlay, Toasts } from './components/Overlays';
import { blankMock, mockFromEntry, mod, toHar } from './lib/utils';
import { applyTheme, THEMES } from './lib/themes';

const TITLES: Record<Page, string> = { traffic: 'Traffic', console: 'Console', analytics: 'Analytics', mocks: 'Mocks', network: 'Network conditions', settings: 'Settings' };

export const App = () => {
  const t = useGateKeeper();
  const { prefs, update, reset } = usePrefs();
  const [page, setPage] = useState<Page>('traffic');
  const [editing, setEditing] = useState<MockRule | null>(null);
  const [replaying, setReplaying] = useState<TrafficEntry | null>(null);
  const [palette, setPalette] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  const [selectedSerial, setSelectedSerial] = useState('');
  const [emulators, setEmulators] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    applyTheme(prefs.theme, prefs.accent);
    if (prefs.theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = () => applyTheme('system', prefs.accent);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [prefs.theme, prefs.accent]);

  const online = useMemo(() => t.devices.filter((d) => d.state === 'device'), [t.devices]);
  const serial = online.some((d) => d.serial === selectedSerial) ? selectedSerial : online[0]?.serial ?? '';
  const connected = !!t.status?.connectedSerial;
  const isMac = window.gatekeeper.platform === 'darwin';

  const exportHar = async () => {
    if (t.traffic.length === 0) return t.toast('Nothing to export yet', 'error');
    const r = await window.gatekeeper.saveText('gatekeeper-capture.har', toHar(t.traffic));
    if (r.ok) t.toast('HAR saved');
  };

  const toggleCapture = () => {
    if (t.busy) return;
    if (connected) void t.disconnect();
    else if (t.canCapture(serial)) void t.connect(serial);
  };

  const focusSearch = () => {
    setPage('traffic');
    window.setTimeout(() => searchRef.current?.focus(), 30);
  };

  const commands: Command[] = [
    { id: 'toggle', label: connected ? 'Stop capturing and restore device' : 'Start capturing', icon: connected ? 'stop' : 'play', keys: `${mod()}↵`, run: toggleCapture },
    { id: 'traffic', label: 'Go to Traffic', icon: 'activity', keys: `${mod()}1`, run: () => setPage('traffic') },
    { id: 'console', label: 'Go to Console', icon: 'terminal', keys: `${mod()}2`, run: () => setPage('console') },
    { id: 'analytics', label: 'Go to Analytics', icon: 'chart', keys: `${mod()}3`, run: () => setPage('analytics') },
    { id: 'mocks', label: 'Go to Mocks', icon: 'layers', keys: `${mod()}4`, run: () => setPage('mocks') },
    { id: 'network', label: 'Go to Network conditions', icon: 'gauge', keys: `${mod()}5`, run: () => setPage('network') },
    { id: 'settings', label: 'Go to Settings', icon: 'sliders', keys: `${mod()}6`, run: () => setPage('settings') },
    { id: 'filter', label: 'Filter traffic', icon: 'search', keys: `${mod()}F`, run: focusSearch },
    { id: 'clear', label: 'Clear traffic', icon: 'trash', keys: `${mod()}L`, run: t.clear },
    { id: 'har', label: 'Export traffic as HAR', icon: 'download', keys: `${mod()}E`, run: () => void exportHar() },
    { id: 'pause', label: t.paused ? 'Resume capture' : 'Pause capture', icon: t.paused ? 'play' : 'pause', hint: 'stop recording new calls', run: () => t.setPaused(!t.paused) },
    { id: 'newmock', label: 'New mock', icon: 'plus', run: () => setEditing(blankMock()) },
    { id: 'hidelocal', label: prefs.hideLocal ? 'Show local traffic (Metro, localhost)' : 'Hide local traffic', icon: 'eye', run: () => update({ hideLocal: !prefs.hideLocal }) },
    { id: 'online', label: 'Network: Online', icon: 'gauge', hint: 'no throttling', run: () => void t.setConditions({ preset: 'online', latencyMs: 0, failRate: 0 }) },
    { id: 'slow3g', label: 'Network: Slow 3G', icon: 'gauge', hint: '800 ms', run: () => void t.setConditions({ preset: 'slow3g', latencyMs: 800, failRate: 0 }) },
    { id: 'offline', label: 'Network: Offline', icon: 'gauge', hint: 'drop every call', run: () => void t.setConditions({ preset: 'offline', latencyMs: 0, failRate: 0 }) },
    ...THEMES.map((th) => ({ id: `theme-${th.id}`, label: `Theme: ${th.label}`, icon: 'eye', run: () => update({ theme: th.id }) })),
    { id: 'cert', label: 'Install certificate on device', icon: 'shield', run: () => serial && void t.installCA(serial) },
    { id: 'shortcuts', label: 'Keyboard shortcuts', icon: 'code', keys: '?', run: () => setShortcuts(true) },
  ];

  const commandsRef = useRef(commands);
  commandsRef.current = commands;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const m = e.metaKey || e.ctrlKey;
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName);
      const run = (id: string) => {
        e.preventDefault();
        commandsRef.current.find((c) => c.id === id)?.run();
      };
      if (m && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((p) => !p); }
      else if (m && e.key === 'Enter') run('toggle');
      else if (m && e.key.toLowerCase() === 'f') run('filter');
      else if (m && e.key.toLowerCase() === 'l') run('clear');
      else if (m && e.key.toLowerCase() === 'e') run('har');
      else if (m && ['1', '2', '3', '4', '5', '6'].includes(e.key)) run(['traffic', 'console', 'analytics', 'mocks', 'network', 'settings'][Number(e.key) - 1]);
      else if (!typing && !m && e.key === '/') run('filter');
      else if (!typing && !m && e.key === '?') { e.preventDefault(); setShortcuts(true); }
      else if (e.key === 'Escape') { setPalette(false); setShortcuts(false); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!t.ready) return <div className="boot">Starting GateKeeper…</div>;

  const cond = t.status?.conditions;
  return (
    <div className={`app ${isMac ? 'mac' : ''}`} data-density={prefs.density} style={{ '--sidebar-w': `${prefs.sidebarWidth}px` } as React.CSSProperties}>
      <Sidebar
        t={t}
        page={page}
        setPage={setPage}
        collapsed={prefs.sidebarCollapsed}
        toggleCollapsed={() => update({ sidebarCollapsed: !prefs.sidebarCollapsed })}
        width={prefs.sidebarWidth}
        setWidth={(w) => update({ sidebarWidth: w })}
        serial={serial}
        setSerial={setSelectedSerial}
        online={online}
        connected={connected}
        openPalette={() => setPalette(true)}
      />
      <div className="content">
        <header className="pagehead drag">
          <h1>{TITLES[page]}</h1>
          <div className="grow" />
          {cond && cond.preset !== 'online' && (
            <button className="chip warn nodrag" onClick={() => setPage('network')} title="Network throttling is on">
              Throttled: {cond.preset}
            </button>
          )}
          <button className={emulators ? 'btn sm nodrag on' : 'btn sm nodrag'} onClick={() => setEmulators(!emulators)} aria-pressed={emulators} title="Start or create an emulator">
            <Icon name="phone" size={13} /> Emulators
          </button>
          {t.status?.running && (
            <span className="live nodrag" title={t.status.proxyAddress}>
              <i /> Proxy on :{t.status.port}
            </span>
          )}
        </header>
        <main className="main">
          {page === 'traffic' && (
            <TrafficPage
              t={t}
              prefs={prefs}
              update={update}
              mocks={t.mocks}
              serial={serial}
              connected={connected}
              searchRef={searchRef}
              onMock={(e) => setEditing(mockFromEntry(e))}
              onReplay={setReplaying}
              onExport={() => void exportHar()}
            />
          )}
          {page === 'console' && <ConsolePage t={t} serial={serial} />}
          {page === 'analytics' && <AnalyticsPage t={t} prefs={prefs} update={update} />}
          {page === 'mocks' && <MocksPage t={t} onEdit={setEditing} />}
          {page === 'network' && <NetworkPage t={t} />}
          {page === 'settings' && <SettingsPage t={t} prefs={prefs} update={update} resetPrefs={reset} serial={serial} showShortcuts={() => setShortcuts(true)} />}
        </main>
      </div>
      {emulators && <EmulatorPanel t={t} onClose={() => setEmulators(false)} />}

      <Activity steps={t.steps} onClose={t.clearSteps} />
      <Toasts toasts={t.toasts} />
      {editing && (
        <MockEditor
          rule={editing}
          onCancel={() => setEditing(null)}
          onSave={async (r) => {
            await t.saveMock(r);
            setEditing(null);
            t.toast('Mock saved');
          }}
        />
      )}
      {replaying && <Composer entry={replaying} onSend={t.replay} onClose={() => setReplaying(null)} />}
      {palette && <CommandPalette commands={commands} onClose={() => setPalette(false)} />}
      {shortcuts && <ShortcutsOverlay onClose={() => setShortcuts(false)} />}
    </div>
  );
};
