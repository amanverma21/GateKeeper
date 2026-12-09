import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './Icon';

export interface HostItem {
  host: string;
  count?: number;
}

interface Props {
  label: string;
  items: HostItem[];
  selected: string[];
  onChange: (hosts: string[]) => void;
  allowAdd?: boolean; // let the person type a host or a wildcard such as *.example.com
  presets?: { label: string; hosts: string[] }[];
  allLabel?: string; // shown when nothing is selected
  note?: string;
  align?: 'left' | 'right';
}

/** A button that opens a checklist of hosts. Several can be ticked at once. */
export const HostPicker = ({ label, items, selected, onChange, allowAdd, presets, allLabel = 'All', note, align = 'left' }: Props) => {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('');
  const [draft, setDraft] = useState('');
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  // Selected hosts that were never seen (typed by hand or wildcards) still need a row.
  const rows = useMemo(() => {
    const known = new Map(items.map((i) => [i.host, i.count]));
    for (const s of selected) if (!known.has(s)) known.set(s, undefined);
    const q = filter.trim().toLowerCase();
    return [...known.entries()]
      .filter(([h]) => !q || h.toLowerCase().includes(q))
      .sort((a, b) => (selected.includes(b[0]) ? 1 : 0) - (selected.includes(a[0]) ? 1 : 0) || (b[1] ?? 0) - (a[1] ?? 0) || a[0].localeCompare(b[0]));
  }, [items, selected, filter]);

  const toggle = (h: string) => onChange(selected.includes(h) ? selected.filter((x) => x !== h) : [...selected, h]);
  const add = () => {
    const h = draft.trim().toLowerCase();
    if (!h) return;
    if (!selected.includes(h)) onChange([...selected, h]);
    setDraft('');
  };

  return (
    <div className="menu-wrap hostpick" ref={box}>
      <button className={selected.length > 0 ? 'btn sm on' : 'btn sm'} onClick={() => setOpen(!open)} aria-haspopup="dialog" aria-expanded={open}>
        <Icon name="globe" size={13} /> {label}: {selected.length === 0 ? allLabel : `${selected.length} selected`}
      </button>
      {open && (
        <div className={align === 'right' ? 'menu right hostmenu' : 'menu hostmenu'} role="dialog" aria-label={label}>
          <input className="field sm" placeholder="Search hosts" value={filter} onChange={(e) => setFilter(e.target.value)} spellCheck={false} autoFocus />
          <div className="hostlist">
            {rows.length === 0 && <p className="hint">No hosts yet. They appear as calls are captured.</p>}
            {rows.map(([h, n]) => (
              <label key={h} className="menuitem">
                <input type="checkbox" checked={selected.includes(h)} onChange={() => toggle(h)} />
                <span className="hostname">{h}</span>
                {n !== undefined && <span className="dim">{n}</span>}
              </label>
            ))}
          </div>
          {presets && presets.length > 0 && (
            <div className="hostactions">
              {presets.map((p) => (
                <button key={p.label} className="btn ghost sm" onClick={() => onChange([...new Set([...selected, ...p.hosts])])}>
                  + {p.label}
                </button>
              ))}
            </div>
          )}
          {allowAdd && (
            <div className="hostadd">
              <input className="field sm" placeholder="Add host, e.g. api.example.com or *.example.com" value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} spellCheck={false} />
              <button className="btn sm" onClick={add} disabled={!draft.trim()}>Add</button>
            </div>
          )}
          <div className="hostactions">
            <button className="btn ghost sm" onClick={() => onChange(rows.map(([h]) => h))}>Select shown</button>
            <button className="btn ghost sm" onClick={() => onChange([])} disabled={selected.length === 0}>Clear</button>
          </div>
          {note && <p className="hint">{note}</p>}
        </div>
      )}
    </div>
  );
};
