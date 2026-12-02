export type MatchType = 'contains' | 'exact' | 'regex';
export type MockAction = 'reply' | 'close' | 'redirect' | 'headers';

export interface MockRule {
  id: string;
  name: string;
  enabled: boolean;
  method: string; // 'ANY' or an HTTP method
  matchType: MatchType;
  pattern: string;
  action: MockAction;
  status: number;
  headers: Record<string, string>;
  body: string;
  delayMs: number;
  redirectTo?: string; // action 'redirect': send the call to this server instead
  reqHeaders?: Record<string, string>; // action 'headers': set (or remove when empty) request headers
}

export interface TrafficEntry {
  id: string;
  method: string;
  url: string;
  scheme: string;
  host: string;
  path: string;
  startedAt: number;
  durationMs?: number;
  status?: number;
  reqHeaders: Record<string, string>;
  reqBody?: string;
  reqBodyBinary?: boolean;
  resHeaders?: Record<string, string>;
  resBody?: string;
  resBodyBinary?: boolean;
  resSize?: number;
  resImage?: string; // data URL for small image responses
  mockId?: string;
  error?: string;
  websocket?: boolean;
  throttledMs?: number;
  replayOf?: string;
  ruleNote?: string;
}

export type NetworkPreset = 'online' | 'fast3g' | 'slow3g' | 'flaky' | 'offline' | 'custom';

export interface NetworkConditions {
  preset: NetworkPreset;
  latencyMs: number;
  failRate: number; // 0-100, percent of requests dropped
}

export interface ReplayRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: string;
  replayOf?: string;
}

export interface DeviceInfo {
  serial: string;
  state: string;
  model: string;
  isEmulator: boolean;
  platform?: 'android' | 'ios';
  detail?: string;
}

export interface SavedProxy {
  enabled: boolean;
  server: string;
  port: number;
}

export interface Settings {
  adbPath: string;
  port: number;
  caInstalledOn: string[]; // device serials where the CA was installed from GateKeeper
  mcpEnabled: boolean;
  mcpPort: number;
  // Mac proxy values saved while an iOS simulator is being captured, so they can be restored even after a crash.
  iosProxyBackup?: Record<string, { web: SavedProxy; secure: SavedProxy }>;
}

export interface McpInfo {
  enabled: boolean;
  running: boolean;
  port: number;
  url: string;
  error?: string;
}

export interface ProxyStatus {
  running: boolean;
  port: number;
  connectedSerial?: string;
  proxyAddress?: string;
  httpsTrusted: boolean | null; // null = unknown yet
  tlsErrors: number;
  conditions: NetworkConditions;
}

export interface Snapshot {
  adbFound: boolean;
  adbPath: string;
  devices: DeviceInfo[];
  status: ProxyStatus;
  settings: Settings;
  mocks: MockRule[];
  mcp: McpInfo;
  iosIssue?: string;
}

export interface StepProgress {
  step: string;
  detail?: string;
  state: 'running' | 'done' | 'error' | 'info';
}

export interface GateKeeperApi {
  platform: string;
  snapshot(): Promise<Snapshot>;
  refreshDevices(): Promise<DeviceInfo[]>;
  connect(serial: string): Promise<{ ok: boolean; error?: string }>;
  disconnect(): Promise<{ ok: boolean; error?: string }>;
  installCA(serial: string): Promise<{ ok: boolean; error?: string }>;
  setAdbPath(path: string): Promise<Snapshot>;
  clearTraffic(): Promise<void>;
  saveMock(rule: MockRule): Promise<MockRule[]>;
  deleteMock(id: string): Promise<MockRule[]>;
  exportMocks(): Promise<{ ok: boolean; path?: string }>;
  importMocks(): Promise<{ ok: boolean; mocks?: MockRule[]; error?: string }>;
  exportCA(): Promise<{ ok: boolean; path?: string }>;
  copy(text: string): Promise<void>;
  downloadAdb(): Promise<{ ok: boolean; error?: string }>;
  openText(): Promise<{ ok: boolean; content?: string; path?: string }>;
  setConditions(c: NetworkConditions): Promise<void>;
  replay(r: ReplayRequest): Promise<{ ok: boolean; error?: string; id?: string }>;
  setMcpEnabled(enabled: boolean): Promise<McpInfo>;
  saveText(defaultName: string, content: string): Promise<{ ok: boolean; path?: string }>;
  onTraffic(cb: (e: TrafficEntry) => void): () => void;
  onStatus(cb: (s: ProxyStatus) => void): () => void;
  onProgress(cb: (p: StepProgress) => void): () => void;
  onMocks(cb: (m: MockRule[]) => void): () => void;
  onCleared(cb: () => void): () => void;
  onMcp(cb: (m: McpInfo) => void): () => void;
}

declare global {
  interface Window {
    gatekeeper: GateKeeperApi;
  }
}
