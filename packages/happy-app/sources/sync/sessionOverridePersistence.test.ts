import { describe, expect, it } from 'vitest';
import { mergeSessionModeOverride } from './sessionOverridePersistence';

describe('mergeSessionModeOverride', () => {
    it('stores an override even when the session is not loaded locally yet', () => {
        expect(mergeSessionModeOverride({}, {}, 'session-new', 'zai-coding-plan/glm-5.2', 'modelMode')).toEqual({
            'session-new': 'zai-coding-plan/glm-5.2',
        });
    });

    it('removes an override when the selected value is null', () => {
        expect(mergeSessionModeOverride({
            'session-new': 'zai-coding-plan/glm-5.2',
        }, {}, 'session-new', null, 'modelMode')).toEqual({});
    });
});
