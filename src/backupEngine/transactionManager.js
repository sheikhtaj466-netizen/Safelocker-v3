// File: src/backupEngine/transactionManager.js
import * as FileSystem from 'expo-file-system/legacy';
import { File } from 'expo-file-system';
import { CryptoEngine } from '../utils/cryptoEngine';

// 🚀 SMART TIME-BASED YIELD: Har 80ms par sirf 4ms breather (Minimize smooth + Export 4x faster!)
let lastExportYield = 0;
const maybeYieldForUI = async (force = false) => {
    const now = Date.now();
    if (force || now - lastExportYield >= 80) {
        lastExportYield = now;
        await new Promise(resolve => setTimeout(resolve, 4));
    }
};
const formatMB = (bytes) => ((bytes || 0) / (1024 * 1024)).toFixed(1);

// 3 MB chunk (3 ka multiple taaki Base64 padding beech me na aaye, 2x kam bridge calls!)
const FILE_READ_CHUNK_BYTES = 3072 * 1024;
const WRITE_SLICE_SIZE = 1024 * 1024;
const MANIFEST_CHUNK_SIZE = 256 * 1024;

const toSafeAsciiJson = (obj) => {
    return JSON.stringify(obj).replace(/[\u007F-\uFFFF]/g, (chr) => {
        return "\\u" + ("0000" + chr.charCodeAt(0).toString(16)).slice(-4);
    });
};

// 🚀 TURBO ZERO-OOM WRITER: 1MB reusable buffer (minimal RAM garbage collection)
const createBackupStreamWriter = (fileUri) => {
    const outFile = new File(fileUri);
    if (outFile.exists) {
        outFile.delete();
    }
    outFile.create();
    const handle = outFile.open();
    const fullBuf = new Uint8Array(WRITE_SLICE_SIZE);

    return {
        writeLine: (str) => {
            const payload = str.endsWith('\n') ? str : (str + '\n');
            const totalLen = payload.length;
            for (let offset = 0; offset < totalLen; offset += WRITE_SLICE_SIZE) {
                const end = Math.min(offset + WRITE_SLICE_SIZE, totalLen);
                const sliceLen = end - offset;
                const bytes = sliceLen === WRITE_SLICE_SIZE ? fullBuf : new Uint8Array(sliceLen);
                for (let i = 0; i < sliceLen; i++) {
                    bytes[i] = payload.charCodeAt(offset + i) & 0xff;
                }
                handle.writeBytes(bytes);
            }
        },
        close: () => {
            try { handle.close(); } catch (e) {}
        }
    };
};

// 🚀 STREAMING FILE ENCODER: Kitni bhi badi file (GBs me) ho, 1.5MB tukdo me read & write karega
const streamFileToBackup = async (file, backupKeyHex, writer, onChunkBytes) => {
    const info = await FileSystem.getInfoAsync(file.uri);
    if (!info || !info.exists) throw new Error('File not found');

    const fileSize = info.size || 0;
    const hexIv = CryptoEngine.generateFileNonce();
    const ext = file.ext || file.uri.split('.').pop() || 'bin';
    const HEADER_LEN = 512;

    if (fileSize === 0) {
        const rawEnc = CryptoEngine.encryptFileChunk('', backupKeyHex, hexIv);
        const encryptedHeader = typeof rawEnc === 'string' ? rawEnc : JSON.stringify(rawEnc);
        writer.writeLine(`FILE_START::${file.type}_${file.id}::${ext}`);
        writer.writeLine(hexIv);
        writer.writeLine(encryptedHeader);
        writer.writeLine(`FILE_END::${file.type}_${file.id}`);
        return 0;
    }

    let writtenBytes = 0;
    for (let offset = 0; offset < fileSize; offset += FILE_READ_CHUNK_BYTES) {
        const readLen = Math.min(FILE_READ_CHUNK_BYTES, fileSize - offset);
        const chunkB64 = await FileSystem.readAsStringAsync(file.uri, {
            encoding: FileSystem.EncodingType.Base64,
            position: offset,
            length: readLen
        });

        if (offset === 0) {
            const headerB64 = chunkB64.slice(0, HEADER_LEN);
            const restB64 = chunkB64.slice(HEADER_LEN);
            const rawEnc = CryptoEngine.encryptFileChunk(headerB64, backupKeyHex, hexIv);
            const encryptedHeader = typeof rawEnc === 'string' ? rawEnc : JSON.stringify(rawEnc);

            writer.writeLine(`FILE_START::${file.type}_${file.id}::${ext}`);
            writer.writeLine(hexIv);
            writer.writeLine(encryptedHeader);
            if (restB64.length > 0) {
                writer.writeLine(`RAW::${restB64}`);
            }
        } else if (chunkB64.length > 0) {
            writer.writeLine(`RAW::${chunkB64}`);
        }

        writtenBytes += readLen;
        if (onChunkBytes) onChunkBytes(readLen);
        if (fileSize > FILE_READ_CHUNK_BYTES) await maybeYieldForUI();
    }

    writer.writeLine(`FILE_END::${file.type}_${file.id}`);
    return writtenBytes;
};

