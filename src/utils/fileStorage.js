// File: src/utils/fileStorage.js
import * as FileSystem from 'expo-file-system/legacy';
import { getDB } from './database';
import { getActiveVaultKey, ensureVaultKey } from './storage'; 
import { CryptoEngine } from './cryptoEngine';

export const VAULT_DIR = FileSystem.documentDirectory + 'SafeLocker_Files/';

export const resolveVaultFileUri = async (file) => {
    if (!file) return null;
    const rawUri = file.uri ? String(file.uri) : '';
    const normUri = rawUri && !rawUri.startsWith('file://') && !rawUri.startsWith('content://') ? `file://${rawUri}` : rawUri;

    const candidates = new Set();
    if (rawUri) candidates.add(rawUri);
    if (normUri) {
        candidates.add(normUri);
        try { candidates.add(encodeURI(normUri)); } catch (e) {}
        try { candidates.add(decodeURI(normUri)); } catch (e) {}
    }

    const baseFromUri = normUri ? normUri.split('/').pop() : '';
    if (baseFromUri) {
        candidates.add(`${VAULT_DIR}${baseFromUri}`);
        try { candidates.add(`${VAULT_DIR}${decodeURIComponent(baseFromUri)}`); } catch (e) {}
    }
    if (file.id && file.extension) {
        candidates.add(`${VAULT_DIR}${file.id}.${String(file.extension).toLowerCase()}`);
    }

    let foundUri = null;
    for (const uri of candidates) {
        try {
            const info = await FileSystem.getInfoAsync(uri);
            if (info.exists && !info.isDirectory) {
                foundUri = info.uri || uri;
                break;
            }
        } catch (e) {}
    }

    // Last resort: scan SafeLocker_Files/ for any file matching this record's ID prefix
    if (!foundUri && file.id) {
        try {
            const entries = await FileSystem.readDirectoryAsync(VAULT_DIR);
            const match = entries.find(name => name.startsWith(`${file.id}.`) || name === file.id);
            if (match) {
                const testUri = `${VAULT_DIR}${match}`;
                const info = await FileSystem.getInfoAsync(testUri);
                if (info.exists && !info.isDirectory) foundUri = info.uri || testUri;
            }
        } catch (e) {}
    }

    // Self-heal stale SQLite URI permanently once recovered
    if (foundUri && file.id && foundUri !== file.uri) {
        try {
            const db = getDB();
            if (db) db.runSync(`UPDATE files SET uri = ? WHERE id = ?`, [foundUri, String(file.id)]);
        } catch (e) {}
    }

    return foundUri;
};

let lastTrashPurgeTs = 0;
export const purgeExpiredTrash = async () => {
    const now = Date.now();
    if (now - lastTrashPurgeTs < 60000) return;
    lastTrashPurgeTs = now;
    try {
        const db = getDB();
        if (!db) return;
        const rows = db.getAllSync(`SELECT id, uri, trashed_at FROM files WHERE is_trashed = 1`) || [];
        const expired = rows.filter(r => r.trashed_at && (now - new Date(r.trashed_at).getTime()) >= 30 * 24 * 60 * 60 * 1000);
        if (expired.length === 0) return;
        await performBulkAction('delete_forever', expired.map(r => r.id));
    } catch (e) {}
};

// 🚀 ULTRA-FAST RAM CACHE
const memoryCache = {
    files: {},    // id -> decrypted name
    folders: {}   // id -> decrypted name
};

export const clearFileStorageCache = () => {
    memoryCache.files = {};
    memoryCache.folders = {};
};

const safeEncrypt = (text, key) => {
  try { 
    if (!text) return 'Unknown'; 
    return CryptoEngine.encryptData(String(text), key) || String(text); 
  } catch (e) { 
    return String(text); 
  } 
};

const safeDecrypt = (cipher, key) => {
  try { 
    if (!cipher) return 'Unknown';
    const str = String(cipher);
    if (!str.startsWith('{') && !str.includes('U2Fz')) return str; 
    const dec = CryptoEngine.decryptData(str, key);
    if (!dec) return 'Unknown';
    // Agar SafeGallery ka JSON metadata ho toh usme se naam nikal lo
    if (dec.startsWith('{')) {
      try {
        const parsed = JSON.parse(dec);
        return parsed.currentName || parsed.originalName || 'Unknown';
      } catch (e) {}
    }
    return dec;
  } catch (e) { 
    return 'Unknown'; 
  }
};

