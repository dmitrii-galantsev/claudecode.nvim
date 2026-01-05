import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type CallToolResult,
} from "@modelcontextprotocol/sdk/types.js";
import type { WebSocketClient } from "./websocket-client.js";

export class McpServer {
  private server: Server;
  private wsClient: WebSocketClient;

  constructor(wsClient: WebSocketClient) {
    this.wsClient = wsClient;

    this.server = new Server(
      {
        name: "claudecode-bridge",
        version: "2.0.0",
      },
      {
        capabilities: {
          tools: {},
        },
      }
    );

    this.setupHandlers();
  }

  private setupHandlers(): void {
    // List available tools
    this.server.setRequestHandler(ListToolsRequestSchema, async () => {
      return { tools: this.wsClient.availableTools };
    });

    // Handle tool calls
    this.server.setRequestHandler(CallToolRequestSchema, async (request): Promise<CallToolResult> => {
      const { name, arguments: args } = request.params;

      if (!this.wsClient.isConnected) {
        return {
          content: [
            {
              type: "text" as const,
              text: "Error: Not connected to claudecode.nvim",
            },
          ],
          isError: true,
        };
      }

      try {
        const result = (await this.wsClient.callTool(
          name,
          args as Record<string, unknown>
        )) as CallToolResult;
        return result;
      } catch (error) {
        return {
          content: [
            {
              type: "text" as const,
              text: `Error: ${(error as Error).message}`,
            },
          ],
          isError: true,
        };
      }
    });
  }

  async start(): Promise<void> {
    const transport = new StdioServerTransport();
    await this.server.connect(transport);
    this.log("MCP server running on stdio");
  }

  private log(message: string): void {
    console.error(`[claudecode-bridge] ${message}`);
  }
}
