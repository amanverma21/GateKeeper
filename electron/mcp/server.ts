import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import type { Json, McpHost, ToolResult } from './types';
import { fail, text } from './helpers';
import { createTools } from './tools';

// A small Model Context Protocol server (Streamable HTTP, JSON responses) so an AI assistant can drive GateKeeper.
// It listens on 127.0.0.1 only and refuses browser origins, so web pages cannot reach it.

export class McpServer {
  private server: http.Server | null = null;
  port = 0;

  constructor(private host: McpHost, private token: string) {}

  private authorized(header: string | undefined): boolean {
    const expected = Buffer.from(`Bearer ${this.token}`);
    const given = Buffer.from(header ?? '');
    return given.length === expected.length && timingSafeEqual(given, expected);
  }

  get running(): boolean {
    return this.server !== null;
  }

  async start(port: number): Promise<void> {
    if (this.server) return;
    const tools = createTools(this.host);
    const byName = new Map(tools.map((t) => [t.name, t]));

    const reply = (res: http.ServerResponse, code: number, payload?: unknown) => {
      res.writeHead(code, { 'content-type': 'application/json' });
      res.end(payload === undefined ? '' : JSON.stringify(payload));
    };

    const handle = async (msg: { id?: string | number; method?: string; params?: Json }): Promise<unknown | undefined> => {
      const { id, method, params } = msg;
      if (id === undefined || id === null) return undefined; // notification
      const ok = (result: unknown) => ({ jsonrpc: '2.0', id, result });
      const err = (code: number, message: string) => ({ jsonrpc: '2.0', id, error: { code, message } });
      switch (method) {
        case 'initialize':
          return ok({
            protocolVersion: (params?.protocolVersion as string) ?? '2025-03-26',
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: 'gatekeeper', version: this.host.version },
            instructions:
              'GateKeeper captures and mocks the HTTP(S) traffic of an Android emulator, an Android phone or an iOS Simulator. Start with get_status. Use start_capture to begin, list_traffic / get_request to inspect, create_mock to fake responses, stop_capture to restore the device.',
          });
        case 'ping':
          return ok({});
        case 'tools/list':
          return ok({ tools: tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })) });
        case 'tools/call': {
          const tool = byName.get(String(params?.name));
          if (!tool) return err(-32602, `Unknown tool ${String(params?.name)}`);
          try {
            const out = (await tool.run((params?.arguments as Json) ?? {})) as ToolResult;
            return ok(out && Array.isArray(out.content) ? out : text(out ?? { ok: true }));
          } catch (e) {
            return ok(fail(e instanceof Error ? e.message : String(e)));
          }
        }
        default:
          return err(-32601, `Method not found: ${String(method)}`);
      }
    };

    this.server = http.createServer((req, res) => {
      // Block web pages (DNS rebinding and cross-site requests): browsers always send Origin, MCP clients do not.
      const hostHeader = (req.headers.host ?? '').toLowerCase();
      if (req.headers.origin || !/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(hostHeader)) return reply(res, 403, { error: 'Forbidden' });
      if ((req.url ?? '').split('?')[0] !== '/mcp') return reply(res, 404, { error: 'Use /mcp. GateKeeper does not use OAuth sign-in: send the access token as an "Authorization: Bearer <token>" header. Copy the ready command from GateKeeper > Settings > AI assistant (MCP).' });
      // Any program on this computer can reach 127.0.0.1, so every call must carry the access token from Settings.
      if (!this.authorized(req.headers.authorization)) {
        res.writeHead(401, { 'content-type': 'application/json', 'www-authenticate': 'Bearer' });
        return res.end(JSON.stringify({ error: 'Missing or wrong access token. Copy the command from GateKeeper → Settings → AI assistant (MCP).' }));
      }
      if (req.method === 'DELETE') return reply(res, 200, {});
      if (req.method !== 'POST') {
        res.writeHead(405, { allow: 'POST' });
        return res.end();
      }
      const chunks: Buffer[] = [];
      let size = 0;
      req.on('data', (c: Buffer) => {
        size += c.length;
        if (size > 8 * 1024 * 1024) req.destroy();
        else chunks.push(c);
      });
      req.on('end', () => {
        void (async () => {
          let parsed: unknown;
          try {
            parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          } catch {
            return reply(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
          }
          const batch = Array.isArray(parsed);
          const list = (batch ? parsed : [parsed]) as Parameters<typeof handle>[0][];
          if (list.length === 0 || list.length > 50 || list.some((m) => !m || typeof m !== 'object' || typeof m.method !== 'string')) {
            return reply(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } });
          }
          const results = (await Promise.all(list.map((m) => handle(m)))).filter((r) => r !== undefined);
          if (results.length === 0) {
            res.writeHead(202);
            return res.end();
          }
          reply(res, 200, batch ? results : results[0]);
        })();
      });
    });

    await new Promise<void>((resolve, reject) => {
      this.server!.once('error', reject);
      this.server!.listen(port, '127.0.0.1', () => {
        this.port = port;
        resolve();
      });
    }).catch((e) => {
      this.server = null;
      throw e;
    });
  }

  async stop(): Promise<void> {
    const s = this.server;
    this.server = null;
    if (s) await new Promise<void>((r) => s.close(() => r()));
  }
}
