import { describe, expect, it } from 'vitest';
import { getPanTranslation, getPinchScale } from './ImageViewerGesture';

describe('ImageViewerGesture', () => {
    it('clamps pinch scale between 1x and 5x', () => {
        expect(getPinchScale(1, 0.2)).toBe(1);
        expect(getPinchScale(2, 1.5)).toBe(3);
        expect(getPinchScale(4, 2)).toBe(5);
    });

    it('only pans when the image is zoomed in', () => {
        expect(getPanTranslation({
            scale: 1,
            startTranslateX: 10,
            startTranslateY: 20,
            translationX: 40,
            translationY: 50,
        })).toEqual({ x: 10, y: 20 });

        expect(getPanTranslation({
            scale: 2,
            startTranslateX: 10,
            startTranslateY: 20,
            translationX: 40,
            translationY: 50,
        })).toEqual({ x: 50, y: 70 });
    });
});
