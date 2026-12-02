import type { useGateKeeper } from '../hooks/useGateKeeper';
import { Icon } from './Icon';
import { mod } from '../lib/utils';

type T = ReturnType<typeof useGateKeeper>;

const Step = ({ ok, title, hint, action }: { ok: boolean; title: string; hint: string; action?: React.ReactNode }) => (
  <li className={ok ? 'step ok' : 'step'}>
    <span className="mark">{ok ? <Icon name="check" size={14} /> : <i />}</span>
    <div className="grow">
      <b>{title}</b>
      <p>{hint}</p>
      {action}
    </div>
  </li>
);

export const EmptyHero = ({ t, serial }: { t: T; serial: string }) => {
  const trusted = !!serial && (!!t.status?.trustedSerials?.includes(serial) || (t.status?.connectedSerial === serial && t.status?.httpsTrusted === true));
  return (
    <div className="hero">
      <img src="./icon.png" alt="" width={64} height={64} />
      <h1>See every API call from your emulator or simulator</h1>
      <p className="sub">No URL changes. No app changes. One click on, one click off.</p>
      <ul className="steps">
        <Step
          ok={t.adbFound || !!serial}
          title="Android tools"
          hint={t.adbFound ? t.adbPath : 'GateKeeper needs adb to talk to your emulator or phone. It was not found on this computer.'}
          action={
            !t.adbFound && (
              <button className="btn sm stepbtn" disabled={t.busy} onClick={() => void t.downloadAdb()}>
                <Icon name="download" size={14} /> {t.busy ? 'Downloading…' : 'Download automatically (about 12 MB)'}
              </button>
            )
          }
        />
        <Step
          ok={!!serial}
          title="Emulator, simulator or phone"
          hint={serial ? `Ready: ${serial}` : t.iosIssue && !t.adbFound ? t.iosIssue : t.adbFound ? 'Start an Android emulator or an iOS Simulator, or plug in an Android phone with USB debugging on. It shows up here by itself.' : 'Needs the Android tools first.'}
        />
        <Step ok={trusted} title="Certificate" hint={trusted ? 'This device already trusts GateKeeper.' : 'Installed for you the first time you start capturing.'} />
      </ul>
      <button className="btn primary lg" disabled={t.busy || !t.canCapture(serial)} onClick={() => void t.connect(serial)}>
        <Icon name="play" size={14} fill /> {t.busy ? 'Working…' : 'Start capturing'}
      </button>
      <p className="fine">
        <kbd>{mod()}</kbd> <kbd>↵</kbd> starts and stops · Stopping restores the device. Quitting GateKeeper does the same.
      </p>
    </div>
  );
};
