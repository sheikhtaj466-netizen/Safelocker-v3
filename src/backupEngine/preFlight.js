// File: src/backupEngine/preFlight.js
import * as FileSystem from 'expo-file-system/legacy';
import { getDB } from '../utils/database';
import { getGalleryPhotos } from '../utils/storage'; 

const cleanupOldBackupCache = async () => {
    try {
        const cachedFiles = await FileSystem.readDirectoryAsync(FileSystem.cacheDirectory);
        const oldBackups = cachedFiles.filter(f => f.startsWith('SafeLocker_Backup_') && f.endsWith('.slbackup'));
        await Promise.all(
            oldBackups.map(f => FileSystem.deleteAsync(FileSystem.cacheDirectory + f, { idempotent: true }).catch(() => {}))
        );
    } catch (e) {}
};

const calculateRequiredSpace = async () => {
    const db = getDB();
    let totalBytes = 0;

    try {
        const seenIds = new Set();
        const seenUris = new Set();

        const gallery = (await getGalleryPhotos()) || [];
        gallery.forEach(g => {
            if (g?.id) seenIds.add(String(g.id));
            if (g?.uri) seenUris.add(g.uri);
            totalBytes += (g.size || 500000);
        });

        let files = [];
        try { files = db.getAllSync('SELECT id, uri, size FROM files') || []; } catch(e){}
        files.forEach(f => {
            if ((f?.id && seenIds.has(String(f.id))) || (f?.uri && seenUris.has(f.uri))) return;
            totalBytes += (f.size || 0);
        });

        let attachments = [];
        try { attachments = db.getAllSync('SELECT size FROM attachments') || []; } catch(e){}
        attachments.forEach(a => totalBytes += (a.size || 150000));

        // Base64 encoding ~1.38x size leta hai + 35MB safety margin
        totalBytes = Math.ceil(totalBytes * 1.38) + (35 * 1024 * 1024);
    } catch (error) {
        totalBytes = 100 * 1024 * 1024;
    }

    return totalBytes;
};

export const runPreFlightCheck = async (destFolderUri) => {
    try {
        // 🚀 Purane cache backups saaf karo taaki storage full na ho
        await cleanupOldBackupCache();
        const requiredSpace = await calculateRequiredSpace();
        const freeDiskStorage = await FileSystem.getFreeDiskStorageAsync();

        if (freeDiskStorage < requiredSpace) {
            const reqMB = (requiredSpace / (1024 * 1024)).toFixed(1);
            const freeMB = (freeDiskStorage / (1024 * 1024)).toFixed(1);
            return { success: false, message: `Not enough storage. Need ${reqMB} MB, Available ${freeMB} MB.` };
        }

        // Single file stream archive ke liye initially FULL pass karenge
        return { success: true, backupType: 'FULL', requiredSpaceBytes: requiredSpace, existingFilesList: [] };
    } catch (error) {
        return { success: false, message: `Pre-flight check failed: ${error.message}` };
    }
};
