import { useEffect, useMemo, useRef, useState } from 'react';
import { fuzzy } from '../lib/utils';
import { Icon } from './Icon';

export interface Command {
  id: string;
  label: string;
  hint?: string;
  icon: string;
  keys?: string;
  run: () => void;
}

export const CommandPalette = ({ commands, onClose }: { commands: Command[]; onClose: () => void }) => {
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const list = useMemo(() => commands.filter((c) => fuzzy(q, `${c.label} ${c.hint ?? ''}`)), [commands, q]);

  useEffect(() => inputRef.current?.focus(), []);
  useEffect(() => setIdx(0), [q]);

  const run = (c?: Command) => {
    if (!c) return;
    onClose();
    c.run();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(list.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(0, i - 1)); }
    else if (e.key === 'Enter') run(list[idx]);
    else if (e.key === 'Escape') onClose();
  };

  return (
    <div className="modalback top" onMouseDown={onClose}>
      <div className="palette" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Command palette">
        <div className="palette-input">
          <Icon name="search" />
          <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} placeholder="Type a command…" spellCheck={false} />
        </div>
        <ul role="listbox">
          {list.length === 0 && <li className="none">No matching commands</li>}
          {list.map((c, i) => (
            <li key={c.id} role="option" aria-selected={i === idx} className={i === idx ? 'on' : ''} onMouseEnter={() => setIdx(i)} onClick={() => run(c)}>
              <Icon name={c.icon} size={15} />
              <span className="label">{c.label}</span>
              {c.hint && <span className="dim">{c.hint}</span>}
              {c.keys && <kbd>{c.keys}</kbd>}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
};