const getCachedFileName = (id, cipher, key) => {
    if (memoryCache.files[id]) return memoryCache.files[id];
    const dec = safeDecrypt(cipher, key);
    if (dec !== 'Unknown') memoryCache.files[id] = dec;
    return dec;
};

const getCachedFolderName = (id, cipher, key) => {
    if (memoryCache.folders[id]) return memoryCache.folders[id];
    const dec = safeDecrypt(cipher, key);
    if (dec !== 'Unknown') memoryCache.folders[id] = dec;
    return dec;
};

export const initFileStorage = async () => {
  try {
    const dirInfo = await FileSystem.getInfoAsync(VAULT_DIR);
    if (!dirInfo.exists) {
      await FileSystem.makeDirectoryAsync(VAULT_DIR, { intermediates: true });
    }
  } catch (e) {}
};

export const getFolders = async () => {
   try {
       const db = getDB();
       const key = getActiveVaultKey() || (await ensureVaultKey());
       if (!db || !key) return [];
       
       const rows = db.getAllSync(`SELECT * FROM folders`) || [];
       return rows
           .filter(r => r && r.id && !String(r.id).includes('__MACOSX') && !String(r.name_enc || '').includes('MACOSX') && !String(r.id).includes('.safelocker'))
           .map(r => ({
               id: r.id, 
               name: getCachedFolderName(r.id, r.name_enc, key), 
               color: r.color || '#6C5CE7', 
               is_locked: r.is_locked || 0, 
               is_favorite: r.is_favorite || 0
           }));
   } catch (e) {
       console.log("getFolders error:", e);
       return [];
   }
};

export const getFiles = async (folderName = 'All', searchQuery = '', folderId = null) => {
   try {
       const db = getDB();
       const key = getActiveVaultKey() || (await ensureVaultKey());
       if (!db || !key) return [];
       
       let query = `SELECT * FROM files WHERE is_trashed = 0 AND extension IS NOT NULL`;
       let params = [];
       if (folderName === 'Favorites') { 
           query += ` AND is_favorite = 1`; 
       } else if (folderName === 'Trash') { 
           query = `SELECT * FROM files WHERE is_trashed = 1 AND extension IS NOT NULL`; 
       } else if (folderId) { 
           query += ` AND folder_id = ?`; 
           params.push(folderId); 
       }
       
       purgeExpiredTrash();
       const rows = db.getAllSync(query, params) || [];
       
       let files = rows.map(r => {
           let safeUri = r.uri;
           if (safeUri && !safeUri.startsWith(VAULT_DIR) && safeUri.includes('SafeLocker_Files/')) {
               const fname = safeUri.split('SafeLocker_Files/').pop();
               if (fname) safeUri = `${VAULT_DIR}${fname}`;
           }
           return { 
               ...r, 
               uri: safeUri,
               size: Number(r.size) || 0,
               extension: r.extension || 'file',
               name: getCachedFileName(r.id, r.name_enc, key) 
           };
       });

       if (searchQuery) {
           const lowerQ = searchQuery.toLowerCase();
           files = files.filter(f => (f.name || '').toLowerCase().includes(lowerQ));
       }
       return files;
   } catch (e) {
       console.log("getFiles error:", e);
       return [];
   }
};

