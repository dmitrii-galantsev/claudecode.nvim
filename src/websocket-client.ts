import WebSocket from "ws";
import { EventEmitter } from "node:events";
import type {
  LockFileInfo,
  McpTool,
  JsonRpcRequest,
  JsonRpcResponse,
  BridgeConfig,
  DEFAULT_CONFIG,
} from "./types.js";

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timeout: NodeJS.Timeout;
}

type ClientState = "disconnected" | "connecting" | "connected" | "reconnecting";

const EXCLUDED_TOOLS = new Set([
  "closeAllDiffTabs",
  "openDiff",
  "saveDocument",
  "openFile",
]);

export class WebSocketClient extends EventEmitter {
  private ws: WebSocket | null = null;
  private requestId = 0;
  private pendingRequests = new Map<string, PendingRequest>();
  private tools: McpTool[] = [];
  private state: ClientState = "disconnected";
  private reconnectAttempts = 0;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private config: Required<BridgeConfig>;
  private lockInfo: LockFileInfo;

  constructor(lockInfo: LockFileInfo, config: Partial<BridgeConfig> = {}) {
    super();
    this.lockInfo = lockInfo;
    this.config = {
      reconnectInterval: config.reconnectInterval ?? 3000,
      maxReconnectAttempts: config.maxReconnectAttempts ?? 10,
      requestTimeout: config.requestTimeout ?? 30000,
    };
  }

  get isConnected(): boolean {
    return this.state === "connected";
  }

  get currentState(): ClientState {
    return this.state;
  }

  get availableTools(): McpTool[] {
    return [...this.tools];
  }

  async connect(): Promise<void> {
    if (this.state === "connected" || this.state === "connecting") {
      return;
    }

    this.state = "connecting";

    return new Promise((resolve, reject) => {
      const wsUrl = `ws://127.0.0.1:${this.lockInfo.port}`;

      this.ws = new WebSocket(wsUrl, {
        headers: {
          "x-claude-code-ide-authorization": this.lockInfo.authToken,
        },
      });

      const connectionTimeout = setTimeout(() => {
        this.ws?.close();
        reject(new Error("Connection timeout"));
      }, 10000);

      this.ws.on("open", async () => {
        clearTimeout(connectionTimeout);
        this.log(`Connected to claudecode.nvim on port ${this.lockInfo.port}`);
        this.state = "connected";
        this.reconnectAttempts = 0;

        try {
          await this.initialize();
          await this.discoverTools();
          this.emit("connected");
          resolve();
        } catch (error) {
          this.ws?.close();
          reject(error);
        }
      });

      this.ws.on("message", (data) => this.handleMessage(data));

      this.ws.on("error", (error) => {
        clearTimeout(connectionTimeout);
        this.log(`WebSocket error: ${error.message}`);
        this.emit("error", error);

        if (this.state === "connecting") {
          reject(error);
        }
      });

      this.ws.on("close", () => {
        this.log("WebSocket closed");
        const wasConnected = this.state === "connected";
        this.state = "disconnected";
        this.ws = null;

        // Reject all pending requests
        for (const [id, pending] of this.pendingRequests) {
          clearTimeout(pending.timeout);
          pending.reject(new Error("Connection closed"));
          this.pendingRequests.delete(id);
        }

        if (wasConnected) {
          this.emit("disconnected");
          this.scheduleReconnect();
        }
      });
    });
  }

  private scheduleReconnect(): void {
    if (this.reconnectAttempts >= this.config.maxReconnectAttempts) {
      this.log("Max reconnection attempts reached");
      this.emit("error", new Error("Max reconnection attempts reached"));
      return;
    }

    this.state = "reconnecting";
    this.reconnectAttempts++;

    this.log(
      `Scheduling reconnect attempt ${this.reconnectAttempts}/${this.config.maxReconnectAttempts}`
    );

    this.reconnectTimer = setTimeout(async () => {
      try {
        await this.connect();
      } catch (error) {
        this.log(`Reconnection failed: ${(error as Error).message}`);
      }
    }, this.config.reconnectInterval);
  }

  disconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    this.reconnectAttempts = this.config.maxReconnectAttempts; // Prevent reconnection
    this.ws?.close();
  }

  private handleMessage(data: WebSocket.RawData): void {
    try {
      const msg = JSON.parse(data.toString()) as JsonRpcResponse;

      if (msg.id !== undefined && this.pendingRequests.has(String(msg.id))) {
        const pending = this.pendingRequests.get(String(msg.id))!;
        this.pendingRequests.delete(String(msg.id));
        clearTimeout(pending.timeout);

        if (msg.error) {
          pending.reject(new Error(msg.error.message));
        } else {
          pending.resolve(msg.result);
        }
      }
    } catch (error) {
      this.log(`Failed to parse message: ${(error as Error).message}`);
    }
  }

  private async initialize(): Promise<void> {
    await this.sendRequest("initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: {
        name: "claudecode-mcp-bridge",
        version: "2.0.0",
      },
    });
  }

  private async discoverTools(): Promise<void> {
    const result = (await this.sendRequest("tools/list", {})) as {
      tools?: McpTool[];
    };
    const allTools = result.tools ?? [];
    this.tools = allTools.filter((tool) => !EXCLUDED_TOOLS.has(tool.name));
    this.log(
      `Discovered ${allTools.length} tools, exposing ${this.tools.length} (filtered ${EXCLUDED_TOOLS.size})`
    );
    this.emit("toolsUpdated", this.tools);
  }

  sendRequest(method: string, params: Record<string, unknown>): Promise<unknown> {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        reject(new Error("WebSocket not connected"));
        return;
      }

      const id = `req-${++this.requestId}`;

      const timeout = setTimeout(() => {
        this.pendingRequests.delete(id);
        reject(new Error(`Request timeout: ${method}`));
      }, this.config.requestTimeout);

      this.pendingRequests.set(id, { resolve, reject, timeout });

      const msg: JsonRpcRequest = {
        jsonrpc: "2.0",
        id,
        method,
        params,
      };

      this.ws.send(JSON.stringify(msg));
    });
  }

  async callTool(
    name: string,
    args: Record<string, unknown> = {}
  ): Promise<unknown> {
    return this.sendRequest("tools/call", {
      name,
      arguments: args,
    });
  }

  private log(message: string): void {
    console.error(`[claudecode-bridge] ${message}`);
  }
}
