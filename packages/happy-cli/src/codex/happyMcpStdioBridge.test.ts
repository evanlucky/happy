/**
 * Tests for `happyMcpStdioBridge.ts`.
 *
 * The bridge is a STDIO MCP server that mirrors every tool exposed by the
 * upstream Happy HTTP MCP server. We can't easily exercise the real STDIO
 * transport in-process, so we test the two pieces that matter:
 *
 *   1. `toZodShape` — 把上游 MCP JSON Schema 转成 `registerTool`
 *      需要的 Zod shape，让 Codex 看到和 Happy HTTP MCP 服务端一致的参数名。
 *
 *   2. `discoverAndRegister` — given a fake upstream client that returns a
 *      tool list, the local server's `tools/list` should expose the same
 *      names. Calls should round-trip through the upstream client.
 */

import { describe, expect, it, vi } from 'vitest';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { z } from 'zod';

import { toZodShape, discoverAndRegister } from './happyMcpStdioBridge';

async function makeServerClientPair() {
    const server = new McpServer({ name: 'mcp', version: '0.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'mcp-test', version: '0.0.0' }, { capabilities: {} });
    // Defer connect so the test can register tools first. `connect` locks
    // the tool registry on McpServer.
    const connect = () => Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    return { server, client, connect };
}

describe('toZodShape', () => {
    it('preserves required and optional object properties from JSON Schema', () => {
        const shape = toZodShape({
            type: 'object',
            properties: {
                path: {
                    type: 'string',
                    description: 'Absolute path to the image file on local disk',
                    minLength: 1,
                },
                caption: {
                    type: 'string',
                    description: 'Optional short caption shown next to the image',
                    maxLength: 500,
                },
            },
            required: ['path'],
        });
        const parser = z.object(shape);

        expect(Object.keys(shape).sort()).toEqual(['caption', 'path']);
        expect(parser.safeParse({ path: '/tmp/x.png' }).success).toBe(true);
        expect(parser.safeParse({ path: '', caption: 'hello' }).success).toBe(false);
        expect(parser.safeParse({ caption: 'hello' }).success).toBe(false);
        expect(parser.safeParse({ path: '/tmp/x.png', caption: 'a'.repeat(501) }).success).toBe(false);
    });

    it('falls back to a permissive value field for unrecognized schemas', () => {
        const shape = toZodShape(null);

        expect(Object.keys(shape)).toEqual(['value']);
        expect(z.object(shape).safeParse({ value: { anything: true } }).success).toBe(true);
    });
});

describe('discoverAndRegister (dynamic tool mirroring)', () => {
    it('mirrors every tool the upstream exposes onto the local server', async () => {
        const upstream = await makeServerClientPair();
        const downstream = await makeServerClientPair();

        // Register two tools on the upstream BEFORE connecting — McpServer
        // locks its tool registry on connect.
        upstream.server.registerTool(
            'change_title',
            { description: 'Change the title of the current chat session', inputSchema: { title: z.string() } },
            async (): Promise<{ content: { type: 'text'; text: string }[] }> => ({ content: [{ type: 'text', text: 'ok' }] }),
        );
        upstream.server.registerTool(
            'send_image',
            { description: 'Send an image to happy-app', inputSchema: { path: z.string() } },
            async (): Promise<{ content: { type: 'text'; text: string }[] }> => ({ content: [{ type: 'text', text: 'sent' }] }),
        );
        await upstream.connect();

        // Use discoverAndRegister as production would (registers onto the
        // not-yet-connected downstream server).
        await discoverAndRegister(downstream.server, upstream.client);
        await downstream.connect();

        const downstreamList = await downstream.client.listTools();
        const names = downstreamList.tools.map((t) => t.name).sort();
        expect(names).toEqual(['change_title', 'send_image']);
    });

    it('callTool round-trips through the upstream and returns its response', async () => {
        const upstream = await makeServerClientPair();
        const downstream = await makeServerClientPair();

        const upstreamSpy = vi.fn(async (): Promise<{ content: { type: 'text'; text: string }[] }> => ({
            content: [{ type: 'text', text: 'echo:ok' }],
        }));
        upstream.server.registerTool(
            'echo',
            { description: 'echo tool', inputSchema: { value: z.string() } },
            upstreamSpy,
        );
        await upstream.connect();

        await discoverAndRegister(downstream.server, upstream.client);
        await downstream.connect();

        const result = await downstream.client.callTool({ name: 'echo', arguments: { value: 'hello' } });
        // The bridge forwards whatever arguments the SDK hands it; we only
        // assert that the upstream tool was called and that its response
        // text round-tripped back to the downstream caller.
        expect(upstreamSpy).toHaveBeenCalledTimes(1);
        const text = (result.content as any[])[0]?.text;
        expect(text).toBe('echo:ok');
    });
});
