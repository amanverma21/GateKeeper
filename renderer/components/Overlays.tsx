import type { StepProgress } from '../../shared/types';
import { Icon } from './Icon';
import { mod } from '../lib/utils';

export const Activity = ({ steps, onClose }: { steps: StepProgress[]; onClose: () => void }) => {
  if (steps.length === 0) return null;
  return (
    <aside className="activity" aria-live="polite">
      <header>
        <b>Activity</b>
        <button className="icon-btn sm" onClick={onClose} aria-label="Dismiss">
          <Icon name="x" size={13} />
        </button>
      </header>
      <ul>
        {steps.map((s) => (
          <li key={s.step} className={s.state}>
            <span className="ico">{s.state === 'done' ? <Icon name="check" size={13} /> : s.state === 'error' ? <Icon name="alert" size={13} /> : s.state === 'info' ? 'i' : <i className="spin" />}</span>
            <div>
              {s.step}
              {s.detail && <em>{s.detail}</em>}
            </div>
          </li>
        ))}
      </ul>
    </aside>
  );
};

export const Toasts = ({ toasts }: { toasts: { id: number; text: string; kind: 'ok' | 'error' }[] }) => (
  <div className="toasts" aria-live="polite">
    {toasts.map((t) => (
      <div key={t.id} className={`toast ${t.kind}`}>{t.text}</div>
    ))}
  </div>
);

const SHORTCUTS: [string, string][] = [
  [`${mod()}K`, 'Command palette'],
  [`${mod()}↵`, 'Start / stop capturing'],
  [`${mod()}F  or  /`, 'Filter traffic'],
  [`${mod()}L`, 'Clear traffic'],
  [`${mod()}E`, 'Export HAR'],
  [`${mod()}1 – 4`, 'Traffic, Mocks, Network, Settings'],
  ['↑ ↓', 'Move through requests'],
  ['Palette → Pause', 'Stop recording new calls'],
  ['Esc', 'Close details or dialogs'],
  ['?', 'This list'],
];

export const ShortcutsOverlay = ({ onClose }: { onClose: () => void }) => (
  <div className="modalback" onMouseDown={onClose}>
    <div className="modal" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Keyboard shortcuts">
      <header className="modal-head">
        <h2>Keyboard shortcuts</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Close">
          <Icon name="x" />
        </button>
      </header>
      <div className="modal-body">
        <table className="kv shortcuts">
          <tbody>
            {SHORTCUTS.map(([k, d]) => (
              <tr key={k}>
                <td><kbd>{k}</kbd></td>
                <td>{d}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  </div>
);
