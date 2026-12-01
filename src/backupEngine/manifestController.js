// File: src/backupEngine/manifestController.js
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import { getDB } from '../utils/database';
import { 
    getGalleryPhotos, 
    getGalleryCollections, 
    ensureVaultKey, 
    getRecoveryEmail, 
    getCustomTypes, 
    getSettings 
} from '../utils/storage';

const BACKUP_VERSION = 2;

const fetchCurrentState = async () => {
    const db = getDB();
    const currentState = {};
    let totalSizeBytes = 0;

    const seenIds = new Set();
    const seenUris = new Set();

    // 1. SafeGallery Photos sabse pehle uthao
    let galleryPhotos = [];
    try {
        const rawPhotos = await AsyncStorage.getItem('SAFEGALLERY_PHOTOS');
        if (rawPhotos) {
            galleryPhotos = JSON.parse(rawPhotos);
        } else {
            galleryPhotos = (await getGalleryPhotos()) || [];
        }
    } catch (e) {}

    galleryPhotos.forEach(p => {
        if (!p.uri) return;
        const size = p.size || 500000;
        totalSizeBytes += size;
        seenIds.add(String(p.id));
        seenUris.add(p.uri);

        const ext = p.uri.split('.').pop()?.toLowerCase() || 'jpg';
        currentState[`photo_${p.id}`] = {
            id: p.id,
            type: 'photo',
            uri: p.uri,
            size: size,
            ext: ext,
            lastModified: p.modifiedAt || p.addedAt
        };
    });

    // 2. SQLite Files (Jo photo pehle hi gallery me aa chuki hai usko dobara pack mat karo!)
    try {
        const dbFiles = db.getAllSync('SELECT id, uri, size, extension, updated_at, created_at FROM files') || [];
        dbFiles.forEach(f => {
            if (!f.uri) return;
            // 🚀 DUPLICATE FIX: Agar ye file SafeGallery photo hai toh skip karo (50% time bachega!)
            if (seenIds.has(String(f.id)) || seenUris.has(f.uri)) return;

            const size = f.size || 0;
            totalSizeBytes += size;
            seenIds.add(String(f.id));
            seenUris.add(f.uri);

            currentState[`file_${f.id}`] = {
                id: f.id,
                type: 'file',
                uri: f.uri,
                size: size,
                ext: f.extension || f.uri.split('.').pop() || 'bin',
                lastModified: f.updated_at || f.created_at
            };
        });
    } catch (e) {}

    // 3. SQLite Attachments
    try {
        const attachments = db.getAllSync('SELECT id, uri, size, created_at FROM attachments') || [];
        attachments.forEach(a => {
            if (!a.uri || seenUris.has(a.uri)) return;
            const size = a.size || 150000;
            totalSizeBytes += size;
            seenUris.add(a.uri);
            currentState[`att_${a.id}`] = {
                id: a.id,
                type: 'attachment',
                uri: a.uri,
                size: size,
                ext: a.uri.split('.').pop() || 'dat',
                lastModified: a.created_at
            };
        });
    } catch (e) {}

    // 4. Vault Encrypted Attachments (.vault files)
    try {
        const docFiles = await FileSystem.readDirectoryAsync(FileSystem.documentDirectory);
        const vaultFiles = docFiles.filter(f => f.startsWith('secure_orig_') || f.startsWith('secure_thumb_'));
        for (const fileName of vaultFiles) {
            const fullUri = FileSystem.documentDirectory + fileName;
            const size = 50000;
            totalSizeBytes += size;
            currentState[`vaultattach_${fileName}`] = {
                id: fileName,
                type: 'vaultattach',
                uri: fullUri,
                size: size,
                ext: 'vault',
                lastModified: new Date().toISOString()
            };
        }
    } catch (e) {}

    return { currentState, totalFiles: Object.keys(currentState).length, totalSizeBytes, galleryPhotos };
};

export const prepareManifestAndQueue = async (destFolderUri, backupType, existingFilesList) => {
    try {
        const { currentState, totalFiles, totalSizeBytes, galleryPhotos } = await fetchCurrentState();

        const filesToCopyQueue = [];
        const finalManifestMap = {};

        for (const [key, currentFile] of Object.entries(currentState)) {
            filesToCopyQueue.push(currentFile);
            finalManifestMap[key] = {
                id: currentFile.id,
                type: currentFile.type,
                size: currentFile.size,
                ext: currentFile.ext,
                lastModified: currentFile.lastModified
            };
        }

        const db = getDB();
        let entries = [];
        let folders = [];
        let customTypesDb = [];
        let filesData = [];
        let attachmentsData = [];

        try { entries = db.getAllSync('SELECT * FROM entries') || []; } catch (e) {}
        try { folders = db.getAllSync('SELECT * FROM folders') || []; } catch (e) {}
        try { customTypesDb = db.getAllSync('SELECT * FROM custom_types') || []; } catch (e) {}
        try { filesData = db.getAllSync('SELECT * FROM files') || []; } catch (e) {}
        try { attachmentsData = db.getAllSync('SELECT * FROM attachments') || []; } catch (e) {}

        let galleryCollections = [];
        try {
            const rawCols = await AsyncStorage.getItem('SAFEGALLERY_COLLECTIONS');
            if (rawCols) {
                galleryCollections = JSON.parse(rawCols);
            } else {
                galleryCollections = (await getGalleryCollections()) || [];
            }
        } catch (e) {}

        const customVaultTypes = (await getCustomTypes()) || [];
        const appSettings = (await getSettings()) || {};
        const sourceVaultKey = await ensureVaultKey();
        const linkedEmail = await getRecoveryEmail();

        const newManifest = {
            backupVersion: BACKUP_VERSION,
            createdAt: new Date().toISOString(),
            fileMap: finalManifestMap,
            databaseState: {
                sourceVaultKey: sourceVaultKey || null,
                entries,
                folders,
                customTypes: customTypesDb,
                customVaultTypes,
                appSettings,
                galleryCollections,
                galleryPhotos,
                files: filesData,
                attachments: attachmentsData
            }
        };

        const newMetadata = {
            backupVersion: BACKUP_VERSION,
            appVersion: "3.0.0",
            createdAt: new Date().toISOString(),
            totalFiles: totalFiles,
            totalSizeBytes: totalSizeBytes,
            backupType: 'FULL',
            linkedEmail: linkedEmail ? linkedEmail.replace(/['"]+/g, '').trim() : null,
            engine: "Transactional_SAF"
        };

        return {
            success: true,
            filesToCopyQueue,
            filesSkippedCount: 0,
            newManifest,
            newMetadata
        };

    } catch (error) {
        return { success: false, message: `Manifest processing failed: ${error.message}` };
    }
};
