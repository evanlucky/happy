/**
 * 全屏图片查看器。入口点击、查看器内单击、拖动和双指缩放都走
 * react-native-gesture-handler，避免 RN Pressable/PanResponder 和聊天
 * FlatList、Android Modal 之间的 responder 竞争。
 */
import * as React from 'react';
import {
    Modal,
    Pressable,
    View,
    Text,
    useWindowDimensions,
} from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
    useAnimatedStyle,
    useSharedValue,
    withSpring,
} from 'react-native-reanimated';
import { runOnJS } from 'react-native-worklets';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';
import { t } from '@/text';
import { getPanTranslation, getPinchScale, MIN_SCALE } from './ImageViewerGesture';

type ImageViewerProps = {
    uri: string;
    name: string;
    onClose: () => void;
};

export const ImageViewer = React.memo(function ImageViewer({ uri, name, onClose }: ImageViewerProps) {
    const insets = useSafeAreaInsets();
    const window = useWindowDimensions();
    const scale = useSharedValue(1);
    const pinchStartScale = useSharedValue(1);
    const translateX = useSharedValue(0);
    const translateY = useSharedValue(0);
    const panStartX = useSharedValue(0);
    const panStartY = useSharedValue(0);

    const pinchGesture = React.useMemo(() => (
        Gesture.Pinch()
            .onBegin(() => {
                pinchStartScale.value = scale.value;
            })
            .onUpdate((event) => {
                scale.value = getPinchScale(pinchStartScale.value, event.scale);
            })
            .onEnd(() => {
                if (scale.value <= MIN_SCALE + 0.01) {
                    scale.value = withSpring(MIN_SCALE, { damping: 18, stiffness: 180 });
                    translateX.value = withSpring(0, { damping: 18, stiffness: 180 });
                    translateY.value = withSpring(0, { damping: 18, stiffness: 180 });
                }
            })
    ), [pinchStartScale, scale, translateX, translateY]);

    const panGesture = React.useMemo(() => (
        Gesture.Pan()
            .minDistance(1)
            .onBegin(() => {
                panStartX.value = translateX.value;
                panStartY.value = translateY.value;
            })
            .onUpdate((event) => {
                const next = getPanTranslation({
                    scale: scale.value,
                    startTranslateX: panStartX.value,
                    startTranslateY: panStartY.value,
                    translationX: event.translationX,
                    translationY: event.translationY,
                });
                translateX.value = next.x;
                translateY.value = next.y;
            })
    ), [panStartX, panStartY, scale, translateX, translateY]);

    const tapGesture = React.useMemo(() => (
        Gesture.Tap()
            .maxDistance(8)
            .onEnd(() => {
                if (scale.value > MIN_SCALE + 0.05) {
                    scale.value = withSpring(MIN_SCALE, { damping: 18, stiffness: 180 });
                    translateX.value = withSpring(0, { damping: 18, stiffness: 180 });
                    translateY.value = withSpring(0, { damping: 18, stiffness: 180 });
                    return;
                }
                runOnJS(onClose)();
            })
    ), [onClose, scale, translateX, translateY]);

    const imageGesture = React.useMemo(
        () => Gesture.Simultaneous(pinchGesture, panGesture, tapGesture),
        [pinchGesture, panGesture, tapGesture],
    );

    const animatedImageStyle = useAnimatedStyle(
        () => ({
            transform: [
                { translateX: translateX.value },
                { translateY: translateY.value },
                { scale: scale.value },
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
            <GestureHandlerRootView style={styles.root}>
                <GestureDetector gesture={imageGesture}>
                    <Animated.View
                        collapsable={false}
                        style={StyleSheet.absoluteFill}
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
                </GestureDetector>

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
            </GestureHandlerRootView>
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
