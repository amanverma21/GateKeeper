import type { Adb } from './adb';
import type { StepProgress } from '../../../shared/types';
import { caCertPath } from '../../security/ca';

type Progress = (p: StepProgress) => void;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Finds the first UI node whose text/content-desc matches one of the labels
 * and taps it. Scrolls a few times when it is not on screen yet.
 */
const tapLabel = async (adb: Adb, serial: string, labels: string[], scrolls = 8): Promise<string | null> => {
  const wanted = labels.map(norm);
  let lastSig = '';
  for (let attempt = 0; attempt <= scrolls; attempt++) {
    const nodes = await adb.uiNodes(serial);
    const sig = nodes.map((n) => n.text).join('|');
    if (attempt > 0 && sig === lastSig) return null; // reached the end of the list
    lastSig = sig;
    for (const w of wanted) {
      const hit = nodes.find((n) => norm(n.text) === w || norm(n.desc) === w) ?? nodes.find((n) => norm(n.text).includes(w));
      if (hit) {
        await adb.tap(serial, hit.x, hit.y);
        await sleep(1400);
        return w;
      }
    }
    if (attempt < scrolls) {
      await adb.swipeUp(serial);
      await sleep(500);
    }
  }
  return null;
};

const hasLabel = async (adb: Adb, serial: string, labels: string[]): Promise<boolean> => {
  const nodes = await adb.uiNodes(serial);
  const wanted = labels.map(norm);
  return nodes.some((n) => wanted.some((w) => norm(n.text).includes(w) || norm(n.desc).includes(w)));
};

/** Opens Settings > User credentials and looks for GateKeeper's certificate. Returns null when the screen could not be read. */
export const isCAInstalledOnDevice = async (adb: Adb, serial: string): Promise<boolean | null> => {
  try {
    await adb.shell(serial, 'input keyevent KEYCODE_WAKEUP').catch(() => undefined);
    await adb.shell(serial, 'am start -a com.android.settings.TRUSTED_CREDENTIALS_USER');
    await sleep(1600);
    const nodes = await adb.uiNodes(serial);
    await adb.shell(serial, 'input keyevent KEYCODE_HOME').catch(() => undefined);
    if (nodes.length === 0) return null;
    return nodes.some((n) => /gatekeeper debug ca/i.test(n.text) || /gatekeeper debug ca/i.test(n.desc));
  } catch {
    return null;
  }
};

const REMOTE = '/sdcard/Download/GateKeeper-CA.crt';
const EMULATOR_PIN = '1234';

/**
 * Pushes the CA to the device and drives Android Settings to install it as a
 * user CA. Android needs the user to approve CA installs in Settings; we do
 * the navigation for them. Resolves false when manual steps are still needed.
 */
