import { describe, expect, it, vi } from 'vitest';

import { getOpenableAttachmentImageUri, openAttachmentImageViewer } from './FileViewOpen';

describe('FileView image opener', () => {
    it('prefers the decrypted attachment uri', () => {
        expect(getOpenableAttachmentImageUri('data:image/jpeg;base64,full', { uri: 'data:image/png;base64,thumb' }))
            .toBe('data:image/jpeg;base64,full');
    });

    it('falls back to the placeholder uri while the full image is still loading', () => {
        expect(getOpenableAttachmentImageUri(null, { uri: 'data:image/png;base64,thumb' }))
            .toBe('data:image/png;base64,thumb');
    });

    it('opens the viewer when any displayable image uri is available', () => {
        const showImage = vi.fn();

        const opened = openAttachmentImageViewer({
            uri: null,
            placeholder: { uri: 'data:image/png;base64,thumb' },
            name: 'test_path_scan.jpg',
            showImage,
        });

        expect(opened).toBe(true);
        expect(showImage).toHaveBeenCalledWith({
            uri: 'data:image/png;base64,thumb',
            name: 'test_path_scan.jpg',
        });
    });
});
