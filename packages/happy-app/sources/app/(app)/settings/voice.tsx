import React from 'react';
import { View, ActivityIndicator } from 'react-native';
import { Text } from '@/components/StyledText';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Item } from '@/components/Item';
import { ItemGroup } from '@/components/ItemGroup';
import { ItemList } from '@/components/ItemList';
import { Switch } from '@/components/Switch';
import { UsageBar } from '@/components/usage/UsageBar';
import { useSettingMutable, useEntitlement, useLocalSetting, useLocalSettingMutable, useSetting } from '@/sync/storage';
import { useAuth } from '@/auth/AuthContext';
import { findLanguageByCode, getLanguageDisplayName, LANGUAGES } from '@/constants/Languages';
import { fetchVoiceUsage, type VoiceUsageResponse } from '@/sync/apiVoice';
import { t } from '@/text';
import { Modal } from '@/modal';
import { sync } from '@/sync/sync';
import { trackPaywallButtonClicked } from '@/track';
import { getVoiceExperimentStatus, getVoiceUpsellVariantLabel } from '@/realtime/voiceExperiment';
import { getVoiceLocalCounters, resetVoiceLocalCounters } from '@/sync/persistence';
import { getVoiceByoRowOrder, shouldShowVoicePromptGuide } from './voiceSettingsRows';

