/**
 * Provider that owns the global fullscreen image viewer state.
 *
 * Anywhere in the app can call `useImageViewer().showImage({ uri, name })`
 * to open the viewer mounted at the root layout level. The viewer is
 * rendered as a sibling of `children` so its gestures don't interact with
 * the chat scroll view underneath.
 */
import * as React from 'react';
import { ImageViewer } from './ImageViewer';

export type ImageViewerItem = {
    uri: string;
    name: string;
};

type ImageViewerContextValue = {
    showImage: (item: ImageViewerItem) => void;
};

const ImageViewerContext = React.createContext<ImageViewerContextValue | null>(null);

export function useImageViewer(): ImageViewerContextValue {
    const value = React.useContext(ImageViewerContext);
    if (!value) {
        throw new Error('useImageViewer must be used inside <ImageViewerProvider>');
    }
    return value;
}

export const ImageViewerProvider = React.memo(function ImageViewerProvider({ children }: { children: React.ReactNode }) {
    const [item, setItem] = React.useState<ImageViewerItem | null>(null);

    const showImage = React.useCallback((next: ImageViewerItem) => {
        setItem(next);
    }, []);

    const handleClose = React.useCallback(() => {
        setItem(null);
    }, []);

    return (
        <ImageViewerContext.Provider value={{ showImage }}>
            {children}
            {item ? <ImageViewer uri={item.uri} name={item.name} onClose={handleClose} /> : null}
        </ImageViewerContext.Provider>
    );
});