// In development Electron runs from its own bundle, so macOS shows "Electron" in the menu bar and Dock.
// This renames that bundle and gives it the GateKeeper icon. Harmless to run repeatedly. Packaged builds are unaffected.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

if (process.platform === 'darwin') {
  try {
    const require = createRequire(import.meta.url);
    const electronDir = path.dirname(require.resolve('electron/package.json'));
    const dist = path.join(electronDir, 'dist');
    // Rename the whole bundle: macOS caches app names by bundle path and id, so a fresh path and id make Cmd+Tab pick up GateKeeper.
    if (fs.existsSync(path.join(dist, 'Electron.app')) && !fs.existsSync(path.join(dist, 'GateKeeper.app'))) fs.renameSync(path.join(dist, 'Electron.app'), path.join(dist, 'GateKeeper.app'));
    const app = path.join(dist, 'GateKeeper.app');
    const plist = path.join(app, 'Contents/Info.plist');
    const res = path.join(app, 'Contents/Resources');
    const set = (key, val) => execFileSync('plutil', ['-replace', key, '-string', val, plist]);
    set('CFBundleName', 'GateKeeper');
    set('CFBundleDisplayName', 'GateKeeper');
    // Cmd+Tab and Activity Monitor take the name from the executable, so rename it too.
    const macos = path.join(app, 'Contents/MacOS');
    if (fs.existsSync(path.join(macos, 'Electron'))) fs.renameSync(path.join(macos, 'Electron'), path.join(macos, 'GateKeeper'));
    set('CFBundleExecutable', 'GateKeeper');
    set('CFBundleIdentifier', 'com.gatekeeper.app.dev');
    fs.writeFileSync(path.join(electronDir, 'path.txt'), 'GateKeeper.app/Contents/MacOS/GateKeeper');
    const icon = path.resolve('build/icon.png');
    if (fs.existsSync(icon) && fs.existsSync(res)) {
      const iconset = path.join(res, 'gatekeeper.iconset');
      fs.mkdirSync(iconset, { recursive: true });
      for (const s of [16, 32, 64, 128, 256, 512]) {
        execFileSync('sips', ['-z', String(s), String(s), icon, '--out', path.join(iconset, `icon_${s}x${s}.png`)], { stdio: 'ignore' });
        execFileSync('sips', ['-z', String(s * 2), String(s * 2), icon, '--out', path.join(iconset, `icon_${s}x${s}@2x.png`)], { stdio: 'ignore' });
      }
      execFileSync('iconutil', ['-c', 'icns', iconset, '-o', path.join(res, 'electron.icns')]);
      fs.rmSync(iconset, { recursive: true, force: true });
    }
    // Make macOS re-read the bundle so the new name and icon show up.
    fs.utimesSync(app, new Date(), new Date());
    try {
      execFileSync('/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister', ['-f', app], { stdio: 'ignore' });
    } catch {
      // not critical
    }
  } catch (e) {
    console.warn('brand: skipped', e.message);
  }
}
