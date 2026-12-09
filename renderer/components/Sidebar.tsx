import type { DeviceInfo } from '../../shared/types';
import type { useGateKeeper } from '../hooks/useGateKeeper';
import { useMemo } from 'react';
import { HostPicker } from './HostPicker';
import { Icon } from './Icon';
import { mod } from '../lib/utils';

const SIDEBAR_MIN = 200;
const SIDEBAR_MAX = 420;

export type Page = 'traffic' | 'console' | 'analytics' | 'mocks' | 'network' | 'settings';

const SDK_HOSTS = [
  { label: 'analytics SDK hosts', hosts: ['*.mixpanel.com', '*.wzrkt.com', '*.clevertap-prod.com', '*.appsflyer.com', '*.appsflyersdk.com', '*.posthog.com', 'app-measurement.com', '*.amplitude.com', 'api.segment.io'] },
];
type T = ReturnType<typeof useGateKeeper>;

interface Props {
  t: T;
  page: Page;
  setPage: (p: Page) => void;
  collapsed: boolean;
  toggleCollapsed: () => void;
  width: number;
  setWidth: (w: number) => void;
  serial: string;
  setSerial: (s: string) => void;
  online: DeviceInfo[];
  connected: boolean;
  openPalette: () => void;
}

export const Sidebar = ({ t, page, setPage, collapsed, toggleCollapsed, width, setWidth, serial, setSerial, online, connected, openPalette }: Props) => {
  const st = t.status;
  const conditionsActive = st && st.conditions.preset !== 'online';
  const trustWarn = connected && st?.httpsTrusted === false;
  const items: { id: Page; label: string; icon: string; badge?: string | number; warn?: boolean }[] = [
    { id: 'traffic', label: 'Traffic', icon: 'activity', badge: t.traffic.length || undefined },
    { id: 'console', label: 'Console', icon: 'terminal' },
    { id: 'analytics', label: 'Analytics', icon: 'chart' },
    { id: 'mocks', label: 'Mocks', icon: 'layers', badge: t.mocks.filter((m) => m.enabled).length || undefined },
    { id: 'network', label: 'Network', icon: 'gauge', badge: conditionsActive ? st!.conditions.preset : undefined, warn: !!conditionsActive },
    { id: 'settings', label: 'Settings', icon: 'sliders' },
  ];

  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startW = width;
    document.body.classList.add('resizing');
    const move = (ev: PointerEvent) => setWidth(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, startW + ev.clientX - startX)));
    const up = () => {
      document.body.classList.remove('resizing');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const fullName = (d: DeviceInfo) => `${d.model} · ${d.platform === 'ios' ? `iOS Simulator${d.detail ? ` ${d.detail.replace(/^iOS /, '')}` : ''}` : d.serial}`;
  const scopeMode = st?.scopeMode ?? 'all';
  const scopeHosts = st?.scopeHosts ?? [];
  const hostItems = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of t.traffic) m.set(e.host.replace(/:\d+$/, ''), (m.get(e.host.replace(/:\d+$/, '')) ?? 0) + 1);
    for (const h of st?.otherHosts ?? []) if (!m.has(h)) m.set(h, 0);
    return [...m.entries()].map(([host, count]) => ({ host, count: count || undefined }));
  }, [t.traffic, st?.otherHosts]);

  const current = online.find((d) => d.serial === serial);

  return (
    <aside className={collapsed ? 'sidebar collapsed' : 'sidebar'}>
      {!collapsed && <div className="sidebar-grip" onPointerDown={startResize} onDoubleClick={() => setWidth(260)} role="separator" aria-orientation="vertical" title="Drag to resize, double-click to reset" />}
      <div className="sidebar-top drag">
        <div className="brand nodrag">
          <img src="./icon.png" alt="" width={22} height={22} />
          {!collapsed && <span>GateKeeper</span>}
        </div>
      </div>

      <section className="device">
        {!collapsed && <label className="eyebrow">Device</label>}
        {!collapsed && (
          <select className="field" value={serial} disabled={connected || online.length === 0} onChange={(e) => setSerial(e.target.value)} aria-label="Device" title={current ? fullName(current) : undefined}>
            {online.length === 0 && <option value="">No device found</option>}
            {online.map((d) => (
              <option key={d.serial} value={d.serial}>
                {fullName(d)}
              </option>
            ))}
          </select>
        )}
        <div className={`state ${connected ? (trustWarn ? 'warn' : 'live') : 'off'}`}>
          <i />
          {!collapsed && <span>{connected ? (trustWarn ? 'Capturing · cert not trusted' : 'Capturing') : online.length ? 'Ready' : 'Waiting for a device'}</span>}
        </div>
        {connected ? (
          <button className="btn danger block" disabled={t.busy} onClick={() => void t.disconnect()} title={`Stop and restore the device (${mod()}↵)`}>
            <Icon name="stop" size={13} fill />
            {!collapsed && 'Stop & restore'}
          </button>
        ) : (
          <button className="btn primary block" disabled={t.busy || !t.canCapture(serial)} onClick={() => void t.connect(serial)} title={`Start capturing (${mod()}↵)`}>
            <Icon name="play" size={13} fill />
            {!collapsed && (t.busy ? 'Working…' : 'Start capturing')}
          </button>
        )}
        {trustWarn && !collapsed && (
          <button className="btn block" disabled={t.busy} onClick={() => t.installCA(st!.connectedSerial!)}>
            <Icon name="shield" size={13} /> Install certificate
          </button>
        )}
      </section>

      {!collapsed && (
        <section className="scope">
          <label className="eyebrow">Decrypt HTTPS</label>
          <div className="seg" role="group" aria-label="Which hosts to decrypt">
            <button className={scopeMode === 'all' ? 'on' : ''} onClick={() => t.setScope('all', scopeHosts)}>All hosts</button>
            <button className={scopeMode === 'selected' ? 'on' : ''} onClick={() => t.setScope('selected', scopeHosts)}>Selected</button>
          </div>
          {scopeMode === 'selected' && (
            <HostPicker
              label="Hosts"
              items={hostItems}
              selected={scopeHosts}
              onChange={(hosts) => t.setScope('selected', hosts)}
              allowAdd
              presets={SDK_HOSTS}
              allLabel="none yet"
              note="Every other host is passed through untouched, so browsers and other apps keep working. Applies the next time you start capturing."
            />
          )}
          <p className="hint">{scopeMode === 'all' ? 'Every HTTPS call is decrypted. On the iOS Simulator this also affects browsers on this Mac.' : scopeHosts.length === 0 ? 'Pick at least one host; until then everything is decrypted.' : `Only ${scopeHosts.length} host${scopeHosts.length === 1 ? '' : 's'} decrypted.`}</p>
        </section>
      )}

      <nav className="nav">
        {items.map((i) => (
          <button key={i.id} className={page === i.id ? 'navitem active' : 'navitem'} onClick={() => setPage(i.id)} title={i.label}>
            <Icon name={i.icon} />
            {!collapsed && <span className="label">{i.label}</span>}
            {!collapsed && i.badge !== undefined && <span className={i.warn ? 'badge warn' : 'badge'}>{i.badge}</span>}
          </button>
        ))}
      </nav>

      <div className="sidebar-foot">
        <button className="navitem" onClick={openPalette} title="Command palette">
          <Icon name="search" />
          {!collapsed && (
            <>
              <span className="label">Commands</span>
              <kbd>{mod()}K</kbd>
            </>
          )}
        </button>
        <button className="navitem" onClick={toggleCollapsed} title="Collapse sidebar">
          <Icon name="sidebar" />
          {!collapsed && <span className="label">Collapse</span>}
        </button>
        {t.update?.available && (
          <button className="navitem update" onClick={() => setPage('settings')} title={`Version ${t.update.latest} is available`}>
            <Icon name="download" />
            {!collapsed && <span className="label">Update to {t.update.latest}</span>}
          </button>
        )}
        {!collapsed && t.version && <div className="version">GateKeeper v{t.version}</div>}
      </div>
    </aside>
  );
};
