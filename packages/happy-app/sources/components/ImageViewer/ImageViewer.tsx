/**
 * Fullscreen image viewer with pinch-zoom, pan, and single-tap to close.
 *
 * Mounted by ImageViewerProvider at the root layout level. Reuses the
 * already-decrypted `data:` URI produced by `useAttachmentImage` so opening
 * the viewer is instant for images that were already rendered as chat
 * bubbles. The viewer is dismissed by:
 *   - tapping the close button (top right),
 *   - single-tapping the image when it's not zoomed,
 *   - Android / web hardware back (onRequestClose).
 *
 * Implementation note: we deliberately do NOT use react-native-gesture-handler
 * here. Earlier builds wired pinch/pan through `GestureDetector`, but on
 * Android a sibling root-level touch target (Pressable or even the
 * GestureDetector's own host view) silently swallowed the gesture stream,
 * so pinch-zoom never fired. `PanResponder` is RN's built-in responder
 * system and coexists cleanly with `<Pressable>` for the close button,
 * giving us full control over single-touch vs multi-touch disambiguation.
 */
import * as React from 'react';
import {
    Animated,
    Dimensions,
    Modal,
    PanResponder,
    Pressable,
    View,
    Text,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';
import { t } from '@/text';

const MIN_SCALE = 1;
const MAX_SCALE = 5;

/** Distance between two touches. */
function distance(touches: Array<{ locationX: number; locationY: number }>): number {
    if (touches.length < 2) return 0;
    const dx = touches[0].locationX - touches[1].locationX;
    const dy = touches[0].locationY - touches[1].locationY;
    return Math.sqrt(dx * dx + dy * dy);
}

type ImageViewerProps = {
    uri: string;
    name: string;
    onClose: () => void;
};

export const ImageViewer = React.memo(function ImageViewer({ uri, name, onClose }: ImageViewerProps) {
    const insets = useSafeAreaInsets();
    const window = Dimensions.get('window');

    // Animated values driving the image transform. We use the classic
    // Animated.Value API (not Reanimated shared values) so PanResponder —
    // which speaks Animated natively — can update them on the UI thread
    // without crossing into a worklet.
    const scale = React.useRef(new Animated.Value(1)).current;
    const translateX = React.useRef(new Animated.Value(0)).current;
    const translateY = React.useRef(new Animated.Value(0)).current;

    // Mutable gesture state. Kept in refs (not state) so PanResponder
    // callbacks read fresh values without re-subscribing on every render.
    const stateRef = React.useRef({
        startScale: 1,
        startDistance: 0,
        startTranslateX: 0,
        startTranslateY: 0,
        isPinching: false,
        movedSignificantly: false,
    });

    const panResponder = React.useMemo(
        () => PanResponder.create({
            onStartShouldSetPanResponder: () => true,
            onMoveShouldSetPanResponder: (_e, gestureState) => {
                // Claim the responder as soon as the user drags or adds a
                // second finger. A tiny threshold filters out jitter.
                return Math.abs(gestureState.dx) > 2 || Math.abs(gestureState.dy) > 2 || stateRef.current.isPinching;
            },
            onPanResponderGrant: (event) => {
                const touches = event.nativeEvent.touches;
                stateRef.current.movedSignificantly = false;
                if (touches.length >= 2) {
                    stateRef.current.isPinching = true;
                    stateRef.current.startDistance = distance(touches);
                    stateRef.current.startScale = (scale as any)._value ?? 1;
                }
            },
            onPanResponderMove: (event, gestureState) => {
                const touches = event.nativeEvent.touches;
                const current = stateRef.current;

                if (Math.abs(gestureState.dx) > 4 || Math.abs(gestureState.dy) > 4) {
                    current.movedSignificantly = true;
                }

                if (touches.length >= 2) {
                    // Pinch to zoom. Compare current finger distance to the
                    // distance captured at gesture start.
                    const d = distance(touches);
                    if (current.startDistance > 0) {
                        const ratio = d / current.startDistance;
                        const next = Math.max(MIN_SCALE, Math.min(MAX_SCALE, current.startScale * ratio));
                        scale.setValue(next);
                    }
                    return;
                }

                // Single-finger pan — only meaningful once zoomed in.
                const currentScale = (scale as any)._value ?? 1;
                if (currentScale > MIN_SCALE) {
                    if (!current.isPinching) {
                        // Snapshot the translation baseline on the first pan
                        // move after a pinch so dragging continues smoothly.
                        current.startTranslateX = (translateX as any)._value - gestureState.dx;
                        current.startTranslateY = (translateY as any)._value - gestureState.dy;
                        current.isPinching = true;
                    }
                    translateX.setValue(current.startTranslateX + gestureState.dx);
                    translateY.setValue(current.startTranslateY + gestureState.dy);
                }
            },
            onPanResponderRelease: () => {
                const current = stateRef.current;
                const wasPinching = current.isPinching;
                const moved = current.movedSignificantly;
                current.isPinching = false;
                current.movedSignificantly = false;
                const currentScale = (scale as any)._value ?? 1;

                // If the user let go below 1x, spring back to 1x and recenter.
                if (currentScale < MIN_SCALE + 0.01) {
                    Animated.parallel([
                        Animated.spring(scale, { toValue: MIN_SCALE, useNativeDriver: true, friction: 7 }),
                        Animated.spring(translateX, { toValue: 0, useNativeDriver: true, friction: 7 }),
                        Animated.spring(translateY, { toValue: 0, useNativeDriver: true, friction: 7 }),
                    ]).start();
                    return;
                }

                // A clean tap (no pinch, no real movement) closes the viewer
                // — but only at 1x. Zoomed-in tap just resets to 1x.
                if (!wasPinching && !moved) {
                    if (currentScale > MIN_SCALE + 0.05) {
                        Animated.parallel([
                            Animated.spring(scale, { toValue: MIN_SCALE, useNativeDriver: true, friction: 7 }),
                            Animated.spring(translateX, { toValue: 0, useNativeDriver: true, friction: 7 }),
                            Animated.spring(translateY, { toValue: 0, useNativeDriver: true, friction: 7 }),
                        ]).start();
                    } else {
                        onClose();
                    }
                }
            },
            onPanResponderTerminationRequest: () => false,
        }),
        [scale, translateX, translateY, onClose],
    );

    const animatedImageStyle = React.useMemo(
        () => ({
            transform: [
                { translateX: translateX as any },
                { translateY: translateY as any },
                { scale: scale as any },
            ],
        }),
        [scale, translateX, translateY],
    );

    return (
        <Modal
            visible={true}
            transparent={true}
            animationType="fade"
            statusBarTranslucent={true}
            onRequestClose={onClose}
        >
            <View style={styles.root}>
                {/* PanResponder owns the full screen — pinch, pan, and tap
                    are all handled by it. No sibling <Pressable absoluteFill>
                    so there's nothing to fight for the touch stream. */}
                <Animated.View
                    style={StyleSheet.absoluteFill}
                    {...panResponder.panHandlers}
                >
                    <Animated.View
                        style={[styles.imageContainer, animatedImageStyle, StyleSheet.absoluteFill]}
                    >
                        <Image
                            source={{ uri }}
                            style={{ width: window.width, height: window.height }}
                            contentFit="contain"
                            transition={150}
                            pointerEvents="none"
                            accessibilityLabel={t('imageViewer.imageAlt', { name })}
                        />
                    </Animated.View>
                </Animated.View>

                {/* Close button sits above the gesture layer. pointerEvents
                    on the wrapper is box-none so only the button consumes
                    taps, letting PanResponder see everything else. */}
                <View style={styles.topBar} pointerEvents="box-none">
                    <View style={{ height: insets.top }} />
                    <View style={styles.topBarInner}>
                        <Pressable
                            onPress={onClose}
                            hitSlop={12}
                            style={({ pressed }) => [
                                styles.closeButton,
                                { backgroundColor: pressed ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.55)' },
                            ]}
                            accessibilityRole="button"
                            accessibilityLabel={t('imageViewer.close')}
                        >
                            <Ionicons name="close" size={22} color="#fff" />
                        </Pressable>
                    </View>
                </View>

                <View style={[styles.captionWrap, { paddingBottom: insets.bottom + 12 }]} pointerEvents="none">
                    <Text style={styles.caption} numberOfLines={1}>{name}</Text>
                    <Text style={styles.hint}>{t('imageViewer.pinchToZoom')}</Text>
                </View>
            </View>
        </Modal>
    );
});

const styles = StyleSheet.create(() => ({
    root: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.96)',
    },
    imageContainer: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    topBar: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 10,
    },
    topBarInner: {
        flexDirection: 'row',
        justifyContent: 'flex-end',
        paddingHorizontal: 12,
        paddingVertical: 12,
    },
    closeButton: {
        width: 36,
        height: 36,
        borderRadius: 18,
        alignItems: 'center',
        justifyContent: 'center',
    },
    captionWrap: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        alignItems: 'center',
        paddingHorizontal: 24,
        paddingTop: 12,
        backgroundColor: 'rgba(0,0,0,0.35)',
    },
    caption: {
        color: '#fff',
        fontSize: 14,
        fontWeight: '500',
        textAlign: 'center',
    },
    hint: {
        color: 'rgba(255,255,255,0.6)',
        fontSize: 12,
        marginTop: 4,
    },
}));
