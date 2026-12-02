import { useRef, type ReactNode } from 'react';

interface Props {
  pct: number;
  onChange: (pct: number) => void;
  left: ReactNode;
  right: ReactNode;
  showRight: boolean;
}

export const SplitPane = ({ pct, onChange, left, right, showRight }: Props) => {
  const ref = useRef<HTMLDivElement>(null);
  const startDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    const box = ref.current!.getBoundingClientRect();
    const move = (ev: PointerEvent) => onChange(Math.min(75, Math.max(25, ((ev.clientX - box.left) / box.width) * 100)));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      document.body.classList.remove('resizing');
    };
    document.body.classList.add('resizing');
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <div className="split" ref={ref} style={{ gridTemplateColumns: showRight ? `${pct}% 6px 1fr` : '1fr' }}>
      <div className="pane">{left}</div>
      {showRight && (
        <>
          <div className="gutter" onPointerDown={startDrag} onDoubleClick={() => onChange(52)} role="separator" aria-orientation="vertical" title="Drag to resize, double-click to reset" />
          <div className="pane">{right}</div>
        </>
      )}
    </div>
  );
};
