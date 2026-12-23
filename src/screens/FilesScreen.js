// File: src/screens/FilesScreen.js
import React, { useState, useCallback, useEffect, useRef, useContext } from 'react';
import { 
  View, Text, StyleSheet, TextInput, TouchableOpacity, AppState, BackHandler, Image,
  FlatList, Modal, ActivityIndicator, Animated, Pressable, ScrollView, Platform, KeyboardAvoidingView, Keyboard
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import * as Haptics from 'expo-haptics';
import { BlurView } from 'expo-blur';
import * as Sharing from 'expo-sharing';
import * as Clipboard from 'expo-clipboard';
import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';
import * as DocumentPicker from 'expo-document-picker'; 

import { ThemeContext } from '../ThemeContext'; 
import { getFiles, getFolders, createFolder, performBulkAction, renameFile, renameFolder, deleteFolder, processSingleFile, resolveVaultFileUri } from '../utils/fileStorage';
import { getSessionMode, logActivity, ensureVaultKey } from '../utils/storage'; 
import { showAppAlert } from '../components/AppAlertModal';
import UniversalFileViewer from '../components/UniversalFileViewer';

const RESERVED_FOLDER_NAMES = ['all', 'favorites', 'pdf', 'documents', 'archives', 'trash'];
const INVALID_NAME_REGEX = /[\\/:*?"<>|]/g;
const DOC_EXTS = ['doc', 'docx', 'txt', 'xls', 'xlsx', 'ppt', 'pptx', 'csv', 'md', 'json', 'js', 'jsx', 'ts', 'tsx', 'py', 'html', 'css', 'xml', 'log'];
const CODE_TEXT_EXTS = ['txt', 'md', 'csv', 'json', 'js', 'jsx', 'ts', 'tsx', 'py', 'html', 'htm', 'css', 'xml', 'log', 'yml', 'yaml', 'ini', 'env', 'sql', 'sh', 'java', 'c', 'cpp', 'kt', 'php'];
const IMAGE_EXTS = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'];
const ARCHIVE_EXTS = ['zip', 'rar', '7z', 'tar', 'gz'];

const normalizeFileUri = (uri) => {
  if (!uri) return '';
  if (uri.startsWith('file://') || uri.startsWith('content://')) return uri;
  return `file://${uri}`;
};

const formatBytes = (bytes, decimals = 2) => {
  if (!+bytes) return '0 B';
  const k = 1024; const dm = decimals < 0 ? 0 : decimals; const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
};

const formatShortDate = (dateVal) => {
  if (!dateVal) return '—';
  const d = new Date(dateVal);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

const getDaysLeft = (trashedAt) => {
  if (!trashedAt) return 30;
  const diff = Date.now() - new Date(trashedAt).getTime();
  const daysPassed = Math.floor(diff / (1000 * 60 * 60 * 24));
  return Math.max(0, 30 - daysPassed);
};

const getPreciseMimeType = (ext) => {
  const e = ext?.toLowerCase();
  switch (e) {
    case 'pdf': return 'application/pdf';
    case 'jpg': case 'jpeg': return 'image/jpeg';
    case 'png': return 'image/png';
    case 'webp': return 'image/webp';
    case 'gif': return 'image/gif';
    case 'txt': case 'md': case 'log': case 'ini': case 'env': case 'yml': case 'yaml':
    case 'js': case 'jsx': case 'ts': case 'tsx': case 'py': case 'css': case 'sql':
    case 'sh': case 'java': case 'c': case 'cpp': case 'kt': case 'php':
      return 'text/plain';
    case 'html': case 'htm': return 'text/html';
    case 'xml': return 'application/xml';
    case 'json': return 'application/json';
    case 'csv': return 'text/csv';
    case 'doc': return 'application/msword';
    case 'docx': return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case 'xls': return 'application/vnd.ms-excel';
    case 'xlsx': return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    case 'ppt': return 'application/vnd.ms-powerpoint';
    case 'pptx': return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    case 'zip': case 'rar': case '7z': case 'tar': case 'gz': return 'application/zip';
    case 'apk': return 'application/vnd.android.package-archive';
    default: return 'application/octet-stream';
  }
};

const isSafeLockerBackupFile = (fileName = '', extension = '') => {
  const ext = String(extension || '').toLowerCase();
  const lowerName = String(fileName || '').toLowerCase();
  return (
    ext === 'slbackup' ||
    lowerName.endsWith('.slbackup') ||
    lowerName.includes('safelocker_backup') ||
    lowerName.includes('safelocker-backup')
  );
};

const getCleanExportName = (file) => {
  const rawName = String(file?.name || 'SafeLocker_File').replace(INVALID_NAME_REGEX, '_').trim();
  const ext = String(file?.extension || '').toLowerCase().trim();
  if (!ext) return rawName || 'SafeLocker_File';
  return rawName.toLowerCase().endsWith(`.${ext}`) ? rawName : `${rawName}.${ext}`;
};

const resolveExistingFileUri = async (file) => resolveVaultFileUri(file);

const getFileIconProps = (extension, isDark = false, fileName = '') => {
  if (isSafeLockerBackupFile(fileName, extension)) {
    return {
      icon: 'shield',
      color: isDark ? '#FBBF24' : '#D97706',
      bg: isDark ? 'rgba(245, 158, 11, 0.16)' : '#FEF3C7',
      border: isDark ? 'rgba(245, 158, 11, 0.38)' : '#FDE68A',
      badge: 'SL BACKUP',
      isBackup: true
    };
  }
  const ext = String(extension || '').toLowerCase();
  if (ext === 'pdf') {
    return {
      icon: 'book-open',
      color: isDark ? '#818CF8' : '#4F46E5',
      bg: isDark ? 'rgba(99, 102, 241, 0.16)' : '#EEF2FF',
      border: isDark ? 'rgba(99, 102, 241, 0.30)' : '#C7D2FE',
      badge: 'PDF'
    };
  }
  if (['doc', 'docx'].includes(ext)) {
    return {
      icon: 'file-text',
      color: isDark ? '#38BDF8' : '#0284C7',
      bg: isDark ? 'rgba(14, 165, 233, 0.16)' : '#E0F2FE',
      border: isDark ? 'rgba(14, 165, 233, 0.28)' : '#BAE6FD'
    };
  }
  if (['xls', 'xlsx', 'csv'].includes(ext)) {
    return {
      icon: 'grid',
      color: isDark ? '#34D399' : '#059669',
      bg: isDark ? 'rgba(16, 185, 129, 0.16)' : '#ECFDF5',
      border: isDark ? 'rgba(16, 185, 129, 0.28)' : '#A7F3D0'
    };
  }
  if (['ppt', 'pptx'].includes(ext)) {
    return {
      icon: 'layers',
      color: isDark ? '#FB923C' : '#EA580C',
      bg: isDark ? 'rgba(249, 115, 22, 0.16)' : '#FFF7ED',
      border: isDark ? 'rgba(249, 115, 22, 0.28)' : '#FED7AA'
    };
  }
  if (ARCHIVE_EXTS.includes(ext)) {
    return {
      icon: 'package',
      color: isDark ? '#2DD4BF' : '#0D9488',
      bg: isDark ? 'rgba(20, 184, 166, 0.16)' : '#F0FDFA',
      border: isDark ? 'rgba(20, 184, 166, 0.28)' : '#99F6E4'
    };
  }
  if (CODE_TEXT_EXTS.includes(ext)) {
    return {
      icon: 'code',
      color: isDark ? '#A78BFA' : '#7C3AED',
      bg: isDark ? 'rgba(139, 92, 246, 0.16)' : '#F5F3FF',
      border: isDark ? 'rgba(139, 92, 246, 0.28)' : '#DDD6FE'
    };
  }
  if (IMAGE_EXTS.includes(ext)) {
    return {
      icon: 'image',
      color: isDark ? '#22D3EE' : '#0891B2',
      bg: isDark ? 'rgba(6, 182, 212, 0.16)' : '#ECFEFF',
      border: isDark ? 'rgba(6, 182, 212, 0.28)' : '#A5F3FC'
    };
  }
  return {
    icon: 'file',
    color: isDark ? '#94A3B8' : '#475569',
    bg: isDark ? 'rgba(100, 116, 139, 0.18)' : '#F1F5F9',
    border: isDark ? '#334155' : '#E2E8F0'
  };
};

const FileCard = React.memo(({ file, isSelectionMode, isSelected, isTrashMode, themeColors, isDark, primaryColor, onToggle, onOpen, onMenu }) => {
  const styleData = getFileIconProps(file.extension, isDark, file.name);
  const badgeText = styleData.badge || (file.extension ? file.extension.toUpperCase() : '');

  return (
    <Pressable 
      delayLongPress={200}
      onLongPress={() => onToggle(file.id)}
      onPress={() => isSelectionMode ? onToggle(file.id) : onOpen(file)}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: isDark ? '#0F172A' : '#FFFFFF',
          borderColor: isSelected ? primaryColor : (styleData.isBackup && !isTrashMode ? styleData.border : (isDark ? '#1E293B' : '#E2E8F0'))
        },
        isSelected && { backgroundColor: primaryColor + (isDark ? '18' : '0D') },
        pressed && { opacity: 0.86 }
      ]}
    >
      {isSelectionMode && (
        <View style={[styles.selectionDot, { borderColor: isDark ? '#475569' : '#CBD5E1' }, isSelected && { borderColor: primaryColor, backgroundColor: primaryColor }]}>
          {isSelected && <Feather name="check" size={12} color="#FFF" />}
        </View>
      )}
      <View style={[
        styles.cardIconBox,
        {
          backgroundColor: isTrashMode ? (isDark ? 'rgba(239, 68, 68, 0.18)' : '#FEF2F2') : styleData.bg,
          borderWidth: 1,
          borderColor: isTrashMode ? 'rgba(239, 68, 68, 0.30)' : styleData.border
        }
      ]}>
        <Feather name={isTrashMode ? 'trash-2' : styleData.icon} size={20} color={isTrashMode ? '#EF4444' : styleData.color} />
      </View>
      <View style={styles.cardContent}>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4, paddingRight: 6 }}>
          <Text style={[styles.cardTitle, { color: isDark ? '#F8FAFC' : '#0F172A', marginBottom: 0, flexShrink: 1 }]} numberOfLines={1}>
            {`${file.name || ''}\u00A0`}
          </Text>
          {file.is_favorite === 1 && !isTrashMode && (
            <Feather name="star" size={13} color="#F59E0B" style={{ marginLeft: 4 }} />
          )}
        </View>
        <View style={styles.cardMetaRow}>
          {isTrashMode ? (
            <Text style={[styles.cardMeta, { color: '#EF4444', fontWeight: '700' }]}>
              Auto-deletes in {getDaysLeft(file.trashed_at)}d
            </Text>
          ) : (
            <>
              {!!badgeText && (
                <View style={[styles.extMiniTag, { backgroundColor: styleData.bg }]}>
                  <Text style={[styles.extMiniTagText, { color: styleData.color }]}>{badgeText}</Text>
                </View>
              )}
              <Text style={[styles.cardMeta, { color: isDark ? '#94A3B8' : '#64748B' }]}>{formatBytes(file.size)}</Text>
              <Text style={[styles.cardMeta, { color: isDark ? '#64748B' : '#94A3B8' }]}>• {formatShortDate(file.created_at)}</Text>
            </>
          )}
        </View>
      </View>
      {!isSelectionMode && (
        <TouchableOpacity activeOpacity={0.6} style={styles.moreBtn} onPress={() => onMenu(file)}>
          <Feather name="more-vertical" size={19} color={isDark ? '#94A3B8' : '#64748B'} />
        </TouchableOpacity>
      )}
    </Pressable>
  );
});

