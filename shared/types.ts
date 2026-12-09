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
  reqBodyB64?: string; // raw request body, kept only for binary analytics batches (Firebase)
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
  checkUpdates: boolean; // look for a newer version on GitHub at start
  scopeMode: 'all' | 'selected'; // which HTTPS hosts are decrypted
  scopeHosts: string[]; // used when scopeMode is 'selected'; wildcards allowed (*.example.com)
  mcpToken?: string; // never sent to the window; see McpInfo.token
  // Mac proxy values saved while an iOS simulator is being captured, so they can be restored even after a crash.
  iosProxyBackup?: Record<string, { web: SavedProxy; secure: SavedProxy }>;
}

export interface UpdateInfo {
  current: string;
  latest?: string;
  available: boolean;
  releaseUrl?: string;
  notes?: string;
  fileName?: string; // installer for this computer, when the release has one
  size?: number;
  error?: string;
}

export interface UpdateDownload {
  state: 'downloading' | 'done' | 'error';
  percent?: number;
  path?: string;
  error?: string;
}

export interface LogLine {
  id: number;
  time: string; // HH:MM:SS.mmm
  level: 'V' | 'D' | 'I' | 'W' | 'E' | 'F';
  tag: string; // Android tag, or the iOS process / ReactNativeJS
  pid: number;
  text: string;
}

export interface ConsoleStart {
  ok: boolean;
  error?: string;
  lines: LogLine[];
}

export interface McpInfo {
  enabled: boolean;
  running: boolean;
  port: number;
  url: string;
  token: string;
  error?: string;
}

export interface ProxyStatus {
  running: boolean;
  port: number;
  connectedSerial?: string;
  proxyAddress?: string;
  httpsTrusted: boolean | null; // null = unknown yet
  trustedSerials: string[]; // devices known to trust the certificate
  scopeMode: 'all' | 'selected';
  scopeHosts: string[];
  otherHosts: string[]; // HTTPS hosts tunnelled without being inspected (only in 'selected' mode)
  tlsErrors: number;
  conditions: NetworkConditions;
}

export interface EmulatorInfo {
  id: string; // Android: AVD name. iOS: simulator UDID.
  name: string;
  platform: 'android' | 'ios';
  detail: string;
  running: boolean;
}

export interface CreateChoices {
  available: boolean;
  devices: { id: string; name: string }[];
  image?: string; // Android: the system image that will be used
  runtime?: string; // iOS: the runtime that will be used
  downloadLabel?: string; // Android: image that must be downloaded first
  downloadSize?: string;
  note?: string;
}

export interface EmulatorList {
  android: EmulatorInfo[];
  ios: EmulatorInfo[];
  androidIssue?: string;
  iosIssue?: string;
  iosSupported: boolean;
  create: { android: CreateChoices; ios: CreateChoices };
}

export interface CreateEmulatorRequest {
  platform: 'android' | 'ios';
  deviceId?: string;
  name?: string;
  allowDownload?: boolean;
}

export interface CreateEmulatorResult {
  ok: boolean;
  id?: string;
  name?: string;
  error?: string;
  needsDownload?: { label: string; size: string };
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
  appVersion(): Promise<string>;
  checkUpdate(): Promise<UpdateInfo>;
  downloadUpdate(): Promise<UpdateDownload>;
  openUpdate(): Promise<boolean>;
  openLink(url: string): Promise<boolean>;
  revealUpdate(): Promise<boolean>;
  setCheckUpdates(enabled: boolean): Promise<void>;
  onUpdateDownload(cb: (d: UpdateDownload) => void): () => void;
  snapshot(): Promise<Snapshot>;
  refreshDevices(): Promise<DeviceInfo[]>;
  connect(serial: string): Promise<{ ok: boolean; error?: string }>;
  disconnect(): Promise<{ ok: boolean; error?: string }>;
  consoleStart(serial: string): Promise<ConsoleStart>;
  consoleStop(): Promise<void>;
  consoleClear(): Promise<void>;
  onConsole(cb: (lines: LogLine[]) => void): () => void;
  onConsoleState(cb: (device: string) => void): () => void;
  setScope(mode: 'all' | 'selected', hosts: string[]): Promise<void>;
  checkCA(serial: string): Promise<boolean | null>;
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
  listEmulators(): Promise<EmulatorList>;
  bootEmulator(platform: 'android' | 'ios', id: string): Promise<{ ok: boolean; error?: string }>;
  stopEmulator(platform: 'android' | 'ios', id: string): Promise<{ ok: boolean; error?: string }>;
  createEmulator(req: CreateEmulatorRequest): Promise<CreateEmulatorResult>;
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
