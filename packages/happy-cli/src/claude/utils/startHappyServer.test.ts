/**
 * Tests for the happy MCP server (`startHappyServer.ts`).
 *
 * Spins up a real `McpServer` over real HTTP, then connects a real
 * `@modelcontextprotocol/sdk` Client to drive the protocol. The
 * `ApiSessionClient` is replaced with a hand-rolled stub that exposes only
 * the methods the MCP handler needs — this keeps the test fast and free of
 * any network or socket.io dependency.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { startHappyServer, type HappyAgentContext } from './startHappyServer';

const PNG_1X1 = new Uint8Array([
    0x89, 0x50, 0x4E, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, // signature
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, // IHDR
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
    0x89, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x44, 0x41, // IDAT
    0x54, 0x78, 0x9c, 0x62, 0x00, 0x01, 0x00, 0x00,
    0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
    0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, // IEND
    0x42, 0x60, 0x82,
]);

type UploadCall = { filePath: string; opts: any };

function makeStubClient() {
    const calls: UploadCall[] = [];
    let nextResult:
        | { ok: true; envelope: any; size: number }
        | { ok: false; error: string } = {
        ok: true,
        size: PNG_1X1.length,
        envelope: {
            id: 'env-1',
            time: 1700000000000,
            role: 'agent',
            turn: 'turn-1',
            ev: { t: 'file', ref: 'r-1', name: 'cat.png', size: PNG_1X1.length, mimeType: 'image/png' },
        },
    };
    const stub: any = {
        sessionId: 'session-test',
        uploadAgentImageFromPath: async (filePath: string, opts: any) => {
            calls.push({ filePath, opts });
            return nextResult;
        },
        setNextResult: (r: typeof nextResult) => { nextResult = r; },
    };
    return { stub, calls, setNextResult: (r: typeof nextResult) => { nextResult = r; } };
}

async function connect(url: string): Promise<{ client: Client; transport: StreamableHTTPClientTransport }> {
    const transport = new StreamableHTTPClientTransport(new URL(url));
    const client = new Client({ name: 'happy-mcp-test', version: '0.0.0' }, { capabilities: {} });
    await client.connect(transport);
    return { client, transport };
}

describe('startHappyServer', () => {
    let scratchDir: string;
    let server: { url: string; toolNames: string[]; stop: () => void } | null = null;
    let client: Client | null = null;
    let transport: StreamableHTTPClientTransport | null = null;
    let stub: ReturnType<typeof makeStubClient>;

    beforeEach(() => {
        scratchDir = mkdtempSync(join(tmpdir(), 'happy-mcp-test-'));
        stub = makeStubClient();
    });

    afterEach(async () => {
        if (client) await client.close().catch(() => undefined);
        if (transport) await transport.close().catch(() => undefined);
        if (server) server.stop();
        rmSync(scratchDir, { recursive: true, force: true });
        client = null;
        transport = null;
        server = null;
    });

    it('registers both change_title and send_image in tools/list', async () => {
        server = await startHappyServer(stub.stub);
        ({ client, transport } = await connect(server.url));

        const { tools } = await client.listTools();
        const names = tools.map((t) => t.name).sort();
        expect(names).toEqual(['change_title', 'send_image']);
        expect(server.toolNames.sort()).toEqual(['change_title', 'send_image']);
    });

    it('send_image forwards absolute path, caption, and agent context to uploadAgentImageFromPath', async () => {
        const ctx: HappyAgentContext = { turn: 'turn-ctx', codexItemId: 'item-1', claudeUuid: 'cu-1' };
        server = await startHappyServer(stub.stub, { getAgentContext: () => ctx });
        ({ client, transport } = await connect(server.url));

        const pngPath = join(scratchDir, 'cat.png');
        writeFileSync(pngPath, PNG_1X1);

        const result = await client.callTool({
            name: 'send_image',
            arguments: { path: pngPath, caption: 'a cat' },
        });

        expect(result.isError).toBeFalsy();
        expect(stub.calls).toHaveLength(1);
        expect(stub.calls[0].filePath).toBe(pngPath);
        expect(stub.calls[0].opts).toEqual({
            caption: 'a cat',
            overrideTurn: 'turn-ctx',
            overrideCodexItemId: 'item-1',
            overrideClaudeUuid: 'cu-1',
        });

        const text = (result.content as any[])[0]?.text ?? '';
        expect(text).toMatch(/^Sent .*cat\.png \(\d+\.\d MB\) to happy-app with caption "a cat"\.$/);
    });

    it('send_image returns isError with descriptive text when upload fails', async () => {
        server = await startHappyServer(stub.stub, { getAgentContext: () => ({ turn: null }) });
        ({ client, transport } = await connect(server.url));

        stub.setNextResult({ ok: false, error: 'File not found or not readable: /nope.png' });

        const result = await client.callTool({
            name: 'send_image',
            arguments: { path: '/nope.png' },
        });

        expect(result.isError).toBe(true);
        const text = (result.content as any[])[0]?.text ?? '';
        expect(text).toContain('File not found or not readable');
    });

    it('send_image omits the caption note when caption is not provided', async () => {
        server = await startHappyServer(stub.stub, { getAgentContext: () => ({ turn: 't' }) });
        ({ client, transport } = await connect(server.url));

        const pngPath = join(scratchDir, 'red.png');
        writeFileSync(pngPath, PNG_1X1);

        const result = await client.callTool({ name: 'send_image', arguments: { path: pngPath } });

        expect(result.isError).toBeFalsy();
        const text = (result.content as any[])[0]?.text ?? '';
        expect(text).not.toContain('caption');
        expect(text).toMatch(/to happy-app\.$/);
    });

    it('send_image still works when no getAgentContext is supplied (defaults to null turn)', async () => {
        server = await startHappyServer(stub.stub);
        ({ client, transport } = await connect(server.url));

        const pngPath = join(scratchDir, 'free.png');
        writeFileSync(pngPath, PNG_1X1);

        const result = await client.callTool({ name: 'send_image', arguments: { path: pngPath } });

        expect(result.isError).toBeFalsy();
        expect(stub.calls[0].opts.overrideTurn).toBeNull();
    });
});
