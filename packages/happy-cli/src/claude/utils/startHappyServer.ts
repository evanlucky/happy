/**
 * Happy MCP server
 * Provides Happy CLI specific tools:
 *   - change_title: rename the current chat session
 *   - send_image:   push a local image file to the user's happy app as an image bubble
 *
 * Uses stateless StreamableHTTP: each request gets a fresh McpServer + transport.
 * This is required by MCP SDK >=1.27 which rejects reuse of an already-connected transport.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { createServer } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { AddressInfo } from "node:net";
import { z } from "zod";
import { logger } from "@/ui/logger";
import { ApiSessionClient } from "@/api/apiSession";
import { randomUUID } from "node:crypto";

/**
 * Per-call agent context for `send_image`. Each backend (Claude/Codex/Gemini)
 * plugs in a closure that returns the live turn id and (optionally) a
 * transcript-row anchor (claudeUuid or codexItemId) at the moment the tool
 * is invoked. Falls back to `null` when the agent hasn't entered a turn yet
 * — `ApiSessionClient.uploadAgentImageFromPath` then degrades to a
 * `user`-role envelope so the image still reaches the phone.
 */
export type HappyAgentContext = {
    turn: string | null;
    codexItemId?: string | null;
    claudeUuid?: string | null;
};

export type HappyServerOptions = {
    getAgentContext?: () => HappyAgentContext;
};

function createMcpServer(
    client: ApiSessionClient,
    options: HappyServerOptions,
): McpServer {
    const mcp = new McpServer({
        name: "Happy MCP",
        version: "1.0.0",
    });

    // -- change_title --------------------------------------------------------
    mcp.registerTool('change_title', {
        description: 'Change the title of the current chat session',
        title: 'Change Chat Title',
        inputSchema: {
            title: z.string().describe('The new title for the chat session'),
        },
    }, async (args) => {
        try {
            client.sendClaudeSessionMessage({
                type: 'summary',
                summary: args.title,
                leafUuid: randomUUID()
            });
            return {
                content: [{ type: 'text', text: `Successfully changed chat title to: "${args.title}"` }],
                isError: false,
            };
        } catch (error) {
            logger.debug('[happyMCP] change_title failed', error);
            return {
                content: [{ type: 'text', text: `Failed to change chat title: ${error instanceof Error ? error.message : String(error)}` }],
                isError: true,
            };
        }
    });

    // -- send_image ----------------------------------------------------------
    mcp.registerTool('send_image', {
        title: 'Send Image',
        description:
            "Send a local image file to the user's happy mobile app as an image bubble " +
            "in the chat. Use this whenever you want to show the user an image you " +
            "generated, saved, or downloaded. Path must be absolute. Returns a short " +
            "text confirmation. Caption is shown to the user but does not reach the model again.",
        inputSchema: {
            path: z.string().min(1).describe('Absolute path to the image file on local disk (e.g. /tmp/foo.png)'),
            caption: z.string().max(500).optional().describe('Optional short caption shown next to the image on the phone'),
        },
    }, async (args) => {
        const ctx = options.getAgentContext?.() ?? { turn: null };
        const result = await client.uploadAgentImageFromPath(args.path, {
            caption: args.caption,
            overrideTurn: ctx.turn,
            overrideCodexItemId: ctx.codexItemId ?? null,
            overrideClaudeUuid: ctx.claudeUuid ?? null,
        });

        if (!result.ok) {
            return {
                content: [{ type: 'text', text: result.error }],
                isError: true,
            };
        }

        const sizeMB = (result.size / 1024 / 1024).toFixed(1);
        const captionNote = args.caption ? ` with caption "${args.caption}"` : '';
        return {
            content: [{
                type: 'text',
                text: `Sent ${args.path} (${sizeMB} MB) to happy-app${captionNote}.`,
            }],
            isError: false,
        };
    });

    return mcp;
}

export async function startHappyServer(
    client: ApiSessionClient,
    options: HappyServerOptions = {},
) {
    logger.debug(`[happyMCP] server:start sessionId=${client.sessionId}`);

    const server = createServer(async (req, res) => {
        const mcp = createMcpServer(client, options);
        try {
            const transport = new StreamableHTTPServerTransport({
                sessionIdGenerator: undefined
            });
            await mcp.connect(transport);
            await transport.handleRequest(req, res);
            res.on('close', () => {
                transport.close();
                mcp.close();
            });
        } catch (error) {
            logger.debug("Error handling request:", error);
            if (!res.headersSent) {
                res.writeHead(500).end();
            }
            mcp.close();
        }
    });

    const baseUrl = await new Promise<URL>((resolve) => {
        server.listen(0, "127.0.0.1", () => {
            const addr = server.address() as AddressInfo;
            resolve(new URL(`http://127.0.0.1:${addr.port}`));
        });
    });

    logger.debug(`[happyMCP] server:ready sessionId=${client.sessionId} url=${baseUrl.toString()}`);

    return {
        url: baseUrl.toString(),
        toolNames: ['change_title', 'send_image'],
        stop: () => {
            logger.debug(`[happyMCP] server:stop sessionId=${client.sessionId}`);
            server.close();
        }
    }
}
