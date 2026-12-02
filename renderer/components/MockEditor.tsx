import { useState } from 'react';
import type { MockRule } from '../../shared/types';
import { Icon } from './Icon';
import { CodeEditor, looksLikeJson, type CodeLanguage } from './CodeEditor';

interface Props {
  rule: MockRule;
  onSave: (r: MockRule) => void;
  onCancel: () => void;
}

const METHODS = ['ANY', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

export const MockEditor = ({ rule, onSave, onCancel }: Props) => {
  const [r, setR] = useState<MockRule>(rule);
  const [headersText, setHeadersText] = useState(
    Object.entries(rule.headers)
      .map(([k, v]) => `${k}: ${v}`)
      .join('\n'),
  );
  const [reqHeadersText, setReqHeadersText] = useState(
    Object.entries(rule.reqHeaders ?? {})
      .map(([k, v]) => `${k}: ${v}`)
      .join('\n'),
  );
  const parseLines = (text: string): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const raw of text.split('\n')) {
      const line = raw.trim();
      if (!line) continue;
      if (line.startsWith('-')) {
        out[line.slice(1).trim()] = '';
        continue;
      }
      const i = line.indexOf(':');
      if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
    return out;
  };
  const [bodyLang, setBodyLang] = useState<CodeLanguage>(looksLikeJson(rule.body, JSON.stringify(rule.headers)) ? 'json' : 'text');
  const set = <K extends keyof MockRule>(k: K, v: MockRule[K]) => setR((p) => ({ ...p, [k]: v }));

  const regexError = (() => {
    if (r.matchType !== 'regex' || !r.pattern) return '';
    try {
      new RegExp(r.pattern);
      return '';
    } catch (e) {
      return (e as Error).message;
    }
  })();

  const save = () => {
    const headers = r.action === 'headers' ? parseLines(headersText) : parseLines(headersText.replace(/^-.*$/gm, ''));
    onSave({ ...r, headers, reqHeaders: parseLines(reqHeadersText), status: Number(r.status) || 200, delayMs: Number(r.delayMs) || 0 });
  };

  return (
    <div className="modalback" onMouseDown={onCancel}>
      <div className="modal wide" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Edit mock">
        <header className="modal-head">
          <h2>Mock</h2>
          <button className="icon-btn" onClick={onCancel} aria-label="Close">
            <Icon name="x" />
          </button>
        </header>
        <div className="modal-body">
          <label className="lbl">Name</label>
          <input className="field" value={r.name} onChange={(e) => set('name', e.target.value)} />
          <div className="cols3">
            <div>
              <label className="lbl">Method</label>
              <select className="field" value={r.method} onChange={(e) => set('method', e.target.value)}>
                {METHODS.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="lbl">Match</label>
              <select className="field" value={r.matchType} onChange={(e) => set('matchType', e.target.value as MockRule['matchType'])}>
                <option value="contains">URL contains</option>
                <option value="exact">URL equals (ignores query)</option>
                <option value="regex">URL matches regex</option>
              </select>
            </div>
            <div>
              <label className="lbl">Then</label>
              <select className="field" value={r.action} onChange={(e) => set('action', e.target.value as MockRule['action'])}>
                <option value="reply">Reply with…</option>
                <option value="redirect">Send to another server</option>
                <option value="headers">Change headers</option>
                <option value="close">Drop the connection</option>
              </select>
            </div>
          </div>
          <label className="lbl">URL pattern</label>
          <input className="field mono" value={r.pattern} placeholder="https://api.example.com/v1/settings" onChange={(e) => set('pattern', e.target.value)} spellCheck={false} />
          {regexError && <div className="callout bad">{regexError}</div>}
          {r.action === 'redirect' && (
            <>
              <label className="lbl">Send matching calls to</label>
              <input className="field mono" value={r.redirectTo ?? ''} placeholder="http://localhost:3000" onChange={(e) => set('redirectTo', e.target.value)} spellCheck={false} />
              <p className="hint">Only the server changes. The path and query stay the same, so https://api.example.com/v1/users becomes http://localhost:3000/v1/users.</p>
            </>
          )}
          {r.action === 'headers' && (
            <>
              <label className="lbl">Request headers to set (one per line, start a line with - to remove one)</label>
              <textarea className="field mono" rows={4} value={reqHeadersText} onChange={(e) => setReqHeadersText(e.target.value)} placeholder={'x-feature-flag: new-checkout\n-if-none-match'} spellCheck={false} />
              <label className="lbl">Response headers to set (same format)</label>
              <textarea className="field mono" rows={4} value={headersText} onChange={(e) => setHeadersText(e.target.value)} placeholder={'cache-control: no-store'} spellCheck={false} />
            </>
          )}
          {r.action === 'reply' && (
            <>
              <div className="cols2">
                <div>
                  <label className="lbl">Status</label>
                  <input className="field" type="number" value={r.status} onChange={(e) => set('status', Number(e.target.value))} />
                </div>
                <div>
                  <label className="lbl">Delay (ms)</label>
                  <input className="field" type="number" min={0} value={r.delayMs} onChange={(e) => set('delayMs', Number(e.target.value))} />
                </div>
              </div>
              <label className="lbl">Headers (one per line)</label>
              <textarea className="field mono" rows={3} value={headersText} onChange={(e) => setHeadersText(e.target.value)} spellCheck={false} />
              <label className="lbl">Body</label>
              <CodeEditor value={r.body} onChange={(v) => set('body', v)} language={bodyLang} onLanguageChange={setBodyLang} height={280} placeholder='{ "ok": true }' />
            </>
          )}
        </div>
        <footer className="modal-foot">
          <button className="btn" onClick={onCancel}>Cancel</button>
          <button className="btn primary" disabled={!r.pattern.trim() || !!regexError || (r.action === 'redirect' && !(r.redirectTo ?? '').trim())} onClick={save}>
            Save mock
          </button>
        </footer>
      </div>
    </div>
  );
};
