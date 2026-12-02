import { useState } from 'react';
import type { useGateKeeper } from '../hooks/useGateKeeper';
import type { Density, Prefs } from '../lib/prefs';
import { Icon } from './Icon';
import { ACCENTS, THEMES } from '../lib/themes';
import { formatSize } from '../lib/utils';

type T = ReturnType<typeof useGateKeeper>;

interface Props {
  t: T;
  prefs: Prefs;
  update: (p: Partial<Prefs>) => void;
  resetPrefs: () => void;
  serial: string;
  showShortcuts: () => void;
}

export const SettingsPage = ({ t, prefs, update, resetPrefs, serial, showShortcuts }: Props) => {
  const [adb, setAdb] = useState(t.adbPath);
  const mcpCommand = `claude mcp add --transport http gatekeeper ${t.mcp?.url ?? ''} --header "Authorization: Bearer ${t.mcp?.token ?? ''}"`;
  const mcpJson = JSON.stringify({ mcpServers: { gatekeeper: { type: 'http', url: t.mcp?.url ?? '', headers: { Authorization: `Bearer ${t.mcp?.token ?? ''}` } } } });
  const trusted = !!serial && (!!t.status?.trustedSerials?.includes(serial) || (t.status?.connectedSerial === serial && t.status?.httpsTrusted === true));
  return (
    <div className="page">
      <div className="scroll pad narrow">
        <h2 className="pagetitle">Settings</h2>

        <section className="panel">
          <h3>Appearance</h3>
          <label className="lbl">Theme</label>
          <div className="themes" role="radiogroup" aria-label="Theme">
            {THEMES.map((th) => (
              <button key={th.id} role="radio" aria-checked={prefs.theme === th.id} className={prefs.theme === th.id ? 'theme on' : 'theme'} onClick={() => update({ theme: th.id })}>
                <div className="sw" style={{ background: th.swatch[1] }}>
                  <i style={{ background: th.swatch[0] }} />
                  <b>
                    <em style={{ background: th.swatch[2], width: '70%' }} />
                    <em style={{ background: th.swatch[2], opacity: 0.5, width: '45%' }} />
                  </b>
                </div>
                <span>{th.label}</span>
              </button>
            ))}
          </div>
          <label className="lbl">Accent color</label>
          <div className="accents" role="radiogroup" aria-label="Accent color">
            {ACCENTS.map((a) => (
              <button key={a.id} role="radio" aria-checked={prefs.accent === a.id} aria-label={a.label} title={a.label} className={prefs.accent === a.id ? 'accent-dot on' : 'accent-dot'} style={{ background: a.dark }} onClick={() => update({ accent: a.id })} />
            ))}
          </div>
          <label className="lbl">Row density</label>
          <div className="seg">
            {(['compact', 'standard', 'comfortable'] as Density[]).map((d) => (
              <button key={d} className={prefs.density === d ? 'on' : ''} onClick={() => update({ density: d })}>
                {d}
              </button>
            ))}
          </div>
          <label className="check">
            <input type="checkbox" checked={prefs.hideLocal} onChange={(e) => update({ hideLocal: e.target.checked })} />
            Hide local traffic (Metro, localhost, 10.0.2.2) by default
          </label>
          <div className="row-actions">
            <button className="btn sm" onClick={resetPrefs}>Reset layout</button>
            <button className="btn sm" onClick={showShortcuts}>Keyboard shortcuts</button>
          </div>
        </section>

        <section className="panel">
          <h3>Android tools</h3>
          <label className="lbl">adb path</label>
          <div className="row-inputs">
            <input className="field mono grow" value={adb} onChange={(e) => setAdb(e.target.value)} placeholder="Auto-detected" spellCheck={false} />
            <button className="btn" onClick={() => void t.changeAdbPath(adb.trim())}>Save</button>
          </div>
          <p className="hint">{t.adbFound ? `Using ${t.adbPath}` : 'adb was not found. Download it below, install Android Studio, or set the path above.'}</p>
          {!t.adbFound && (
            <div className="row-actions">
              <button className="btn sm" disabled={t.busy} onClick={() => void t.downloadAdb()}>
                <Icon name="download" size={14} /> Download Android tools
              </button>
            </div>
          )}
        </section>

        <section className="panel">
          <h3>AI assistant (MCP)</h3>
          <p className="hint">Let Claude or another MCP client drive GateKeeper: read traffic, create mocks, connect devices, tap through the app. It only listens on this computer and needs the access token in the command below.</p>
          <div className="row-actions">
            <button className={t.mcp?.enabled ? 'btn sm primary' : 'btn sm'} onClick={() => void t.setMcpEnabled(!t.mcp?.enabled)}>
              {t.mcp?.enabled ? 'On' : 'Off'}
            </button>
            <span className="hint">{t.mcp?.running ? `Running at ${t.mcp.url}` : t.mcp?.error ? `Could not start: ${t.mcp.error}` : 'Not running'}</span>
          </div>
          {t.mcp?.running && (
            <>
              <label className="lbl">Add to Claude Code</label>
              <div className="row-inputs">
                <input className="field mono grow" readOnly value={mcpCommand} onFocus={(e) => e.currentTarget.select()} />
                <button className="btn" onClick={() => { void window.gatekeeper.copy(mcpCommand); t.toast('Command copied'); }}>
                  <Icon name="copy" size={14} /> Copy
                </button>
              </div>
              <label className="lbl">Other clients (JSON config)</label>
              <div className="row-inputs">
                <input className="field mono grow" readOnly value={mcpJson} onFocus={(e) => e.currentTarget.select()} />
                <button className="btn" onClick={() => { void window.gatekeeper.copy(mcpJson); t.toast('Config copied'); }}>
                  <Icon name="copy" size={14} /> Copy
                </button>
              </div>
            </>
          )}
        </section>

        <section className="panel">
          <h3>About and updates</h3>
          <p className="hint">
            GateKeeper v{t.version || '…'}
            {t.update?.available ? ` · version ${t.update.latest} is available` : t.update?.error ? ` · could not check (${t.update.error})` : t.update ? ' · up to date' : ''}
          </p>
          {t.update?.available && t.update.notes && <pre className="notes">{t.update.notes}</pre>}
          <div className="row-actions">
            <button className="btn sm" disabled={t.checking || t.updateDl?.state === 'downloading'} onClick={() => void t.checkUpdate()}>
              <Icon name="refresh" size={14} /> {t.checking ? 'Checking…' : 'Check for updates'}
            </button>
            {t.update?.available && t.update.fileName && t.updateDl?.state !== 'done' && (
              <button className="btn sm primary" disabled={t.updateDl?.state === 'downloading'} onClick={() => void t.downloadUpdate()}>
                <Icon name="download" size={14} />{' '}
                {t.updateDl?.state === 'downloading' ? `Downloading… ${t.updateDl.percent ?? 0}%` : `Download ${t.update.latest}${t.update.size ? ` (${formatSize(t.update.size)})` : ''}`}
              </button>
            )}
            {t.updateDl?.state === 'done' && (
              <>
                <button className="btn sm primary" onClick={() => void window.gatekeeper.openUpdate()}>Open installer</button>
                <button className="btn sm" onClick={() => void window.gatekeeper.revealUpdate()}>Show in folder</button>
              </>
            )}
            {t.update?.available && t.update.releaseUrl && (
              <button className="btn sm" onClick={() => void window.gatekeeper.openLink(t.update!.releaseUrl!)}>Release page</button>
            )}
          </div>
          {t.updateDl?.state === 'error' && <p className="hint bad">{t.updateDl.error}</p>}
          {t.updateDl?.state === 'done' && <p className="hint">Downloaded to your Downloads folder and checked against the published checksum. Quit GateKeeper, then run the installer.</p>}
          {t.update?.available && !t.update.fileName && <p className="hint">No installer for this system in that release. Use the release page.</p>}
          <label className="check">
            <input type="checkbox" checked={t.settings?.checkUpdates !== false} onChange={(e) => t.setCheckUpdates(e.target.checked)} /> Look for updates when GateKeeper starts (contacts github.com)
          </label>
        </section>

        <section className="panel">
          <h3>Certificate</h3>
          <p className="hint">
            {serial ? (trusted ? `${serial} trusts GateKeeper.` : `${serial} is not known to trust GateKeeper yet. Press Check on device.`) : 'Connect a device to manage its certificate.'}
          </p>
          <div className="row-actions">
            <button className="btn sm" disabled={!serial || t.busy} onClick={async () => {
              const found = await t.checkCA(serial);
              t.toast(found === null ? 'Could not read the device screen' : found ? 'Certificate found on the device' : 'Certificate is not on the device yet', found === null ? 'error' : 'ok');
            }}>
              <Icon name="check" size={14} /> Check on device
            </button>
            <button className="btn sm" disabled={!serial || t.busy} onClick={() => t.installCA(serial)}>
              <Icon name="shield" size={14} /> {trusted ? 'Reinstall on device' : 'Install on device'}
            </button>
            <button className="btn sm" onClick={async () => {
              const r = await window.gatekeeper.exportCA();
              if (r.ok) t.toast('Certificate saved');
            }}>
              <Icon name="download" size={14} /> Save .crt
            </button>
          </div>
          <p className="hint">Android only trusts user certificates in debuggable builds. Release builds and apps that pin certificates will refuse the connection.</p>
        </section>
      </div>
    </div>
  );
};
