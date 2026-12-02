import { build as esbuild } from 'esbuild';
import { build as vite } from 'vite';

const common = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  external: ['electron', 'mockttp'],
  sourcemap: true,
  logLevel: 'info',
};

export async function buildMain() {
  await esbuild({ ...common, entryPoints: ['electron/main.ts'], outfile: 'dist/main/main.js' });
  await esbuild({ ...common, entryPoints: ['electron/preload.ts'], outfile: 'dist/main/preload.js' });
}

if (process.argv[1].endsWith('build.mjs')) {
  await buildMain();
  await vite({ configFile: 'vite.config.mts' });
}
