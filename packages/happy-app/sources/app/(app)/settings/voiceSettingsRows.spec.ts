import { describe, expect, it } from 'vitest';
import { getVoiceByoRowOrder, shouldShowVoicePromptGuide } from './voiceSettingsRows';

describe('voiceSettingsRows', () => {
    it('keeps the fixed BYO rows visible in order', () => {
        expect(getVoiceByoRowOrder()).toEqual([
            'addAgent',
            'agentIds',
            'bypassToken',
        ]);
    });

    it('shows the prompt guide only when a custom agent is configured', () => {
        expect(shouldShowVoicePromptGuide(null)).toBe(false);
        expect(shouldShowVoicePromptGuide('')).toBe(false);
        expect(shouldShowVoicePromptGuide('agent-1')).toBe(true);
    });
});
