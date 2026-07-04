export const MIN_SCALE = 1;
export const MAX_SCALE = 5;

export function clampScale(value: number): number {
    'worklet';
    return Math.max(MIN_SCALE, Math.min(MAX_SCALE, value));
}

export function getPinchScale(startScale: number, gestureScale: number): number {
    'worklet';
    return clampScale(startScale * gestureScale);
}

export function getPanTranslation(params: {
    scale: number;
    startTranslateX: number;
    startTranslateY: number;
    translationX: number;
    translationY: number;
}): { x: number; y: number } {
    'worklet';
    if (params.scale <= MIN_SCALE) {
        return { x: params.startTranslateX, y: params.startTranslateY };
    }
    return {
        x: params.startTranslateX + params.translationX,
        y: params.startTranslateY + params.translationY,
    };
}
