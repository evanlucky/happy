import type { VoiceSession } from './types';
import { fetchVoiceCredentials } from '@/sync/apiVoice';
import { sync } from '@/sync/sync';
import { Modal } from '@/modal';
import { TokenStorage } from '@/auth/tokenStorage';
import { t } from '@/text';
import { requestMicrophonePermission, showMicrophonePermissionDeniedAlert } from '@/utils/microphonePermissions';
import { storage } from '@/sync/storage';
import {
    getVoiceMessageCount,
    getVoiceOnboardingPromptLoadCount,
    getVoiceSoftPaywallShownCount,
    incrementVoiceOnboardingPromptLoadCount,
    incrementVoiceSoftPaywallShown,
} from '@/sync/persistence';
import { buildVoiceFirstMessage, buildVoiceSystemPrompt } from './voiceSystemPrompt';
import { getVoiceUpsellVariant } from './voiceExperiment';

let voiceSession: VoiceSession | null = null;
let voiceSessionStarted: boolean = false;
let currentSessionId: string | null = null;
let currentVoiceConversationId: string | null = null;
let currentVoiceSessionStartedAt: number | null = null;

/**
 * Start a voice session. Returns the ElevenLabs conversation ID if started, null otherwise.
 */
export async function startRealtimeSession(sessionId: string, initialContext?: string): Promise<string | null> {
    currentVoiceConversationId = null;
    currentVoiceSessionStartedAt = null;

    if (!voiceSession) {
        console.warn('No voice session registered');
        return null;
    }

    // Show connecting state immediately so the user sees feedback
    storage.getState().setRealtimeStatus('connecting');

    // Request microphone permission before starting voice session
    // Critical for iOS/Android - first session will fail without this
    const permissionResult = await requestMicrophonePermission();
    if (!permissionResult.granted) {
        storage.getState().setRealtimeStatus('disconnected');
        showMicrophonePermissionDeniedAlert(permissionResult.canAskAgain);
        return null;
    }

    try {
        // Bypass Happy server token — only when user has their own custom agent.
        // Read the active id from voiceAgentIds[voiceActiveAgentIndex] (settingsParse
        // keeps voiceCustomAgentId derived, so this still works either way).
        const { voiceBypassToken, voiceAgentIds, voiceActiveAgentIndex, voiceCustomAgentId } = storage.getState().settings;
        const bypassAgentId = voiceAgentIds[voiceActiveAgentIndex] ?? voiceCustomAgentId;
        if (voiceBypassToken && bypassAgentId) {
            console.log('[Voice] Bypassing token, custom agent ID:', bypassAgentId);
            currentSessionId = sessionId;
            const conversationId = await voiceSession.startSession({
                sessionId,
                initialContext,
                agentId: bypassAgentId,
            });
            currentVoiceConversationId = conversationId;
            currentVoiceSessionStartedAt = Date.now();
            voiceSessionStarted = true;
            return conversationId;
        }

        const credentials = await TokenStorage.getCredentials();
        if (!credentials) {
            storage.getState().setRealtimeStatus('disconnected');
            Modal.alert(t('common.error'), t('errors.authenticationFailed'));
            return null;
        }

        const response = await fetchVoiceCredentials(credentials, sessionId);
        console.log('[Voice] fetchVoiceCredentials response:', response);

        if (!response.allowed) {
            storage.getState().setRealtimeStatus('disconnected');

            if (response.reason === 'voice_conversation_limit_reached') {
                Modal.alert(
                    t('errors.voiceLimitReachedTitle'),
                    t('errors.voiceConversationLimitReached'),
                );
                return null;
            }

            // Server hard-declined — must pay to continue
            console.log('[Voice] Not allowed (reason: %s), presenting must-pay paywall...', response.reason);
            const result = await sync.presentPaywall('voice_must_pay');
            console.log('[Voice] Must-pay paywall result:', result);
            if (result.purchased) {
                return startRealtimeSession(sessionId, initialContext);
            }
            return null;
        }

        const hasPro = storage.getState().purchases.entitlements['pro'] ?? false;
        const { voiceUpsellOverride, devModeEnabled } = storage.getState().localSettings;
        const voiceUpsellVariant = getVoiceUpsellVariant({
            override: voiceUpsellOverride,
            overrideEnabled: __DEV__ || devModeEnabled,
        });

        if (
            !hasPro &&
            voiceUpsellVariant === 'show-paywall-before-first-voice-chat' &&
            getVoiceSoftPaywallShownCount() < 1
        ) {
            console.log('[Voice] First voice attempt on free tier, showing soft paywall...');
            incrementVoiceSoftPaywallShown();
            const result = await sync.presentPaywall('voice_trial_eligible');
            console.log('[Voice] Soft paywall result:', result);
            // Dismissed or error — continue anyway, they can still use free tier.
        }

        currentSessionId = sessionId;
        const onboardingPromptLoadCount = getVoiceOnboardingPromptLoadCount();
        const voiceMessageCount = getVoiceMessageCount();
        const systemPrompt = buildVoiceSystemPrompt({
            initialContext,
            onboardingPromptLoadCount,
            voiceMessageCount,
            includePaidVoiceOnboarding: !hasPro && voiceUpsellVariant === 'voice-onboarding-and-upsell',
        });
        const firstMessage = buildVoiceFirstMessage({
            hasPro,
            onboardingPromptLoadCount,
            includePaidVoiceOnboarding: voiceUpsellVariant === 'voice-onboarding-and-upsell',
        });

        const startedConversationId = await voiceSession.startSession({
            sessionId,
            initialContext,
            systemPrompt,
            firstMessage,
            conversationToken: response.conversationToken,
            agentId: response.agentId,
            userId: response.elevenUserId,
        });
        if (!hasPro && voiceUpsellVariant === 'voice-onboarding-and-upsell') {
            incrementVoiceOnboardingPromptLoadCount();
        }
        currentVoiceConversationId = response.conversationId ?? startedConversationId;
        currentVoiceSessionStartedAt = Date.now();
        voiceSessionStarted = true;
        return currentVoiceConversationId;
    } catch (error) {
        console.error('Failed to start realtime session:', error);
        storage.getState().setRealtimeStatus('disconnected');
        currentSessionId = null;
        currentVoiceConversationId = null;
        currentVoiceSessionStartedAt = null;
        voiceSessionStarted = false;
        Modal.alert(t('common.error'), t('errors.voiceServiceUnavailable'));
        return null;
    }
}

