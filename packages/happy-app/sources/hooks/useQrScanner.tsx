import * as React from 'react';
import { ActivityIndicator, Pressable, View, useWindowDimensions } from 'react-native';
import { CameraView, useCameraPermissions, BarcodeScanningResult } from 'expo-camera';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';
import { Text } from '@/components/StyledText';
import { Modal } from '@/modal';
import { t } from '@/text';

type LaunchQrScannerOptions = {
    onScanned: (data: string) => unknown;
    permissionMessage: string;
};

type QrScannerModalProps = LaunchQrScannerOptions & {
    onClose: () => void;
};

function isScannerCancel(error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return message.toLowerCase().includes('cancel');
}

export async function launchQrScanner(options: LaunchQrScannerOptions) {
    if (CameraView.isModernBarcodeScannerAvailable) {
        try {
            await CameraView.launchScanner({
                barcodeTypes: ['qr']
            });
            return;
        } catch (error) {
            if (isScannerCancel(error)) {
                return;
            }
            console.warn('System QR scanner failed, falling back to embedded camera', error);
        }
    }

    Modal.show({
        component: QrScannerModal,
        props: options
    });
}

const QrScannerModal = React.memo(function QrScannerModal(props: QrScannerModalProps) {
    const { width, height } = useWindowDimensions();
    const { theme } = useUnistyles();
    const [permission, requestPermission] = useCameraPermissions();
    const requestStartedRef = React.useRef(false);
    const scannedRef = React.useRef(false);

    React.useEffect(() => {
        if (!permission || permission.granted || requestStartedRef.current) {
            return;
        }
        requestStartedRef.current = true;
        requestPermission();
    }, [permission, requestPermission]);

    const handleScanned = React.useCallback((result: BarcodeScanningResult) => {
        if (scannedRef.current) {
            return;
        }
        scannedRef.current = true;
        props.onClose();
        props.onScanned(result.data);
    }, [props]);

    const handleMountError = React.useCallback((event: { message: string }) => {
        console.warn('Embedded QR scanner failed to mount', event.message);
        props.onClose();
        Modal.alert(t('common.error'), props.permissionMessage, [{ text: t('common.ok') }]);
    }, [props]);

    if (!permission) {
        return (
            <View style={[styles.container, styles.centered, { width, height, backgroundColor: theme.colors.surface }]}>
                <ActivityIndicator color={theme.colors.text} />
            </View>
        );
    }

    if (!permission.granted) {
        return (
            <View style={[styles.container, styles.centered, { width, height, backgroundColor: theme.colors.surface }]}>
                <Text style={styles.permissionText}>
                    {props.permissionMessage}
                </Text>
                <Pressable style={styles.button} onPress={props.onClose}>
                    <Text style={styles.buttonText}>
                        {t('common.cancel')}
                    </Text>
                </Pressable>
            </View>
        );
    }

    return (
        <View style={[styles.container, { width, height, backgroundColor: theme.colors.surface }]}>
            <CameraView
                style={styles.camera}
                facing="back"
                barcodeScannerSettings={{
                    barcodeTypes: ['qr']
                }}
                onBarcodeScanned={handleScanned}
                onMountError={handleMountError}
            />
            <View style={styles.footer}>
                <Pressable style={styles.button} onPress={props.onClose}>
                    <Text style={styles.buttonText}>
                        {t('common.cancel')}
                    </Text>
                </Pressable>
            </View>
        </View>
    );
});

const styles = StyleSheet.create((theme) => ({
    container: {
        overflow: 'hidden',
    },
    centered: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    camera: {
        flex: 1,
        width: '100%',
    },
    footer: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 40,
        alignItems: 'center',
    },
    permissionText: {
        color: theme.colors.text,
        fontSize: 16,
        lineHeight: 22,
        textAlign: 'center',
        paddingHorizontal: 32,
        marginBottom: 20,
    },
    button: {
        minWidth: 96,
        height: 44,
        borderRadius: 8,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: theme.colors.surfaceHighest,
        paddingHorizontal: 18,
    },
    buttonText: {
        color: theme.colors.text,
        fontSize: 16,
        fontWeight: '600',
    },
}));
