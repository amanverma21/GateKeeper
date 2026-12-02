import type { MockRule } from '../../shared/types';
import type { useGateKeeper } from '../hooks/useGateKeeper';
import { blankMock } from '../lib/utils';
import { Icon } from './Icon';

type T = ReturnType<typeof useGateKeeper>;

export const MocksPage = ({ t, onEdit }: { t: T; onEdit: (r: MockRule) => void }) => (
  <div className="page">
    <div className="toolbar">
      <button className="btn primary sm" onClick={() => onEdit(blankMock())}>
        <Icon name="plus" size={14} /> New mock
      </button>
      <button className="btn sm" onClick={async () => {
        const r = await t.importMocks();
        if (r.ok) t.toast('Mocks imported');
        else if (r.error) t.toast(r.error, 'error');
      }}>
        <Icon name="upload" size={14} /> Import
      </button>
      <button className="btn sm" onClick={() => void window.gatekeeper.exportMocks()} disabled={t.mocks.length === 0}>
        <Icon name="download" size={14} /> Export
      </button>
    </div>
    <div className="scroll">
      {t.mocks.length === 0 ? (
        <div className="empty">
          <Icon name="layers" size={28} />
          <h3>No mocks yet</h3>
          <p>Mocks change what your app sees: fake a response, send calls to another server, change headers, or drop the connection. Open a call in Traffic and choose <b>Mock response</b>, or start from scratch.</p>
          <button className="btn primary" onClick={() => onEdit(blankMock())}>
            <Icon name="plus" size={14} /> New mock
          </button>
        </div>
      ) : (
        <ul className="cards">
          {t.mocks.map((m) => (
            <li key={m.id} className={m.enabled ? 'card' : 'card off'}>
              <label className="switch" title={m.enabled ? 'Enabled' : 'Disabled'}>
                <input type="checkbox" checked={m.enabled} onChange={(e) => void t.saveMock({ ...m, enabled: e.target.checked })} aria-label={`Enable ${m.name}`} />
                <span />
              </label>
              <button className="card-main" onClick={() => onEdit(m)}>
                <b>{m.name}</b>
                <span className="dim mono">
                  {m.method} {m.matchType === 'exact' ? '=' : m.matchType === 'regex' ? '~' : '∋'} {m.pattern || '(any)'}
                </span>
              </button>
              <span className={m.action === 'close' ? 'tag bad' : m.action === 'reply' ? 'tag ok' : 'tag mock'}>{m.action === 'close' ? 'drops' : m.action === 'redirect' ? 'redirect' : m.action === 'headers' ? 'headers' : m.status}</span>
              {m.delayMs > 0 && <span className="tag">{m.delayMs} ms</span>}
              <button className="icon-btn" onClick={() => void t.deleteMock(m.id)} aria-label={`Delete ${m.name}`} title="Delete">
                <Icon name="trash" size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  </div>
);
