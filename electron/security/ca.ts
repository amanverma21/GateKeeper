import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import * as mockttp from 'mockttp';

const dir = () => path.join(app.getPath('userData'), 'ca');
const keyFile = () => path.join(dir(), 'gatekeeper-ca-key.pem');
const certFile = () => path.join(dir(), 'gatekeeper-ca.crt');

export const caCertPath = (): string => certFile();

export interface CaPair {
  key: string;
  cert: string;
}

let pending: Promise<CaPair> | null = null;

const create = async (): Promise<CaPair> => {
  const ca = await mockttp.generateCACertificate({
    subject: { commonName: 'GateKeeper Debug CA', organizationName: 'GateKeeper' },
    bits: 2048,
  });
  fs.mkdirSync(dir(), { recursive: true, mode: 0o700 });
  fs.writeFileSync(keyFile(), ca.key, { mode: 0o600 });
  fs.writeFileSync(certFile(), ca.cert);
  return ca;
};

/**
 * The certificate authority that signs the HTTPS certificates GateKeeper shows to your apps.
 * It is created once. Concurrent callers share one result, and an unreadable file is never silently replaced,
 * because that would break the trust already installed on every device.
 */
export const loadOrCreateCA = (): Promise<CaPair> => {
  pending ??= (async () => {
    try {
      return { key: fs.readFileSync(keyFile(), 'utf8'), cert: fs.readFileSync(certFile(), 'utf8') };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      return create();
    }
  })().catch((e) => {
    pending = null;
    throw e;
  });
  return pending;
};
