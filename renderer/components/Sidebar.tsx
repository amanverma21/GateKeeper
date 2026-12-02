import type { DeviceInfo } from '../../shared/types';
import type { useGateKeeper } from '../hooks/useGateKeeper';
import { Icon } from './Icon';
import { mod } from '../lib/utils';

export type Page = 'traffic' | 'mocks' | 'network' | 'settings';
type T = ReturnType<typeof useGateKeeper>;

interface Props {
  t: T;
  page: Page;
  setPage: (p: Page) => void;
  collapsed: boolean;
  toggleCollapsed: () => void;
  serial: string;
  setSerial: (s: string) => void;
  online: DeviceInfo[];
  connected: boolean;
  openPalette: () => void;
}

export const Sidebar = ({ t, page, setPage, collapsed, toggleCollapsed, serial, setSerial, online, connected, openPalette }: Props) => {
  const st = t.status;
  const conditionsActive = st && st.conditions.preset !== 'online';
  const trustWarn = connected && st?.httpsTrusted === false;
  const items: { id: Page; label: string; icon: string; badge?: string | number; warn?: boolean }[] = [
    { id: 'traffic', label: 'Traffic', icon: 'activity', badge: t.traffic.length || undefined },
    { id: 'mocks', label: 'Mocks', icon: 'layers', badge: t.mocks.filter((m) => m.enabled).length || undefined },
    { id: 'network', label: 'Network', icon: 'gauge', badge: conditionsActive ? st!.conditions.preset : undefined, warn: !!conditionsActive },
    { id: 'settings', label: 'Settings', icon: 'sliders' },
  ];

  return (
    <aside className={collapsed ? 'sidebar collapsed' : 'sidebar'}>
      <div className="sidebar-top drag">
        <div className="brand nodrag">
          <img src="./icon.png" alt="" width={22} height={22} />
          {!collapsed && <span>GateKeeper</span>}
        </div>
      </div>

      <section className="device">
        {!collapsed && <label className="eyebrow">Device</label>}
        {!collapsed && (
          <select className="field" value={serial} disabled={connected || online.length === 0} onChange={(e) => setSerial(e.target.value)} aria-label="Device">
            {online.length === 0 && <option value="">No device found</option>}
            {online.map((d) => (
              <option key={d.serial} value={d.serial}>
                {d.model} · {d.platform === 'ios' ? `iOS Simulator${d.detail ? ` ${d.detail.replace(/^iOS /, '')}` : ''}` : d.serial}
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
      </div>
    </aside>
  );
};