export default function FilesScreen({ navigation, setSwipeEnabled, refreshSignal }) {
  const { isDark, themeColors } = useContext(ThemeContext);
  const insets = useSafeAreaInsets();
  const primaryColor = themeColors?.primary || '#6C5CE7';

  const [allFiles, setAllFiles] = useState([]); 
  const [displayFiles, setDisplayFiles] = useState([]); 
  const [folders, setFolders] = useState([]); 
  const [smartPills, setSmartPills] = useState([]); 

  const [activeCategory, setActiveCategory] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  
  const [isProcessing, setIsProcessing] = useState(false);
  const [isCreatingFolder, setIsCreatingFolder] = useState(false); 
  const [processText, setProcessText] = useState('Processing...');
  const [isDecoyMode, setIsDecoyMode] = useState(false);

  const [localImport, setLocalImport] = useState({ 
     isImporting: false, total: 0, current: 0, currentName: '', success: 0, failed: 0 
  });

  const [imageRejectModal, setImageRejectModal] = useState(false);
  const [showFabMenu, setShowFabMenu] = useState(false);
  const [showActionSheet, setShowActionSheet] = useState(false);
  const [activeItem, setActiveItem] = useState(null); 
  
  const [renameModal, setRenameModal] = useState(false);
  const [renameInput, setRenameInput] = useState('');
  const [folderModal, setFolderModal] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [folderRenameModal, setFolderRenameModal] = useState(false);
  const [folderRenameInput, setFolderRenameInput] = useState('');

  const [moveModal, setMoveModal] = useState(false);
  const [folderActionSheet, setFolderActionSheet] = useState(false);
  const [activeFolderItem, setActiveFolderItem] = useState(null);
  const [infoModal, setInfoModal] = useState(false);
  const [showSortSheet, setShowSortSheet] = useState(false);
  const [showStatsModal, setShowStatsModal] = useState(false);
  const [sortType, setSortType] = useState('newest');

  const [confirmModal, setConfirmModal] = useState({ visible: false, title: '', subtitle: '', actionType: '', items: [] });
  const [inAppViewer, setInAppViewer] = useState({
    visible: false, type: null, content: '', file: null, loading: false,
    fontSize: 14, showLineNumbers: true, wordWrap: true, searchVisible: false, searchText: ''
  });
  const [selectedItems, setSelectedItems] = useState([]);
  const newFolderInputRef = useRef(null);
  const renameFolderInputRef = useRef(null);
  const renameFileInputRef = useRef(null);
  const isSelectionMode = selectedItems.length > 0;
  
  const fabAnim = useRef(new Animated.Value(0)).current;
  const [toastData, setToastData] = useState({ visible: false, message: '', icon: 'check-circle', isError: false });
  const toastOpacity = useRef(new Animated.Value(0)).current;
  const toastTranslateY = useRef(new Animated.Value(100)).current;
  const toastTimerRef = useRef(null);

  const [storageStats, setStorageStats] = useState({ docBytes: 0, archiveBytes: 0, otherBytes: 0, totalBytes: 0 });
  const isFetchingRef = useRef(false);
  const isMountedRef = useRef(true);
  const hasFocusedOnceRef = useRef(false);
  const pendingExternalTempsRef = useRef([]);
  const handleActionRef = useRef(null);

  const purgeTrackedExternalTemps = useCallback(async () => {
    const paths = [...pendingExternalTempsRef.current];
    pendingExternalTempsRef.current = [];
    for (const uri of paths) {
      await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    const appSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active' && pendingExternalTempsRef.current.length > 0) {
        setTimeout(() => { purgeTrackedExternalTemps(); }, 1500);
      }
    });
    return () => {
      isMountedRef.current = false;
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      appSub.remove();
      purgeTrackedExternalTemps();
    };
  }, [purgeTrackedExternalTemps]);

  useEffect(() => {
    const handler = setTimeout(() => setDebouncedSearch(searchQuery), 250);
    return () => clearTimeout(handler);
  }, [searchQuery]);

  // Android Hardware Back Handling (FAB -> Selection -> Search -> Trash -> Subfolder)
  useFocusEffect(useCallback(() => {
    const onBackPress = () => {
      if (showFabMenu) {
        fabAnim.setValue(0);
        setShowFabMenu(false);
        return true;
      }
      if (selectedItems.length > 0) {
        setSelectedItems([]);
        return true;
      }
      if (searchQuery.length > 0) {
        setSearchQuery('');
        setDebouncedSearch('');
        return true;
      }
      if (activeCategory !== 'All') {
        setActiveCategory('All');
        return true;
      }
      return false;
    };
    const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);
    return () => sub.remove();
  }, [showFabMenu, selectedItems.length, searchQuery, activeCategory]));

  useFocusEffect(useCallback(() => { 
    let isActive = true;
    const init = async () => {
      const mode = await getSessionMode();
      if (!isActive) return;
      const decoy = mode === 'LIMITED' || !!global.isDecoyMode;
      setIsDecoyMode(decoy);
      hasFocusedOnceRef.current = true;
      await loadFileData(decoy);
    };
    init();
    return () => { isActive = false; setSelectedItems([]); };
  }, [])); 

  useEffect(() => { 
    if (!hasFocusedOnceRef.current) return;
    loadFileData(isDecoyMode); 
  }, [activeCategory, refreshSignal]); 

  const loadFileData = async (isDecoyState = isDecoyMode, forceReload = false) => {
    if (isFetchingRef.current && !forceReload) return;
    isFetchingRef.current = true;

    try {
      // Stealth Decoy Mode: immediately wipe real files & folders from RAM
      if (isDecoyState || global.isDecoyMode) {
        setFolders([]);
        setAllFiles([]);
        setDisplayFiles([]);
        setSelectedItems([]);
        setActiveItem(null);
        setInAppViewer({ visible: false, type: null, content: null, file: null, loading: false, largeFont: false });
        return; 
      }

      const key = await ensureVaultKey();
      if (!key || !isMountedRef.current) return; 

      const [fetchedFolders, fetchedFiles] = await Promise.all([
        getFolders(),
        getFiles(activeCategory === 'Trash' ? 'Trash' : 'All')
      ]);
      if (!isMountedRef.current) return;
      if (Array.isArray(fetchedFolders)) setFolders(fetchedFolders);
      if (Array.isArray(fetchedFiles)) setAllFiles(fetchedFiles);
    } catch (error) {
      console.log("Database busy or locked, skipping UI update.");
    } finally {
      isFetchingRef.current = false;
    }
  };

    useEffect(() => {
    let filtered = [...allFiles];

    let dB = 0, aB = 0, oB = 0;
    allFiles.forEach(f => {
      const ext = f.extension?.toLowerCase();
      const size = f.size || 0;
      if (ext === 'pdf' || DOC_EXTS.includes(ext)) dB += size;
      else if (ARCHIVE_EXTS.includes(ext)) aB += size;
      else oB += size;
    });
    setStorageStats({ docBytes: dB, archiveBytes: aB, otherBytes: oB, totalBytes: dB + aB + oB });

    if (activeCategory !== 'Trash') {
      const favs = allFiles.filter(f => f.is_favorite === 1).length;
      const pdfs = allFiles.filter(f => f.extension?.toLowerCase() === 'pdf').length;
      const docs = allFiles.filter(f => DOC_EXTS.includes(f.extension?.toLowerCase())).length;
      const zips = allFiles.filter(f => ARCHIVE_EXTS.includes(f.extension?.toLowerCase())).length;
      
      const pills = [{ id: 'cat_all', name: 'All', count: allFiles.length }];
      if (favs > 0) pills.push({ id: 'cat_favs', name: 'Favorites', count: favs });
      if (pdfs > 0) pills.push({ id: 'cat_pdf', name: 'PDF', count: pdfs });
      if (docs > 0) pills.push({ id: 'cat_docs', name: 'Documents', count: docs });
      if (zips > 0) pills.push({ id: 'cat_zips', name: 'Archives', count: zips });
      
      folders.forEach(f => {
        const fCount = allFiles.filter(file => file.folder_id === f.id).length;
        pills.push({ id: `fold_${f.id}`, name: f.name, count: fCount, isFolder: true, folderObj: f });
      });
      setSmartPills(pills);
    }

    if (debouncedSearch) {
      const query = debouncedSearch.toLowerCase().trim();
      filtered = filtered.filter(f => {
        const nameMatch = f.name?.toLowerCase().includes(query);
        const extMatch = f.extension?.toLowerCase().includes(query);
        const sizeMatch = formatBytes(f.size).toLowerCase().includes(query);
        const dateMatch = formatShortDate(f.created_at).toLowerCase().includes(query);
        return nameMatch || extMatch || sizeMatch || dateMatch;
      });
    }
    
    if (activeCategory === 'All' || activeCategory === 'Trash') {
    } else if (activeCategory === 'Favorites') {
      filtered = filtered.filter(f => f.is_favorite === 1);
    } else if (activeCategory === 'PDF') {
      filtered = filtered.filter(f => f.extension?.toLowerCase() === 'pdf');
    } else if (activeCategory === 'Documents') {
      filtered = filtered.filter(f => DOC_EXTS.includes(f.extension?.toLowerCase()));
    } else if (activeCategory === 'Archives') {
      filtered = filtered.filter(f => ARCHIVE_EXTS.includes(f.extension?.toLowerCase()));
    } else {
      const targetFolder = folders.find(f => f.name === activeCategory);
      if (targetFolder) filtered = filtered.filter(f => f.folder_id === targetFolder.id);
    }
    
    if (sortType === 'newest') filtered.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    if (sortType === 'oldest') filtered.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    if (sortType === 'largest') filtered.sort((a, b) => (b.size || 0) - (a.size || 0));
    if (sortType === 'smallest') filtered.sort((a, b) => (a.size || 0) - (b.size || 0));
    if (sortType === 'a-z') filtered.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    if (sortType === 'z-a') filtered.sort((a, b) => (b.name || '').localeCompare(a.name || ''));

    setDisplayFiles(filtered);
  }, [allFiles, activeCategory, debouncedSearch, sortType, folders]);

  const showToast = useCallback((msg, icon = 'check-circle', isError = false) => {
    if (!isMountedRef.current) return;
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToastData({ visible: true, message: msg, icon, isError });
    if (isError) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    else Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    Animated.parallel([
      Animated.timing(toastOpacity, { toValue: 1, duration: 180, useNativeDriver: true }),
      Animated.spring(toastTranslateY, { toValue: 0, friction: 8, tension: 45, useNativeDriver: true })
    ]).start();
    toastTimerRef.current = setTimeout(() => {
      Animated.parallel([
        Animated.timing(toastOpacity, { toValue: 0, duration: 220, useNativeDriver: true }),
        Animated.timing(toastTranslateY, { toValue: 100, duration: 220, useNativeDriver: true })
      ]).start(() => {
        if (isMountedRef.current) setToastData(prev => ({ ...prev, visible: false }));
      });
    }, 2600);
  }, []);

  const toggleFabMenu = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (showFabMenu) {
      Animated.timing(fabAnim, { toValue: 0, duration: 180, useNativeDriver: true }).start(() => setShowFabMenu(false));
    } else {
      setShowFabMenu(true);
      Animated.timing(fabAnim, { toValue: 1, duration: 220, useNativeDriver: true }).start();
    }
  };

  const validateFolderName = (rawName, excludeId = null) => {
    const cleaned = rawName.replace(INVALID_NAME_REGEX, '').trim();
    if (!cleaned) return { ok: false, error: 'Enter a valid folder name.' };
    if (RESERVED_FOLDER_NAMES.includes(cleaned.toLowerCase())) {
      return { ok: false, error: `"${cleaned}" is a reserved category name.` };
    }
    const exists = folders.some(f => f.id !== excludeId && f.name?.toLowerCase() === cleaned.toLowerCase());
    if (exists) return { ok: false, error: 'A folder with this name already exists.' };
    return { ok: true, name: cleaned };
  };

  const handleCreateFolder = async () => {
    if (isCreatingFolder) return;
    const check = validateFolderName(newFolderName);
    if (!check.ok) return showToast(check.error, 'alert-circle', true);

    if (isDecoyMode) {
      setFolderModal(false); setNewFolderName('');
      return showToast('Unable to save folder right now', 'alert-circle', true);
    }

    Keyboard.dismiss();
    setIsCreatingFolder(true);
    const success = await createFolder(check.name, 0);
    if (success) { 
      setFolderModal(false); showToast('Folder Created'); setNewFolderName(''); 
      await logActivity('Files', 'FOLDER_CREATED', `Created folder "${check.name}".`, 'WORKFLOW'); 
      await loadFileData(isDecoyMode, true); 
    } else {
      showToast('Could not create folder', 'alert-triangle', true);
    }
    setIsCreatingFolder(false);
  };

  const handleRenameFolder = async () => {
    if (!activeFolderItem) return;
    const check = validateFolderName(folderRenameInput, activeFolderItem.id);
    if (!check.ok) return showToast(check.error, 'alert-circle', true);

    if (isDecoyMode) {
      setFolderRenameModal(false);
      return showToast('Unable to rename folder right now', 'alert-circle', true);
    }

    Keyboard.dismiss();
    const success = await renameFolder(activeFolderItem.id, check.name);
    if (success) { 
      setFolderRenameModal(false); showToast('Folder Renamed'); 
      if (activeCategory === activeFolderItem.name) setActiveCategory(check.name); 
      await logActivity('Files', 'FOLDER_RENAMED', `Folder renamed to "${check.name}".`, 'WORKFLOW'); 
      await loadFileData(isDecoyMode, true); 
    }
  };

  const cleanupPickerCache = async (assets = []) => {
    for (const a of assets) {
      if (a?.uri && FileSystem.cacheDirectory && a.uri.startsWith(FileSystem.cacheDirectory)) {
        await FileSystem.deleteAsync(a.uri, { idempotent: true }).catch(() => {});
      }
    }
  };

  // 🚀 CRASH-PROOF & ZERO-CACHE-LEAK IMPORT HANDLER
  const handleImport = async () => {
    fabAnim.setValue(0);
    setShowFabMenu(false);

    if (isDecoyMode) {
      return showToast('Unable to import files right now', 'alert-circle', true);
    }

    await new Promise(resolve => setTimeout(resolve, 260));
    global.ignoreBackgroundLock = true;
    let pickedAssets = [];

    try {
      const result = await DocumentPicker.getDocumentAsync({
        copyToCacheDirectory: true,
        multiple: true,
        type: ['application/*', 'text/*']
      });

      await new Promise(resolve => setTimeout(resolve, 220));
      global.ignoreBackgroundLock = true;

      if (result.canceled || !result.assets || result.assets.length === 0) {
        return;
      }

      pickedAssets = result.assets;

      const validAssets = pickedAssets.filter(a => {
        const mime = a.mimeType?.toLowerCase() || '';
        const ext = a.name?.split('.').pop()?.toLowerCase() || '';
        const isImageOrVideoExt = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'bmp', 'mp4', 'mov', 'avi'].includes(ext);
        const isImageOrVideoMime = mime.startsWith('image/') || mime.startsWith('video/');
        return !isImageOrVideoMime && !isImageOrVideoExt;
      });

      const skippedImages = pickedAssets.length - validAssets.length;
      if (validAssets.length === 0 && skippedImages > 0) {
        setTimeout(() => { if (isMountedRef.current) setImageRejectModal(true); }, 250);
        return;
      } else if (skippedImages > 0) {
        showToast(`${skippedImages} media file(s) skipped. Use Gallery tab.`, 'alert-triangle', true);
      }

      if (validAssets.length === 0) return;

      const MAX_FILES = 15;
      const MAX_SIZE_MB = 500;
      const totalMb = validAssets.reduce((sum, f) => sum + (f.size || 0), 0) / (1024 * 1024);
      if (validAssets.length > MAX_FILES || totalMb > MAX_SIZE_MB) {
        showAppAlert(
          'Import Limit Exceeded',
          `Please select up to ${MAX_FILES} files and keep total size under ${MAX_SIZE_MB} MB per batch.`
        );
        return;
      }

      await ensureVaultKey();
      const activeFolderObj = folders.find(f => f.name === activeCategory);

      setLocalImport({
        isImporting: true,
        total: validAssets.length,
        current: 1,
        currentName: validAssets[0].name || 'Preparing...',
        success: 0,
        failed: 0
      });

      await new Promise(resolve => setTimeout(resolve, 120));

      let sCount = 0;
      let fCount = 0;

      for (let i = 0; i < validAssets.length; i++) {
        const asset = validAssets[i];
        let finalName = asset.name;
        if (!finalName || finalName === 'Unknown') {
          finalName = asset.uri.split('/').pop() || `SecureFile_${Date.now()}`;
        }

        if (isMountedRef.current) {
          setLocalImport(prev => ({ ...prev, current: i + 1, currentName: finalName }));
        }
        global.ignoreBackgroundLock = true;

        let importSuccess = false;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const res = await processSingleFile(
              { ...asset, name: finalName },
              activeFolderObj?.id || null,
              { type: 'keep_both' }
            );
            if (res && res.status === 'success') {
              importSuccess = true;
              break;
            }
          } catch (err) {
            await new Promise(res => setTimeout(res, 250));
          }
        }

        if (importSuccess) sCount++;
        else fCount++;

        await new Promise(resolve => setTimeout(resolve, 40));
      }

      if (isMountedRef.current) {
        setLocalImport({ isImporting: false, total: 0, current: 0, currentName: '', success: 0, failed: 0 });
        if (fCount > 0) showToast(`Imported ${sCount}, Failed ${fCount}`, 'alert-triangle', true);
        else showToast(`Imported ${sCount} ${sCount === 1 ? 'file' : 'files'} securely`, 'check-circle');
        await loadFileData(isDecoyMode, true);
      }
    } catch (e) {
      if (isMountedRef.current) {
        setLocalImport({ isImporting: false, total: 0, current: 0, currentName: '', success: 0, failed: 0 });
        showToast('System error during import.', 'x-circle', true);
      }
    } finally {
      await cleanupPickerCache(pickedAssets);
      setTimeout(() => { global.ignoreBackgroundLock = false; }, 500);
    }
  };

  const toggleSelection = useCallback((id) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setSelectedItems(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]);
  }, []);
  const clearSelection = () => setSelectedItems([]);
  const handleSelectAll = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (selectedItems.length === displayFiles.length) setSelectedItems([]);
    else setSelectedItems(displayFiles.map(f => f.id));
  };
  const openActionMenu = useCallback((item) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setActiveItem(item);
    setShowActionSheet(true);
  }, []);

  const handleEmptyTrash = () => {
    if (isDecoyMode || displayFiles.length === 0) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    setConfirmModal({
      visible: true,
      title: 'Empty Trash',
      subtitle: 'Permanently delete all items in Trash? This action cannot be undone.',
      actionType: 'empty_trash',
      items: displayFiles.map(f => f.id)
    });
  };

  const executeConfirmAction = async () => {
    if (isDecoyMode) {
      setConfirmModal({ visible: false, title: '', subtitle: '', actionType: '', items: [] });
      return;
    }
    const { actionType, items } = confirmModal;
    setConfirmModal({ visible: false, title: '', subtitle: '', actionType: '', items: [] });
    
    if (actionType === 'delete_forever' || actionType === 'empty_trash') {
      setIsProcessing(true); setProcessText('Deleting securely...');
      setAllFiles(prev => prev.filter(f => !items.includes(f.id)));
      clearSelection();
      try {
        await performBulkAction('delete_forever', items);
        showToast(actionType === 'empty_trash' ? 'Trash Emptied' : 'Deleted Permanently');
        await logActivity('Files', actionType === 'empty_trash' ? 'TRASH_EMPTIED' : 'FILES_DELETED', `Permanently deleted ${items.length} file(s).`, 'IMPORTANT');
        await loadFileData(isDecoyMode, true);
      } finally {
        if (isMountedRef.current) setIsProcessing(false);
      }
    } else if (actionType === 'delete_folder') {
      setIsProcessing(true); setProcessText('Deleting Folder...');
      try {
        await deleteFolder(items[0]);
        if (activeCategory === activeFolderItem?.name) setActiveCategory('All');
        showToast('Folder Deleted');
        await logActivity('Files', 'FOLDER_DELETED', `Deleted folder "${activeFolderItem?.name || ''}".`, 'IMPORTANT');
        await loadFileData(isDecoyMode, true);
      } finally {
        if (isMountedRef.current) setIsProcessing(false);
      }
    }
  };

  const handleAction = async (actionType, explicitItem = null, isMulti = false) => {
    setShowActionSheet(false);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (isDecoyMode && !['open', 'info'].includes(actionType)) return;
    
    const currentItem = explicitItem || activeItem;
    const targetItems = isMulti ? selectedItems : (currentItem ? [currentItem.id] : []);
    if (targetItems.length === 0 && actionType !== 'open') return;

    if (actionType === 'open') {
      const fileToOpen = isMulti ? allFiles.find(f => f.id === selectedItems[0]) : currentItem;
      if (!fileToOpen) return;
      const resolvedUri = await resolveExistingFileUri(fileToOpen);
      await logActivity('Files', 'FILE_OPENED', `Opened "${fileToOpen.name}".`, 'INFO');
      setInAppViewer({
        visible: true,
        file: resolvedUri ? { ...fileToOpen, uri: resolvedUri } : fileToOpen,
        resolvedUri,
        type: 'universal'
      });
    }
    else if (actionType === 'share') {
      if (isMulti && targetItems.length > 1) {
        return showToast('Select 1 file at a time to share', 'info', true);
      }
      const itemToShare = allFiles.find(f => f.id === targetItems[0]) || currentItem;
      if (!itemToShare?.uri) return showToast('File path not available', 'alert-triangle', true);

      const ext = (itemToShare.extension || itemToShare.name?.split('.').pop() || '').toLowerCase();
      setIsProcessing(true);
      setProcessText('Preparing Share...');
      let tempDir = null;

      try {
        const resolvedUri = await resolveExistingFileUri(itemToShare);
        if (!resolvedUri) {
          setIsProcessing(false);
          return showToast('File not found on device storage', 'alert-triangle', true);
        }

        // Put file inside a share_temp_<ts>/ folder so the file keeps its EXACT original/renamed name!
        tempDir = `${FileSystem.cacheDirectory}share_temp_${Date.now()}/`;
        await FileSystem.makeDirectoryAsync(tempDir, { intermediates: true });
        const cleanFileName = getCleanExportName(itemToShare);
        let tempUri = tempDir + cleanFileName;
        try {
          await FileSystem.copyAsync({ from: resolvedUri, to: tempUri });
        } catch (copyErr) {
          tempUri = tempDir + encodeURIComponent(cleanFileName);
          await FileSystem.copyAsync({ from: resolvedUri, to: tempUri });
        }

        setIsProcessing(false);
        await new Promise(resolve => setTimeout(resolve, 280));

        if (!(await Sharing.isAvailableAsync())) {
          await FileSystem.deleteAsync(tempDir, { idempotent: true }).catch(() => {});
          return showToast('Sharing not supported on this device', 'alert-triangle', true);
        }

        pendingExternalTempsRef.current.push(tempDir);
        const scheduledDir = tempDir;
        setTimeout(() => { FileSystem.deleteAsync(scheduledDir, { idempotent: true }).catch(() => {}); }, 90000);

        global.ignoreBackgroundLock = true;
        await logActivity('Files', 'FILE_SHARED', `Shared "${cleanFileName}" externally.`, 'IMPORTANT');
        const shareMime = getPreciseMimeType(ext);
        try {
          await Sharing.shareAsync(tempUri, { dialogTitle: `Share ${cleanFileName}`, mimeType: shareMime });
        } catch (mimeErr) {
          await Sharing.shareAsync(tempUri, { dialogTitle: `Share ${cleanFileName}` });
        }
        setTimeout(() => { global.ignoreBackgroundLock = false; }, 1500);
      } catch (e) {
        if (tempDir) await FileSystem.deleteAsync(tempDir, { idempotent: true }).catch(() => {});
        setIsProcessing(false);
        global.ignoreBackgroundLock = false;
        showToast('Could not share this file', 'alert-triangle', true);
      }
      if (isMulti) clearSelection();
    } 
    else if (actionType === 'favorite') {
      const bulkOp = isMulti ? 'favorite' : (currentItem?.is_favorite ? 'unfavorite' : 'favorite');
      await performBulkAction(bulkOp, targetItems);
      showToast(isMulti ? `${targetItems.length} added to Favorites` : (bulkOp === 'favorite' ? 'Added to Favorites' : 'Removed from Favorites'));
      await logActivity('Files', 'FAVORITE_TOGGLED', isMulti ? `Starred ${targetItems.length} files.` : `Updated favorite for "${currentItem?.name}".`, 'WORKFLOW');
      await loadFileData(isDecoyMode, true);
      if (isMulti) clearSelection();
    } 
    else if (actionType === 'trash') {
      setAllFiles(prev => prev.filter(f => !targetItems.includes(f.id)));
      clearSelection();
      await performBulkAction('trash', targetItems);
      showToast(targetItems.length > 1 ? `${targetItems.length} items moved to Trash` : 'Moved to Trash');
      await logActivity('Files', 'MOVED_TO_TRASH', `Moved ${targetItems.length} item(s) to Trash.`, 'WORKFLOW');
      await loadFileData(isDecoyMode, true);
    } 
    else if (actionType === 'restore') {
      setAllFiles(prev => prev.filter(f => !targetItems.includes(f.id)));
      clearSelection();
      await performBulkAction('restore', targetItems);
      showToast(targetItems.length > 1 ? `${targetItems.length} files restored` : 'File Restored');
      await logActivity('Files', 'FILES_RESTORED', `Restored ${targetItems.length} item(s) from Trash.`, 'WORKFLOW');
      await loadFileData(isDecoyMode, true);
    }
    else if (actionType === 'delete_forever') {
      setConfirmModal({
        visible: true,
        title: isMulti && targetItems.length > 1 ? `Delete ${targetItems.length} Files?` : 'Delete Forever?',
        subtitle: 'This file will be permanently wiped from encrypted storage.',
        actionType: 'delete_forever',
        items: targetItems
      });
    }
    else if (actionType === 'rename' && currentItem) {
      setTimeout(() => {
        const lastDot = currentItem.name.lastIndexOf('.');
        const nameWithoutExt = lastDot > 0 ? currentItem.name.substring(0, lastDot) : currentItem.name;
        setRenameInput(nameWithoutExt);
        setRenameModal(true);
      }, 240);
    } 
    else if (actionType === 'move') { setTimeout(() => setMoveModal(true), 240); }
    else if (actionType === 'info') { setTimeout(() => setInfoModal(true), 240); }
  };

  handleActionRef.current = handleAction;

  const saveRename = async () => {
    if (!activeItem) return;
    const cleaned = renameInput.replace(INVALID_NAME_REGEX, '').trim();
    if (!cleaned) return showToast('Enter a valid file name', 'alert-circle', true);

    const extPart = activeItem.extension ? `.${activeItem.extension}` : '';
    const newName = `${cleaned}${extPart}`;
    if (newName === activeItem.name) {
      setRenameModal(false);
      return;
    }

    Keyboard.dismiss();
    await renameFile(activeItem.id, newName);
    setRenameModal(false);
    showToast('File Renamed');
    await logActivity('Files', 'FILE_RENAMED', `Renamed file to "${newName}".`, 'WORKFLOW');
    await loadFileData(isDecoyMode, true);
  };

  const confirmMove = async (folderId) => {
    const targetItems = isSelectionMode ? selectedItems : (activeItem ? [activeItem.id] : []);
    if (targetItems.length === 0) return;
    await performBulkAction('move', targetItems, folderId);
    setMoveModal(false);
    showToast(folderId ? 'Moved to Folder' : 'Removed from Folder');
    clearSelection();
    await logActivity('Files', 'FILES_MOVED', `Moved ${targetItems.length} file(s).`, 'WORKFLOW');
    await loadFileData(isDecoyMode, true);
  };

  const executeExternalOpen = async (fileObj) => {
    const targetFile = fileObj || inAppViewer.file;
    if (!targetFile?.uri) return;
    const ext = (targetFile.extension || targetFile.name?.split('.').pop() || '').toLowerCase();
    const preciseMime = getPreciseMimeType(ext);
    let tempDir = null;

    try {
      setIsProcessing(true);
      setProcessText('Preparing Viewer...');

      const resolvedUri = await resolveExistingFileUri(targetFile);
      if (!resolvedUri) {
        setIsProcessing(false);
        return showToast('File not found on device storage', 'alert-triangle', true);
      }

      tempDir = `${FileSystem.cacheDirectory}secure_temp_${Date.now()}/`;
      await FileSystem.makeDirectoryAsync(tempDir, { intermediates: true });
      const cleanFileName = getCleanExportName(targetFile);
      let tempUri = tempDir + cleanFileName;
      try {
        await FileSystem.copyAsync({ from: resolvedUri, to: tempUri });
      } catch (copyErr) {
        tempUri = tempDir + encodeURIComponent(cleanFileName);
        await FileSystem.copyAsync({ from: resolvedUri, to: tempUri });
      }

      await logActivity('Files', 'FILE_OPENED_EXTERNALLY', `Opened "${cleanFileName}" externally.`, 'INFO');

      pendingExternalTempsRef.current.push(tempDir);
      const scheduledDir = tempDir;
      setTimeout(() => { FileSystem.deleteAsync(scheduledDir, { idempotent: true }).catch(() => {}); }, 90000);

      setIsProcessing(false);
      await new Promise(resolve => setTimeout(resolve, 260));

      global.ignoreBackgroundLock = true;
      if (Platform.OS === 'android') {
        const contentUri = await FileSystem.getContentUriAsync(tempUri);
        try {
          await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
            data: contentUri,
            flags: 1,
            type: preciseMime
          });
        } catch (intentErr) {
          if (await Sharing.isAvailableAsync()) {
            await Sharing.shareAsync(tempUri, { dialogTitle: `Open ${cleanFileName}`, mimeType: preciseMime });
          } else {
            throw intentErr;
          }
        }
      } else if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(tempUri, { dialogTitle: `Open ${cleanFileName}` });
      }
      setTimeout(() => { global.ignoreBackgroundLock = false; }, 1500);
    } catch (e) {
      if (tempDir) await FileSystem.deleteAsync(tempDir, { idempotent: true }).catch(() => {});
      setIsProcessing(false);
      global.ignoreBackgroundLock = false;
      showToast('Could not open externally — try Share', 'alert-triangle', true);
    }
  };

  const handleCopyViewerText = async () => {
    if (!inAppViewer.content) return;
    await Clipboard.setStringAsync(inAppViewer.content);
    showToast('Copied text to clipboard', 'check-circle');
  };

  const renderItem = useCallback(({ item }) => (
    <FileCard 
      file={item} isSelectionMode={isSelectionMode} isSelected={selectedItems.includes(item.id)} 
      isTrashMode={activeCategory === 'Trash'} themeColors={themeColors} isDark={isDark} primaryColor={primaryColor}
      onToggle={toggleSelection}
      onOpen={(file) => activeCategory === 'Trash' ? openActionMenu(file) : handleActionRef.current?.('open', file, false)} 
      onMenu={openActionMenu}
    />
  ), [selectedItems, isSelectionMode, activeCategory, isDark, themeColors, primaryColor, toggleSelection, openActionMenu]);

  const buildActionMenu = () => {
    if (!activeItem) return [];
    if (activeCategory === 'Trash') {
      return [
        { id: 'restore', icon: 'refresh-ccw', text: 'Restore', color: '#10B981' }, 
        { id: 'info', icon: 'info', text: 'Info', color: isDark ? '#F8FAFC' : '#0F172A' },
        { id: 'delete_forever', icon: 'trash-2', text: 'Delete', color: '#EF4444' }
      ];
    }
    return [
      { id: 'open', icon: 'external-link', text: 'Open', color: primaryColor },
      { id: 'rename', icon: 'edit-2', text: 'Rename', color: isDark ? '#F8FAFC' : '#0F172A' },
      { id: 'share', icon: 'share-2', text: 'Share', color: isDark ? '#F8FAFC' : '#0F172A' },
      { id: 'favorite', icon: 'star', text: activeItem.is_favorite === 1 ? 'Unstar' : 'Favorite', color: activeItem.is_favorite === 1 ? '#F59E0B' : (isDark ? '#F8FAFC' : '#0F172A') },
      { id: 'move', icon: 'folder', text: 'Move', color: isDark ? '#F8FAFC' : '#0F172A' },
      { id: 'info', icon: 'info', text: 'Info', color: isDark ? '#F8FAFC' : '#0F172A' },
      { id: 'trash', icon: 'trash-2', text: 'Trash', color: '#EF4444' }
    ];
  };

  const handleSearchChange = (text) => { setSearchQuery(text); };
  const handleCategorySelect = (category) => { Haptics.selectionAsync(); setActiveCategory(category); clearSelection(); };

  const activeFolderObj = folders.find(f => f.id === activeItem?.folder_id);
  const fabBottom = Math.max(insets.bottom + 94, 102);

  return (
    <View style={[styles.root, { backgroundColor: isDark ? '#020617' : '#F8FAFC' }]}>
      <View style={{ flex: 1, paddingTop: insets.top + 12 }}> 
        
        {isSelectionMode ? (
          activeCategory === 'Trash' ? (
            <View style={[styles.headerShell, { backgroundColor: isDark ? 'rgba(239, 68, 68, 0.16)' : '#FEF2F2', borderColor: isDark ? 'rgba(239, 68, 68, 0.35)' : '#FECACA', borderWidth: 1, borderRadius: 100, marginHorizontal: 16 }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <TouchableOpacity onPress={clearSelection} style={{ marginRight: 14 }}><Feather name="x" size={22} color="#EF4444" /></TouchableOpacity>
                <Text style={{ fontSize: 16, fontWeight: '800', color: '#EF4444' }}>{selectedItems.length} Selected</Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 16 }}>
                <TouchableOpacity onPress={handleSelectAll}><Feather name="check-square" size={20} color="#EF4444" /></TouchableOpacity>
                <TouchableOpacity onPress={() => handleAction('restore', null, true)}><Feather name="refresh-ccw" size={20} color="#10B981" /></TouchableOpacity>
                <TouchableOpacity onPress={() => handleAction('delete_forever', null, true)}><Feather name="trash-2" size={20} color="#EF4444" /></TouchableOpacity>
              </View>
            </View>
          ) : (
            <View style={[styles.headerShell, { backgroundColor: primaryColor + (isDark ? '22' : '14'), borderColor: primaryColor + '38', borderWidth: 1, borderRadius: 100, marginHorizontal: 16 }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <TouchableOpacity onPress={clearSelection} style={{ marginRight: 14 }}><Feather name="x" size={22} color={isDark ? '#F8FAFC' : '#0F172A'} /></TouchableOpacity>
                <Text style={{ fontSize: 16, fontWeight: '800', color: isDark ? '#F8FAFC' : '#0F172A' }}>{selectedItems.length} Selected</Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 15 }}>
                <TouchableOpacity onPress={handleSelectAll}><Feather name="check-square" size={20} color={isDark ? '#F8FAFC' : '#0F172A'} /></TouchableOpacity>
                <TouchableOpacity onPress={() => handleAction('favorite', null, true)}><Feather name="star" size={20} color="#F59E0B" /></TouchableOpacity>
                {selectedItems.length === 1 && (
                  <TouchableOpacity onPress={() => handleAction('share', null, true)}><Feather name="share-2" size={20} color={isDark ? '#F8FAFC' : '#0F172A'} /></TouchableOpacity>
                )}
                <TouchableOpacity onPress={() => handleAction('move', null, true)}><Feather name="folder" size={20} color={isDark ? '#F8FAFC' : '#0F172A'} /></TouchableOpacity>
                <TouchableOpacity onPress={() => handleAction('trash', null, true)}><Feather name="trash-2" size={20} color="#EF4444" /></TouchableOpacity>
              </View>
            </View>
          )
        ) : (
          <View style={styles.headerShell}>
            <View>
              <Text style={[styles.headerTitle, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>{activeCategory === 'Trash' ? 'Trash Bin' : 'Files'}</Text>
              {activeCategory !== 'Trash' && (
                <Text style={{ color: isDark ? '#94A3B8' : '#64748B', fontSize: 12, fontWeight: '700', marginTop: 1 }}>
                  {displayFiles.length} {displayFiles.length === 1 ? 'Item' : 'Items'} • {formatBytes(storageStats.totalBytes)}
                </Text>
              )}
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {activeCategory !== 'Trash' && (
                <>
                  <TouchableOpacity activeOpacity={0.7} style={[styles.iconBtn, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0' }]} onPress={() => setShowStatsModal(true)}>
                    <Feather name="pie-chart" size={18} color={isDark ? '#F8FAFC' : '#0F172A'} />
                  </TouchableOpacity>
                  <TouchableOpacity activeOpacity={0.7} style={[styles.iconBtn, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0' }]} onPress={() => setShowSortSheet(true)}>
                    <Feather name="sliders" size={18} color={isDark ? '#F8FAFC' : '#0F172A'} />
                  </TouchableOpacity>
                </>
              )}
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={() => { Haptics.selectionAsync(); setActiveCategory(activeCategory === 'Trash' ? 'All' : 'Trash'); setDebouncedSearch(''); setSearchQuery(''); }}
                style={[
                  styles.iconBtn,
                  {
                    backgroundColor: activeCategory === 'Trash' ? (isDark ? '#0F172A' : '#FFFFFF') : (isDark ? 'rgba(239, 68, 68, 0.14)' : '#FEF2F2'),
                    borderColor: activeCategory === 'Trash' ? (isDark ? '#1E293B' : '#E2E8F0') : (isDark ? 'rgba(239, 68, 68, 0.35)' : '#FECACA')
                  }
                ]}
              >
                <Feather name={activeCategory === 'Trash' ? 'arrow-left' : 'trash-2'} size={18} color={activeCategory === 'Trash' ? (isDark ? '#F8FAFC' : '#0F172A') : '#EF4444'} />
              </TouchableOpacity>
            </View>
          </View>
        )}

        {activeCategory === 'Trash' && displayFiles.length > 0 && !isSelectionMode && (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, marginBottom: 12, marginTop: 4 }}>
            <Text style={{ color: isDark ? '#94A3B8' : '#64748B', fontSize: 12.5, fontWeight: '600' }}>Auto-deletes after 30 days</Text>
            <TouchableOpacity onPress={handleEmptyTrash} style={{ backgroundColor: isDark ? 'rgba(239, 68, 68, 0.16)' : '#FEF2F2', borderColor: isDark ? 'rgba(239, 68, 68, 0.35)' : '#FECACA', borderWidth: 1, paddingHorizontal: 14, paddingVertical: 7, borderRadius: 100 }}>
              <Text style={{ color: '#EF4444', fontWeight: '800', fontSize: 12.5 }}>Empty Trash</Text>
            </TouchableOpacity>
          </View>
        )}

        {activeCategory !== 'Trash' && (
          <View style={styles.searchContainer}>
            <View style={[styles.searchBox, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0' }]}>
              <Feather name="search" size={17} color={isDark ? '#64748B' : '#94A3B8'} style={{ marginRight: 8 }} />
              <TextInput
                style={[styles.searchInput, { color: isDark ? '#F8FAFC' : '#0F172A' }]}
                placeholder="Search by name, format, or size..."
                placeholderTextColor={isDark ? '#64748B' : '#94A3B8'}
                value={searchQuery}
                onChangeText={handleSearchChange}
                autoCorrect={false}
              />
              {searchQuery.length > 0 && (
                <TouchableOpacity onPress={() => { setSearchQuery(''); setDebouncedSearch(''); }} style={{ padding: 4 }}>
                  <Feather name="x-circle" size={16} color={isDark ? '#64748B' : '#94A3B8'} />
                </TouchableOpacity>
              )}
            </View>
          </View>
        )}

        {activeCategory !== 'Trash' && (
          <View style={styles.chipScrollContainer} onTouchStart={() => { if (setSwipeEnabled) setSwipeEnabled(false); }} onTouchEnd={() => { if (setSwipeEnabled) setSwipeEnabled(true); }} onTouchCancel={() => { if (setSwipeEnabled) setSwipeEnabled(true); }}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" nestedScrollEnabled decelerationRate="fast" contentContainerStyle={{ flexDirection: 'row', paddingHorizontal: 16, gap: 8, paddingBottom: 4 }}>
              {smartPills.map((item) => {
                const isActive = activeCategory === item.name;
                return (
                  <Pressable 
                    key={item.id} onPress={() => handleCategorySelect(item.name)} 
                    onLongPress={() => { if (item.isFolder) { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy); setActiveFolderItem(item.folderObj); setFolderActionSheet(true); } }}
                    style={[styles.chip, { borderColor: isDark ? '#1E293B' : '#E2E8F0', backgroundColor: isDark ? '#0F172A' : '#FFFFFF' }, isActive && { backgroundColor: primaryColor, borderColor: primaryColor }]}
                  >
                    {item.isFolder ? <Feather name="folder" size={13} color={isActive ? '#FFF' : primaryColor} style={{ marginRight: 6 }} /> : null}
                    <Text style={[styles.chipText, { color: isDark ? '#94A3B8' : '#64748B' }, isActive && { color: '#FFFFFF' }]}>
                      {item.name} {item.count > 0 && <Text style={{ fontSize: 11, opacity: 0.85 }}>({item.count})</Text>}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        )}

        <FlatList 
          data={displayFiles} keyExtractor={(item) => item.id} initialNumToRender={10} windowSize={5} maxToRenderPerBatch={10} removeClippedSubviews={false}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: fabBottom + 76, paddingTop: 6 }} renderItem={renderItem}
          onScrollBeginDrag={() => { Keyboard.dismiss(); }}
          ListEmptyComponent={() => (
            <View style={styles.emptyState}>
              <View style={[styles.emptyIconRing, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0' }]}>
                <Feather name={debouncedSearch ? 'search' : (activeCategory === 'Trash' ? 'trash-2' : 'folder')} size={32} color={activeCategory === 'Trash' ? '#EF4444' : primaryColor} />
              </View>
              <Text style={{ color: isDark ? '#F8FAFC' : '#0F172A', fontSize: 17, fontWeight: '800', marginBottom: 6 }}>
                {debouncedSearch ? 'No matching files found' : (activeCategory === 'Trash' ? 'Trash is Empty' : 'No Files Secured Yet')}
              </Text>
              <Text style={{ color: isDark ? '#64748B' : '#94A3B8', fontSize: 13, fontWeight: '600', textAlign: 'center', paddingHorizontal: 32, lineHeight: 19 }}>
                {debouncedSearch
                  ? 'Try searching with another filename or extension.'
                  : (activeCategory === 'Trash' ? 'Deleted documents stay here for 30 days.' : 'Import PDFs, documents, and archives into AES-256 encrypted storage.')}
              </Text>
              {!debouncedSearch && activeCategory !== 'Trash' && (
                <TouchableOpacity onPress={handleImport} activeOpacity={0.8} style={[styles.emptyCtaBtn, { backgroundColor: primaryColor }]}>
                  <Feather name="file-plus" size={16} color="#FFF" style={{ marginRight: 8 }} />
                  <Text style={{ color: '#FFF', fontSize: 14, fontWeight: '800' }}>Import Files</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        />

        {!isSelectionMode && activeCategory !== 'Trash' && (
          <>
            {showFabMenu && (
              <View style={[StyleSheet.absoluteFill, { zIndex: 50 }]}>
                <BlurView intensity={22} tint={isDark ? 'dark' : 'light'} style={StyleSheet.absoluteFill} />
                <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={toggleFabMenu} />
                <Animated.View style={[styles.fabMenuOptions, { bottom: fabBottom + 68, opacity: fabAnim, transform: [{ translateY: fabAnim.interpolate({ inputRange: [0, 1], outputRange: [36, 0] }) }] }]} pointerEvents="box-none">
                  <TouchableOpacity style={styles.fabOptionRow} onPress={handleImport}>
                    <Text style={[styles.fabOptionText, { color: isDark ? '#F8FAFC' : '#0F172A', backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0' }]}>Import Files</Text>
                    <View style={[styles.fabOptionIcon, { backgroundColor: primaryColor }]}><Feather name="file-plus" size={20} color="#FFF" /></View>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.fabOptionRow} onPress={() => { toggleFabMenu(); setTimeout(() => setFolderModal(true), 240); }}>
                    <Text style={[styles.fabOptionText, { color: isDark ? '#F8FAFC' : '#0F172A', backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0' }]}>Create Folder</Text>
                    <View style={[styles.fabOptionIcon, { backgroundColor: '#F59E0B' }]}><Feather name="folder-plus" size={20} color="#FFF" /></View>
                  </TouchableOpacity>
                </Animated.View>
              </View>
            )}
            <View style={[styles.fabContainer, { bottom: fabBottom }]}>
              <TouchableOpacity onPress={toggleFabMenu} activeOpacity={0.85}>
                <Animated.View style={[styles.fab, { backgroundColor: primaryColor, shadowColor: primaryColor, transform: [{ rotate: fabAnim.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '45deg'] }) }] }]}>
                  <Feather name="plus" size={26} color="#FFFFFF" />
                </Animated.View>
              </TouchableOpacity>
            </View>
          </>
        )}
      </View>

      <Modal visible={imageRejectModal} transparent statusBarTranslucent animationType="fade" onRequestClose={() => setImageRejectModal(false)}>
        <View style={styles.modalOverlayCenter}>
          <View style={[styles.customAlertBox, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', width: '88%' }]}>
            <View style={[styles.alertIconBox, { backgroundColor: isDark ? 'rgba(239, 68, 68, 0.16)' : '#FEF2F2', marginBottom: 16 }]}><Feather name="image" size={30} color="#EF4444" /></View>
            <Text style={[styles.alertTitle, { color: isDark ? '#F8FAFC' : '#0F172A', textAlign: 'center' }]}>Media Not Allowed</Text>
            <Text style={{ color: isDark ? '#94A3B8' : '#64748B', marginBottom: 24, textAlign: 'center', lineHeight: 21, fontSize: 14 }}>
              Files Vault is for documents and archives. Please use the <Text style={{ fontWeight: '800', color: primaryColor }}>Gallery</Text> tab for photos.
            </Text>
            <TouchableOpacity style={[styles.premiumBtn, { backgroundColor: primaryColor, width: '100%' }]} onPress={() => setImageRejectModal(false)}>
              <Text style={{ color: '#FFF', fontWeight: '800', fontSize: 15 }}>Got it</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal visible={localImport.isImporting} transparent statusBarTranslucent animationType="fade">
        <View style={styles.modalOverlayCenter}>
          <View style={[styles.customAlertBox, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', width: '88%' }]}>
            <View style={[styles.alertIconBox, { backgroundColor: primaryColor + '18' }]}><Feather name="lock" size={28} color={primaryColor} /></View>
            <Text style={[styles.alertTitle, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>Encrypting Files...</Text>
            <Text style={{ color: isDark ? '#94A3B8' : '#64748B', textAlign: 'center', marginBottom: 16, fontSize: 13 }} numberOfLines={1}>{localImport.currentName}</Text>
            <View style={{ width: '100%', height: 8, backgroundColor: isDark ? '#1E293B' : '#E2E8F0', borderRadius: 4, overflow: 'hidden', marginBottom: 14 }}>
              <View style={{ height: '100%', backgroundColor: primaryColor, width: `${(localImport.current / (localImport.total || 1)) * 100}%` }} />
            </View>
            <Text style={{ color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: '800', fontSize: 15, fontVariant: ['tabular-nums'] }}>{localImport.current} of {localImport.total}</Text>
          </View>
        </View>
      </Modal>

      <Modal visible={showActionSheet} transparent statusBarTranslucent animationType="slide" onRequestClose={() => setShowActionSheet(false)}>
        <TouchableOpacity style={styles.modalOverlayBottom} activeOpacity={1} onPress={() => setShowActionSheet(false)}>
          <TouchableOpacity activeOpacity={1} style={[styles.bottomSheet, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderTopWidth: 1, borderColor: isDark ? '#1E293B' : '#E2E8F0', paddingBottom: insets.bottom + 20 }]}>
            <View style={[styles.sheetHandle, { backgroundColor: isDark ? '#334155' : '#CBD5E1' }]} />
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 20, paddingBottom: 16, borderBottomWidth: 1, borderColor: isDark ? '#1E293B' : '#F1F5F9' }}>
              <View style={[styles.cardIconBox, { backgroundColor: getFileIconProps(activeItem?.extension, isDark, activeItem?.name).bg, borderWidth: 1, borderColor: getFileIconProps(activeItem?.extension, isDark, activeItem?.name).border, marginRight: 14 }]}>
                <Feather name={getFileIconProps(activeItem?.extension, isDark, activeItem?.name).icon} size={21} color={getFileIconProps(activeItem?.extension, isDark, activeItem?.name).color} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 16, fontWeight: '800', color: isDark ? '#F8FAFC' : '#0F172A' }} numberOfLines={1}>{activeItem?.name}</Text>
                <Text style={{ fontSize: 12, fontWeight: '600', color: isDark ? '#94A3B8' : '#64748B', marginTop: 3 }}>
                  {formatBytes(activeItem?.size)} {activeItem?.extension ? `• ${activeItem.extension.toUpperCase()}` : ''}
                </Text>
              </View>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
              {buildActionMenu().map((item) => (
                <TouchableOpacity key={item.id} activeOpacity={0.7} style={{ width: '25%', alignItems: 'center', marginBottom: 18 }} onPress={() => handleAction(item.id)}>
                  <View style={{ width: 50, height: 50, borderRadius: 18, backgroundColor: isDark ? '#1E293B' : '#F1F5F9', justifyContent: 'center', alignItems: 'center', marginBottom: 7 }}>
                    <Feather name={item.icon} size={20} color={item.color} />
                  </View>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: isDark ? '#E2E8F0' : '#334155', textAlign: 'center' }}>{item.text}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      <Modal visible={folderActionSheet} transparent statusBarTranslucent animationType="slide" onRequestClose={() => setFolderActionSheet(false)}>
        <TouchableOpacity style={styles.modalOverlayBottom} activeOpacity={1} onPress={() => setFolderActionSheet(false)}>
          <TouchableOpacity activeOpacity={1} style={[styles.bottomSheet, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderTopWidth: 1, borderColor: isDark ? '#1E293B' : '#E2E8F0', paddingBottom: insets.bottom + 24 }]}>
            <View style={[styles.sheetHandle, { backgroundColor: isDark ? '#334155' : '#CBD5E1' }]} />
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 16 }}>
              <Feather name="folder" size={22} color={primaryColor} style={{ marginRight: 12 }} />
              <Text style={{ fontSize: 18, fontWeight: '800', color: isDark ? '#F8FAFC' : '#0F172A' }}>{activeFolderItem?.name}</Text>
            </View>
            <TouchableOpacity style={[styles.sortOptionRow, { borderColor: isDark ? '#1E293B' : '#F1F5F9' }]} onPress={() => { setFolderRenameInput(activeFolderItem?.name || ''); setFolderActionSheet(false); setTimeout(() => setFolderRenameModal(true), 240); }}>
              <Text style={{ fontSize: 15, fontWeight: '700', color: isDark ? '#F8FAFC' : '#0F172A' }}>Rename Folder</Text>
              <Feather name="edit-2" size={18} color={isDark ? '#94A3B8' : '#64748B'} />
            </TouchableOpacity>
            <TouchableOpacity style={[styles.sortOptionRow, { borderBottomWidth: 0 }]} onPress={() => { setFolderActionSheet(false); setTimeout(() => { setConfirmModal({ visible: true, title: 'Delete Folder?', subtitle: `Delete "${activeFolderItem?.name}"? All files inside will safely remain in 'All'.`, actionType: 'delete_folder', items: [activeFolderItem?.id] }); }, 240); }}>
              <Text style={{ fontSize: 15, fontWeight: '700', color: '#EF4444' }}>Delete Folder</Text>
              <Feather name="trash-2" size={18} color="#EF4444" />
            </TouchableOpacity>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      <Modal
        visible={folderModal}
        transparent
        statusBarTranslucent
        animationType="fade"
        onShow={() => setTimeout(() => newFolderInputRef.current?.focus(), 140)}
        onRequestClose={() => { Keyboard.dismiss(); setFolderModal(false); }}
      >
        <View style={[styles.modalOverlayTop, { paddingTop: Math.max(insets.top + 86, 110) }]}>
          <BlurView intensity={24} tint={isDark ? 'dark' : 'light'} style={StyleSheet.absoluteFill} />
          <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => { Keyboard.dismiss(); setFolderModal(false); }} />
          <View style={[styles.floatingInputCard, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0' }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: primaryColor + '18', justifyContent: 'center', alignItems: 'center', marginRight: 10 }}>
                  <Feather name="folder-plus" size={19} color={primaryColor} />
                </View>
                <Text style={{ fontSize: 18, fontWeight: '800', color: isDark ? '#F8FAFC' : '#0F172A' }}>New Folder</Text>
              </View>
              <TouchableOpacity onPress={() => { Keyboard.dismiss(); setFolderModal(false); }} style={{ padding: 6 }}>
                <Feather name="x" size={20} color={isDark ? '#94A3B8' : '#64748B'} />
              </TouchableOpacity>
            </View>
            <View style={[styles.inputWrapper, { backgroundColor: isDark ? '#020617' : '#F8FAFC', borderColor: isDark ? '#1E293B' : '#E2E8F0' }]}>
              <TextInput
                ref={newFolderInputRef}
                style={[styles.premiumInputInner, { color: isDark ? '#F8FAFC' : '#0F172A' }]}
                placeholder="Enter folder name..."
                placeholderTextColor="#94A3B8"
                value={newFolderName}
                onChangeText={setNewFolderName}
                maxLength={32}
                returnKeyType="done"
                showSoftInputOnFocus
                onSubmitEditing={handleCreateFolder}
              />
              {newFolderName.length > 0 && <TouchableOpacity onPress={() => setNewFolderName('')}><Feather name="x-circle" size={18} color="#94A3B8" /></TouchableOpacity>}
            </View>
            <TouchableOpacity style={[styles.premiumBtn, { backgroundColor: primaryColor, opacity: isCreatingFolder || !newFolderName.trim() ? 0.5 : 1 }]} onPress={handleCreateFolder} disabled={isCreatingFolder || !newFolderName.trim()}>
              <Text style={{ color: '#FFF', fontSize: 15, fontWeight: '800' }}>{isCreatingFolder ? 'Creating...' : 'Create Folder'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal
        visible={folderRenameModal}
        transparent
        statusBarTranslucent
        animationType="fade"
        onShow={() => setTimeout(() => renameFolderInputRef.current?.focus(), 140)}
        onRequestClose={() => { Keyboard.dismiss(); setFolderRenameModal(false); }}
      >
        <View style={[styles.modalOverlayTop, { paddingTop: Math.max(insets.top + 86, 110) }]}>
          <BlurView intensity={24} tint={isDark ? 'dark' : 'light'} style={StyleSheet.absoluteFill} />
          <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => { Keyboard.dismiss(); setFolderRenameModal(false); }} />
          <View style={[styles.floatingInputCard, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0' }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: primaryColor + '18', justifyContent: 'center', alignItems: 'center', marginRight: 10 }}>
                  <Feather name="edit-2" size={18} color={primaryColor} />
                </View>
                <Text style={{ fontSize: 18, fontWeight: '800', color: isDark ? '#F8FAFC' : '#0F172A' }}>Rename Folder</Text>
              </View>
              <TouchableOpacity onPress={() => { Keyboard.dismiss(); setFolderRenameModal(false); }} style={{ padding: 6 }}>
                <Feather name="x" size={20} color={isDark ? '#94A3B8' : '#64748B'} />
              </TouchableOpacity>
            </View>
            <View style={[styles.inputWrapper, { backgroundColor: isDark ? '#020617' : '#F8FAFC', borderColor: isDark ? '#1E293B' : '#E2E8F0' }]}>
              <TextInput
                ref={renameFolderInputRef}
                style={[styles.premiumInputInner, { color: isDark ? '#F8FAFC' : '#0F172A' }]}
                value={folderRenameInput}
                onChangeText={setFolderRenameInput}
                maxLength={32}
                returnKeyType="done"
                showSoftInputOnFocus
                onSubmitEditing={handleRenameFolder}
              />
              {folderRenameInput.length > 0 && <TouchableOpacity onPress={() => setFolderRenameInput('')}><Feather name="x-circle" size={18} color="#94A3B8" /></TouchableOpacity>}
            </View>
            <TouchableOpacity style={[styles.premiumBtn, { backgroundColor: primaryColor, opacity: !folderRenameInput.trim() ? 0.5 : 1 }]} onPress={handleRenameFolder} disabled={!folderRenameInput.trim()}>
              <Text style={{ color: '#FFF', fontSize: 15, fontWeight: '800' }}>Save Changes</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal
        visible={renameModal}
        transparent
        statusBarTranslucent
        animationType="fade"
        onShow={() => setTimeout(() => renameFileInputRef.current?.focus(), 140)}
        onRequestClose={() => { Keyboard.dismiss(); setRenameModal(false); }}
      >
        <View style={[styles.modalOverlayTop, { paddingTop: Math.max(insets.top + 86, 110) }]}>
          <BlurView intensity={24} tint={isDark ? 'dark' : 'light'} style={StyleSheet.absoluteFill} />
          <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => { Keyboard.dismiss(); setRenameModal(false); }} />
          <View style={[styles.floatingInputCard, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0' }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: primaryColor + '18', justifyContent: 'center', alignItems: 'center', marginRight: 10 }}>
                  <Feather name="file-text" size={18} color={primaryColor} />
                </View>
                <Text style={{ fontSize: 18, fontWeight: '800', color: isDark ? '#F8FAFC' : '#0F172A' }}>Rename File</Text>
              </View>
              <TouchableOpacity onPress={() => { Keyboard.dismiss(); setRenameModal(false); }} style={{ padding: 6 }}>
                <Feather name="x" size={20} color={isDark ? '#94A3B8' : '#64748B'} />
              </TouchableOpacity>
            </View>
            <View style={[styles.inputWrapper, { backgroundColor: isDark ? '#020617' : '#F8FAFC', borderColor: isDark ? '#1E293B' : '#E2E8F0' }]}>
              <TextInput
                ref={renameFileInputRef}
                style={[styles.premiumInputInner, { color: isDark ? '#F8FAFC' : '#0F172A' }]}
                value={renameInput}
                onChangeText={setRenameInput}
                returnKeyType="done"
                showSoftInputOnFocus
                onSubmitEditing={saveRename}
              />
              {renameInput.length > 0 && <TouchableOpacity onPress={() => setRenameInput('')}><Feather name="x-circle" size={18} color="#94A3B8" /></TouchableOpacity>}
            </View>
            <TouchableOpacity style={[styles.premiumBtn, { backgroundColor: primaryColor, opacity: !renameInput.trim() ? 0.5 : 1 }]} onPress={saveRename} disabled={!renameInput.trim()}>
              <Text style={{ color: '#FFF', fontSize: 15, fontWeight: '800' }}>Save Changes</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal visible={confirmModal.visible} transparent statusBarTranslucent animationType="fade" onRequestClose={() => setConfirmModal({ ...confirmModal, visible: false })}>
        <View style={StyleSheet.absoluteFill}>
          <BlurView intensity={24} tint={isDark ? 'dark' : 'light'} style={styles.modalOverlayCenter}>
            <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => setConfirmModal({ ...confirmModal, visible: false })} />
            <View style={[styles.customAlertBox, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', width: '88%' }]}>
              <View style={[styles.alertIconBox, { backgroundColor: isDark ? 'rgba(239, 68, 68, 0.16)' : '#FEF2F2' }]}><Feather name="trash-2" size={28} color="#EF4444" /></View>
              <Text style={[styles.alertTitle, { color: isDark ? '#F8FAFC' : '#0F172A', textAlign: 'center', marginBottom: 8 }]}>{confirmModal.title}</Text>
              <Text style={{ color: isDark ? '#94A3B8' : '#64748B', textAlign: 'center', fontSize: 14, marginBottom: 24, paddingHorizontal: 8, lineHeight: 20 }}>{confirmModal.subtitle}</Text>
              <View style={{ flexDirection: 'row', gap: 12, width: '100%' }}>
                <TouchableOpacity style={[styles.alertBtn, { backgroundColor: isDark ? '#1E293B' : '#F1F5F9' }]} onPress={() => setConfirmModal({ ...confirmModal, visible: false })}>
                  <Text style={{ color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: '700' }}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.alertBtn, { backgroundColor: '#EF4444' }]} onPress={executeConfirmAction}>
                  <Text style={{ color: '#FFF', fontWeight: '800' }}>{confirmModal.actionType === 'empty_trash' ? 'Empty Trash' : 'Delete'}</Text>
                </TouchableOpacity>
              </View>
            </View>
          </BlurView>
        </View>
      </Modal>

      <Modal visible={moveModal} transparent statusBarTranslucent animationType="fade" onRequestClose={() => setMoveModal(false)}>
        <View style={StyleSheet.absoluteFill}>
          <BlurView intensity={24} tint={isDark ? 'dark' : 'light'} style={styles.modalOverlayBottom}>
            <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => setMoveModal(false)} />
            <View style={[styles.bottomSheet, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderTopWidth: 1, borderColor: isDark ? '#1E293B' : '#E2E8F0', paddingBottom: insets.bottom + 20, maxHeight: '78%' }]}>
              <View style={[styles.sheetHandle, { backgroundColor: isDark ? '#334155' : '#CBD5E1', marginBottom: 16 }]} />
              <Text style={[styles.alertTitle, { color: isDark ? '#F8FAFC' : '#0F172A', marginBottom: 16 }]}>Move to Folder</Text>
              <ScrollView style={{ width: '100%' }} showsVerticalScrollIndicator={false}>
                <TouchableOpacity onPress={() => confirmMove(null)} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 15, backgroundColor: isDark ? '#1E293B' : '#F8FAFC', borderRadius: 16, marginBottom: 10 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Feather name="grid" size={18} color={isDark ? '#94A3B8' : '#64748B'} style={{ marginRight: 12 }} />
                    <Text style={{ fontSize: 15, fontWeight: '700', color: isDark ? '#F8FAFC' : '#0F172A' }}>All Files (No Folder)</Text>
                  </View>
                  {!isSelectionMode && !activeItem?.folder_id && <Feather name="check" size={18} color={primaryColor} />}
                </TouchableOpacity>
                {folders.map(f => (
                  <TouchableOpacity key={f.id} onPress={() => confirmMove(f.id)} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 15, backgroundColor: isDark ? '#1E293B' : '#F8FAFC', borderRadius: 16, marginBottom: 10 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                      <Feather name="folder" size={18} color={primaryColor} style={{ marginRight: 12 }} />
                      <Text style={{ fontSize: 15, fontWeight: '700', color: isDark ? '#F8FAFC' : '#0F172A' }}>{f.name}</Text>
                    </View>
                    {!isSelectionMode && activeItem?.folder_id === f.id && <Feather name="check" size={18} color={primaryColor} />}
                  </TouchableOpacity>
                ))}
              </ScrollView>
              <TouchableOpacity style={[styles.alertBtn, { backgroundColor: isDark ? '#1E293B' : '#F1F5F9', width: '100%', flex: 0, marginTop: 10 }]} onPress={() => setMoveModal(false)}>
                <Text style={{ color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: '700' }}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </BlurView>
        </View>
      </Modal>

      <Modal visible={infoModal} transparent statusBarTranslucent animationType="fade" onRequestClose={() => setInfoModal(false)}>
        <View style={StyleSheet.absoluteFill}>
          <BlurView intensity={24} tint={isDark ? 'dark' : 'light'} style={styles.modalOverlayCenter}>
            <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => setInfoModal(false)} />
            <View style={[styles.customAlertBox, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', width: '88%' }]}>
              <View style={[styles.alertIconBox, { backgroundColor: getFileIconProps(activeItem?.extension, isDark, activeItem?.name).bg, borderWidth: 1, borderColor: getFileIconProps(activeItem?.extension, isDark, activeItem?.name).border, marginBottom: 14 }]}>
                <Feather name={getFileIconProps(activeItem?.extension, isDark, activeItem?.name).icon} size={27} color={getFileIconProps(activeItem?.extension, isDark, activeItem?.name).color} />
              </View>
              <Text style={[styles.alertTitle, { color: isDark ? '#F8FAFC' : '#0F172A', marginBottom: 18 }]}>File Information</Text>
              <View style={{ gap: 13, width: '100%' }}>
                <View style={styles.infoRow}><Text style={styles.infoKey}>File Name</Text><Text style={[styles.infoVal, { color: isDark ? '#F8FAFC' : '#0F172A' }]} numberOfLines={1}>{activeItem?.name || '—'}</Text></View>
                <View style={styles.infoRow}><Text style={styles.infoKey}>Format</Text><Text style={[styles.infoVal, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>{activeItem?.extension?.toUpperCase() || 'FILE'}</Text></View>
                <View style={styles.infoRow}><Text style={styles.infoKey}>Size</Text><Text style={[styles.infoVal, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>{formatBytes(activeItem?.size)}</Text></View>
                <View style={styles.infoRow}><Text style={styles.infoKey}>Folder</Text><Text style={[styles.infoVal, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>{activeFolderObj?.name || 'All Files'}</Text></View>
                <View style={styles.infoRow}><Text style={styles.infoKey}>Added</Text><Text style={[styles.infoVal, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>{formatShortDate(activeItem?.created_at)}</Text></View>
                <View style={styles.infoRow}><Text style={styles.infoKey}>Protection</Text><Text style={{ fontSize: 13.5, fontWeight: '800', color: '#10B981' }}>AES-256 Encrypted</Text></View>
              </View>
              <TouchableOpacity style={[styles.premiumBtn, { backgroundColor: primaryColor, width: '100%', marginTop: 22 }]} onPress={() => setInfoModal(false)}>
                <Text style={{ color: '#FFF', fontWeight: '800', fontSize: 15 }}>Close</Text>
              </TouchableOpacity>
            </View>
          </BlurView>
        </View>
      </Modal>

      <UniversalFileViewer
        visible={!!inAppViewer.visible}
        file={inAppViewer.file}
        resolvedUri={inAppViewer.resolvedUri}
        folderName={folders.find(f => f.id === inAppViewer.file?.folder_id)?.name}
        isDark={isDark}
        primaryColor={primaryColor}
        isBackup={isSafeLockerBackupFile(inAppViewer.file?.name, inAppViewer.file?.extension)}
        iconMeta={getFileIconProps(inAppViewer.file?.extension, isDark, inAppViewer.file?.name)}
        onClose={() => setInAppViewer({ visible: false, file: null, resolvedUri: null, type: null })}
        onShare={(f) => handleAction('share', f, false)}
        onOpenExternal={(f) => executeExternalOpen(f)}
        onCopySuccess={() => showToast('Copied to clipboard', 'check-circle')}
      />

      <Modal visible={showStatsModal} transparent statusBarTranslucent animationType="slide" onRequestClose={() => setShowStatsModal(false)}>
        <TouchableOpacity style={styles.modalOverlayBottom} activeOpacity={1} onPress={() => setShowStatsModal(false)}>
          <TouchableOpacity activeOpacity={1} style={[styles.bottomSheet, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderTopWidth: 1, borderColor: isDark ? '#1E293B' : '#E2E8F0', paddingBottom: insets.bottom + 30 }]}>
            <View style={[styles.sheetHandle, { backgroundColor: isDark ? '#334155' : '#CBD5E1', marginBottom: 24 }]} />
            <View style={{ alignItems: 'center', marginBottom: 28 }}>
              <View style={{ width: 68, height: 68, borderRadius: 24, backgroundColor: primaryColor + '18', justifyContent: 'center', alignItems: 'center', marginBottom: 14 }}><Feather name="hard-drive" size={30} color={primaryColor} /></View>
              <Text style={{ fontSize: 32, fontWeight: '900', color: isDark ? '#F8FAFC' : '#0F172A', letterSpacing: -0.8, fontVariant: ['tabular-nums'] }}>{formatBytes(storageStats.totalBytes)}</Text>
              <Text style={{ fontSize: 13.5, fontWeight: '600', color: isDark ? '#94A3B8' : '#64748B', marginTop: 4 }}>Total Secured Storage ({allFiles.length} {allFiles.length === 1 ? 'File' : 'Files'})</Text>
            </View>
            <View style={{ height: 10, borderRadius: 100, flexDirection: 'row', overflow: 'hidden', marginBottom: 26, backgroundColor: isDark ? '#1E293B' : '#E2E8F0' }}>
              <View style={{ width: `${(storageStats.docBytes / Math.max(storageStats.totalBytes, 1)) * 100}%`, backgroundColor: '#3B82F6' }} />
              <View style={{ width: `${(storageStats.archiveBytes / Math.max(storageStats.totalBytes, 1)) * 100}%`, backgroundColor: '#10B981' }} />
              <View style={{ width: `${(storageStats.otherBytes / Math.max(storageStats.totalBytes, 1)) * 100}%`, backgroundColor: '#F59E0B' }} />
            </View>
            <View style={{ gap: 10 }}>
              {[
                { title: 'Documents & PDFs', value: formatBytes(storageStats.docBytes), icon: 'file-text', color: '#3B82F6' },
                { title: 'Archives & ZIPs', value: formatBytes(storageStats.archiveBytes), icon: 'package', color: '#10B981' },
                { title: 'Other Files', value: formatBytes(storageStats.otherBytes), icon: 'folder', color: '#F59E0B' }
              ].map((item, idx) => (
                <View key={idx} style={[styles.statBox, { backgroundColor: isDark ? '#162032' : '#F8FAFC', borderColor: isDark ? '#1E293B' : '#E2E8F0', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 15 }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <View style={[styles.statIcon, { backgroundColor: item.color + '18' }]}><Feather name={item.icon} size={16} color={item.color} /></View>
                    <Text style={[styles.statTitle, { color: isDark ? '#F8FAFC' : '#0F172A', fontSize: 14.5 }]}>{item.title}</Text>
                  </View>
                  <Text style={[styles.statValue, { color: isDark ? '#F8FAFC' : '#0F172A', fontSize: 14.5, fontVariant: ['tabular-nums'] }]}>{item.value}</Text>
                </View>
              ))}
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      <Modal visible={showSortSheet} transparent statusBarTranslucent animationType="slide" onRequestClose={() => setShowSortSheet(false)}>
        <TouchableOpacity style={styles.modalOverlayBottom} activeOpacity={1} onPress={() => setShowSortSheet(false)}>
          <TouchableOpacity activeOpacity={1} style={[styles.bottomSheet, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderTopWidth: 1, borderColor: isDark ? '#1E293B' : '#E2E8F0', paddingBottom: insets.bottom + 20 }]}>
            <View style={[styles.sheetHandle, { backgroundColor: isDark ? '#334155' : '#CBD5E1' }]} />
            <Text style={[styles.sheetTitle, { color: isDark ? '#F8FAFC' : '#0F172A', marginBottom: 14 }]}>Sort By</Text>
            {['newest', 'oldest', 'a-z', 'z-a', 'largest', 'smallest'].map((opt) => (
              <TouchableOpacity key={opt} style={[styles.sortOptionRow, { borderColor: isDark ? '#1E293B' : '#F1F5F9' }]} onPress={() => { Haptics.selectionAsync(); setSortType(opt); setShowSortSheet(false); }}>
                <Text style={[styles.sortOptionText, { color: sortType === opt ? primaryColor : (isDark ? '#F8FAFC' : '#0F172A'), textTransform: 'capitalize' }]}>{opt.replace('-', ' to ')}</Text>
                {sortType === opt && <Feather name="check" size={19} color={primaryColor} />}
              </TouchableOpacity>
            ))}
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      <Modal visible={isProcessing} transparent statusBarTranslucent animationType="fade">
        <View style={styles.modalOverlayCenter}>
          <View style={[styles.customAlertBox, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', width: '72%', paddingVertical: 28 }]}>
            <ActivityIndicator size="large" color={primaryColor} style={{ marginBottom: 16 }} />
            <Text style={{ color: isDark ? '#F8FAFC' : '#0F172A', fontSize: 15.5, fontWeight: '800' }}>{processText}</Text>
          </View>
        </View>
      </Modal>
      
      {toastData.visible && (
        <Animated.View style={[styles.premiumToast, { bottom: fabBottom + 6, opacity: toastOpacity, transform: [{ translateY: toastTranslateY }] }]} pointerEvents="none">
          <Feather name={toastData.icon} size={17} color={toastData.isError ? '#EF4444' : '#10B981'} style={{ marginRight: 8 }} />
          <Text style={{ color: '#FFF', fontWeight: '700', fontSize: 13.5 }}>{toastData.message}</Text>
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  headerShell: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', height: 48, paddingHorizontal: 16, marginBottom: 10 },
  headerTitle: { fontSize: 25, fontWeight: '900', letterSpacing: -0.5 },
  iconBtn: { width: 38, height: 38, borderRadius: 13, borderWidth: 1, justifyContent: 'center', alignItems: 'center' },
  searchContainer: { paddingHorizontal: 16, marginBottom: 10 },
  searchBox: { flexDirection: 'row', alignItems: 'center', height: 44, borderRadius: 16, borderWidth: 1, paddingHorizontal: 14 },
  searchInput: { flex: 1, fontSize: 14, fontWeight: '600', height: '100%' },
  chipScrollContainer: { marginBottom: 8 },
  chip: { height: 34, borderRadius: 100, paddingHorizontal: 14, justifyContent: 'center', alignItems: 'center', borderWidth: 1, flexDirection: 'row' },
  chipText: { fontSize: 12.5, fontWeight: '700' },
  statBox: { borderRadius: 18, borderWidth: 1 },
  statIcon: { width: 36, height: 36, borderRadius: 12, justifyContent: 'center', alignItems: 'center', marginRight: 12 },
  statTitle: { fontWeight: '700' },
  statValue: { fontWeight: '800' },
  card: { flexDirection: 'row', alignItems: 'center', minHeight: 70, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1, marginBottom: 10 },
  selectionDot: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, marginRight: 12, justifyContent: 'center', alignItems: 'center' },
  cardIconBox: { width: 44, height: 44, borderRadius: 15, justifyContent: 'center', alignItems: 'center', marginRight: 12 },
  cardContent: { flex: 1, justifyContent: 'center' },
  cardTitle: { fontSize: 14.5, fontWeight: '800', lineHeight: 21, paddingRight: 6, marginBottom: 2 },
  cardMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  extMiniTag: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  extMiniTagText: { fontSize: 9.5, fontWeight: '900', letterSpacing: 0.4 },
  cardMeta: { fontSize: 11.5, fontWeight: '600' },
  moreBtn: { padding: 8 },
  fabContainer: { position: 'absolute', right: 20, zIndex: 100 },
  fab: { width: 56, height: 56, borderRadius: 20, justifyContent: 'center', alignItems: 'center', elevation: 8, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.32, shadowRadius: 12 },
  fabMenuOptions: { position: 'absolute', right: 20, alignItems: 'flex-end', gap: 14, zIndex: 101 },
  fabOptionRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  fabOptionText: { fontSize: 13.5, fontWeight: '800', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12, borderWidth: 1, overflow: 'hidden' },
  fabOptionIcon: { width: 46, height: 46, borderRadius: 16, justifyContent: 'center', alignItems: 'center', elevation: 5 },
  emptyState: { alignItems: 'center', justifyContent: 'center', marginTop: 64 },
  emptyIconRing: { width: 76, height: 76, borderRadius: 26, borderWidth: 1, justifyContent: 'center', alignItems: 'center', marginBottom: 16 },
  emptyCtaBtn: { flexDirection: 'row', alignItems: 'center', marginTop: 20, paddingHorizontal: 22, paddingVertical: 13, borderRadius: 16 },
  modalOverlayBottom: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  modalOverlayTop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-start', paddingHorizontal: 20 },
  floatingInputCard: { width: '100%', borderRadius: 28, padding: 22, borderWidth: 1, shadowColor: '#000', shadowOffset: { width: 0, height: 14 }, shadowOpacity: 0.2, shadowRadius: 24, elevation: 14 },
  bottomSheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 22, paddingTop: 14 },
  sheetHandle: { width: 40, height: 5, borderRadius: 3, alignSelf: 'center', marginBottom: 18 },
  sheetTitle: { fontSize: 19, fontWeight: '800' },
  inputWrapper: { flexDirection: 'row', alignItems: 'center', height: 54, borderRadius: 16, borderWidth: 1, paddingHorizontal: 16, marginBottom: 18 },
  premiumInputInner: { flex: 1, fontSize: 15.5, fontWeight: '600', height: '100%' },
  premiumBtn: { height: 54, borderRadius: 16, justifyContent: 'center', alignItems: 'center' },
  modalOverlayCenter: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', padding: 24 },
  customAlertBox: { width: '100%', borderRadius: 28, padding: 24, alignItems: 'center', overflow: 'hidden', borderWidth: 1, elevation: 14 },
  alertIconBox: { width: 60, height: 60, borderRadius: 22, justifyContent: 'center', alignItems: 'center', marginBottom: 16 },
  alertTitle: { fontSize: 20, fontWeight: '800', marginBottom: 8 },
  alertBtn: { flex: 1, height: 50, borderRadius: 16, justifyContent: 'center', alignItems: 'center' },
  sortOptionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 15, borderBottomWidth: 1 },
  sortOptionText: { fontSize: 15.5, fontWeight: '700' },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  infoKey: { fontSize: 13, fontWeight: '600', color: '#94A3B8' },
  infoVal: { fontSize: 13.5, fontWeight: '700', flexShrink: 1, textAlign: 'right', paddingHorizontal: 6 },
  viewerTopBtn: { width: 38, height: 38, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  viewerPillBtn: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  premiumToast: { position: 'absolute', alignSelf: 'center', zIndex: 9999999, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 13, borderRadius: 100, backgroundColor: '#0F172A', shadowColor: '#000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.35, shadowRadius: 16, elevation: 12, borderWidth: 1, borderColor: '#1E293B' }
});