// File: src/backupEngine/restoreEngine.js
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import { File } from 'expo-file-system';
import { getDB } from '../utils/database';
import { 
    saveGalleryCollections, 
    ensureVaultKey, 
    clearActiveVaultKey, 
    setActiveVaultKey,
    saveCustomTypes 
} from '../utils/storage';
import { CryptoEngine } from '../utils/cryptoEngine';
import { clearFileStorageCache } from '../utils/fileStorage';

// 🚀 SMART TIME-BASED YIELD: Har 80ms par sirf 4ms breather (4x faster restore!)
let lastRestoreYield = 0;
const yieldForUI = async (force = false) => {
    const now = Date.now();
    if (force || now - lastRestoreYield >= 80) {
        lastRestoreYield = now;
        await new Promise(resolve => setTimeout(resolve, 4));
    }
};
const formatMB = (bytes) => ((bytes || 0) / (1024 * 1024)).toFixed(1);

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_LOOKUP = new Uint8Array(256);
for (let i = 0; i < B64_CHARS.length; i++) {
    B64_LOOKUP[B64_CHARS.charCodeAt(i)] = i;
}

// Base64 string ko seedha Uint8Array bytes me decode karne ka fast helper
const decodeBase64SliceToBytes = (b64Str) => {
    const cleanLen = b64Str.length;
    if (cleanLen === 0) return new Uint8Array(0);
    let pad = 0;
    if (b64Str.endsWith('==')) pad = 2;
    else if (b64Str.endsWith('=')) pad = 1;

    const outLen = ((cleanLen * 3) >> 2) - pad;
    const bytes = new Uint8Array(outLen);
    let byteIdx = 0;

    for (let i = 0; i < cleanLen; i += 4) {
        const c1 = B64_LOOKUP[b64Str.charCodeAt(i)];
        const c2 = B64_LOOKUP[b64Str.charCodeAt(i + 1)];
        const c3 = B64_LOOKUP[b64Str.charCodeAt(i + 2)];
        const c4 = B64_LOOKUP[b64Str.charCodeAt(i + 3)];
        const triplet = (c1 << 18) | (c2 << 12) | (c3 << 6) | c4;

        if (byteIdx < outLen) bytes[byteIdx++] = (triplet >> 16) & 0xff;
        if (byteIdx < outLen) bytes[byteIdx++] = (triplet >> 8) & 0xff;
        if (byteIdx < outLen) bytes[byteIdx++] = triplet & 0xff;
    }
    return bytes;
};

const decodeBase64ToAsciiString = (b64Str) => {
    const bytes = decodeBase64SliceToBytes(b64Str);
    const CHUNK = 32768;
    let result = '';
    for (let i = 0; i < bytes.length; i += CHUNK) {
        const sub = bytes.subarray(i, Math.min(i + CHUNK, bytes.length));
        result += String.fromCharCode.apply(null, sub);
    }
    return result;
};

// 🚀 STREAMING BASE64 FILE WRITER: Bina poori file RAM me jode seedha disk par write karega
const createStreamingBinaryWriter = (destUri) => {
    const outFile = new File(destUri);
    if (outFile.exists) {
        outFile.delete();
    }
    outFile.create();
    const handle = outFile.open();
    let remainder = '';
    const B64_STEP = 1024 * 1024; // 1MB (multiple of 4)

    return {
        writeBase64Chunk: (b64Chunk) => {
            if (!b64Chunk) return;
            const cleaned = /[\r\n\s]/.test(b64Chunk) ? b64Chunk.replace(/[\r\n\s]/g, '') : b64Chunk;
            const combined = remainder + cleaned;
            const validLen = combined.length - (combined.length % 4);
            remainder = combined.slice(validLen);

            for (let offset = 0; offset < validLen; offset += B64_STEP) {
                const slice = combined.slice(offset, Math.min(offset + B64_STEP, validLen));
                const bytes = decodeBase64SliceToBytes(slice);
                if (bytes.length > 0) handle.writeBytes(bytes);
            }
        },
        close: () => {
            try {
                if (remainder.length > 0) {
                    const padded = remainder.padEnd(4, '=');
                    const bytes = decodeBase64SliceToBytes(padded);
                    if (bytes.length > 0) handle.writeBytes(bytes);
                    remainder = '';
                }
            } catch (e) {}
            try { handle.close(); } catch (e) {}
        }
    };
};

