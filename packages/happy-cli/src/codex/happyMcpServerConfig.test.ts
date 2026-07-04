import { describe, expect, it } from 'vitest';
import { join } from 'node:path';

import { buildHappyMcpServers } from './happyMcpServerConfig';

describe('buildHappyMcpServers', () => {
    it('starts the real bridge entrypoint instead of importing the bin wrapper', () => {
        const projectRoot = '/repo/packages/happy-cli';
        const config = buildHappyMcpServers({
            projectRoot,
            nodePath: '/node',
            happyServerUrl: 'http://127.0.0.1:12345/',
        });

        expect(config).toEqual({
            happy: {
                command: '/node',
                args: [
                    '--no-warnings',
                    '--no-deprecation',
                    join(projectRoot, 'dist', 'codex', 'happyMcpStdioBridge.mjs'),
                    '--url',
                    'http://127.0.0.1:12345/',
                ],
            },
        });
        expect(config.happy.args).not.toContain(join(projectRoot, 'bin', 'happy-mcp.mjs'));
    });
});
