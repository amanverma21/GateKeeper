import { useState } from 'react';
import type { MockRule, TrafficEntry } from '../../shared/types';
import { contentType, formatSize, formatTime, parseJwt, prettyBody, statusClass, toCurl, toFetch } from '../lib/utils';
import { Icon } from './Icon';
import { JsonTree } from './JsonTree';
import { CodeEditor, looksLikeJson } from './CodeEditor';

type Tab = 'preview' | 'response' | 'request' | 'headers' | 'timing';

interface Props {
  e: TrafficEntry;
  mocks: MockRule[];
  onMock: (e: TrafficEntry) => void;
  onReplay: (e: TrafficEntry) => void;
  onClose: () => void;
  notify: (text: string) => void;
}

const looksJson = (text: string | undefined, headers?: Record<string, string>) =>
  !!text && ((headers?.['content-type'] ?? '').includes('json') || /^\s*[{[]/.test(text));

const Body = ({ text, binary, headers, image }: { text?: string; binary?: boolean; headers?: Record<string, string>; image?: string }) => {
  if (image) return <div className="imgprev"><img src={image} alt="Response preview" /></div>;
  if (binary) return <div className="empty-sm">Binary body, not shown.</div>;
  if (!text) return <div className="empty-sm">No body.</div>;
  return looksJson(text, headers) ? <JsonTree text={text} /> : <pre className="code">{text}</pre>;
};

const Tokens = ({ h }: { h?: Record<string, string> }) => {
  const found = Object.entries(h ?? {})
    .map(([k, v]) => ({ k, jwt: parseJwt(v) }))
    .filter((x) => x.jwt);
  if (found.length === 0) return null;
  return (
    <section className="kvsec jwt">
      <h4>Decoded token</h4>
      {found.map(({ k, jwt }) => (
        <div key={k}>
          <div className={jwt!.expires?.startsWith('expired') ? 'exp bad' : 'exp'}>
            {k}
            {jwt!.expires ? ` · ${jwt!.expires}` : ''}
          </div>
          <JsonTree text={JSON.stringify(jwt!.payload)} />
        </div>
      ))}
    </section>
  );
};

const Query = ({ url }: { url: string }) => {
  let params: [string, string][] = [];
  try {
    params = [...new URL(url).searchParams.entries()];
  } catch {
    return null;
  }
  if (params.length === 0) return null;
  return (
    <section className="kvsec query">
      <h4>Query parameters</h4>
      <table className="kv">
        <tbody>
          {params.map(([k, v], i) => (
            <tr key={`${k}-${i}`}>
              <td>{k}</td>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
};

const Headers = ({ title, h }: { title: string; h?: Record<string, string> }) => (
  <section className="kvsec">
    <h4>{title}</h4>
    {Object.keys(h ?? {}).length === 0 ? (
      <div className="empty-sm">None.</div>
    ) : (
      <table className="kv">
        <tbody>
          {Object.entries(h ?? {}).map(([k, v]) => (
            <tr key={k}>
              <td>{k}</td>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    )}
  </section>
);

export const DetailPanel = ({ e, mocks, onMock, onReplay, onClose, notify }: Props) => {
  const [tab, setTab] = useState<Tab>('preview');
  const [copyOpen, setCopyOpen] = useState(false);
  const mock = mocks.find((m) => m.id === e.mockId);
  const copy = (text: string, label: string) => {
    void window.gatekeeper.copy(text);
    notify(`${label} copied`);
    setCopyOpen(false);
  };
  const tabs: { id: Tab; label: string }[] = [
    { id: 'preview', label: 'Preview' },
    { id: 'response', label: 'Response' },
    { id: 'request', label: 'Request' },
    { id: 'headers', label: 'Headers' },
    { id: 'timing', label: 'Timing' },
  ];

  return (
    <div className="detail">
      <header className="detail-head">
        <div className="detail-title">
          <span className={`status ${statusClass(e)}`}>{e.error ? 'ERR' : e.status ?? '···'}</span>
          <span className={`method m-${e.method.toLowerCase()}`}>{e.method}</span>
          <span className="detail-url" title={e.url}>{e.url}</span>
          <button className="icon-btn" onClick={onClose} aria-label="Close details" title="Close (Esc)">
            <Icon name="x" />
          </button>
        </div>
        <div className="detail-actions">
          <button className="btn sm" onClick={() => onMock(e)} disabled={e.status === undefined}>
            <Icon name="layers" size={14} /> Mock response
          </button>
          <button className="btn sm" onClick={() => onReplay(e)}>
            <Icon name="refresh" size={14} /> Edit &amp; resend
          </button>
          <div className="menu-wrap">
            <button className="btn sm" onClick={() => setCopyOpen(!copyOpen)} aria-haspopup="menu" aria-expanded={copyOpen}>
              <Icon name="copy" size={14} /> Copy <Icon name="down" size={12} />
            </button>
            {copyOpen && (
              <div className="menu" role="menu" onMouseLeave={() => setCopyOpen(false)}>
                <button role="menuitem" onClick={() => copy(e.url, 'URL')}>URL</button>
                <button role="menuitem" onClick={() => copy(toCurl(e), 'cURL')}>as cURL</button>
                <button role="menuitem" onClick={() => copy(toFetch(e), 'fetch()')}>as fetch()</button>
                <button role="menuitem" disabled={!e.resBody} onClick={() => copy(prettyBody(e.resBody, e.resHeaders), 'Response')}>Response body</button>
                <button role="menuitem" disabled={!e.reqBody} onClick={() => copy(prettyBody(e.reqBody, e.reqHeaders), 'Request body')}>Request body</button>
              </div>
            )}
          </div>
        </div>
        {mock && (
          <div className="callout info">
            <Icon name="layers" size={14} />
            {mock.action === 'reply' || mock.action === 'close'
              ? ` Handled by mock “${mock.name}”. The real server was not called.`
              : ` Mock “${mock.name}”: ${e.ruleNote ?? 'applied'}.`}
          </div>
        )}
        {e.replayOf && (
          <div className="callout info">
            <Icon name="refresh" size={14} /> Resent from another call.
          </div>
        )}
        {e.error && (
          <div className="callout bad">
            <Icon name="alert" size={14} /> {e.error}
          </div>
        )}
      </header>
      <div className="tabs" role="tablist">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'tab active' : 'tab'} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="detail-body">
        {tab === 'preview' && <Body text={e.resBody} binary={e.resBodyBinary} headers={e.resHeaders} image={e.resImage} />}
        {tab === 'response' &&
          (e.resBody ? (
            <CodeEditor key={e.id} readOnly value={prettyBody(e.resBody, e.resHeaders)} language={looksLikeJson(e.resBody, e.resHeaders?.['content-type'] ?? '') ? 'json' : 'text'} height={Math.max(260, Math.round(window.innerHeight * 0.5))} />
          ) : (
            <div className="empty-sm">{e.resImage ? 'Image response, see Preview.' : 'No body.'}</div>
          ))}
        {tab === 'request' && (
          <>
            <Query url={e.url} />
            <Body text={e.reqBody} binary={e.reqBodyBinary} headers={e.reqHeaders} />
          </>
        )}
        {tab === 'headers' && (
          <>
            <Headers title="Request headers" h={e.reqHeaders} />
            <Headers title="Response headers" h={e.resHeaders} />
            <Tokens h={e.reqHeaders} />
          </>
        )}
        {tab === 'timing' && (
          <table className="kv">
            <tbody>
              <tr><td>Started</td><td>{new Date(e.startedAt).toLocaleTimeString()}</td></tr>
              <tr><td>Duration</td><td>{formatTime(e.durationMs) || 'pending'}</td></tr>
              <tr><td>Added by throttling</td><td>{e.throttledMs ? `${e.throttledMs} ms` : 'none'}</td></tr>
              <tr><td>Response size</td><td>{formatSize(e.resSize) || '—'}</td></tr>
              <tr><td>Type</td><td>{contentType(e) || '—'}</td></tr>
              <tr><td>Scheme</td><td>{e.scheme}</td></tr>
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
