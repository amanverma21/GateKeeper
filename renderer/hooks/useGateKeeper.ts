import { useCallback, useEffect, useRef, useState } from 'react';
import type { DeviceInfo, McpInfo, MockRule, NetworkConditions, ProxyStatus, ReplayRequest, Settings, StepProgress, TrafficEntry } from '../../shared/types';


export const useGateKeeper = () => {
  const [ready, setReady] = useState(false);
  const [adbFound, setAdbFound] = useState(true);
  const [adbPath, setAdbPath] = useState('');
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [status, setStatus] = useState<ProxyStatus | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [mocks, setMocks] = useState<MockRule[]>([]);
  const [iosIssue, setIosIssue] = useState('');
  const [mcp, setMcp] = useState<McpInfo | null>(null);
  const [traffic, setTraffic] = useState<TrafficEntry[]>([]);
  const [steps, setSteps] = useState<StepProgress[]>([]);
  const [busy, setBusy] = useState(false);
  const [toasts, setToasts] = useState<{ id: number; text: string; kind: 'ok' | 'error' }[]>([]);
  const [paused, setPausedState] = useState(false);
  const pausedRef = useRef(false);
  const buffer = useRef(new Map<string, TrafficEntry>());
  const timer = useRef<number | null>(null);

  const applySnapshot = useCallback((s: Awaited<ReturnType<typeof window.gatekeeper.snapshot>>) => {
    setAdbFound(s.adbFound);
    setAdbPath(s.adbPath);
    setDevices(s.devices);
    setStatus(s.status);
    setSettings(s.settings);
    setMocks(s.mocks);
    setMcp(s.mcp);
    setIosIssue(s.iosIssue ?? '');
  }, []);

  useEffect(() => {
    const api = window.gatekeeper;
    void api.snapshot().then((s) => {
      applySnapshot(s);
      setReady(true);
    });
    const offTraffic = api.onTraffic((e) => {
      if (pausedRef.current && !e.id.startsWith('replay-')) return;
      buffer.current.set(e.id, e);
      if (timer.current) return;
      timer.current = window.setTimeout(() => {
        timer.current = null;
        const batch = [...buffer.current.values()];
        buffer.current.clear();
        setTraffic((prev) => {
          const byId = new Map(prev.map((p) => [p.id, p]));
          const fresh: TrafficEntry[] = [];
          for (const b of batch) {
            if (byId.has(b.id)) byId.set(b.id, b);
            else fresh.push(b);
          }
          const updated = prev.map((p) => byId.get(p.id) ?? p);
          return [...updated, ...fresh];
        });
      }, 100);
    });
    const offStatus = api.onStatus(setStatus);
    const offMocks = api.onMocks(setMocks);
    const offMcp = api.onMcp(setMcp);
    const offCleared = api.onCleared(() => {
      buffer.current.clear();
      setTraffic([]);
    });
    const offProgress = api.onProgress((p) =>
      setSteps((prev) => {
        const i = prev.findIndex((x) => x.step === p.step);
        if (i >= 0) {
          const next = [...prev];
          next[i] = p;
          return next;
        }
        return [...prev, p].slice(-12);
      }),
    );
    const poll = window.setInterval(() => {
      void api.refreshDevices().then(setDevices);
      void api.snapshot().then((s) => setIosIssue(s.iosIssue ?? ''));
    }, 3000);
    return () => {
      offTraffic();
      offStatus();
      offMocks();
      offMcp();
      offCleared();
      offProgress();
      window.clearInterval(poll);
    };
  }, [applySnapshot]);

  const connect = async (serial: string) => {
    setBusy(true);
    setSteps([]);
    await window.gatekeeper.connect(serial);
    setBusy(false);
  };
  const disconnect = async () => {
    setBusy(true);
    setSteps([]);
    await window.gatekeeper.disconnect();
    setBusy(false);
  };
  const checkCA = async (serial: string) => {
    setBusy(true);
    const found = await window.gatekeeper.checkCA(serial);
    setBusy(false);
    return found;
  };
  const installCA = async (serial: string) => {
    setBusy(true);
    setSteps([]);
    await window.gatekeeper.installCA(serial);
    setBusy(false);
  };
  const toast = (text: string, kind: 'ok' | 'error' = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts((p) => [...p, { id, text, kind }]);
    window.setTimeout(() => setToasts((p) => p.filter((t) => t.id !== id)), kind === 'error' ? 7000 : 3000);
  };
  const clear = () => {
    void window.gatekeeper.clearTraffic();
    setTraffic([]);
  };
  const setMcpEnabled = async (enabled: boolean) => setMcp(await window.gatekeeper.setMcpEnabled(enabled));
  const setPaused = (p: boolean) => {
    pausedRef.current = p;
    setPausedState(p);
  };
  const importTraffic = (entries: TrafficEntry[]) => setTraffic((prev) => [...prev, ...entries]);
  const downloadAdb = async () => {
    setBusy(true);
    setSteps([]);
    const r = await window.gatekeeper.downloadAdb();
    if (r.ok) applySnapshot(await window.gatekeeper.snapshot());
    setBusy(false);
  };
  const setConditions = (c: NetworkConditions) => window.gatekeeper.setConditions(c);
  const replay = async (r: ReplayRequest) => {
    const res = await window.gatekeeper.replay(r);
    if (!res.ok) toast(res.error ?? 'Request failed', 'error');
    return res;
  };
  const saveMock = async (m: MockRule) => setMocks(await window.gatekeeper.saveMock(m));
  const deleteMock = async (id: string) => setMocks(await window.gatekeeper.deleteMock(id));
  const importMocks = async () => {
    const r = await window.gatekeeper.importMocks();
    if (r.ok && r.mocks) setMocks(r.mocks);
    return r;
  };
  // adb is only needed for Android; iOS simulators are driven by Xcode tools.
  const canCapture = (serial: string) => !!serial && (adbFound || devices.find((d) => d.serial === serial)?.platform === 'ios');
  const changeAdbPath = async (p: string) => applySnapshot(await window.gatekeeper.setAdbPath(p));

  return {
    ready, mcp, iosIssue, canCapture, setMcpEnabled, adbFound, adbPath, devices, status, settings, mocks, traffic, steps, busy,
    toasts, toast, setConditions, replay, paused, setPaused, importTraffic, downloadAdb,
    connect, disconnect, installCA, checkCA, clear, saveMock, deleteMock, importMocks, changeAdbPath,
    clearSteps: () => setSteps([]),
  };
};
