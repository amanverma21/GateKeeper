import type { NetworkConditions, NetworkPreset } from '../../shared/types';
import type { useGateKeeper } from '../hooks/useGateKeeper';
import { Icon } from './Icon';

type T = ReturnType<typeof useGateKeeper>;

const PRESETS: { id: NetworkPreset; name: string; desc: string; c: NetworkConditions }[] = [
  { id: 'online', name: 'Online', desc: 'No throttling.', c: { preset: 'online', latencyMs: 0, failRate: 0 } },
  { id: 'fast3g', name: 'Fast 3G', desc: '150 ms added to every call.', c: { preset: 'fast3g', latencyMs: 150, failRate: 0 } },
  { id: 'slow3g', name: 'Slow 3G', desc: '800 ms added to every call.', c: { preset: 'slow3g', latencyMs: 800, failRate: 0 } },
  { id: 'flaky', name: 'Flaky', desc: '200 ms and 20% of calls dropped.', c: { preset: 'flaky', latencyMs: 200, failRate: 20 } },
  { id: 'offline', name: 'Offline', desc: 'Every call fails immediately.', c: { preset: 'offline', latencyMs: 0, failRate: 0 } },
];

export const NetworkPage = ({ t }: { t: T }) => {
  const cur = t.status?.conditions ?? PRESETS[0].c;
  const custom = cur.preset === 'custom';
  return (
    <div className="page">
      <div className="scroll pad">
        <h2 className="pagetitle">Network conditions</h2>
        <p className="lede">Test how your app behaves on a bad connection. Applies to every call while capturing, and also delays mocked responses.</p>
        <div className="presets">
          {PRESETS.map((p) => (
            <button key={p.id} className={cur.preset === p.id ? 'preset on' : 'preset'} onClick={() => void t.setConditions(p.c)} aria-pressed={cur.preset === p.id}>
              <b>{p.name}</b>
              <span>{p.desc}</span>
            </button>
          ))}
          <button className={custom ? 'preset on' : 'preset'} onClick={() => void t.setConditions({ preset: 'custom', latencyMs: cur.latencyMs || 500, failRate: cur.failRate })} aria-pressed={custom}>
            <b>Custom</b>
            <span>Pick the delay and failure rate.</span>
          </button>
        </div>
        {custom && (
          <div className="panel">
            <label className="lbl">Added delay: {cur.latencyMs} ms</label>
            <input type="range" min={0} max={5000} step={50} value={cur.latencyMs} onChange={(e) => void t.setConditions({ ...cur, latencyMs: Number(e.target.value) })} />
            <label className="lbl">Dropped calls: {cur.failRate}%</label>
            <input type="range" min={0} max={100} step={1} value={cur.failRate} onChange={(e) => void t.setConditions({ ...cur, failRate: Number(e.target.value) })} />
          </div>
        )}
        {cur.preset !== 'online' && (
          <div className="callout warn">
            <Icon name="alert" size={14} /> Throttling is on. Calls from the emulator are being slowed or dropped.
          </div>
        )}
        {!t.status?.running && <p className="hint">Takes effect when capturing starts.</p>}
      </div>
    </div>
  );
};