export const createFolder = async (name, color = '#6C5CE7') => {
   try {
       const db = getDB();
       const key = getActiveVaultKey() || (await ensureVaultKey());
       if (!db || !key) return false;
       
       const id = `fold_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
       const name_enc = safeEncrypt(name, key);
       const safeColor = typeof color === 'string' && color.startsWith('#') ? color : '#6C5CE7';
       db.runSync(
           `INSERT INTO folders (id, name_enc, color, created_at) VALUES (?, ?, ?, ?)`, 
           [id, name_enc, safeColor, new Date().toISOString()]
       );
       
       memoryCache.folders[id] = name;
       return true;
   } catch (e) {
       console.log("createFolder error:", e);
       return false;
   }
};

// 🚀 CRASH-PROOF FILE IMPORT WORKER
export const processSingleFile = async (file, folderId = null, actionOpts = null) => {
    try {
        // 🚀 KEY FIX: Agar picker khulne se memory key gayab hui ho toh auto-recover karega
        const key = getActiveVaultKey() || (await ensureVaultKey());
        const db = getDB();
        if (!key || !db || !file || !file.uri) {
            return { status: 'error', file };
        }

        await initFileStorage();

        let finalName = String(file.name || `Document_${Date.now()}`);
        let replaceId = null;
        let isDuplicate = false;
        let existingIdForWarning = null;

        let folderFiles = [];
        try {
            if (folderId) {
                folderFiles = db.getAllSync(
                    `SELECT id, name_enc FROM files WHERE folder_id = ? AND is_trashed = 0 AND extension IS NOT NULL`,
                    [folderId]
                ) || [];
            } else {
                folderFiles = db.getAllSync(
                    `SELECT id, name_enc FROM files WHERE folder_id IS NULL AND is_trashed = 0 AND extension IS NOT NULL`
                ) || [];
            }
        } catch (e) {
            folderFiles = [];
        }

        const currentNamesInFolder = [];
        for (let row of folderFiles) {
            const decName = getCachedFileName(row.id, row.name_enc, key);
            currentNamesInFolder.push(decName);
            if (decName === finalName && !isDuplicate) {
                isDuplicate = true;
                existingIdForWarning = row.id;
            }
        }

        if (isDuplicate && (!actionOpts || !actionOpts.type)) {
            return { status: 'duplicate', file, existingId: existingIdForWarning };
        }

        if (actionOpts && actionOpts.type === 'replace') {
            replaceId = actionOpts.existingId || existingIdForWarning;
        } else if (actionOpts && actionOpts.type === 'keep_both') {
            let counter = 1;
            const nameParts = finalName.lastIndexOf('.');
            const baseName = nameParts !== -1 ? finalName.substring(0, nameParts) : finalName;
            const fileExt = nameParts !== -1 ? finalName.substring(nameParts) : '';

            while (currentNamesInFolder.includes(finalName)) {
                finalName = `${baseName} (${counter})${fileExt}`;
                counter++;
            }
        }

        // 🛡️ PATH TRAVERSAL & EXTENSION SANITIZATION
        finalName = finalName.split(/[\\/]/).pop().replace(/\.\./g, '').trim() || `Document_${Date.now()}`;
        const rawExt = finalName.includes('.') ? finalName.split('.').pop().toLowerCase() : 'bin';
        const ext = rawExt.replace(/[^a-z0-9]/g, '').slice(0, 10) || 'bin';

        const id = replaceId || (`file_${Date.now()}_${Math.floor(Math.random() * 10000)}`);
        const newUri = `${VAULT_DIR}${id}.${ext}`;

        // Purani file replace ho rahi ho aur extension alag ho toh purani disk file clean karo
        if (replaceId) {
            try {
                const oldRow = db.getFirstSync(`SELECT uri FROM files WHERE id = ?`, [replaceId]);
                if (oldRow?.uri && oldRow.uri !== newUri) {
                    await FileSystem.deleteAsync(oldRow.uri, { idempotent: true });
                }
            } catch (e) {}
        }

        // 🚀 SAFE FILE COPY + OOM CRASH GUARD
        try {
            await FileSystem.copyAsync({ from: file.uri, to: newUri });
        } catch (copyErr) {
            const srcInfo = await FileSystem.getInfoAsync(file.uri).catch(() => ({ size: 0 }));
            if ((srcInfo.size || Number(file.size) || 0) > 35 * 1024 * 1024) {
                throw new Error("File too large for fallback copy. Keep under 35 MB.");
            }
            const b64 = await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 });
            await FileSystem.writeAsStringAsync(newUri, b64, { encoding: FileSystem.EncodingType.Base64 });
        }

        // File size verify kar lo taaki SQLite me kabhi undefined na jaye
        let safeSize = Number(file.size) || 0;
        if (!safeSize) {
            try {
                const info = await FileSystem.getInfoAsync(newUri);
                safeSize = Number(info.size) || 0;
            } catch (e) {
                safeSize = 0;
            }
        }

        const encryptedName = safeEncrypt(finalName, key);
        const nowIso = new Date().toISOString();
        const safeMime = String(file.mimeType || '*/*');
        const safeFolderId = folderId ? String(folderId) : null;

        // 🚀 NO NESTED TRANSACTION LOCK: Direct atomic query
        if (replaceId) {
            db.runSync(
                `UPDATE files SET name_enc = ?, uri = ?, size = ?, extension = ?, mime_type = ?, updated_at = ? WHERE id = ?`,
                [encryptedName, newUri, safeSize, ext, safeMime, nowIso, id]
            );
        } else {
            db.runSync(
                `INSERT OR REPLACE INTO files (id, name_enc, uri, size, extension, mime_type, folder_id, is_favorite, is_locked, is_hidden, is_trashed, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, ?, ?)`,
                [id, encryptedName, newUri, safeSize, ext, safeMime, safeFolderId, nowIso, nowIso]
            );
        }

        memoryCache.files[id] = finalName;
        return { status: 'success', id };
    } catch (e) {
        console.log("Process Single File Error:", e);
        return { status: 'error', file, message: e.message };
    }
};

export const performBulkAction = async (action, fileIds, targetFolderId = null) => {
    try {
        const db = getDB();
        if (!db || !Array.isArray(fileIds) || fileIds.length === 0) return;
        const cleanIds = fileIds.map(id => String(id));
        const nowIso = new Date().toISOString();

        if (action === 'delete_forever') {
            const urisToDelete = [];
            db.withTransactionSync(() => {
                for (const id of cleanIds) {
                    const row = db.getFirstSync(`SELECT uri FROM files WHERE id = ?`, [id]);
                    if (row?.uri) urisToDelete.push(row.uri);
                    db.runSync(`DELETE FROM files WHERE id = ?`, [id]);
                    delete memoryCache.files[id];
                }
            });
            for (const uri of urisToDelete) {
                try { await FileSystem.deleteAsync(uri, { idempotent: true }); } catch (e) {}
            }
            return;
        }

        // 🛡️ 100% PARAMETERIZED QUERIES (Zero SQL Injection Risk)
        db.withTransactionSync(() => {
            for (const id of cleanIds) {
                if (action === 'favorite') db.runSync(`UPDATE files SET is_favorite = 1 WHERE id = ?`, [id]);
                else if (action === 'unfavorite') db.runSync(`UPDATE files SET is_favorite = 0 WHERE id = ?`, [id]);
                else if (action === 'trash') db.runSync(`UPDATE files SET is_trashed = 1, is_favorite = 0, trashed_at = ? WHERE id = ?`, [nowIso, id]);
                else if (action === 'restore') db.runSync(`UPDATE files SET is_trashed = 0, trashed_at = NULL WHERE id = ?`, [id]);
                else if (action === 'move') db.runSync(`UPDATE files SET folder_id = ? WHERE id = ?`, [targetFolderId || null, id]);
            }
        });
    } catch (e) {
        console.log("performBulkAction error:", e);
    }
};

export const renameFile = async (id, newName) => {
    try {
        const db = getDB();
        const key = getActiveVaultKey() || (await ensureVaultKey());
        if (!db || !key) return false;
        db.runSync(`UPDATE files SET name_enc = ?, updated_at = ? WHERE id = ?`, [safeEncrypt(newName, key), new Date().toISOString(), id]);
        memoryCache.files[id] = newName;
        return true;
    } catch (e) {
        return false;
    }
};

export const renameFolder = async (id, newName) => {
    try {
        const db = getDB();
        const key = getActiveVaultKey() || (await ensureVaultKey());
        if (!db || !key) return false;
        db.runSync(`UPDATE folders SET name_enc = ? WHERE id = ?`, [safeEncrypt(newName, key), id]);
        memoryCache.folders[id] = newName;
        return true;
    } catch (e) {
        return false;
    }
};

export const deleteFolder = async (id) => {
    try {
        const db = getDB();
        if (!db) return;
        db.runSync(`UPDATE files SET folder_id = NULL WHERE folder_id = ?`, [id]);
        db.runSync(`DELETE FROM folders WHERE id = ?`, [id]);
        delete memoryCache.folders[id];
    } catch (e) {}
};