export const executeRestore = async (backupFileUri, onProgress, backupKeyHex, restoreMode = 'REPLACE') => {
    let lastProgressTime = 0;

    // 🚀 UI THROTTLE: Screen ko bar-bar re-render hone se rokta hai (Minimize lag 100% khatam)
    const sendProgress = (stats, force = false) => {
        if (!onProgress) return;
        const now = Date.now();
        if (force || now - lastProgressTime >= 300) {
            lastProgressTime = now;
            onProgress(stats);
        }
    };

    try {
        sendProgress({ status: 'Reading backup file...', copiedMB: '0.0', totalMB: '0.0', percent: 5 }, true);
        await yieldForUI();

        const backupInfo = await FileSystem.getInfoAsync(backupFileUri);
        if (!backupInfo || !backupInfo.exists) {
            throw new Error("Backup file not found.");
        }
        const totalFileBytes = backupInfo.size || 0;
        const STREAM_CHUNK_BYTES = 3072 * 1024; // 3 MB (multiple of 3)
        let readOffset = 0;
        let lineBuffer = '';
        let bufPos = 0;

        // 🚀 TURBO CURSOR LINE READER: Zero repeated 3MB string slicing!
        const getNextLine = async () => {
            while (true) {
                const nlIndex = lineBuffer.indexOf('\n', bufPos);
                if (nlIndex !== -1) {
                    let end = nlIndex;
                    if (end > bufPos && lineBuffer.charCodeAt(end - 1) === 13) end--;
                    const line = lineBuffer.slice(bufPos, end);
                    bufPos = nlIndex + 1;
                    if (line.length > 0) return line;
                    continue;
                }

                if (readOffset >= totalFileBytes) {
                    if (bufPos < lineBuffer.length) {
                        let end = lineBuffer.length;
                        if (end > bufPos && lineBuffer.charCodeAt(end - 1) === 13) end--;
                        const line = lineBuffer.slice(bufPos, end);
                        lineBuffer = '';
                        bufPos = 0;
                        if (line.length > 0) return line;
                    }
                    return null;
                }

                const leftover = bufPos > 0 ? lineBuffer.slice(bufPos) : lineBuffer;
                bufPos = 0;

                const readLen = Math.min(STREAM_CHUNK_BYTES, totalFileBytes - readOffset);
                const chunkB64 = await FileSystem.readAsStringAsync(backupFileUri, {
                    encoding: FileSystem.EncodingType.Base64,
                    position: readOffset,
                    length: readLen
                });
                readOffset += readLen;
                lineBuffer = leftover + decodeBase64ToAsciiString(chunkB64);
            }
        };

        const metaLine = await getNextLine();
        if (!metaLine || !metaLine.startsWith('METADATA::')) {
            throw new Error("Invalid backup format.");
        }
        const metadata = JSON.parse(metaLine.slice(10));
        const totalMBStr = formatMB(metadata.totalSizeBytes);

        // Secret Key Verification
        if (metadata.verifyMarker && backupKeyHex) {
            try {
                const check = CryptoEngine.decryptFileChunk(metadata.verifyMarker, backupKeyHex, metadata.salt);
                if (check !== "SAFE_LOCKER_VALID") {
                    return { success: false, message: "Wrong Secret Key. Please try again." };
                }
            } catch (e) {
                return { success: false, message: "Wrong Secret Key. Please try again." };
            }
        }

        let manifest = null;
        const manifestLine = await getNextLine();
        if (manifestLine && manifestLine.startsWith('MANIFEST::')) {
            // Backward compatibility for old backups
            manifest = JSON.parse(manifestLine.slice(10));
        } else if (manifestLine && manifestLine.startsWith('MANIFEST_CHUNK::')) {
            // New encrypted chunked manifest
            const decParts = [];
            let mLine = manifestLine;
            while (mLine && mLine.startsWith('MANIFEST_CHUNK::')) {
                const decPart = CryptoEngine.decryptFileChunk(mLine.slice(16), backupKeyHex, metadata.salt);
                if (!decPart) return { success: false, message: "Wrong Secret Key. Please try again." };
                decParts.push(decPart);
                mLine = await getNextLine();
                await yieldForUI();
            }
            manifest = JSON.parse(decParts.join(''));
        } else {
            throw new Error("Manifest not found in backup.");
        }

        await yieldForUI();

        const currentVaultKey = await ensureVaultKey();
        let sourceVaultKey = manifest?.databaseState?.sourceVaultKey || null;
        if (!sourceVaultKey && manifest?.databaseState?.encryptedVaultKey && backupKeyHex && metadata.salt) {
            try {
                sourceVaultKey = CryptoEngine.decryptFileChunk(
                    manifest.databaseState.encryptedVaultKey,
                    backupKeyHex,
                    metadata.salt
                );
            } catch (e) {}
        }

        const needsReEncrypt = Boolean(sourceVaultKey && currentVaultKey && sourceVaultKey !== currentVaultKey);
        const reEncryptField = (cipherText) => {
            if (!needsReEncrypt || !cipherText) return cipherText;
            const plain = CryptoEngine.decryptData(cipherText, sourceVaultKey);
            if (plain !== null && plain !== undefined) {
                return CryptoEngine.encryptData(plain, currentVaultKey);
            }
            return cipherText;
        };

        sendProgress({ status: 'Restoring Database...', copiedMB: '0.0', totalMB: totalMBStr, percent: 12 }, true);
        await yieldForUI();

        // Agar key alag hai toh transaction se pehle आराम se re-encrypt karo taaki UI freeze na ho
        const prepareRows = async (tableName, dataArray) => {
            if (!dataArray || dataArray.length === 0) return [];
            if (!needsReEncrypt) return dataArray;

            const prepared = [];
            for (let i = 0; i < dataArray.length; i++) {
                const row = { ...dataArray[i] };
                if (tableName === 'entries') {
                    row.title_enc = reEncryptField(row.title_enc);
                    row.username_enc = reEncryptField(row.username_enc);
                    row.password_enc = reEncryptField(row.password_enc);
                    row.notes_enc = reEncryptField(row.notes_enc);
                    row.url_enc = reEncryptField(row.url_enc);
                } else if (tableName === 'folders' || tableName === 'files') {
                    row.name_enc = reEncryptField(row.name_enc);
                }
                prepared.push(row);
                if (i % 15 === 0) await yieldForUI();
            }
            return prepared;
        };

        const foldersRows = await prepareRows('folders', manifest.databaseState?.folders);
        const entriesRows = await prepareRows('entries', manifest.databaseState?.entries);
        const customTypesRows = manifest.databaseState?.customTypes || [];
        const filesRows = await prepareRows('files', manifest.databaseState?.files);
        const attachmentsRows = manifest.databaseState?.attachments || [];

        const db = getDB();
        const ALLOWED_COLUMNS = {
            entries: new Set(['id', 'type', 'title_enc', 'username_enc', 'password_enc', 'notes_enc', 'url_enc', 'is_decoy', 'created_at']),
            folders: new Set(['id', 'name_enc', 'color', 'is_locked', 'is_favorite', 'created_at']),
            files: new Set(['id', 'name_enc', 'uri', 'size', 'extension', 'mime_type', 'folder_id', 'is_favorite', 'is_locked', 'is_hidden', 'is_trashed', 'trashed_at', 'last_opened_at', 'created_at', 'updated_at']),
            custom_types: new Set(['id', 'name', 'icon', 'fields', 'created_at']),
            attachments: new Set(['id', 'entry_id', 'uri', 'size', 'created_at'])
        };

        const insertPrepared = (tableName, rows) => {
            const allowedSet = ALLOWED_COLUMNS[tableName];
            if (!allowedSet || !rows || rows.length === 0) return;
            for (let row of rows) {
                if (!row || typeof row !== 'object') continue;
                const keys = Object.keys(row).filter(k => allowedSet.has(k));
                if (keys.length === 0) continue;
                const vals = keys.map(k => row[k]);
                const placeholders = keys.map(() => '?').join(', ');
                try {
                    db.runSync(
                        `INSERT OR REPLACE INTO ${tableName} (${keys.join(', ')}) VALUES (${placeholders})`,
                        vals
                    );
                } catch (e) {}
            }
        };

                db.withTransactionSync(() => {
            if (restoreMode === 'REPLACE') {
                try { db.runSync('DELETE FROM entries'); } catch (e) {}
                try { db.runSync('DELETE FROM folders'); } catch (e) {}
                try { db.runSync('DELETE FROM custom_types'); } catch (e) {}
                try { db.runSync('DELETE FROM files'); } catch (e) {}
                try { db.runSync('DELETE FROM attachments'); } catch (e) {}
            }

            insertPrepared('folders', foldersRows);
            insertPrepared('entries', entriesRows);
            insertPrepared('custom_types', customTypesRows);
            insertPrepared('files', filesRows);
            insertPrepared('attachments', attachmentsRows);
        });

        if (manifest.databaseState?.customVaultTypes) {
            await saveCustomTypes(manifest.databaseState.customVaultTypes);
        }

        const cols = manifest.databaseState?.galleryCollections || [];
        if (restoreMode === 'MERGE') {
            const existingColsStr = await AsyncStorage.getItem('SAFEGALLERY_COLLECTIONS');
            const existingCols = existingColsStr ? JSON.parse(existingColsStr) : [];
            const mergedColsMap = new Map();
            existingCols.forEach(c => mergedColsMap.set(String(c.id || c.name), c));
            cols.forEach(c => mergedColsMap.set(String(c.id || c.name), c));
            const mergedCols = Array.from(mergedColsMap.values());
            await AsyncStorage.setItem('SAFEGALLERY_COLLECTIONS', JSON.stringify(mergedCols));
        } else {
            await AsyncStorage.setItem('SAFEGALLERY_COLLECTIONS', JSON.stringify(cols));
            if (cols.length > 0 && foldersRows.length === 0) {
                await saveGalleryCollections(cols);
            }
        }

        const FILES_DIR = FileSystem.documentDirectory + 'SafeLocker_Files/';
        const ATTACH_DIR = FileSystem.documentDirectory + 'SafeLocker_Attachments/';
        await Promise.all([
            FileSystem.makeDirectoryAsync(FILES_DIR, { intermediates: true }).catch(() => {}),
            FileSystem.makeDirectoryAsync(ATTACH_DIR, { intermediates: true }).catch(() => {})
        ]);

        const originalPhotosMeta = manifest.databaseState?.galleryPhotos || [];
        const photosMap = new Map(originalPhotosMeta.map(p => [String(p.id), p]));
        const restoredPhotosArray = [];
        const dbUriUpdates = [];

        let restoredCount = 0;
        let failedCount = 0;
        let restoredBytes = 0;
        const totalFiles = metadata.totalFiles || 1;

                // 🚀 ZERO-OOM STREAM RESTORE: Har file ka chunk aate hi seedha disk par write hoga
        let currentLine = await getNextLine();
        while (currentLine && !currentLine.startsWith('EOF::')) {
            if (currentLine.startsWith('FILE_START::')) {
                const rawSpec = currentLine.slice(12);
                const sepIdx = rawSpec.indexOf('::');
                const fileSpec = sepIdx !== -1 ? rawSpec.slice(0, sepIdx) : rawSpec;
                const extPart = sepIdx !== -1 ? rawSpec.slice(sepIdx + 2) : null;

                const underIdx = fileSpec.indexOf('_');
                const fileType = fileSpec.slice(0, underIdx);
                const fileId = fileSpec.slice(underIdx + 1);

                const mapKey = `${fileType}_${fileId}`;
                const mappedInfo = manifest.fileMap ? manifest.fileMap[mapKey] : null;
                const safeId = String(fileId || '').replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.\./g, '_');
                const safeExt = String(extPart || mappedInfo?.ext || 'jpg').replace(/[^a-zA-Z0-9]/g, '').slice(0, 10) || 'bin';

                let destUri = '';
                if (safeId) {
                    if (fileType === 'file') {
                        destUri = `${FILES_DIR}restored_${safeId}.${safeExt}`;
                    } else if (fileType === 'attachment') {
                        destUri = `${ATTACH_DIR}att_${safeId}.${safeExt}`;
                    } else if (fileType === 'photo') {
                        const cleanId = safeId.replace(/[^a-zA-Z0-9_-]/g, '_');
                        destUri = `${FileSystem.documentDirectory}safelocker_restored_${cleanId}.${safeExt}`;
                    } else if (fileType === 'vaultattach' && (safeId.startsWith('secure_orig_') || safeId.startsWith('secure_thumb_'))) {
                        destUri = `${FileSystem.documentDirectory}${safeId}`;
                    }
                }

                const hexIv = await getNextLine();
                let encryptedHeader = '';
                let binaryWriter = null;
                let fileFailed = false;

                try {
                    let chunkLine = await getNextLine();
                    while (chunkLine && !chunkLine.startsWith('FILE_END::')) {
                        if (chunkLine.startsWith('RAW::')) {
                            if (!binaryWriter && destUri) {
                                const decryptedHeader = CryptoEngine.decryptFileChunk(encryptedHeader, backupKeyHex, hexIv);
                                if (decryptedHeader === null || decryptedHeader === undefined) {
                                    throw new Error("INVALID_KEY");
                                }
                                binaryWriter = createStreamingBinaryWriter(destUri);
                                binaryWriter.writeBase64Chunk(decryptedHeader);
                            }
                            if (binaryWriter) {
                                binaryWriter.writeBase64Chunk(chunkLine.slice(5));
                            }
                        } else {
                            encryptedHeader += chunkLine;
                        }
                        chunkLine = await getNextLine();
                    }

                    // Agar choti file thi jisme RAW:: line nahi thi
                    if (!binaryWriter && destUri && encryptedHeader) {
                        const decryptedHeader = CryptoEngine.decryptFileChunk(encryptedHeader, backupKeyHex, hexIv);
                        if (decryptedHeader === null || decryptedHeader === undefined) {
                            throw new Error("INVALID_KEY");
                        }
                        binaryWriter = createStreamingBinaryWriter(destUri);
                        binaryWriter.writeBase64Chunk(decryptedHeader);
                    }
                } catch (err) {
                    fileFailed = true;
                    if (err.message === "INVALID_KEY") {
                        if (binaryWriter) binaryWriter.close();
                        throw err;
                    }
                } finally {
                    if (binaryWriter) binaryWriter.close();
                }

                if (!fileFailed && destUri) {
                    if (fileType === 'vaultattach' && needsReEncrypt) {
                        try {
                            const encContent = await FileSystem.readAsStringAsync(destUri, { encoding: FileSystem.EncodingType.UTF8 });
                            const reEncContent = reEncryptField(encContent);
                            if (reEncContent) {
                                await FileSystem.writeAsStringAsync(destUri, reEncContent, { encoding: FileSystem.EncodingType.UTF8 });
                            }
                        } catch (e) {}
                    }

                    restoredCount++;
                    restoredBytes += (mappedInfo?.size || 0);

                    if (fileType === 'file' || fileType === 'photo') {
                        dbUriUpdates.push({ table: 'files', uri: destUri, id: fileId });
                    } else if (fileType === 'attachment') {
                        dbUriUpdates.push({ table: 'attachments', uri: destUri, id: fileId });
                    }
                    if (fileType === 'photo') {
                        const photoMeta = photosMap.get(String(fileId));
                        if (photoMeta) {
                            restoredPhotosArray.push({ ...photoMeta, uri: destUri });
                        }
                    }
                } else {
                    failedCount++;
                }

                const percent = Math.min(96, 15 + ((restoredCount / totalFiles) * 80));
                sendProgress({
                    status: `Restoring Files... (${restoredCount}/${totalFiles})`,
                    copiedFiles: restoredCount,
                    totalFiles: totalFiles,
                    copiedMB: formatMB(restoredBytes),
                    totalMB: totalMBStr,
                    percent: percent
                });

                await yieldForUI();
            }
            currentLine = await getNextLine();
        }

        // 🚀 Fast SQLite URI update
        if (dbUriUpdates.length > 0) {
            db.withTransactionSync(() => {
                for (const u of dbUriUpdates) {
                    try {
                        db.runSync(`UPDATE ${u.table} SET uri = ? WHERE id = ?`, [u.uri, u.id]);
                    } catch (e) {}
                }
            });
        }

        // 🚀 FAST GALLERY SAVE (Supports both REPLACE and MERGE modes)
        if (restoreMode === 'MERGE') {
            const existingPhotosStr = await AsyncStorage.getItem('SAFEGALLERY_PHOTOS');
            const existingPhotos = existingPhotosStr ? JSON.parse(existingPhotosStr) : [];
            const mergedMap = new Map();
            existingPhotos.forEach(p => mergedMap.set(String(p.id), p));
            restoredPhotosArray.forEach(p => mergedMap.set(String(p.id), p));
            await AsyncStorage.setItem('SAFEGALLERY_PHOTOS', JSON.stringify(Array.from(mergedMap.values())));
        } else if (restoredPhotosArray.length > 0) {
            await AsyncStorage.setItem('SAFEGALLERY_PHOTOS', JSON.stringify(restoredPhotosArray));
        } else if (originalPhotosMeta.length === 0) {
            await AsyncStorage.setItem('SAFEGALLERY_PHOTOS', JSON.stringify([]));
        }

        clearFileStorageCache();
        clearActiveVaultKey();
        if (currentVaultKey) {
            setActiveVaultKey(currentVaultKey);
        }

        sendProgress({
            status: 'Finalizing Restore...',
            copiedFiles: restoredCount,
            totalFiles: totalFiles,
            copiedMB: totalMBStr,
            totalMB: totalMBStr,
            percent: 100
        }, true);

        await yieldForUI();
        return { success: true, restoredCount: restoredCount, skippedOrFailed: failedCount };

    } catch (error) {
        const errorMsg = error.message === "INVALID_KEY" || error.message === "Invalid Secret Key or Corrupted File."
            ? "Invalid Secret Key or Corrupted File."
            : `Restore failed: ${error.message}`;
        return { success: false, message: errorMsg };
    }
};