export async function stopRealtimeSession() {
    if (!voiceSession) {
        return;
    }

    try {
        await voiceSession.endSession();
    } catch (error) {
        console.error('Failed to stop realtime session:', error);
    } finally {
        currentSessionId = null;
        currentVoiceConversationId = null;
        currentVoiceSessionStartedAt = null;
        voiceSessionStarted = false;
    }
}

export function registerVoiceSession(session: VoiceSession) {
    if (voiceSession) {
        console.warn('Voice session already registered, replacing with new one');
    }
    voiceSession = session;
}

export function isVoiceSessionStarted(): boolean {
    return voiceSessionStarted;
}

export function getVoiceSession(): VoiceSession | null {
    return voiceSession;
}

export function getCurrentRealtimeSessionId(): string | null {
    return currentSessionId;
}

export function getCurrentVoiceConversationId(): string | null {
    return currentVoiceConversationId;
}

export function getCurrentVoiceSessionDurationSeconds(): number | undefined {
    if (currentVoiceSessionStartedAt === null) {
        return undefined;
    }
    return Math.max(0, Math.round((Date.now() - currentVoiceSessionStartedAt) / 1000));
}

export function setCurrentRealtimeSessionId(sessionId: string) {
    currentSessionId = sessionId;
}

/**
 * Switch to a different ElevenLabs agent id from the configured voiceAgentIds list.
 *
 * Behaviour:
 *  - End the current conversation cleanly.
 *  - Persist the new active index (and the derived voiceCustomAgentId) locally.
 *  - Bump voice session generation so RealtimeProvider remounts ElevenLabsProvider,
 *    since the LiveKit Room can't be reused after disconnect.
 *  - Start a new session on the same Happy sessionId, using the new agent id.
 *
 * `direction` is -1 or +1; callers (UI buttons) decide which way to rotate.
 * Returns the new agentId on success, or null on failure.
 */
export async function switchActiveAgent(direction: -1 | 1): Promise<string | null> {
    if (!voiceSession) {
        console.warn('[Voice] switchActiveAgent called before voiceSession registered');
        return null;
    }

    const settings = storage.getState().settings;
    const list = settings.voiceAgentIds ?? [];
    if (list.length < 2) {
        Modal.alert(t('common.error'), t('errors.voiceNoAgentsToSwitch'));
        return null;
    }

    const sessionIdForRestart = currentSessionId;
    if (!sessionIdForRestart || !voiceSessionStarted) {
        // No active session — just rotate the index without restarting anything
        const newIndex = wrapIndex(settings.voiceActiveAgentIndex, direction, list.length);
        storage.getState().applySettingsLocal({
            voiceActiveAgentIndex: newIndex,
            voiceCustomAgentId: list[newIndex],
        });
        return list[newIndex];
    }

    const previousIndex = settings.voiceActiveAgentIndex;
    const newIndex = wrapIndex(previousIndex, direction, list.length);

    try {
        await stopRealtimeSession();
    } catch (error) {
        console.error('[Voice] Failed to stop session during switch:', error);
    }

    // Persist new active selection. settingsParse/applySettings will re-derive
    // voiceCustomAgentId, but writing both keeps applySettingsLocal atomic from
    // the consumer's perspective.
    storage.getState().applySettingsLocal({
        voiceActiveAgentIndex: newIndex,
        voiceCustomAgentId: list[newIndex],
    });

    // Force the ElevenLabsProvider to remount — LiveKit Room can't be reused.
    storage.getState().incrementVoiceSessionGeneration();

    const nextAgentId = list[newIndex];
    const conversationId = await startRealtimeSession(sessionIdForRestart);
    if (!conversationId) {
        // Restart failed — roll back the index so the UI reflects what the user
        // is actually using (which is the original, failed-to-replace agent).
        storage.getState().applySettingsLocal({
            voiceActiveAgentIndex: previousIndex,
            voiceCustomAgentId: list[previousIndex],
        });
        return null;
    }

    console.log('[Voice] Switched agent from index %d to %d (%s)', previousIndex, newIndex, nextAgentId);
    return nextAgentId;
}

function wrapIndex(current: number, delta: number, length: number): number {
    if (length <= 0) return 0;
    return ((current + delta) % length + length) % length;
}
