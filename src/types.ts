/**
 * Lock file content stored by claudecode.nvim
 */
export interface LockFileContent {
  authToken: string;
  workspaceFolders?: string[];
}

/**
 * Parsed lock file info with port extracted from filename
 */
export interface LockFileInfo {
  port: number;
  authToken: string;
  workspaceFolders: string[];
  filePath: string;
}

/**
 * JSON-RPC 2.0 request message
 */
export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id: string | number;
  method: string;
  params?: Record<string, unknown>;
}

/**
 * JSON-RPC 2.0 response message
 */
export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: string | number;
  result?: unknown;
  error?: JsonRpcError;
}

/**
 * JSON-RPC 2.0 error object
 */
export interface JsonRpcError {
  code: number;
  message: string;
  data?: unknown;
}

/**
 * MCP Tool definition
 */
export interface McpTool {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

/**
 * MCP Tool call result
 */
export interface McpToolResult {
  content: McpContent[];
  isError?: boolean;
}

/**
 * MCP content types
 */
export type McpContent =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string }
  | { type: "resource"; resource: { uri: string; text?: string; blob?: string } };

/**
 * WebSocket client events
 */
export interface WebSocketClientEvents {
  connected: () => void;
  disconnected: () => void;
  error: (error: Error) => void;
  toolsUpdated: (tools: McpTool[]) => void;
}

/**
 * Configuration options for the bridge
 */
export interface BridgeConfig {
  reconnectInterval?: number;
  maxReconnectAttempts?: number;
  requestTimeout?: number;
}

export const DEFAULT_CONFIG: Required<BridgeConfig> = {
  reconnectInterval: 3000,
  maxReconnectAttempts: 10,
  requestTimeout: 30000,
};
