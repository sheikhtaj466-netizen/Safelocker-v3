// File: src/utils/storage.js
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy'; 
import * as ImageManipulator from 'expo-image-manipulator'; 

import { getDB, initDB } from './database';
import { CryptoEngine } from './cryptoEngine';

const KEYS = {
  MASTER_PIN: 'MASTER_PIN', SETTINGS: 'SETTINGS',
  RECOVERY_EMAIL: 'RECOVERY_EMAIL', EMAIL_VERIFIED: 'EMAIL_VERIFIED', 
  RECOVERY_CODE: 'RECOVERY_CODE', SESSION_MODE: 'SESSION_MODE',
  CUSTOM_TYPES: 'CUSTOM_VAULT_TYPES', FAKE_PIN: 'FAKE_PIN', 
  DEVICE_ID: 'DEVICE_ID', SECURITY_STATE: 'SECURITY_STATE',
  ACTIVITY_LOGS: 'ACTIVITY_LOGS', LOCK_PROFILE: 'LOCK_PROFILE',
  CLOUD_ACCOUNT: 'CLOUD_ACCOUNT', CLOUD_CONFIG: 'CLOUD_CONFIG',
  COLOR_HISTORY: 'COLOR_HISTORY', DAILY_OPENS: 'DAILY_OPENS', DAILY_DATE: 'DAILY_DATE'
};

let activeVaultKey = null;
let memoryVaultCache = { normal: null, decoy: null };
// 🚀 ZERO-RAM CACHE: Sirf lightweight hash store hoga, badi entries RAM nahi bharengi
let encryptedRowCache = new Map();
let saveQueuePromise = Promise.resolve(true);

const getFastFingerprint = (str) => {
  let hash = 5381;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) + hash) ^ str.charCodeAt(i);
  }
  return `${str.length}_${hash >>> 0}`;
};

export const setActiveVaultKey = (key) => { activeVaultKey = key; };
export const clearActiveVaultKey = () => { 
  activeVaultKey = null; 
  // 🚀 DATA GAYAB FIX: .length = 0 hata diya taaki VaultScreen ka state array kabhi khali na ho!
  memoryVaultCache = { normal: null, decoy: null }; 
};
export const getActiveVaultKey = () => activeVaultKey;

export const ensureVaultKey = async () => {
  if (activeVaultKey) return activeVaultKey;
  try {
    const pin = await getMasterPin();
    if (pin && CryptoEngine && typeof CryptoEngine.getVaultKey === 'function') {
       const key = await CryptoEngine.getVaultKey(pin);
       if (key) { 
         activeVaultKey = key; 
         return key; 
       }
    }
  } catch (e) { console.log("Auto-key recovery failed:", e); }
  return null;
};

export const generateSmartRecoveryCode = () => {
  const d1 = Math.floor(Math.random() * 10); const d2 = Math.floor(Math.random() * 10);
  const patterns = [`${d1}${d1}${d2}${d2}`, `${d1}${d2}${d2}${d1}`, `${d1}${d2}${d1}${d2}`];
  return patterns[Math.floor(Math.random() * patterns.length)];
};

