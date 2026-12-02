import { spawn } from 'node:child_process';
import { createServer } from 'vite';
import { buildMain } from './build.mjs';

await buildMain();
const server = await createServer({ configFile: 'vite.config.mts' });
await server.listen();
const electronBin = (await import('electron')).default;
const child = spawn(electronBin, ['.'], {
  stdio: 'inherit',
  env: { ...process.env, GATEKEEPER_DEV_URL: 'http://localhost:5173' },
});
child.on('exit', async () => {
  await server.close();
  process.exit(0);
});
