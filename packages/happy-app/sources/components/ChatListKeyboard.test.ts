import { describe, expect, it } from 'vitest';

import { CHAT_LIST_KEYBOARD_SHOULD_PERSIST_TAPS } from './ChatListKeyboard';

describe('ChatList keyboard touch behavior', () => {
    it('keeps image tap gestures active while the composer is focused', () => {
        expect(CHAT_LIST_KEYBOARD_SHOULD_PERSIST_TAPS).toBe('always');
    });
});
