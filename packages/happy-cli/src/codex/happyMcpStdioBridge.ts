/**
 * Happy MCP STDIO Bridge
 *
 * STDIO MCP server that forwards every tool call to an existing Happy HTTP
 * MCP server using the StreamableHTTPClientTransport. On startup it
 * dynamically discovers the tool list (`tools/list`) from the upstream and
 * re-registers each tool locally so any tool added to the Happy HTTP server
 * (e.g. `change_title`, `send_image`) becomes visible to STDIO-only clients
 * like Codex and Gemini without bridge code changes.
 *
 * Configure the target HTTP MCP URL via env var `HAPPY_HTTP_MCP_URL` or
 * via CLI flag `--url <http://127.0.0.1:PORT>`.
 *
 * Note: This process must not print to stdout as it would break MCP STDIO.
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { z } from 'zod';

function parseArgs(argv: string[]): { url: string | null } {
  let url: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--url' && i + 1 < argv.length) {
      url = argv[i + 1];
      i++;
    }
  }
  return { url };
}

/**
 * The MCP SDK's `registerTool` expects a `ZodRawShape` (a flat object whose
 * values are Zod types). The upstream Happy HTTP MCP server already
 * validates the input against its own JSON Schema, so the bridge accepts
 * any flat object and forwards the original arguments as-is.
 */
export function toZodShape(_inputSchema: unknown): z.ZodRawShape {
  return { value: z.any().optional() };
}

export async function discoverAndRegister(server: McpServer, httpClient: Client): Promise<string[]> {
  const { tools } = await httpClient.listTools();
  for (const tool of tools) {
    server.registerTool(
      tool.name,
      {
        description: tool.description ?? '',
        title: tool.name,
        inputSchema: toZodShape(tool.inputSchema),
      },
      async (rawArgs) => {
        try {
          // The downstream SDK hands the raw JSON-RPC `arguments` object
          // straight to the handler. Forward it unchanged — the upstream
          // HTTP MCP server validates the shape against its own schema.
          const args = (rawArgs ?? {}) as Record<string, unknown>;
          const response = await httpClient.callTool({ name: tool.name, arguments: args });
          return response as any;
        } catch (error) {
          return {
            content: [
              { type: 'text', text: `Tool ${tool.name} failed: ${error instanceof Error ? error.message : String(error)}` },
            ],
            isError: true,
          };
        }
      },
    );
  }
  return tools.map((t) => t.name);
}

async function main() {
  // Resolve target HTTP MCP URL
  const { url: urlFromArgs } = parseArgs(process.argv.slice(2));
  const baseUrl = urlFromArgs || process.env.HAPPY_HTTP_MCP_URL || '';

  if (!baseUrl) {
    // Write to stderr; never stdout.
    process.stderr.write(
      '[happy-mcp] Missing target URL. Set HAPPY_HTTP_MCP_URL or pass --url <http://127.0.0.1:PORT>\n'
    );
    process.exit(2);
  }

  // Connect to upstream HTTP MCP
  const httpClient = new Client(
    { name: 'happy-stdio-bridge', version: '1.0.0' },
    { capabilities: {} }
  );
  const transport = new StreamableHTTPClientTransport(new URL(baseUrl));
  await httpClient.connect(transport);

  // Create STDIO MCP server and mirror every upstream tool locally
  const server = new McpServer({
    name: 'Happy MCP Bridge',
    version: '1.0.0',
  });

  const toolNames = await discoverAndRegister(server, httpClient);
  process.stderr.write(`[happy-mcp] Forwarding ${toolNames.length} tool(s): ${toolNames.join(', ')}\n`);

  // Start STDIO transport
  const stdio = new StdioServerTransport();
  await server.connect(stdio);
}

// Start only when invoked as a script. Guarding with import.meta.url lets
// tests import `toZodShape` / `discoverAndRegister` without auto-starting
// the stdio server (which would call `process.exit` on failure and
// tear down the test runner).
if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    try {
      process.stderr.write(`[happy-mcp] Fatal: ${err instanceof Error ? err.message : String(err)}\n`);
    } finally {
      process.exit(1);
    }
  });
}
