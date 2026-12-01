// File: src/utils/database.js
import * as SQLite from 'expo-sqlite';

let db = null;

export const initDB = () => {
  try {
    db = SQLite.openDatabaseSync('safelocker_vault.db');

    // 🚀 ULTRA PERFORMANCE BOOSTERS
    db.execSync('PRAGMA busy_timeout = 5000;');
    db.execSync('PRAGMA journal_mode = WAL;'); 
    db.execSync('PRAGMA synchronous = NORMAL;'); 
    db.execSync('PRAGMA cache_size = -20000;'); 

    // 1. ENTRIES TABLE (Split queries to prevent Expo crash)
    db.execSync(`
      CREATE TABLE IF NOT EXISTS entries (
        id TEXT PRIMARY KEY,
        type TEXT,
        title_enc TEXT,
        username_enc TEXT,
        password_enc TEXT,
        notes_enc TEXT,
        url_enc TEXT,
        is_decoy INTEGER DEFAULT 0,
        created_at TEXT
      );
    `);

    try { db.execSync(`ALTER TABLE entries ADD COLUMN is_decoy INTEGER DEFAULT 0;`); } catch (e) {}

    // 2. FOLDERS TABLE
    db.execSync(`
      CREATE TABLE IF NOT EXISTS folders (
        id TEXT PRIMARY KEY,
        name_enc TEXT,
        color TEXT,
        is_locked INTEGER DEFAULT 0,
        is_favorite INTEGER DEFAULT 0,
        created_at TEXT
      );
    `);

    // 3. FILES TABLE
    db.execSync(`
      CREATE TABLE IF NOT EXISTS files (
        id TEXT PRIMARY KEY,
        name_enc TEXT,
        uri TEXT,
        size INTEGER,
        extension TEXT,
        mime_type TEXT,
        folder_id TEXT,
        is_favorite INTEGER DEFAULT 0,
        is_locked INTEGER DEFAULT 0,
        is_hidden INTEGER DEFAULT 0,
        is_trashed INTEGER DEFAULT 0,
        trashed_at TEXT,
        last_opened_at TEXT,
        created_at TEXT,
        updated_at TEXT,
        FOREIGN KEY (folder_id) REFERENCES folders(id) ON DELETE SET NULL
      );
    `);

    // 4. SMART INDEXES (🚀 PREMIUM OPTIMIZATION FOR 15K+ ENTRIES)
    db.execSync(`CREATE INDEX IF NOT EXISTS idx_entries_decoy ON entries(is_decoy);`);
    db.execSync(`CREATE INDEX IF NOT EXISTS idx_entries_type ON entries(type);`);
    db.execSync(`CREATE INDEX IF NOT EXISTS idx_entries_title ON entries(title_enc);`);
    
    db.execSync(`CREATE INDEX IF NOT EXISTS idx_files_folder ON files(folder_id);`);
    db.execSync(`CREATE INDEX IF NOT EXISTS idx_files_favorite ON files(is_favorite);`);
    db.execSync(`CREATE INDEX IF NOT EXISTS idx_files_trashed ON files(is_trashed);`);
    db.execSync(`CREATE INDEX IF NOT EXISTS idx_files_hidden ON files(is_hidden);`);
    db.execSync(`CREATE INDEX IF NOT EXISTS idx_files_recent ON files(last_opened_at DESC);`);
    db.execSync(`CREATE INDEX IF NOT EXISTS idx_files_ext ON files(extension);`);
    
    console.log('✅ SQLite Database is Ready & Indexed!');
    return true;
  } catch (error) {
    console.error('❌ Database initialization failed:', error);
    return false;
  }
};

export const getDB = () => {   if (!db) {     initDB();   }   return db; };