export const installCAOnDevice = async (adb: Adb, serial: string, progress: Progress, canSetPin: boolean): Promise<{ ok: boolean; error?: string }> => {
  try {
    progress({ step: 'Sending certificate to the device', state: 'running' });
    await adb.push(serial, caCertPath(), REMOTE);
    await adb.shell(serial, `am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file://${REMOTE}`).catch(() => undefined);
    progress({ step: 'Sending certificate to the device', state: 'done' });

    await adb.shell(serial, 'input keyevent KEYCODE_WAKEUP').catch(() => undefined);

    // Android only installs CA certificates when the device has a screen lock (and removing the lock later
    // deletes the installed certificates). On an emulator with none, set a PIN so the install can go ahead.
    // A real phone is never changed: the person has to set their own lock.
    let knownPin = '';
    const noLock = (await adb.shell(serial, 'locksettings get-disabled').catch(() => '')).trim() === 'true';
    if (noLock) {
      if (!canSetPin) {
        const msg = 'This phone has no screen lock. Android will not install certificates without one. Set a PIN, pattern or password in Settings > Security, then press Install again';
        progress({ step: 'Screen lock needed', detail: msg, state: 'error' });
        return { ok: false, error: msg };
      }
      const lockOut = await adb.shell(serial, `locksettings set-pin ${EMULATOR_PIN}`).catch((e: Error) => e.message);
      if (/set to|pin set|successfully/i.test(lockOut) || lockOut.trim() === '') {
        knownPin = EMULATOR_PIN;
        progress({ step: `Emulator had no screen lock; set PIN ${EMULATOR_PIN}`, detail: 'Android requires a lock to install certificates. Keep it: removing the lock also removes the certificate.', state: 'info' });
      } else {
        const msg = `Could not set a screen lock on the emulator. Set one in Settings > Security, then press Install again`;
        progress({ step: 'Screen lock needed', detail: msg, state: 'error' });
        return { ok: false, error: msg };
      }
    }
    progress({ step: 'Opening Android Settings', state: 'running' });
    await adb.shell(serial, 'am start -a android.settings.SECURITY_SETTINGS');
    await sleep(1500);
    if ((await adb.uiNodes(serial)).length === 0) {
      throw new Error('Could not read the screen. Another accessibility or UI-automation tool may be using the device; close it and try again');
    }

    // Android 14+: Security & privacy > More security & privacy > Encryption & credentials
    progress({ step: 'Finding Encryption & credentials', state: 'running' });
    let step = await tapLabel(adb, serial, ['Encryption & credentials'], 8);
    if (!step) {
      // Scroll back to the top, then go through "More security & privacy".
      for (let i = 0; i < 6; i++) await adb.shell(serial, 'input swipe 540 600 540 1900 200').catch(() => undefined);
      await tapLabel(adb, serial, ['More security & privacy', 'More security settings', 'Advanced settings'], 10);
      step = await tapLabel(adb, serial, ['Encryption & credentials', 'Encryption and credentials'], 12);
    }
    if (!step) throw new Error('Could not find "Encryption & credentials" in Settings');

    progress({ step: 'Choosing Install a certificate', state: 'running' });
    if (!(await tapLabel(adb, serial, ['Install a certificate', 'Install from storage', 'Install from SD card'], 3))) {
      throw new Error('Could not find "Install a certificate"');
    }

    progress({ step: 'Choosing CA certificate', state: 'running' });
    if (!(await tapLabel(adb, serial, ['CA certificate'], 1))) {
      throw new Error('Could not find "CA certificate"');
    }

    // Warning screen -> "Install anyway"
    await sleep(700);
    progress({ step: 'Accepting the install warning', state: 'running' });
    await tapLabel(adb, serial, ['Install anyway'], 1);

    // Screen lock prompt can appear here if the device has no lock.
    if (await hasLabel(adb, serial, ['confirm your pin', 'confirm your pattern', 'confirm your password', 'enter your pin'])) {
      if (knownPin) {
        await adb.shell(serial, `input text ${knownPin}`);
        await adb.shell(serial, 'input keyevent KEYCODE_ENTER');
        await sleep(1200);
      } else {
        progress({
          step: 'Device is asking for the screen lock',
          detail: 'Enter your emulator PIN/pattern, then GateKeeper continues.',
          state: 'info',
        });
        for (let i = 0; i < 40 && (await hasLabel(adb, serial, ['confirm your', 'enter your pin'])); i++) await sleep(1500);
      }
    }

    progress({ step: 'Picking the GateKeeper certificate file', state: 'running' });
    await sleep(900);
    let picked = await tapLabel(adb, serial, ['GateKeeper-CA.crt'], 0);
    if (!picked) {
      // Open the Downloads folder in the picker then look again.
      await tapLabel(adb, serial, ['Downloads', 'Download'], 0);
      picked = await tapLabel(adb, serial, ['GateKeeper-CA.crt'], 3);
    }
    if (!picked) throw new Error('Could not find GateKeeper-CA.crt in the file picker');

    await sleep(1200);
    const done = await hasLabel(adb, serial, ['CA certificate installed', 'certificate installed']);
    progress({ step: 'Certificate installed', detail: done ? undefined : 'Verified on the first HTTPS call.', state: 'done' });
    await adb.shell(serial, 'input keyevent KEYCODE_HOME').catch(() => undefined);
    return { ok: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    progress({
      step: 'Automatic install needs a hand',
      detail: `${msg}. The certificate is in Downloads: Settings > Security > Encryption & credentials > Install a certificate > CA certificate > GateKeeper-CA.crt`,
      state: 'error',
    });
    return { ok: false, error: msg };
  }
};
