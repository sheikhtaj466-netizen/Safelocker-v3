// File: src/backupEngine/index.js
import { runPreFlightCheck } from './preFlight';
import { prepareManifestAndQueue } from './manifestController';
import { executeIncrementalBackup } from './transactionManager';
import { executeRestore } from './restoreEngine';
import { CryptoEngine } from '../utils/cryptoEngine'; // 🚀 NAYA IMPORT

export const startSmartExport = async (destFolderUri, onProgress, backupKeyHex, saltHex, emailProtectedKey) => {
    try {
        global.ignoreBackgroundLock = true;
        if (onProgress) onProgress({ status: 'Running Pre-Flight Checks...', percent: 2 });
        
        const preFlightResult = await runPreFlightCheck(destFolderUri);
        if (!preFlightResult.success) {
            setTimeout(() => { global.ignoreBackgroundLock = false; }, 1000);
            return preFlightResult;
        }

        if (onProgress) onProgress({ status: 'Analyzing Files...', percent: 5 });
        const manifestResult = await prepareManifestAndQueue(destFolderUri, preFlightResult.backupType, preFlightResult.existingFilesList);
        if (!manifestResult.success) {
            setTimeout(() => { global.ignoreBackgroundLock = false; }, 1000);
            return manifestResult;
        }

        // 🚀 SMART FIX: Save Salt & OTP Email Key
        manifestResult.newMetadata.salt = saltHex;
        if (emailProtectedKey) manifestResult.newMetadata.emailProtectedKey = emailProtectedKey;
        
        // 🚀 FAST FAIL MARKER: Wrong password par app ko turant block karne ke liye
        manifestResult.newMetadata.verifyMarker = CryptoEngine.encryptFileChunk("SAFE_LOCKER_VALID", backupKeyHex, saltHex);

        const backupResult = await executeIncrementalBackup(
            destFolderUri, manifestResult.filesToCopyQueue, manifestResult.newManifest, manifestResult.newMetadata, manifestResult.filesSkippedCount, onProgress, backupKeyHex
        );

        setTimeout(() => { global.ignoreBackgroundLock = false; }, 1000);
        return backupResult;
    } catch (error) {
        setTimeout(() => { global.ignoreBackgroundLock = false; }, 1000);
        return { success: false, message: `Fatal Export Error: ${error.message}` };
    }
};

export const startSmartRestore = async (backupFolderUri, onProgress, backupKeyHex, restoreMode = 'REPLACE') => {
    try {
        global.ignoreBackgroundLock = true;
        const restoreResult = await executeRestore(backupFolderUri, onProgress, backupKeyHex, restoreMode);
        setTimeout(() => { global.ignoreBackgroundLock = false; }, 1000);
        return restoreResult;
    } catch (error) {
        setTimeout(() => { global.ignoreBackgroundLock = false; }, 1000);
        return { success: false, message: `Fatal Restore Error: ${error.message}` };
    }
};
