import { useState } from 'react';
import type { ReplayRequest, TrafficEntry } from '../../shared/types';
import { prettyBody } from '../lib/utils';
import { Icon } from './Icon';
import { CodeEditor, looksLikeJson, type CodeLanguage } from './CodeEditor';

interface Props {
  entry: TrafficEntry;
  onSend: (r: ReplayRequest) => Promise<{ ok: boolean; error?: string }>;
  onClose: () => void;
}

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
const SKIP = /^(host|content-length|connection|accept-encoding)$/i;

export const Composer = ({ entry, onSend, onClose }: Props) => {
  const [method, setMethod] = useState(entry.method);
  const [url, setUrl] = useState(entry.url);
  const [headers, setHeaders] = useState(
    Object.entries(entry.reqHeaders)
      .filter(([k]) => !SKIP.test(k))
      .map(([k, v]) => `${k}: ${v}`)
      .join('\n'),
  );
  const [body, setBody] = useState(prettyBody(entry.reqBody, entry.reqHeaders));
  const [sending, setSending] = useState(false);
  const [bodyLang, setBodyLang] = useState<CodeLanguage>(looksLikeJson(entry.reqBody ?? '', entry.reqHeaders['content-type'] ?? '') ? 'json' : 'text');

  const send = async () => {
    const h: Record<string, string> = {};
    for (const line of headers.split('\n')) {
      const i = line.indexOf(':');
      if (i > 0) h[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
    setSending(true);
    const r = await onSend({ method, url, headers: h, body: body || undefined, replayOf: entry.id });
    setSending(false);
    if (r.ok) onClose();
  };

  return (
    <div className="modalback" onMouseDown={onClose}>
      <div className="modal wide" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Edit and resend">
        <header className="modal-head">
          <h2>Edit &amp; resend</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </header>
        <div className="modal-body">
          <div className="row-inputs">
            <select className="field" value={method} onChange={(e) => setMethod(e.target.value)} style={{ width: 110 }}>
              {METHODS.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
            <input className="field grow" value={url} onChange={(e) => setUrl(e.target.value)} spellCheck={false} />
          </div>
          <label className="lbl">Headers</label>
          <textarea className="field mono" rows={6} value={headers} onChange={(e) => setHeaders(e.target.value)} spellCheck={false} />
          <label className="lbl">Body</label>
          <CodeEditor value={body} onChange={setBody} language={bodyLang} onLanguageChange={setBodyLang} height={220} placeholder="No body" />
          <p className="hint">Sent directly from your computer to the server, and added to Traffic as a new call.</p>
        </div>
        <footer className="modal-foot">
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={sending || !url.trim()} onClick={() => void send()}>
            <Icon name="send" size={14} /> {sending ? 'Sending…' : 'Send'}
          </button>
        </footer>
      </div>
    </div>
  );
};