export const getVaultData = async () => { 
  try { 
    const mode = await getSessionMode(); 
    const isDecoy = mode === 'LIMITED';
    const cacheKey = isDecoy ? 'decoy' : 'normal';

    if (Array.isArray(memoryVaultCache[cacheKey])) {
      return [...memoryVaultCache[cacheKey]];
    }

    const isDecoyInt = isDecoy ? 1 : 0; 
    const key = await ensureVaultKey();
    if (!key || !CryptoEngine) return null; 

    const db = getDB();
    let rows = [];

    if (db) {
        try { rows = db.getAllSync(`SELECT * FROM entries WHERE is_decoy = ?`, [isDecoyInt]) || []; } 
        catch(e) { try { rows = db.getAllSync(`SELECT * FROM entries`) || []; } catch (err) { return null; } }
    }

    let decryptedData = [];

    if (rows && rows.length > 0) {
        for (let i = 0; i < rows.length; i++) {
          const row = rows[i];
          const decryptedString = CryptoEngine.decryptData(row.notes_enc, key);
          if (decryptedString) {
            try { 
              const parsedItem = JSON.parse(decryptedString);
              decryptedData.push(parsedItem);
              encryptedRowCache.set(`${isDecoyInt}_${row.id}`, getFastFingerprint(JSON.stringify(parsedItem)));
            } catch(e) {
              const fallbackItem = {
                id: row.id, type: row.type, title: CryptoEngine.decryptData(row.title_enc, key) || 'Corrupted',
                username: CryptoEngine.decryptData(row.username_enc, key) || '', password: CryptoEngine.decryptData(row.password_enc, key) || '',
                notes: decryptedString, url: CryptoEngine.decryptData(row.url_enc, key) || '', date: row.created_at
              };
              decryptedData.push(fallbackItem);
            }
          }
          if (i > 0 && i % 80 === 0) {
             await new Promise(resolve => setTimeout(resolve, 1));
          }
        }
    }
    
    memoryVaultCache[cacheKey] = decryptedData;
    return [...decryptedData]; 
  } catch (error) { return null; } 
};

