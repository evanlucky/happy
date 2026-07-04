import type { ImageViewerItem } from '@/components/ImageViewer';

type Placeholder = {
    uri: string;
};

export function getOpenableAttachmentImageUri(uri: string | null, placeholder: Placeholder | undefined): string | null {
    return uri ?? placeholder?.uri ?? null;
}

export function openAttachmentImageViewer(params: {
    uri: string | null;
    placeholder: Placeholder | undefined;
    name: string;
    showImage: (item: ImageViewerItem) => void;
}): boolean {
    const openUri = getOpenableAttachmentImageUri(params.uri, params.placeholder);
    if (!openUri) {
        return false;
    }
    params.showImage({ uri: openUri, name: params.name });
    return true;
}
