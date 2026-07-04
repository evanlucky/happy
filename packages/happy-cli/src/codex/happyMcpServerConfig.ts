import { join } from 'node:path';

export function buildHappyMcpServers(opts: {
    projectRoot: string;
    nodePath: string;
    happyServerUrl: string;
}) {
    return {
        happy: {
            command: opts.nodePath,
            args: [
                '--no-warnings',
                '--no-deprecation',
                join(opts.projectRoot, 'dist', 'codex', 'happyMcpStdioBridge.mjs'),
                '--url',
                opts.happyServerUrl,
            ],
        },
    } as const;
}
