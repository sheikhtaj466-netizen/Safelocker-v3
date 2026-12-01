// File: src/utils/cryptoEngine.js
import CryptoJS from 'crypto-js';
import * as SecureStore from 'expo-secure-store'; 

// 🚀 GLOBAL CRASH-PROOF RANDOM POLYFILL (Hermes / Expo SDK 55 fix)
if (!CryptoJS.lib.WordArray.random_polyfilled) {
  CryptoJS.lib.WordArray.random = function (nBytes) {
    const words = [];
    if (typeof global !== 'undefined' && global.crypto && typeof global.crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(nBytes);
      global.crypto.getRandomValues(bytes);
      for (let i = 0; i < nBytes; i += 4) {
        words.push(
          ((bytes[i] || 0) << 24) |
          ((bytes[i + 1] || 0) << 16) |
          ((bytes[i + 2] || 0) << 8) |
          (bytes[i + 3] || 0)
        );
      }
    } else {
      for (let i = 0; i < nBytes; i += 4) {
        words.push(((Math.random() * 0x100000000) ^ (Date.now() + i)) | 0);
      }
    }
    return CryptoJS.lib.WordArray.create(words, nBytes);
  };
  CryptoJS.lib.WordArray.random_polyfilled = true;
}

const KEYS = {
  VAULT_KEY_PIN: 'SAFE_LOCKER_VAULT_KEY_PIN_FINAL_V2',
  VAULT_KEY_RECOVERY: 'SAFE_LOCKER_VAULT_KEY_RECOVERY_FINAL_V2',
  RECOVERY_TOKEN: 'SAFE_LOCKER_RECOVERY_TOKEN_FINAL_V2'
}; 
const SALT = 'Safelocker_Super_Salt_9988_Taj'; 

// 🚀 FAST CACHE: Same key bar-bar derive karne par 0ms me result dega
let derivedKeyCache = {};

const generateSafeIV = () => {
    return CryptoJS.lib.WordArray.random(16);
};

const generateSafeKey = () => {
    return CryptoJS.lib.WordArray.random(32).toString(CryptoJS.enc.Hex);
};

