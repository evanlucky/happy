import { describe, expect, it } from 'vitest';
import { OutgoingMessageQueue } from './OutgoingMessageQueue';

describe('OutgoingMessageQueue (async sendFunction)', () => {
    it('serializes async sends: item N+1 only fires after item N resolves', async () => {
        let item1Started = false;
        let item1Resolved = false;
        let item2Started = false;
        let resolveItem1: (() => void) | null = null;

        const queue = new OutgoingMessageQueue((message) => {
            if (message.id === 'row1') {
                item1Started = true;
                return new Promise<void>((resolve) => {
                    resolveItem1 = resolve;
                }).then(() => {
                    item1Resolved = true;
                });
            }
            if (message.id === 'row2') {
                item2Started = true;
                return Promise.resolve();
            }
            return Promise.resolve();
        });

        queue.enqueue({ id: 'row1', type: 'user' });
        queue.enqueue({ id: 'row2', type: 'user' });

        // Give the queue a few microtasks to spin up
        await new Promise((r) => setTimeout(r, 10));

        // row1 must have started, row2 must NOT have started yet (still gated
        // on the unresolved promise from row1's send)
        expect(item1Started).toBe(true);
        expect(item2Started).toBe(false);

        // Resolve row1's send; row2 should now fire on the next drain tick
        resolveItem1!();
        await new Promise((r) => setTimeout(r, 10));

        expect(item1Resolved).toBe(true);
        expect(item2Started).toBe(true);
    });

    it('preserves order across mixed sync and async sendFunctions', async () => {
        const sentOrder: string[] = [];
        const pendingResolvers: Array<() => void> = [];

        const queue = new OutgoingMessageQueue((message) => {
            sentOrder.push(message.id);
            if (message.id === 'async-a') {
                return new Promise<void>((resolve) => {
                    pendingResolvers.push(resolve);
                });
            }
            if (message.id === 'async-b') {
                return new Promise<void>((resolve) => {
                    pendingResolvers.push(resolve);
                });
            }
            return; // sync for the others
        });

        // System messages are skipped by the queue itself, so don't use them
        queue.enqueue({ id: 'sync-1', type: 'user' });
        queue.enqueue({ id: 'async-a', type: 'assistant' });
        queue.enqueue({ id: 'sync-2', type: 'user' });
        queue.enqueue({ id: 'async-b', type: 'assistant' });

        // Resolve the async ones in submission order
        await new Promise((r) => setTimeout(r, 10));
        expect(pendingResolvers.length).toBe(1);
        pendingResolvers[0]!();

        await new Promise((r) => setTimeout(r, 10));
        expect(pendingResolvers.length).toBe(2);
        pendingResolvers[1]!();

        await new Promise((r) => setTimeout(r, 10));

        // sync-1 fires immediately, then async-a blocks until resolved,
        // then sync-2 and async-b fire in order.
        expect(sentOrder).toEqual(['sync-1', 'async-a', 'sync-2', 'async-b']);
    });

    it('flush() awaits in-flight async sends before resolving', async () => {
        let row1Done = false;
        let resolveRow1: (() => void) | null = null;
        const queue = new OutgoingMessageQueue((message) => {
            if (message.id === 'row1') {
                return new Promise<void>((resolve) => {
                    resolveRow1 = () => {
                        row1Done = true;
                        resolve();
                    };
                });
            }
            return Promise.resolve();
        });

        queue.enqueue({ id: 'row1', type: 'user' });
        await new Promise((r) => setTimeout(r, 10));

        // row1 is mid-flight; flush should not resolve until row1 resolves
        let flushResolved = false;
        const flushPromise = queue.flush().then(() => {
            flushResolved = true;
        });

        await new Promise((r) => setTimeout(r, 10));
        expect(row1Done).toBe(false);
        expect(flushResolved).toBe(false);

        resolveRow1!();
        await flushPromise;

        expect(row1Done).toBe(true);
        expect(flushResolved).toBe(true);
    });

    it('releaseToolCall fires delayed + async items in release order', async () => {
        const sentOrder: string[] = [];
        const pendingResolvers: Array<() => void> = [];

        const queue = new OutgoingMessageQueue((message) => {
            sentOrder.push(message.id);
            if (message.id === 'async-a') {
                return new Promise<void>((resolve) => pendingResolvers.push(resolve));
            }
            if (message.id === 'async-b') {
                return new Promise<void>((resolve) => pendingResolvers.push(resolve));
            }
            return;
        });

        // Two delayed items tied to the same tool call. Neither fires
        // until releaseToolCall runs.
        queue.enqueue({ id: 'async-a', type: 'assistant' }, { delay: 60_000, toolCallIds: ['tc_1'] });
        queue.enqueue({ id: 'async-b', type: 'assistant' }, { delay: 60_000, toolCallIds: ['tc_1'] });

        // Nothing fires yet
        await new Promise((r) => setTimeout(r, 10));
        expect(sentOrder).toEqual([]);

        await queue.releaseToolCall('tc_1');
        await new Promise((r) => setTimeout(r, 10));

        // Both are released, but async-a still blocks async-b
        expect(pendingResolvers.length).toBe(1);
        pendingResolvers[0]!();
        await new Promise((r) => setTimeout(r, 10));

        expect(pendingResolvers.length).toBe(2);
        pendingResolvers[1]!();
        await new Promise((r) => setTimeout(r, 10));

        expect(sentOrder).toEqual(['async-a', 'async-b']);
    });

    it('skips system messages even when sendFunction would block', async () => {
        // The queue's existing behaviour: system messages are not handed to
        // the sendFunction at all. Confirm this still holds now that
        // processQueueInternal awaits.
        const sent: any[] = [];
        const queue = new OutgoingMessageQueue((message) => {
            sent.push(message);
            return Promise.resolve();
        });

        queue.enqueue({ id: 'system', type: 'system' });
        queue.enqueue({ id: 'user', type: 'user' });

        await new Promise((r) => setTimeout(r, 10));
        expect(sent.map((m) => m.id)).toEqual(['user']);
    });
});