export const executeIncrementalBackup = async (
    destFolderUri,
    queue,
    manifest,
    metadata,
    filesSkippedCount,
    onProgress,
    backupKeyHex
) => {
    let lastProgressTime = 0;
    const sendProgress = (stats, force = false) => {
        if (!onProgress) return;
        const now = Date.now();
        if (force || now - lastProgressTime >= 300) {
            lastProgressTime = now;
            onProgress(stats);
        }
    };

    let copiedBytes = 0;
    let copiedFiles = 0;
    let failedFiles = 0;
    const totalQueueFiles = queue.length;
    const totalFiles = metadata.totalFiles;
    const totalMBStr = formatMB(metadata.totalSizeBytes);

    let startingPercent = 10;
    const progressPerFile = totalQueueFiles > 0 ? (82 / totalQueueFiles) : 0;

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupFileUri = FileSystem.cacheDirectory + `SafeLocker_Backup_${timestamp}.slbackup`;
    const totalExpectedBytes = metadata.totalSizeBytes || 0;

    const calcPercent = () => {
        if (totalExpectedBytes > 0) {
            return Math.min(92, startingPercent + ((copiedBytes / totalExpectedBytes) * 82));
        }
        return Math.min(92, startingPercent + (copiedFiles * progressPerFile));
    };

    try {
        sendProgress({
            status: 'Preparing secure package...',
            copiedFiles: 0,
            totalFiles: totalFiles,
            copiedMB: '0.0',
            totalMB: totalMBStr,
            percent: startingPercent
        }, true);
        await maybeYieldForUI(true);

        if (manifest?.databaseState?.sourceVaultKey && backupKeyHex && metadata?.salt) {
            const rawVaultKeyEnc = CryptoEngine.encryptFileChunk(
                manifest.databaseState.sourceVaultKey,
                backupKeyHex,
                metadata.salt
            );
            manifest.databaseState.encryptedVaultKey = typeof rawVaultKeyEnc === 'string'
                ? rawVaultKeyEnc
                : JSON.stringify(rawVaultKeyEnc);
            delete manifest.databaseState.sourceVaultKey;
        }

        const writer = createBackupStreamWriter(backupFileUri);

        try {
            writer.writeLine(`METADATA::${toSafeAsciiJson(metadata)}`);

            // 🛡️ ENCRYPTED CHUNKED MANIFEST: Metadata/Gallery names plain-text me nahi rahenge
            const manifestAscii = toSafeAsciiJson(manifest);
            if (backupKeyHex && metadata?.salt) {
                for (let mOff = 0; mOff < manifestAscii.length; mOff += MANIFEST_CHUNK_SIZE) {
                    const part = manifestAscii.slice(mOff, mOff + MANIFEST_CHUNK_SIZE);
                    const encPart = CryptoEngine.encryptFileChunk(part, backupKeyHex, metadata.salt);
                    writer.writeLine(`MANIFEST_CHUNK::${encPart}`);
                    await maybeYieldForUI();
                }
                writer.writeLine(`MANIFEST_END::`);
            } else {
                writer.writeLine(`MANIFEST::${manifestAscii}`);
            }

            for (let i = 0; i < totalQueueFiles; i++) {
                const file = queue[i];
                try {
                    await streamFileToBackup(file, backupKeyHex, writer, (chunkBytes) => {
                        copiedBytes += chunkBytes;
                        sendProgress({
                            status: `Packing securely... (${copiedFiles}/${totalQueueFiles})`,
                            copiedFiles: copiedFiles + filesSkippedCount,
                            totalFiles: totalFiles,
                            copiedMB: formatMB(copiedBytes),
                            totalMB: totalMBStr,
                            percent: calcPercent()
                        });
                    });
                    copiedFiles++;
                } catch (e) {
                    failedFiles++;
                }

                sendProgress({
                    status: `Packing securely... (${copiedFiles}/${totalQueueFiles})`,
                    copiedFiles: copiedFiles + filesSkippedCount,
                    totalFiles: totalFiles,
                    copiedMB: formatMB(copiedBytes),
                    totalMB: totalMBStr,
                    percent: calcPercent()
                });

                await maybeYieldForUI();
            }

            sendProgress({
                status: 'Finalizing Secure Package...',
                copiedFiles: copiedFiles,
                totalFiles: totalFiles,
                copiedMB: totalMBStr,
                totalMB: totalMBStr,
                percent: 96
            }, true);
            await maybeYieldForUI(true);

            writer.writeLine(`EOF::SafeLocker_Secure_Package`);
        } catch (writeErr) {
            writer.close();
            await FileSystem.deleteAsync(backupFileUri, { idempotent: true }).catch(() => {});
            throw writeErr;
        } finally {
            writer.close();
        }

        sendProgress({
            status: 'Backup Completed & Secured!',
            copiedFiles: copiedFiles,
            totalFiles: totalFiles,
            copiedMB: totalMBStr,
            totalMB: totalMBStr,
            percent: 100
        }, true);

        return {
            success: true,
            filesAddedOrUpdated: copiedFiles,
            filesSkipped: filesSkippedCount,
            failedFiles: failedFiles,
            totalMB: totalMBStr,
            fileUri: backupFileUri
        };

    } catch (error) {
        return { success: false, message: `Backup failed: ${error.message}` };
    }
};
