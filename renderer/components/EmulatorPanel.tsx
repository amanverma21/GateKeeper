import { useCallback, useEffect, useState } from 'react';
import type { CreateChoices, EmulatorInfo, EmulatorList } from '../../shared/types';
import type { useGateKeeper } from '../hooks/useGateKeeper';
import { Icon } from './Icon';

type T = ReturnType<typeof useGateKeeper>;
type Platform = 'android' | 'ios';

interface Props {
  t: T;
  onClose: () => void;
}

const PLATFORM_LABEL: Record<Platform, string> = { android: 'Android', ios: 'iOS Simulator' };

export const EmulatorPanel = ({ t, onClose }: Props) => {
  const [list, setList] = useState<EmulatorList | null>(null);
  const [working, setWorking] = useState<string>('');
  const [creating, setCreating] = useState<Platform | null>(null);
  const [deviceId, setDeviceId] = useState('');
  const [name, setName] = useState('');
  const [needsDownload, setNeedsDownload] = useState<{ label: string; size: string } | null>(null);

  const refresh = useCallback(async () => setList(await window.gatekeeper.listEmulators()), []);

  useEffect(() => {
    void refresh();
    const id = window.setInterval(() => void refresh(), 4000);
    return () => window.clearInterval(id);
  }, [refresh]);

  const boot = async (e: EmulatorInfo) => {
    setWorking(e.id);
    const r = await window.gatekeeper.bootEmulator(e.platform, e.id);
    if (r.ok) t.toast(`Starting ${e.name}. It appears in the device list when ready.`);
    else t.toast(r.error ?? 'Could not start it', 'error');
    await refresh();
    window.setTimeout(() => setWorking((w) => (w === e.id ? '' : w)), 25000);
  };

  const stop = async (e: EmulatorInfo) => {
    setWorking(e.id);
    const r = await window.gatekeeper.stopEmulator(e.platform, e.id);
    if (!r.ok) t.toast(r.error ?? 'Could not stop it', 'error');
    await refresh();
    setWorking('');
  };

  const openCreate = (p: Platform, choices: CreateChoices) => {
    setCreating(creating === p ? null : p);
    setDeviceId(choices.devices[0]?.id ?? '');
    setName('');
    setNeedsDownload(null);
  };

  const create = async (p: Platform, allowDownload = false) => {
    setWorking('create');
    const r = await window.gatekeeper.createEmulator({ platform: p, deviceId, name: name.trim() || undefined, allowDownload });
    setWorking('');
    if (r.needsDownload) {
      setNeedsDownload(r.needsDownload);
      return;
    }
    if (r.ok) {
      t.toast(`Created ${r.name}`);
      setCreating(null);
      setNeedsDownload(null);
      await refresh();
    } else {
      t.toast(r.error ?? 'Could not create it', 'error');
    }
  };

  const section = (p: Platform) => {
    if (!list) return null;
    const items = p === 'android' ? list.android : list.ios;
    const issue = p === 'android' ? list.androidIssue : list.iosIssue;
    const choices = list.create[p];
    return (
      <section className="emu-sec" key={p}>
        <div className="emu-head">
          <h3>{PLATFORM_LABEL[p]}</h3>
          {choices.available && (
            <button className="btn sm ghost" onClick={() => openCreate(p, choices)} aria-expanded={creating === p}>
              <Icon name="plus" size={13} /> New
            </button>
          )}
        </div>

        {creating === p && (
          <div className="emu-create">
            <label className="lbl">Device</label>
            <select className="field" value={deviceId} onChange={(e) => setDeviceId(e.target.value)}>
              {choices.devices.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
            <label className="lbl">Name (optional)</label>
            <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Automatic" spellCheck={false} />
            <p className="hint">
              {p === 'android'
                ? choices.image
                  ? `Uses ${choices.image}, already installed.`
                  : `No system image is installed yet. ${choices.downloadLabel} (about ${choices.downloadSize}) will be downloaded once.`
                : choices.runtime
                  ? `Uses ${choices.runtime}.`
                  : ''}
            </p>
            {needsDownload && (
              <p className="emu-warn">
                Download {needsDownload.label} from Google, about {needsDownload.size}? This accepts the Android SDK license and can take several minutes.
              </p>
            )}
            <div className="row-actions">
              {needsDownload ? (
                <button className="btn sm primary" disabled={working === 'create'} onClick={() => void create(p, true)}>
                  <Icon name="download" size={13} /> {working === 'create' ? 'Downloading…' : 'Download and create'}
                </button>
              ) : (
                <button className="btn sm primary" disabled={working === 'create' || !deviceId} onClick={() => void create(p)}>
                  {working === 'create' ? 'Creating…' : 'Create'}
                </button>
              )}
              <button className="btn sm ghost" onClick={() => setCreating(null)}>Cancel</button>
            </div>
          </div>
        )}

        {issue && <p className="emu-warn">{issue}</p>}
        {!issue && items.length === 0 && (
          <div className="emu-empty">
            <p>No {PLATFORM_LABEL[p]} {p === 'android' ? 'emulators' : 'simulators'} yet.</p>
            {choices.available ? (
              <button className="btn sm primary" onClick={() => openCreate(p, choices)}>
                <Icon name="plus" size={13} /> Create one
              </button>
            ) : (
              choices.note && <p className="hint">{choices.note}</p>
            )}
          </div>
        )}
        {choices.note && items.length > 0 && !choices.available && <p className="hint">{choices.note}</p>}

        <ul className="emu-list">
          {items.map((e) => (
            <li key={e.id} className={e.running ? 'emu on' : 'emu'}>
              <Icon name="phone" size={16} />
              <div className="emu-meta">
                <b>{e.name}</b>
                <span>{e.running ? 'Running' : e.detail}</span>
              </div>
              {e.running ? (
                <button className="btn sm ghost" disabled={working === e.id} onClick={() => void stop(e)} title="Shut it down">
                  <Icon name="stop" size={12} fill /> Stop
                </button>
              ) : (
                <button className="btn sm" disabled={!!working && working === e.id} onClick={() => void boot(e)}>
                  <Icon name="play" size={12} fill /> {working === e.id ? 'Starting…' : 'Start'}
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>
    );
  };

  return (
    <aside className="drawer" aria-label="Emulators">
      <header className="drawer-head">
        <h2>Emulators</h2>
        <div className="grow" />
        <button className="iconbtn" onClick={() => void refresh()} title="Refresh" aria-label="Refresh">
          <Icon name="refresh" size={14} />
        </button>
        <button className="iconbtn" onClick={onClose} title="Close" aria-label="Close panel">
          <Icon name="x" size={15} />
        </button>
      </header>
      <div className="drawer-body">
        {!list && <p className="hint">Looking for emulators…</p>}
        {list && section('android')}
        {list && list.iosSupported && section('ios')}
      </div>
    </aside>
  );
};
