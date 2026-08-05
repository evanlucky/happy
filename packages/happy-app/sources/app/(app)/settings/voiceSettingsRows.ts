export type VoiceByoRowKey = 'addAgent' | 'agentIds' | 'bypassToken';

const VOICE_BYO_ROW_ORDER: readonly VoiceByoRowKey[] = [
    'addAgent',
    'agentIds',
    'bypassToken',
];

export function getVoiceByoRowOrder(): readonly VoiceByoRowKey[] {
    return VOICE_BYO_ROW_ORDER;
}

export function shouldShowVoicePromptGuide(customAgentId: string | null | undefined): boolean {
    return !!customAgentId?.trim();
}
