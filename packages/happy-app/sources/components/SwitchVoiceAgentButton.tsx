import * as React from 'react';
import { View, Pressable, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRealtimeStatus } from '@/sync/storage';
import { useSetting } from '@/sync/storage';
import { switchActiveAgent } from '@/realtime/RealtimeSession';
import { t } from '@/text';
import { Typography } from '@/constants/Typography';

interface SwitchVoiceAgentButtonProps {
    color?: string;
}

/**
 * Compact prev/next controls rendered next to the voice status bar.
 * Only visible when at least 2 agents are configured AND a session is in flight.
 */
export const SwitchVoiceAgentButton = React.memo(({ color = '#000' }: SwitchVoiceAgentButtonProps) => {
    const voiceAgentIds = useSetting('voiceAgentIds');
    const voiceActiveAgentIndex = useSetting('voiceActiveAgentIndex');
    const realtimeStatus = useRealtimeStatus();
    const [busy, setBusy] = React.useState(false);

    const list = voiceAgentIds ?? [];
    const hasMultiple = list.length >= 2;
    const sessionLive = realtimeStatus === 'connected' || realtimeStatus === 'connecting';

    if (!hasMultiple || !sessionLive) {
        return null;
    }

    const handleSwitch = React.useCallback(async (direction: -1 | 1) => {
        if (busy) return;
        setBusy(true);
        try {
            await switchActiveAgent(direction);
        } catch (error) {
            console.error('[SwitchVoiceAgentButton] failed to switch agent:', error);
        } finally {
            setBusy(false);
        }
    }, [busy]);

    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', marginLeft: 8 }}>
            <Pressable
                onPress={() => handleSwitch(-1)}
                hitSlop={8}
                disabled={busy}
                style={({ pressed }) => ({ opacity: pressed || busy ? 0.4 : 1, paddingHorizontal: 4 })}
            >
                <Ionicons name="chevron-back" size={16} color={color} />
            </Pressable>
            {busy ? (
                <ActivityIndicator size="small" color={color} style={{ marginHorizontal: 4 }} />
            ) : (
                <Pressable
                    onPress={() => handleSwitch(1)}
                    hitSlop={8}
                    disabled={busy}
                    style={({ pressed }) => ({ opacity: pressed || busy ? 0.4 : 1, paddingHorizontal: 4 })}
                >
                    <Ionicons name="chevron-forward" size={16} color={color} />
                </Pressable>
            )}
        </View>
    );
});