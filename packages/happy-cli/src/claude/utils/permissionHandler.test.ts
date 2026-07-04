import { describe, expect, it, vi } from 'vitest';
import { PermissionHandler } from './permissionHandler';

vi.mock('@/lib', () => ({
    logger: {
        debug: vi.fn(),
    },
}));

function createSessionMock() {
    let state: Record<string, any> = {};

    const session: any = {
        client: {
            rpcHandlerManager: {
                registerHandler: vi.fn(),
            },
            updateAgentState: vi.fn((updater: (currentState: Record<string, any>) => Record<string, any>) => {
                state = updater(state);
                return state;
            }),
            sessionId: 'test-session',
            getMetadata: vi.fn(() => ({})),
        },
        api: {
            push: () => ({
                sendSessionNotification: vi.fn(),
            }),
        },
    };

    return { session, getState: () => state };
}

describe('PermissionHandler.abortPendingRequests', () => {
    it('rejects pending AskUserQuestion requests and clears agentState.requests', async () => {
        const { session, getState } = createSessionMock();
        const handler = new PermissionHandler(session);

        const controller = new AbortController();
        const pending = handler.handleToolCall(
            'AskUserQuestion',
            { questions: [] },
            { permissionMode: 'default' },
            { signal: controller.signal, toolUseID: 'call_aq_1' },
        );

        // Sanity: the request landed in agentState.requests
        expect(getState().requests.call_aq_1).toMatchObject({ tool: 'AskUserQuestion' });

        handler.abortPendingRequests('Turn aborted');

        await expect(pending).rejects.toThrow('Turn aborted');

        // Pending request moved to completedRequests with canceled status
        expect(getState().requests).toEqual({});
        expect(getState().completedRequests.call_aq_1).toMatchObject({
            tool: 'AskUserQuestion',
            status: 'canceled',
            reason: 'Turn aborted',
        });
    });

    it('preserves session-level accumulated state (allowedTools / permissionMode)', async () => {
        const { session } = createSessionMock();
        const handler = new PermissionHandler(session);

        // Approve a Bash literal so it lands in the allow list via the
        // permission response handler, simulating "Yes for this command".
        const responseHandler = session.client.rpcHandlerManager.registerHandler.mock.calls.find(
            (call: any[]) => call[0] === 'permission',
        )?.[1];

        const controller = new AbortController();
        const pending = handler.handleToolCall(
            'Bash',
            { command: 'ls' },
            { permissionMode: 'default' },
            { signal: controller.signal, toolUseID: 'call_bash_1' },
        );

        await responseHandler({
            id: 'call_bash_1',
            approved: true,
            mode: 'default',
            allowTools: ['Bash(ls)'],
        });

        const bashResult = await pending;
        expect(bashResult).toMatchObject({ behavior: 'allow' });

        // Now trigger a separate pending request and abort it.
        const controller2 = new AbortController();
        const pending2 = handler.handleToolCall(
            'AskUserQuestion',
            { questions: [] },
            { permissionMode: 'default' },
            { signal: controller2.signal, toolUseID: 'call_aq_2' },
        );

        handler.abortPendingRequests('Aborted by user');
        await expect(pending2).rejects.toThrow('Aborted by user');

        // The previously-allowed Bash(ls) must still be allowed — abort
        // must not have wiped the session-level allow list.
        const again = handler.handleToolCall(
            'Bash',
            { command: 'ls' },
            { permissionMode: 'default' },
            { signal: new AbortController().signal, toolUseID: 'call_bash_2' },
        );
        await expect(again).resolves.toMatchObject({ behavior: 'allow' });
    });
});
