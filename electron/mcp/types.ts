import type { Adb } from '../platform/android/adb';
import type { Simctl } from '../platform/ios/simctl';
import type { CreateEmulatorRequest, CreateEmulatorResult, DeviceInfo, EmulatorList, MockRule, NetworkConditions, ProxyStatus, ReplayRequest, TrafficEntry } from '../../shared/types';

/** Everything the MCP tools may do. The app implements this; the tools never touch app state directly. */
export interface McpHost {
  version: string;
  /** Ask the person at the keyboard before something big or irreversible. */
  confirm(message: string, detail: string): Promise<boolean>;
  /** Where files written by tools may go. */
  exportDir(): string;
  status(): ProxyStatus;
  listDevices(): Promise<DeviceInfo[]>;
  adb(): Adb;
  ios(): Simctl;
  listEmulators(): Promise<EmulatorList>;
  bootEmulator(platform: 'android' | 'ios', id: string): Promise<{ ok: boolean; error?: string }>;
  createEmulator(req: CreateEmulatorRequest): Promise<CreateEmulatorResult>;
  platformOf(serial: string): Promise<'android' | 'ios'>;
  connect(serial: string): Promise<{ ok: boolean; error?: string }>;
  disconnect(): Promise<{ ok: boolean; error?: string }>;
  installCA(serial: string): Promise<{ ok: boolean; error?: string }>;
  traffic(): TrafficEntry[];
  clearTraffic(): void;
  subscribe(cb: (e: TrafficEntry) => void): () => void;
  mocks(): MockRule[];
  saveMock(rule: MockRule): MockRule[];
  deleteMock(id: string): MockRule[];
  setConditions(c: NetworkConditions): void;
  replay(r: ReplayRequest): Promise<{ ok: boolean; error?: string; id?: string }>;
  caPath(): Promise<string>;
}

export type Json = Record<string, unknown>;
export type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };
export interface ToolResult {
  content: Content[];
  isError?: boolean;
}
export interface Tool {
  name: string;
  description: string;
  inputSchema: Json;
  run(args: Json): Promise<ToolResult | unknown>;
}