function formatVoiceTime(totalSeconds: number): string {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${mins}m ${secs}s`;
}

export default React.memo(function VoiceSettingsScreen() {
    const router = useRouter();
    const auth = useAuth();
    const [voiceAssistantLanguage] = useSettingMutable('voiceAssistantLanguage');
    const [voiceCustomAgentId, setVoiceCustomAgentId] = useSettingMutable('voiceCustomAgentId');
    const [voiceBypassToken, setVoiceBypassToken] = useSettingMutable('voiceBypassToken');
    const [rawVoiceAgentIds, setVoiceAgentIds] = useSettingMutable('voiceAgentIds');
    const [voiceActiveAgentIndex, setVoiceActiveAgentIndex] = useSettingMutable('voiceActiveAgentIndex');
    // voiceAgentIds 在 schema 中是数组，这里只在渲染时做一次本地归一化。
    const voiceAgentIds = React.useMemo(
        () => (Array.isArray(rawVoiceAgentIds) ? rawVoiceAgentIds : []),
        [rawVoiceAgentIds],
    );
    const activeVoiceAgentIndex = voiceAgentIds.length === 0
        ? 0
        : Math.min(Math.max(0, voiceActiveAgentIndex), voiceAgentIds.length - 1);
    const voiceByoRowOrder = React.useMemo(() => getVoiceByoRowOrder(), []);
    const [voiceUpsellOverride, setVoiceUpsellOverride] = useLocalSettingMutable('voiceUpsellOverride');
    const experiments = useSetting('experiments');
    const devModeEnabled = __DEV__ || useLocalSetting('devModeEnabled');

    const hasPro = useEntitlement('pro');

    const [usage, setUsage] = React.useState<VoiceUsageResponse | null>(null);
    const [usageLoading, setUsageLoading] = React.useState(true);
    const [voiceLocalCounters, setVoiceLocalCounters] = React.useState(() => getVoiceLocalCounters());

    React.useEffect(() => {
        if (!auth.credentials) return;
        fetchVoiceUsage(auth.credentials)
            .then(setUsage)
            .catch(() => {})
            .finally(() => setUsageLoading(false));
    }, [auth.credentials]);

    // Find current language or default to first option
    const currentLanguage = findLanguageByCode(voiceAssistantLanguage) || LANGUAGES[0];

    const handleSupportUs = React.useCallback(async () => {
        trackPaywallButtonClicked('voluntary_support');
        await sync.presentPaywall('voluntary_support');
    }, []);

    const handleAddAgentId = React.useCallback(async () => {
        const value = await Modal.prompt(
            t('settingsVoice.customAgentId'),
            t('settingsVoice.customAgentIdDescription'),
            {
                placeholder: t('settingsVoice.customAgentIdPlaceholder'),
            }
        );
        if (value === null) return;
        const trimmed = value.trim();
        if (!trimmed) return;
        if (voiceAgentIds.includes(trimmed)) {
            Modal.alert(t('common.error'), t('errors.voiceAgentDuplicate'));
            return;
        }
        const next = [...voiceAgentIds, trimmed];
        setVoiceAgentIds(next);
        // First id added becomes the active one and auto-enables bypass.
        if (next.length === 1) {
            setVoiceActiveAgentIndex(0);
            setVoiceCustomAgentId(trimmed);
            setVoiceBypassToken(true);
        }
    }, [voiceAgentIds, setVoiceAgentIds, setVoiceActiveAgentIndex, setVoiceCustomAgentId, setVoiceBypassToken]);

    const handleRemoveAgentId = React.useCallback(async (index: number) => {
        const target = voiceAgentIds[index];
        if (!target) return;
        const confirmed = await Modal.confirm(
            t('settingsVoice.removeAgentTitle'),
            t('settingsVoice.removeAgentMessage', { agentId: target }),
            { confirmText: t('common.delete'), destructive: true },
        );
        if (!confirmed) return;
        const next = voiceAgentIds.filter((_, i) => i !== index);
        setVoiceAgentIds(next);
        if (next.length === 0) {
            setVoiceCustomAgentId(null);
            setVoiceBypassToken(false);
        } else if (index < activeVoiceAgentIndex) {
            const nextIndex = activeVoiceAgentIndex - 1;
            setVoiceActiveAgentIndex(nextIndex);
            setVoiceCustomAgentId(next[nextIndex]);
        } else if (index === activeVoiceAgentIndex) {
            const nextIndex = Math.min(activeVoiceAgentIndex, next.length - 1);
            setVoiceActiveAgentIndex(nextIndex);
            setVoiceCustomAgentId(next[nextIndex]);
        }
    }, [voiceAgentIds, activeVoiceAgentIndex, setVoiceAgentIds, setVoiceActiveAgentIndex, setVoiceCustomAgentId, setVoiceBypassToken]);

    const handleSetActiveAgent = React.useCallback((index: number) => {
        if (index === activeVoiceAgentIndex) return;
        setVoiceActiveAgentIndex(index);
        setVoiceCustomAgentId(voiceAgentIds[index] ?? null);
    }, [activeVoiceAgentIndex, voiceAgentIds, setVoiceActiveAgentIndex, setVoiceCustomAgentId]);

    const handleVoiceExperimentOverride = React.useCallback(() => {
        Modal.alert(
            'Voice Experiment Override',
            'Select a local override for the voice-upsell experiment.',
            [
                { text: 'No Override', onPress: () => setVoiceUpsellOverride(null) },
                { text: 'Control', onPress: () => setVoiceUpsellOverride('control') },
                { text: 'Soft Paywall', onPress: () => setVoiceUpsellOverride('show-paywall-before-first-voice-chat') },
                { text: 'Onboarding + Upsell', onPress: () => setVoiceUpsellOverride('voice-onboarding-and-upsell') },
            ],
        );
    }, [setVoiceUpsellOverride]);

    const handleResetVoiceCounters = React.useCallback(async () => {
        const confirmed = await Modal.confirm(
            'Reset Voice Counters',
            'Clear local voice counters used for onboarding and soft-paywall behavior on this device?',
            {
                confirmText: 'Reset',
                destructive: true,
            },
        );
        if (!confirmed) {
            return;
        }

        resetVoiceLocalCounters();
        setVoiceLocalCounters(getVoiceLocalCounters());
    }, []);

    const voiceExperimentStatus = React.useMemo(() => {
        return getVoiceExperimentStatus({
            voiceBypassToken,
            voiceCustomAgentId,
            voiceUpsellOverride,
            voiceUpsellOverrideEnabled: devModeEnabled,
        });
    }, [devModeEnabled, voiceBypassToken, voiceCustomAgentId, voiceUpsellOverride]);

    const developerExperimentSubtitle = React.useMemo(() => {
        const upsellVariant = getVoiceUpsellVariantLabel(voiceExperimentStatus.upsellVariant);
        const gatingMode = voiceExperimentStatus.gatingMode === 'direct-byo-agent'
            ? 'direct BYO agent bypass'
            : 'Happy server gate';

        return [
            `voice-upsell: ${upsellVariant}`,
            `source: ${voiceExperimentStatus.upsellVariantSource}`,
            `gate: ${gatingMode}`,
            `experiments setting: ${experiments ? 'on' : 'off'}`,
        ].join('\n');
    }, [experiments, voiceExperimentStatus]);

    const developerOverrideLabel = React.useMemo(() => {
        if (!voiceUpsellOverride) {
            return 'No Override';
        }
        return getVoiceUpsellVariantLabel(voiceUpsellOverride);
    }, [voiceUpsellOverride]);

    const developerCountersSubtitle = React.useMemo(() => {
        return [
            `soft paywall shown: ${voiceLocalCounters.softPaywallShownCount}`,
            `onboarding prompt loads: ${voiceLocalCounters.onboardingPromptLoadCount}`,
            `voice messages: ${voiceLocalCounters.voiceMessageCount}`,
        ].join('\n');
    }, [voiceLocalCounters]);

    return (
        <ItemList style={{ paddingTop: 0 }}>
            {/* Voice Usage */}
            {usageLoading ? (
                <View style={{ paddingVertical: 24, alignItems: 'center' }}>
                    <ActivityIndicator />
                </View>
            ) : usage ? (
                <ItemGroup
                    title={t('settingsVoice.usageTitle')}
                    footer={t('settingsVoice.usageFooter')}
                >
                    <View style={{ paddingHorizontal: 16, paddingVertical: 8 }}>
                        <UsageBar
                            label={t('settingsVoice.usageLabel')}
                            value={usage.usedSeconds}
                            maxValue={usage.limitSeconds}
                            color={usage.usedSeconds >= usage.limitSeconds ? '#FF3B30' : '#007AFF'}
                        />
                        <Text style={{ fontSize: 13, color: '#8E8E93', marginTop: 4 }}>
                            {formatVoiceTime(usage.usedSeconds)} / {formatVoiceTime(usage.limitSeconds)}
                        </Text>
                        <UsageBar
                            label={t('settingsVoice.conversationsLabel')}
                            value={usage.conversationCount}
                            maxValue={usage.conversationLimit}
                            color={usage.conversationCount >= usage.conversationLimit ? '#FF3B30' : '#007AFF'}
                        />
                        <Text style={{ fontSize: 13, color: '#8E8E93', marginTop: 4 }}>
                            {usage.conversationCount} / {usage.conversationLimit}
                        </Text>
                    </View>
                </ItemGroup>
            ) : null}

            {/* Support / Upgrade */}
            {!hasPro && (
                <ItemGroup>
                    <Item
                        title={t('settingsVoice.supportTitle')}
                        subtitle={t('settingsVoice.supportSubtitle')}
                        icon={<Ionicons name="heart-outline" size={29} color="#FF2D55" />}
                        onPress={handleSupportUs}
                    />
                </ItemGroup>
            )}

            {devModeEnabled && (
                <ItemGroup
                    title="Developer"
                    footer="Developer-only diagnostics and local override controls for the current voice rollout. The paid voice gate runs through Happy server unless Direct Connection and a custom ElevenLabs agent are both enabled."
                >
                    <Item
                        title="Voice Experiment Override"
                        subtitle="Simple local override for the voice-upsell flag"
                        detail={developerOverrideLabel}
                        icon={<Ionicons name="options-outline" size={29} color="#007AFF" />}
                        onPress={handleVoiceExperimentOverride}
                    />
                    <Item
                        title="Voice Experiment Status"
                        subtitle={developerExperimentSubtitle}
                        subtitleLines={0}
                        icon={<Ionicons name="flask-outline" size={29} color="#5856D6" />}
                        showChevron={false}
                        copy={developerExperimentSubtitle}
                    />
                    <Item
                        title="Reset Voice Counters"
                        subtitle={developerCountersSubtitle}
                        subtitleLines={0}
                        icon={<Ionicons name="refresh-outline" size={29} color="#FF9500" />}
                        onPress={handleResetVoiceCounters}
                    />
                </ItemGroup>
            )}

            {/* Language Settings */}
            <ItemGroup
                title={t('settingsVoice.languageTitle')}
                footer={t('settingsVoice.languageDescription')}
            >
                <Item
                    title={t('settingsVoice.preferredLanguage')}
                    subtitle={t('settingsVoice.preferredLanguageSubtitle')}
                    icon={<Ionicons name="language-outline" size={29} color="#007AFF" />}
                    detail={getLanguageDisplayName(currentLanguage)}
                    onPress={() => router.push('/settings/voice/language')}
                />
            </ItemGroup>

            {/* Bring Your Own Agent */}
            <ItemGroup
                title={t('settingsVoice.byoTitle')}
                footer={t('settingsVoice.byoDescription')}
            >
                {voiceByoRowOrder.map((row) => {
                    if (row === 'addAgent') {
                        return (
                            <Item
                                key={row}
                                title={t('settingsVoice.addAgent')}
                                icon={<Ionicons name="add-circle-outline" size={29} color="#007AFF" />}
                                onPress={handleAddAgentId}
                                showChevron={false}
                            />
                        );
                    }
                    if (row === 'agentIds') {
                        return voiceAgentIds.map((agentId, index) => {
                            const isActive = index === activeVoiceAgentIndex;
                            return (
                                <Item
                                    key={`${row}-${index}-${agentId}`}
                                    title={agentId}
                                    subtitle={isActive ? t('settingsVoice.agentActive') : t('settingsVoice.agentInactive')}
                                    icon={
                                        <Ionicons
                                            name={isActive ? 'radio-button-on' : 'radio-button-off'}
                                            size={29}
                                            color={isActive ? '#34C759' : '#8E8E93'}
                                        />
                                    }
                                    onPress={() => handleSetActiveAgent(index)}
                                    rightElement={
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                            {isActive && (
                                                <Text style={{ fontSize: 12, color: '#34C759' }}>
                                                    {t('settingsVoice.agentActiveBadge')}
                                                </Text>
                                            )}
                                            <Ionicons
                                                name="trash-outline"
                                                size={22}
                                                color="#FF3B30"
                                                onPress={() => handleRemoveAgentId(index)}
                                            />
                                        </View>
                                    }
                                />
                            );
                        });
                    }
                    return (
                        <Item
                            key={row}
                            title={t('settingsVoice.bypassToken')}
                            subtitle={t('settingsVoice.bypassTokenSubtitle')}
                            icon={<Ionicons name="flash-outline" size={29} color="#FF3B30" />}
                            rightElement={
                                <Switch
                                    value={voiceBypassToken}
                                    onValueChange={setVoiceBypassToken}
                                />
                            }
                        />
                    );
                })}
            </ItemGroup>

            {/* 配置 custom agent 后显示 prompt guide */}
            {shouldShowVoicePromptGuide(voiceCustomAgentId) && (
                <ItemGroup
                    title={t('settingsVoice.promptGuideTitle')}
                    footer={t('settingsVoice.promptGuideDescription')}
                >
                    <Item
                        title={t('settingsVoice.customAgentId')}
                        subtitle={voiceCustomAgentId || undefined}
                        copy={voiceCustomAgentId || undefined}
                    />
                </ItemGroup>
            )}
        </ItemList>
    );
});