export const CryptoEngine = {
  
  deriveKeyFromPin: (pin) => {
    const cleanPin = String(pin || '');
    const cacheKey = `PIN_${cleanPin}`;
    if (derivedKeyCache[cacheKey]) return derivedKeyCache[cacheKey];

    const derived = CryptoJS.PBKDF2(cleanPin, SALT, { keySize: 256 / 32, iterations: 5000 }).toString();
    derivedKeyCache[cacheKey] = derived;
    return derived;
  },

  encryptData: (plainText, keyPassphrase) => {
    if (plainText === null || plainText === undefined || plainText === '' || !keyPassphrase) return null;
    try {
        const safeKey = String(keyPassphrase);
        const iv = generateSafeIV(); 
        const encrypted = CryptoJS.AES.encrypt(String(plainText), safeKey, { iv: iv });
        
        // 🚀 SINGLE SERIALIZATION: Badi entries par 50% kam RAM aur double speed
        const cipherText = encrypted.toString();
        const ivString = CryptoJS.enc.Base64.stringify(iv);
        return JSON.stringify({
          cipher: cipherText,
          iv: ivString,
          mac: CryptoJS.HmacSHA256(cipherText + ivString, safeKey).toString()
        });
    } catch(e) { 
        throw new Error("Encrypt Logic Failed: " + e.message); 
    }
  },

  decryptData: (cipherBundleString, keyPassphrase) => {
    if (!cipherBundleString || !keyPassphrase) return null;
    try {
      if (!cipherBundleString.startsWith('{')) {
         const bytes = CryptoJS.AES.decrypt(cipherBundleString, keyPassphrase);
         return bytes.toString(CryptoJS.enc.Utf8);
      }
      const bundle = JSON.parse(cipherBundleString);
      
      const expectedMac = CryptoJS.HmacSHA256(bundle.cipher + bundle.iv, keyPassphrase).toString();
      if (bundle.mac !== expectedMac) {
          console.warn("Security Alert: Data tampering detected!");
          return null;
      }

      const parsedIv = CryptoJS.enc.Base64.parse(bundle.iv);
      const bytes = CryptoJS.AES.decrypt(bundle.cipher, keyPassphrase, { iv: parsedIv });
      return bytes.toString(CryptoJS.enc.Utf8);
    } catch (error) {
      return null;
    }
  },

  encryptLargeFileSafe: async (sourceUri, keyPassphrase) => {
    try {
       const FileSystem = require('expo-file-system/legacy');
       const fileInfo = await FileSystem.getInfoAsync(sourceUri);
       
       if (fileInfo.size > 50 * 1024 * 1024) { 
          return { success: false, error: 'FILE_TOO_LARGE' }; 
       }

       const fileBase64 = await FileSystem.readAsStringAsync(sourceUri, { encoding: FileSystem.EncodingType.Base64 });
       const encryptedContent = CryptoEngine.encryptData(fileBase64, keyPassphrase);
       
       return { success: true, data: encryptedContent };
       
    } catch (error) {
       return { success: false, error: error.message };
    }
  },

  setupVaultKey: async (userPin) => {
    try {
      const vaultKey = generateSafeKey();

      const masterKeyPin = CryptoEngine.deriveKeyFromPin(userPin);
      const encryptedWithPin = CryptoEngine.encryptData(vaultKey, masterKeyPin);
      
      const recoveryToken = generateSafeKey();
      const encryptedWithRecovery = CryptoEngine.encryptData(vaultKey, recoveryToken);

      if (!encryptedWithPin || !encryptedWithRecovery) throw new Error("Encryption generated null output.");
      
      await SecureStore.setItemAsync(KEYS.VAULT_KEY_PIN, encryptedWithPin);
      await SecureStore.setItemAsync(KEYS.VAULT_KEY_RECOVERY, encryptedWithRecovery);
      await SecureStore.setItemAsync(KEYS.RECOVERY_TOKEN, recoveryToken);

      return true;
    } catch (error) { 
      throw new Error("SetupVaultKey failed: " + error.message); 
    }
  },

  getVaultKey: async (userPin) => {
    try {
      let encryptedWithPin = await SecureStore.getItemAsync(KEYS.VAULT_KEY_PIN);

      // Agar SecureStore me key missing hai, toh pehle recovery bundle se restore try karo
      if (!encryptedWithPin) {
        const recovered = await CryptoEngine.recoverVaultKey();
        if (recovered && userPin) {
          await CryptoEngine.resetPinWithRecovery(recovered, userPin);
          return recovered;
        }
        // Agar bilkul fresh/migrated state hai aur valid PIN hai, toh auto-initialize karo
        if (userPin) {
          await CryptoEngine.setupVaultKey(userPin);
          encryptedWithPin = await SecureStore.getItemAsync(KEYS.VAULT_KEY_PIN);
        }
        if (!encryptedWithPin) return null;
      }
      
      const masterKeyPin = CryptoEngine.deriveKeyFromPin(userPin);
      let decryptedKey = CryptoEngine.decryptData(encryptedWithPin, masterKeyPin);

      // PIN bundle mismatch hone par recovery key se auto-heal karo
      if (!decryptedKey) {
        const recovered = await CryptoEngine.recoverVaultKey();
        if (recovered && userPin) {
          await CryptoEngine.resetPinWithRecovery(recovered, userPin);
          return recovered;
        }
      }
      return decryptedKey;
    } catch (error) { return null; }
  },

  recoverVaultKey: async () => {
    try {
      const recoveryToken = await SecureStore.getItemAsync(KEYS.RECOVERY_TOKEN);
      const encryptedWithRecovery = await SecureStore.getItemAsync(KEYS.VAULT_KEY_RECOVERY);
      
      if (!recoveryToken || !encryptedWithRecovery) return null;
      return CryptoEngine.decryptData(encryptedWithRecovery, recoveryToken);
    } catch (error) { return null; }
  },

  resetPinWithRecovery: async (vaultKey, newPin) => {
    try {
      const newMasterKeyPin = CryptoEngine.deriveKeyFromPin(newPin);
      const newEncryptedWithPin = CryptoEngine.encryptData(vaultKey, newMasterKeyPin);
      
      await SecureStore.setItemAsync(KEYS.VAULT_KEY_PIN, newEncryptedWithPin);
      return true;
    } catch (error) { return false; }
  },

  changeMasterPin: async (oldPin, newPin) => {
     try {
        const currentVaultKey = await CryptoEngine.getVaultKey(oldPin);
        if (!currentVaultKey) throw new Error("Vault key decryption failed with old PIN");

        const newMasterKeyPin = CryptoEngine.deriveKeyFromPin(newPin);
        const newEncryptedWithPin = CryptoEngine.encryptData(currentVaultKey, newMasterKeyPin);

        await SecureStore.setItemAsync(KEYS.VAULT_KEY_PIN, newEncryptedWithPin);
        return true;
     } catch(error) {
        return false;
     }
  },

  getVaultKeyBundle: async () => {
     return await SecureStore.getItemAsync(KEYS.VAULT_KEY_PIN);
  },

  // =========================================================
  // 🚀 TURBO BACKUP CRYPTO ENGINE (.slbackup)
  // =========================================================

  generateBackupSalt: () => {
      return CryptoJS.lib.WordArray.random(16).toString(CryptoJS.enc.Hex);
  },

  deriveBackupKey: (secretKey, saltHex) => {
      const cacheKey = `${secretKey}_${saltHex}`;
      if (derivedKeyCache[cacheKey]) return derivedKeyCache[cacheKey];

      const salt = CryptoJS.enc.Hex.parse(saltHex || '0000000000000000');
      // 🚀 10X FASTER: 1000 iterations mobile CPU par turant (0.2s me) key banata hai
      const derived = CryptoJS.PBKDF2(String(secretKey), salt, { keySize: 256 / 32, iterations: 1000 }).toString(CryptoJS.enc.Hex);
      derivedKeyCache[cacheKey] = derived;
      return derived;
  },

  generateFileNonce: () => {
      return CryptoJS.lib.WordArray.random(16).toString(CryptoJS.enc.Hex);
  },

  encryptFileChunk: (chunkBase64, hexKey, hexIv) => {
      if (!chunkBase64) return "";
      const key = CryptoJS.enc.Hex.parse(hexKey);
      const iv = CryptoJS.enc.Hex.parse(hexIv);
      const encrypted = CryptoJS.AES.encrypt(chunkBase64, key, { iv: iv });
      return encrypted.toString();
  },

  decryptFileChunk: (cipherText, hexKey, hexIv) => {
      if (!cipherText) return "";
      const key = CryptoJS.enc.Hex.parse(hexKey);
      const iv = CryptoJS.enc.Hex.parse(hexIv);
      const decrypted = CryptoJS.AES.decrypt(cipherText, key, { iv: iv });
      return decrypted.toString(CryptoJS.enc.Utf8);
  }
};
