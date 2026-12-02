import { useState } from 'react';

const Leaf = ({ v }: { v: unknown }) => {
  if (v === null) return <span className="j-null">null</span>;
  switch (typeof v) {
    case 'string':
      return <span className="j-str">"{v.length > 400 ? `${v.slice(0, 400)}…` : v}"</span>;
    case 'number':
      return <span className="j-num">{String(v)}</span>;
    case 'boolean':
      return <span className="j-bool">{String(v)}</span>;
    default:
      return <span>{String(v)}</span>;
  }
};

const Node = ({ name, value, depth, last }: { name?: string; value: unknown; depth: number; last: boolean }) => {
  const isObj = typeof value === 'object' && value !== null;
  const [open, setOpen] = useState(depth < 2);
  const comma = last ? '' : ',';
  const key = name !== undefined && <span className="j-key">"{name}"<i>: </i></span>;
  if (!isObj) {
    return (
      <div className="j-line">
        {key}
        <Leaf v={value} />
        {comma}
      </div>
    );
  }
  const arr = Array.isArray(value);
  const entries = arr ? (value as unknown[]).map((v, i) => [String(i), v] as const) : Object.entries(value as Record<string, unknown>);
  const [o, c] = arr ? ['[', ']'] : ['{', '}'];
  if (entries.length === 0) {
    return (
      <div className="j-line">
        {key}
        {o}
        {c}
        {comma}
      </div>
    );
  }
  return (
    <div>
      <div className="j-line j-toggle" onClick={() => setOpen(!open)}>
        <span className={open ? 'j-caret open' : 'j-caret'}>▸</span>
        {key}
        {o}
        {!open && (
          <span className="j-sum">
            {' '}
            {entries.length} {arr ? 'items' : 'keys'}{' '}
          </span>
        )}
        {!open && c}
        {!open && comma}
      </div>
      {open && (
        <>
          <div className="j-children">
            {entries.map(([k, v], i) => (
              <Node key={k} name={arr ? undefined : k} value={v} depth={depth + 1} last={i === entries.length - 1} />
            ))}
          </div>
          <div className="j-line">
            {c}
            {comma}
          </div>
        </>
      )}
    </div>
  );
};

export const JsonTree = ({ text }: { text: string }) => {
  const [epoch, setEpoch] = useState(0);
  const [mode, setMode] = useState<'default' | 'all' | 'none'>('default');
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return <pre className="code">{text}</pre>;
  }
  return (
    <div className="jsontree">
      <div className="jt-tools">
        <button className="btn ghost sm" onClick={() => { setMode('all'); setEpoch((e) => e + 1); }}>Expand all</button>
        <button className="btn ghost sm" onClick={() => { setMode('none'); setEpoch((e) => e + 1); }}>Collapse all</button>
      </div>
      <TreeRoot key={epoch} data={data} mode={mode} />
    </div>
  );
};

// Re-mounted on each expand/collapse-all so every node picks up its new default.
const TreeRoot = ({ data, mode }: { data: unknown; mode: 'default' | 'all' | 'none' }) => (
  <Node value={data} depth={mode === 'all' ? -100 : mode === 'none' ? 1 : 0} last />
);
