#!/usr/bin/env node

/**
 * claudecode-mcp-bridge
 *
 * Connects to claudecode.nvim's WebSocket server and exposes all its tools
 * as a stdio-based MCP server for Claude Code.
 */

import { findNewestLockFile } from "./lock-file.js";
import { WebSocketClient } from "./websocket-client.js";
import { McpServer } from "./mcp-server.js";

function log(message: string): void {
  console.error(`[claudecode-bridge] ${message}`);
}

async function main(): Promise<void> {
  log("Starting claudecode-mcp-bridge v2.0.0");

  // Find the lock file
  let lockInfo;
  try {
    lockInfo = findNewestLockFile();
    log(`Found lock file for port ${lockInfo.port}`);
  } catch (error) {
    log(`Failed to find lock file: ${(error as Error).message}`);
    process.exit(1);
  }

  // Create and connect WebSocket client
  const wsClient = new WebSocketClient(lockInfo, {
    reconnectInterval: 3000,
    maxReconnectAttempts: 10,
    requestTimeout: 30000,
  });

  wsClient.on("connected", () => {
    log("WebSocket connected");
  });

  wsClient.on("disconnected", () => {
    log("WebSocket disconnected, will attempt to reconnect...");
  });

  wsClient.on("error", (error: Error) => {
    log(`WebSocket error: ${error.message}`);
  });

  wsClient.on("toolsUpdated", (tools: unknown[]) => {
    log(`Tools updated: ${tools.length} tools available`);
  });

  try {
    await wsClient.connect();
  } catch (error) {
    log(`Failed to connect to claudecode.nvim: ${(error as Error).message}`);
    process.exit(1);
  }

  // Create and start MCP server
  const mcpServer = new McpServer(wsClient);

  try {
    await mcpServer.start();
    log("Bridge is ready");
  } catch (error) {
    log(`Failed to start MCP server: ${(error as Error).message}`);
    wsClient.disconnect();
    process.exit(1);
  }

  // Handle shutdown gracefully
  const shutdown = (): void => {
    log("Shutting down...");
    wsClient.disconnect();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((error: Error) => {
  console.error(`[claudecode-bridge] Fatal error: ${error.message}`);
  process.exit(1);
});