const _executeSaveVaultData = async (dataArray) => {
  try {
    if (!Array.isArray(dataArray)) return false;

    const mode = await getSessionMode();
    const isDecoy = mode === 'LIMITED';
    const isDecoyInt = isDecoy ? 1 : 0;
    const key = await ensureVaultKey();
    if (!key || !CryptoEngine) {
      console.error('❌ saveVaultData failed: Vault key missing');
      return false;
    }

    let db = getDB();
    if (!db) {
      initDB();
      db = getDB();
    }
    if (!db) return false;

    // 1. Existing DB IDs nikalo (No giant SQL IN clause!)
    let existingDbIds = new Set();
    try {
      const existingRows = db.getAllSync(`SELECT id FROM entries WHERE is_decoy = ?`, [isDecoyInt]) || [];
      existingDbIds = new Set(existingRows.map(r => String(r.id)));
    } catch (e) {
      initDB();
      db = getDB();
      const existingRows = db.getAllSync(`SELECT id FROM entries`) || [];
      existingDbIds = new Set(existingRows.map(r => String(r.id)));
    }

    // 2. DELTA-ONLY ENCRYPTION: Sirf nayi ya badli hui entry encrypt hogi
    const currentIdSet = new Set();
    const rowsToUpsert = [];
    const newFingerprints = [];

    for (let i = 0; i < dataArray.length; i++) {
      const item = dataArray[i];
      if (!item || !item.id) continue;

      const strId = String(item.id);
      currentIdSet.add(strId);

      const fullPayloadString = JSON.stringify(item);
      const fp = getFastFingerprint(fullPayloadString);
      const cacheKey = `${isDecoyInt}_${strId}`;

      // Agar entry pehle se DB me hai aur 1 character bhi nahi badla -> SKIP!
      if (existingDbIds.has(strId) && encryptedRowCache.get(cacheKey) === fp) {
        continue;
      }

      const itemTitle = String(item.title || 'Untitled');
      const encryptedPayload = CryptoEngine.encryptData(fullPayloadString, key);
      const title_enc = CryptoEngine.encryptData(itemTitle, key);

      if (!encryptedPayload || !title_enc) {
        console.error('❌ Encryption returned empty for entry:', strId);
        return false;
      }

      rowsToUpsert.push({
        id: strId,
        type: String(item.type || 'Custom'),
        title_enc: String(title_enc),
        encryptedPayload: String(encryptedPayload),
        date: String(item.date || item.createdAt || new Date().toISOString())
      });
      newFingerprints.push({ cacheKey, fp });

      // Heavy bulk saves me UI thread freeze hone se bachane ke liye chota breather
      if (rowsToUpsert.length % 15 === 0) {
        await new Promise(resolve => setTimeout(resolve, 1));
      }
    }

    // 3. Sirf delete hone wali IDs nikalo
    const idsToDelete = [];
    existingDbIds.forEach(oldId => {
      if (!currentIdSet.has(oldId)) idsToDelete.push(oldId);
    });

    // 4. Write Transaction with 1 Automatic Reconnect Retry (Expo SDK 55 Android fix)
    const commitToDB = (activeDb) => {
      activeDb.withTransactionSync(() => {
        for (const delId of idsToDelete) {
          activeDb.runSync(`DELETE FROM entries WHERE id = ? AND is_decoy = ?`, [delId, isDecoyInt]);
        }
        for (const r of rowsToUpsert) {
          activeDb.runSync(
            `INSERT OR REPLACE INTO entries (id, type, title_enc, username_enc, password_enc, notes_enc, url_enc, is_decoy, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [r.id, r.type, r.title_enc, '', '', r.encryptedPayload, '', isDecoyInt, r.date]
          );
        }
      });
    };

    if (idsToDelete.length > 0 || rowsToUpsert.length > 0) {
      try {
        commitToDB(db);
      } catch (txErr) {
        console.warn('⚠️ SQLite retry after reconnect:', txErr?.message);
        initDB();
        db = getDB();
        commitToDB(db);
      }
    }

    // 5. Commit success hone ke baad hi cache update karo
    for (const delId of idsToDelete) {
      encryptedRowCache.delete(`${isDecoyInt}_${delId}`);
    }
    for (const nf of newFingerprints) {
      encryptedRowCache.set(nf.cacheKey, nf.fp);
    }

    memoryVaultCache[isDecoy ? 'decoy' : 'normal'] = [...dataArray];
    return true;
  } catch (error) {
    console.error('❌ saveVaultData failed:', error);
    return false;
  }
};

export const saveVaultData = (dataArray) => {
  const runSave = () => _executeSaveVaultData(dataArray);
  const next = saveQueuePromise.then(runSave, runSave);
  saveQueuePromise = next.catch(() => false);
  return next;
};

export const getMasterPin = async () => await SecureStore.getItemAsync(KEYS.MASTER_PIN);
export const saveMasterPin = async (pin) => await SecureStore.setItemAsync(KEYS.MASTER_PIN, pin);
export const getFakePin = async () => await SecureStore.getItemAsync(KEYS.FAKE_PIN);
export const saveFakePin = async (pin) => await SecureStore.setItemAsync(KEYS.FAKE_PIN, pin);
export const getRecoveryCode = async () => await SecureStore.getItemAsync(KEYS.RECOVERY_CODE);
export const saveRecoveryCode = async (code) => await SecureStore.setItemAsync(KEYS.RECOVERY_CODE, code);
export const getSettings = async () => { try { const data = await AsyncStorage.getItem(KEYS.SETTINGS); let parsed = data ? JSON.parse(data) : {}; if (!parsed.autoLockTimer) parsed.autoLockTimer = '2 min'; if (parsed.lockOnExit === undefined) parsed.lockOnExit = false; return parsed; } catch (error) { return { autoLockTimer: '2 min', lockOnExit: false }; } };
export const updateSetting = async (key, value) => { try { const settings = await getSettings(); settings[key] = value; await AsyncStorage.setItem(KEYS.SETTINGS, JSON.stringify(settings)); return true; } catch (error) { return false; } };
export const getRecoveryEmail = async () => { let email = await AsyncStorage.getItem('SAFEGALLERY_RECOVERY_EMAIL'); if (!email) email = await AsyncStorage.getItem(KEYS.RECOVERY_EMAIL); return email; };
export const getEmailVerified = async () => { let verified = await AsyncStorage.getItem('SAFEGALLERY_EMAIL_VERIFIED'); if (!verified) verified = await AsyncStorage.getItem(KEYS.EMAIL_VERIFIED); return verified === 'true'; };
export const getSessionMode = async () => await AsyncStorage.getItem(KEYS.SESSION_MODE);
export const setSessionMode = async (mode) => { if (mode) await AsyncStorage.setItem(KEYS.SESSION_MODE, mode); else await AsyncStorage.removeItem(KEYS.SESSION_MODE); };
export const getCustomTypes = async () => { try { const data = await AsyncStorage.getItem(KEYS.CUSTOM_TYPES); return data ? JSON.parse(data) : []; } catch (error) { return []; } };
export const saveCustomTypes = async (typesArray) => { try { await AsyncStorage.setItem(KEYS.CUSTOM_TYPES, JSON.stringify(typesArray)); return true; } catch (error) { return false; } };
export const getSecurityState = async () => { try { const data = await AsyncStorage.getItem(KEYS.SECURITY_STATE); return data ? JSON.parse(data) : { attemptCount: 0, blockUntil: 0 }; } catch (error) { return { attemptCount: 0, blockUntil: 0 }; } };
export const updateSecurityState = async (attemptCount, blockUntil = 0) => { try { await AsyncStorage.setItem(KEYS.SECURITY_STATE, JSON.stringify({ attemptCount, blockUntil })); return true; } catch (error) { return false; } };
export const clearSecurityState = async () => { try { await AsyncStorage.removeItem(KEYS.SECURITY_STATE); return true; } catch (error) { return false; } };

export const logActivity = async (moduleName, actionTitle, detailsText = "System event recorded.", severityLvl = "NORMAL") => {
  try {
    const newEvent = { id: Date.now().toString() + Math.random().toString(36).substring(2, 7), module: moduleName || 'System', action: actionTitle || 'Action', details: detailsText, severity: severityLvl, timestamp: new Date().toISOString(), device: Platform.OS };
    const existingLogsStr = await AsyncStorage.getItem(KEYS.ACTIVITY_LOGS); let logs = existingLogsStr ? JSON.parse(existingLogsStr) : []; logs.unshift(newEvent); if (logs.length > 300) logs = logs.slice(0, 300); await AsyncStorage.setItem(KEYS.ACTIVITY_LOGS, JSON.stringify(logs)); return true;
  } catch (error) { return false; }
};

// 🚀 ZERO-DATA-LOSS GALLERY STORAGE
export const getGalleryCollections = async () => {
  try {
    const raw = await AsyncStorage.getItem('SAFEGALLERY_COLLECTIONS');
    return raw ? JSON.parse(raw) : [];
  } catch (e) { return []; }
};

export const saveGalleryCollections = async (dataArray) => {
  try {
    if (!Array.isArray(dataArray)) return false;
    await AsyncStorage.setItem('SAFEGALLERY_COLLECTIONS', JSON.stringify(dataArray));
    return true;
  } catch (e) { return false; }
};

export const getGalleryPhotos = async () => {
  try {
    const raw = await AsyncStorage.getItem('SAFEGALLERY_PHOTOS');
    return raw ? JSON.parse(raw) : [];
  } catch (e) { return []; }
};

export const saveGalleryPhotos = async (dataArray) => {
  try {
    if (!Array.isArray(dataArray)) return false;
    await AsyncStorage.setItem('SAFEGALLERY_PHOTOS', JSON.stringify(dataArray));
    return true;
  } catch (e) { return false; }
};

export const getLockProfile = async () => { try { const profile = await AsyncStorage.getItem(KEYS.LOCK_PROFILE); return profile || 'BIO_OR_PIN'; } catch (error) { return 'BIO_OR_PIN'; } };
export const saveLockProfile = async (profileMode) => { try { await AsyncStorage.setItem(KEYS.LOCK_PROFILE, profileMode); return true; } catch (error) { return false; } };
export const getColorHistory = async () => { try { const data = await AsyncStorage.getItem(KEYS.COLOR_HISTORY); return data ? JSON.parse(data) : []; } catch (e) { return []; } };
export const saveColorHistory = async (colorHex) => { try { let history = await getColorHistory(); history = [colorHex, ...history.filter(c => c !== colorHex)].slice(0, 5); await AsyncStorage.setItem(KEYS.COLOR_HISTORY, JSON.stringify(history)); return history; } catch (e) { return []; } };

export const clearAllData = async () => { 
  try { 
    await AsyncStorage.clear(); 
    clearActiveVaultKey(); 
    encryptedRowCache.clear();
    const secureKeys = [
        KEYS.MASTER_PIN, KEYS.RECOVERY_CODE, KEYS.FAKE_PIN, 'CUSTOM_PASSKEY_PIN',
        'SAFE_LOCKER_VAULT_KEY_PIN_FINAL_V2', 'SAFE_LOCKER_VAULT_KEY_RECOVERY_FINAL_V2', 'SAFE_LOCKER_RECOVERY_TOKEN_FINAL_V2'
    ];
    for (let key of secureKeys) { await SecureStore.deleteItemAsync(key).catch(()=>null); }
    const newDeviceId = `DEV_${Date.now()}_${Platform.OS}`; await AsyncStorage.setItem(KEYS.DEVICE_ID, newDeviceId); 
    await AsyncStorage.setItem(KEYS.SETTINGS, JSON.stringify({ autoLockTimer: '2 min', lockOnExit: false, darkMode: false, accentColor: 'Purple' })); 
    await AsyncStorage.setItem(KEYS.LOCK_PROFILE, 'BIO_OR_PIN'); 
    try { const db = getDB(); if (db) { db.runSync('DELETE FROM entries'); db.runSync('DELETE FROM files'); db.runSync('DELETE FROM folders'); } } catch (dbErr) {}
    return true; 
  } catch (error) { return false; } 
};

export const getCurrentDeviceId = async () => { let id = await AsyncStorage.getItem(KEYS.DEVICE_ID); if (!id) { id = `DEV_${Date.now()}_${Platform.OS}`; await AsyncStorage.setItem(KEYS.DEVICE_ID, id); } return id; };

export const processSecureAttachments = async (attachmentsArray) => {
  const key = await ensureVaultKey();
  if (!key || !CryptoEngine) throw new Error("Encryption key is missing from memory.");

  const processed = [];
  for (let i = 0; i < attachmentsArray.length; i++) {
    const file = attachmentsArray[i];
    if (file.isExisting) { processed.push(file); continue; }
    
    try {
      const thumbResult = await ImageManipulator.manipulateAsync(
        file.uri, [{ resize: { width: 150 } }], { compress: 0.3, format: ImageManipulator.SaveFormat.JPEG } 
      );
      const thumbBase64 = await FileSystem.readAsStringAsync(thumbResult.uri, { encoding: FileSystem.EncodingType.Base64 });
      await new Promise(resolve => setTimeout(resolve, 15));
      const encThumb = CryptoEngine.encryptData(thumbBase64, key);
      if (!encThumb || typeof encThumb !== 'string') throw new Error("Thumbnail encryption failed.");
      const thumbFileName = `secure_thumb_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.vault`;
      const thumbUri = FileSystem.documentDirectory + thumbFileName;
      await FileSystem.writeAsStringAsync(thumbUri, encThumb, { encoding: FileSystem.EncodingType.UTF8 });

      const origResult = await ImageManipulator.manipulateAsync(
        file.uri, [{ resize: { width: 800 } }], { compress: 0.3, format: ImageManipulator.SaveFormat.JPEG } 
      );
      const origBase64 = await FileSystem.readAsStringAsync(origResult.uri, { encoding: FileSystem.EncodingType.Base64 });
      await new Promise(resolve => setTimeout(resolve, 15));
      
      const encOrig = CryptoEngine.encryptData(origBase64, key);
      if (!encOrig || typeof encOrig !== 'string') throw new Error("Encryption engine returned blank data.");
      
      const origFileName = `secure_orig_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.vault`;
      const origUri = FileSystem.documentDirectory + origFileName;
      await FileSystem.writeAsStringAsync(origUri, encOrig, { encoding: FileSystem.EncodingType.UTF8 });
      
      processed.push({
        id: Date.now().toString() + Math.random().toString(36).substring(2, 5),
        path: origUri,        
        thumbPath: thumbUri,  
        size: parseFloat(((encOrig.length * 2) / (1024 * 1024)).toFixed(2)),
        isExisting: true
      });
    } catch (e) { throw new Error(e.message || "Failed to encrypt image."); }
  }
  return processed; 
};

export const loadSecureImage = async (encryptedPath) => {
  try {
    const key = await ensureVaultKey();
    if (!key) return null;
    const encryptedData = await FileSystem.readAsStringAsync(encryptedPath);
    const decryptedBase64 = CryptoEngine.decryptData(encryptedData, key);
    return `data:image/jpeg;base64,${decryptedBase64}`;
  } catch (e) { return null; }
};
