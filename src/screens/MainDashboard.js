// File: src/screens/MainDashboard.js
import React, { useRef, useContext, useState, useEffect, useMemo, useCallback } from 'react'; 
import { 
  View, Text, StyleSheet, Animated, Dimensions, Linking, Modal, BackHandler,
  TouchableOpacity, Platform, Keyboard, FlatList, ActivityIndicator
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';

import appConfig from '../../app.json';
import { ThemeContext } from '../ThemeContext';
import { getSessionMode, ensureVaultKey } from '../utils/storage'; 
import { processSingleFile } from '../utils/fileStorage'; 
import { showAppAlert } from '../components/AppAlertModal';

const CURRENT_APP_VERSION = appConfig?.expo?.version || '3.0.0';
const PORTAL_FALLBACK_URL = 'https://sheikhtaj466-netizen.github.io/Safelocker-v3';
const VERSION_CHECK_URLS = [
  `${PORTAL_FALLBACK_URL}/version.json`,
  'https://raw.githubusercontent.com/sheikhtaj466-netizen/Safelocker-v3/main/version.json',
];

const isNewerVersion = (latest = '', current = '') => {
  const lParts = String(latest).replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  const cParts = String(current).replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  const maxLen = Math.max(lParts.length, cParts.length);
  for (let i = 0; i < maxLen; i++) {
    const l = lParts[i] || 0;
    const c = cParts[i] || 0;
    if (l > c) return true;
    if (l < c) return false;
  }
  return false;
};

import VaultScreen from './VaultScreen';
import ScanScreen from './ScanScreen';
import FilesScreen from './FilesScreen'; 
import ToolsScreen from './ToolsScreen'; 
import SettingsScreen from './SettingsScreen';

const { width } = Dimensions.get('window');

// 🚀 TELEGRAM STYLE CAPSULE DIMENSIONS
const NAV_HEIGHT = 64; 
const NAV_MARGIN = 14;
const NAV_PADDING_H = 6;
const TAB_BAR_WIDTH = width - (NAV_MARGIN * 2);
const INNER_BAR_WIDTH = TAB_BAR_WIDTH - (NAV_PADDING_H * 2);
const TAB_WIDTH = INNER_BAR_WIDTH / 5; 
const PILL_WIDTH = TAB_WIDTH - 4; 
const PILL_HEIGHT = 52; 
const PILL_TOP_OFFSET = (NAV_HEIGHT - PILL_HEIGHT) / 2; 
const PILL_START_X = NAV_PADDING_H + (TAB_WIDTH - PILL_WIDTH) / 2;

const AnimatedFlatList = Animated.createAnimatedComponent(FlatList);

// 🚀 MEMOIZED SCREEN WRAPPER: overflow: 'hidden' kisi bhi screen ke pills ya UI ko dusri screen me jane se 100% rokega!
const ScreenPage = React.memo(({ Component, itemKey, navigation, setSwipeEnabled, enqueueFiles, refreshFiles }) => {
  return (
    <View style={{ width, height: '100%', overflow: 'hidden' }}>
      <Component
        navigation={navigation}
        setSwipeEnabled={setSwipeEnabled}
        enqueueFiles={itemKey === 'files' ? enqueueFiles : undefined}
        refreshSignal={itemKey === 'files' ? refreshFiles : undefined}
      />
    </View>
  );
});

export default function MainDashboard({ navigation }) {
  const { isDark, themeColors } = useContext(ThemeContext);
  const insets = useSafeAreaInsets();
  const primaryColor = themeColors?.primary || '#6C5CE7';
  
  const scrollX = useRef(new Animated.Value(0)).current;
  const flatListRef = useRef(null);
  const currentIndexRef = useRef(0);
  
  const [isScrollEnabled, setIsScrollEnabled] = useState(true);
  const [isDecoy, setIsDecoy] = useState(false); 

  const [queue, setQueue] = useState([]);
  const [isImporting, setIsImporting] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [duplicateAlert, setDuplicateAlert] = useState(null); 
  const [importStats, setImportStats] = useState({ total: 0, completed: 0, failed: 0, skipped: 0 });

  const [isApplyToAllChecked, setIsApplyToAllChecked] = useState(false);
  const [applyToAllGlobal, setApplyToAllGlobal] = useState(null);

  const [updateInfo, setUpdateInfo] = useState(null);
  const snackbarTimerRef = useRef(null);

  const [successSnackbar, setSuccessSnackbar] = useState({ visible: false, message: '', isError: false });
  const snackbarOpacity = useRef(new Animated.Value(0)).current;
  const snackbarTranslateY = useRef(new Animated.Value(50)).current;

  const [refreshFiles, setRefreshFiles] = useState(0);

  useEffect(() => {
    return () => { if (snackbarTimerRef.current) clearTimeout(snackbarTimerRef.current); };
  }, []);

  // 🚀 SILENT OFFLINE-SAFE UPDATE CHECKER (GitHub Pages + Raw GitHub fallback)
  useEffect(() => {
    let isMounted = true;
    const checkAppUpdate = async () => {
      try {
        const mode = await getSessionMode();
        if (mode === 'LIMITED' || global.isDecoyMode) return;

        let data = null;
        for (const baseUrl of VERSION_CHECK_URLS) {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 5000);
          try {
            const res = await fetch(`${baseUrl}?t=${Date.now()}`, {
              headers: { 'Cache-Control': 'no-cache' },
              signal: controller.signal,
            });
            clearTimeout(timeoutId);
            if (!res.ok) continue;

            const parsed = await res.json();
            if (parsed?.latestVersion) {
              data = parsed;
              break;
            }
          } catch (e) {
            clearTimeout(timeoutId);
          }
        }

        if (!isMounted || !data?.latestVersion) return;

        if (
          isNewerVersion(data.latestVersion, CURRENT_APP_VERSION) &&
          (data.forceUpdate || global.__dismissedUpdateVersion !== String(data.latestVersion))
        ) {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          setUpdateInfo({
            latestVersion: String(data.latestVersion),
            downloadUrl: data.downloadUrl || PORTAL_FALLBACK_URL,
            notes: Array.isArray(data.notes) ? data.notes : [],
            forceUpdate: Boolean(data.forceUpdate),
          });
        }
      } catch (e) {
        // Offline hone par silently skip hoga, app normal chalegi
      }
    };

    const timer = setTimeout(checkAppUpdate, 1200);
    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, []);

  const handleOpenUpdateWebsite = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const targetUrl = updateInfo?.downloadUrl || PORTAL_FALLBACK_URL;
    try {
      global.ignoreBackgroundLock = true;
      await Linking.openURL(targetUrl);
      setTimeout(() => { global.ignoreBackgroundLock = false; }, 1500);
      if (!updateInfo?.forceUpdate) {
        global.__dismissedUpdateVersion = updateInfo?.latestVersion;
        setUpdateInfo(null);
      }
    } catch (e) {
      global.ignoreBackgroundLock = false;
      showAppAlert('Browser Error', 'Could not open the update link automatically. Please visit the SafeLocker website.');
    }
  };

  const handleDismissUpdate = () => {
    if (updateInfo?.forceUpdate) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (updateInfo?.latestVersion) {
      global.__dismissedUpdateVersion = updateInfo.latestVersion;
    }
    setUpdateInfo(null);
  };

  const handleSetSwipeEnabled = useCallback((enabled) => {
    setIsScrollEnabled(prev => (prev === enabled ? prev : enabled));
  }, []);

  const enqueueFiles = useCallback((newFiles, folderId) => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    const filesWithData = newFiles.map(f => ({ ...f, targetFolder: folderId }));
    setQueue(prev => [...prev, ...filesWithData]);
    setImportStats(prev => ({ ...prev, total: prev.total + newFiles.length }));
    setIsMinimized(false); 
  }, []);

  const showSnackbar = (msg, isError = false) => {
      if (snackbarTimerRef.current) clearTimeout(snackbarTimerRef.current);
      setSuccessSnackbar({ visible: true, message: msg, isError });
      Animated.parallel([
          Animated.timing(snackbarOpacity, { toValue: 1, duration: 250, useNativeDriver: true }),
          Animated.spring(snackbarTranslateY, { toValue: 0, friction: 8, tension: 40, useNativeDriver: true })
      ]).start();

      snackbarTimerRef.current = setTimeout(() => {
          Animated.parallel([
              Animated.timing(snackbarOpacity, { toValue: 0, duration: 250, useNativeDriver: true }),
              Animated.timing(snackbarTranslateY, { toValue: 50, duration: 250, useNativeDriver: true })
          ]).start(() => setSuccessSnackbar({ visible: false, message: '', isError: false }));
      }, 3500);
  };

  useEffect(() => {
    let isMounted = true;

    const processNextItem = async () => {
      if (queue.length === 0) {
        if (importStats.total > 0) {
            if (importStats.completed > 0 || importStats.skipped > 0) {
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                showSnackbar(`${importStats.completed} imported${importStats.skipped > 0 ? ` • ${importStats.skipped} skipped` : ''}`);
            } else if (importStats.failed > 0) {
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
                showSnackbar(`Failed to import ${importStats.failed} files`, true);
            }
            
            setImportStats({ total: 0, completed: 0, failed: 0, skipped: 0 });
            setApplyToAllGlobal(null);
            setIsApplyToAllChecked(false);
            setIsImporting(false);
            setIsMinimized(false);
            
            setRefreshFiles(prev => prev + 1);
        }
        return;
      }
      
      if (isImporting || duplicateAlert) return; 

      setIsImporting(true);
      await new Promise(resolve => setTimeout(resolve, 50)); 

      const currentFile = queue[0];
      const choiceToUse = currentFile.duplicateChoice || applyToAllGlobal;

      if (choiceToUse === 'skip') {
          if (isMounted) {
              setImportStats(prev => ({ ...prev, skipped: prev.skipped + 1 }));
              setQueue(prev => prev.slice(1)); 
              setIsImporting(false);
          }
          return; 
      }

      let result;
      try {
          await ensureVaultKey();
          result = await processSingleFile(
              currentFile, 
              currentFile.targetFolder, 
              choiceToUse ? { type: choiceToUse, existingId: currentFile.existingId } : null
          );
      } catch (err) {
          showAppAlert('Import Error', err.message || 'Unable to process this file.');
          result = { status: 'error' };
      }

      if (!isMounted) return;

      if (result.status === 'duplicate' && !applyToAllGlobal) {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
          setDuplicateAlert(result);
          setIsImporting(false);
          return; 
      }

      setImportStats(prev => ({ 
          ...prev, 
          completed: result.status === 'success' ? prev.completed + 1 : prev.completed,
          failed: result.status === 'error' ? prev.failed + 1 : prev.failed
      }));
      
      setQueue(prev => prev.slice(1));
      setIsImporting(false);
    };

    processNextItem();
    return () => { isMounted = false; };
  }, [queue, isImporting, duplicateAlert, applyToAllGlobal]);

  const handleDuplicateChoice = (choice) => {
      if (isApplyToAllChecked) setApplyToAllGlobal(choice);
      const existingId = duplicateAlert.existingId;
      setQueue(prev => {
          const newQ = [...prev];
          if (newQ.length > 0) newQ[0] = { ...newQ[0], duplicateChoice: choice, existingId };
          return newQ;
      });
      setDuplicateAlert(null); 
      setIsImporting(false);
  };

  const cancelAllImports = () => {
      setQueue([]);
      setImportStats({ total: 0, completed: 0, failed: 0, skipped: 0 });
      setIsImporting(false);
      setIsMinimized(false);
      setDuplicateAlert(null);
  };

  const screens = useMemo(() => [
    { key: 'vault', Component: VaultScreen },
    { key: 'gallery', Component: ScanScreen },
    { key: 'files', Component: FilesScreen },
    { key: 'tools', Component: ToolsScreen }, 
    { key: 'settings', Component: SettingsScreen }
  ], []);

  useEffect(() => {
    const kbShow = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setIsScrollEnabled(false));
    const kbHide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setIsScrollEnabled(true));
    return () => { kbShow.remove(); kbHide.remove(); };
  }, []);

  useEffect(() => {
    const checkMode = async () => {
      const mode = await getSessionMode();
      setIsDecoy(mode === 'LIMITED');
    };
    checkMode();
  }, []);

  const handleTabPress = useCallback((index) => {
    currentIndexRef.current = index;
    Haptics.selectionAsync(); 
    flatListRef.current?.scrollToOffset({ offset: index * width, animated: true });
  }, []);

  // 🚀 Android Hardware Back: Gallery/Files/Tools/Settings tab par back dabane se pehle Vault tab par aayega
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (currentIndexRef.current !== 0) {
        handleTabPress(0);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [handleTabPress]);

  const handleMomentumScrollEnd = useCallback((e) => {
    const newIndex = Math.round(e.nativeEvent.contentOffset.x / width);
    if (currentIndexRef.current !== newIndex) {
      currentIndexRef.current = newIndex;
      Haptics.selectionAsync();
    }
  }, []);

  const pillTranslateX = scrollX.interpolate({
    inputRange: [0, width, width * 2, width * 3, width * 4],
    outputRange: [
      PILL_START_X, 
      PILL_START_X + TAB_WIDTH, 
      PILL_START_X + (TAB_WIDTH * 2), 
      PILL_START_X + (TAB_WIDTH * 3), 
      PILL_START_X + (TAB_WIDTH * 4)
    ],
    extrapolate: 'clamp'
  });

  const getActiveOpacity = (targetIndex) => {
    return scrollX.interpolate({
      inputRange: [(targetIndex - 0.6) * width, targetIndex * width, (targetIndex + 0.6) * width],
      outputRange: [0, 1, 0],
      extrapolate: 'clamp'
    });
  };

  const getInactiveOpacity = (targetIndex) => {
    return scrollX.interpolate({
      inputRange: [(targetIndex - 0.6) * width, targetIndex * width, (targetIndex + 0.6) * width],
      outputRange: [1, 0, 1],
      extrapolate: 'clamp'
    });
  };

  const getIconScale = (index) => {
    return scrollX.interpolate({
      inputRange: [(index - 1) * width, index * width, (index + 1) * width],
      outputRange: [1, 1.08, 1],
      extrapolate: 'clamp'
    });
  };

  // 🚀 TELEGRAM COLORS: Active tab uses Accent Color + Soft Tinted Pill, Inactive uses clean dark/slate
  const primaryAccent = themeColors?.primary || '#6C5CE7';
  const activeColor = primaryAccent; 
  const inactiveColor = isDark ? '#94A3B8' : '#1E293B'; 
  const pillTintBg = isDark ? (primaryAccent + '28') : (primaryAccent + '18');

  const renderScreen = useCallback(({ item }) => (
    <ScreenPage
      Component={item.Component}
      itemKey={item.key}
      navigation={navigation}
      setSwipeEnabled={handleSetSwipeEnabled}
      enqueueFiles={enqueueFiles}
      refreshFiles={refreshFiles}
    />
  ), [navigation, handleSetSwipeEnabled, enqueueFiles, refreshFiles]);

  return (
    <View style={[styles.container, { backgroundColor: isDark ? '#020617' : '#F8FAFC' }]}>

      <AnimatedFlatList
        ref={flatListRef}
        data={screens}
        keyExtractor={(item) => item.key}
        horizontal
        pagingEnabled
        scrollEnabled={isScrollEnabled}
        directionalLockEnabled={true}
        showsHorizontalScrollIndicator={false}
        scrollEventThrottle={16}
        bounces={false}
        overScrollMode="never"
        initialNumToRender={5}
        maxToRenderPerBatch={5}
        windowSize={5}
        removeClippedSubviews={false}
        keyboardDismissMode="on-drag"
        getItemLayout={(data, index) => ({ length: width, offset: width * index, index })}
        onMomentumScrollEnd={handleMomentumScrollEnd}
        onScroll={Animated.event(
          [{ nativeEvent: { contentOffset: { x: scrollX } } }],
          { useNativeDriver: true }
        )}
        renderItem={renderScreen}
      />

      {/* 🚀 TELEGRAM STYLE FLOATING BOTTOM NAVIGATION BAR */}
      <View style={[styles.bottomNavContainer, { 
        bottom: Math.max(insets.bottom + 8, 18), 
        left: NAV_MARGIN, 
        right: NAV_MARGIN, 
        backgroundColor: isDark ? 'rgba(15, 23, 42, 0.96)' : 'rgba(255, 255, 255, 0.97)',
        borderColor: isDark ? '#1E293B' : '#E2E8F0', 
      }]}>
        <View style={styles.navRow}>
          <Animated.View style={[styles.activePill, { 
            transform: [{ translateX: pillTranslateX }], 
            backgroundColor: pillTintBg 
          }]} />
          {[0, 1, 2, 3, 4].map((idx) => {
            const icons = ['shield', 'grid', 'folder', 'briefcase', 'settings']; 
            const labels = ['Vault', 'Gallery', 'Files', 'Tools', 'Settings'];
            return (
              <TouchableOpacity key={idx} style={styles.navItem} activeOpacity={0.85} onPress={() => handleTabPress(idx)}>
                <Animated.View style={{ alignItems: 'center', transform: [{ scale: getIconScale(idx) }] }}>
                  <View style={styles.iconWrapper}>
                    <Animated.View style={{ position: 'absolute', opacity: getInactiveOpacity(idx) }}>
                      <Feather name={icons[idx]} size={21} color={inactiveColor} />
                    </Animated.View>
                    <Animated.View style={{ position: 'absolute', opacity: getActiveOpacity(idx) }}>
                      <Feather name={icons[idx]} size={21} color={activeColor} />
                    </Animated.View>
                  </View>
                  <View style={styles.textWrapper}>
                    <Animated.Text style={[styles.navText, { opacity: getInactiveOpacity(idx), color: inactiveColor, fontWeight: '600' }]}>
                      {labels[idx]}
                    </Animated.Text>
                    <Animated.Text style={[styles.navText, { opacity: getActiveOpacity(idx), color: activeColor, fontWeight: '800', position: 'absolute' }]}>
                      {labels[idx]}
                    </Animated.Text>
                  </View>
                </Animated.View>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {successSnackbar.visible && (
        <Animated.View style={[
          styles.successSnackbar, 
          { backgroundColor: isDark ? '#1E293B' : '#212121', opacity: snackbarOpacity, transform: [{ translateY: snackbarTranslateY }], bottom: NAV_HEIGHT + 30 }
        ]} pointerEvents="box-none">
          <Feather name={successSnackbar.isError ? "alert-circle" : "check-circle"} size={20} color={successSnackbar.isError ? "#EF4444" : "#10B981"} />
          <Text style={{color: '#FFF', flex: 1, marginLeft: 12, fontWeight: '600', fontSize: 13.5}}>{successSnackbar.message}</Text>
          {!successSnackbar.isError && (
             <TouchableOpacity onPress={() => handleTabPress(2)} style={{paddingLeft: 12, paddingVertical: 8}}>
               <Text style={{color: primaryAccent, fontWeight: '800', fontSize: 14}}>View</Text>
             </TouchableOpacity>
          )}
        </Animated.View>
      )}

      {isMinimized && queue.length > 0 && (
          <TouchableOpacity activeOpacity={0.9} onPress={() => setIsMinimized(false)} style={[styles.floatingChip, { bottom: NAV_HEIGHT + 34, backgroundColor: isDark ? '#1E293B' : '#FFFFFF', borderColor: isDark ? '#334155' : '#E2E8F0' }]}>
             <ActivityIndicator size="small" color={primaryColor} />
             <View style={{ marginLeft: 12, flex: 1 }}>
                <Text style={{ color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: '700', fontSize: 13 }}>Importing...</Text>
                <Text style={{ color: isDark ? '#94A3B8' : '#64748B', fontSize: 11 }}>{importStats.completed + importStats.skipped + importStats.failed} of {importStats.total} Files</Text>
             </View>
          </TouchableOpacity>
      )}

      {!isMinimized && queue.length > 0 && !duplicateAlert && (
         <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', zIndex: 1000 }]}>
             <View style={[styles.importPopup, { backgroundColor: themeColors?.card }]}>
                <View style={[styles.iconRing, { backgroundColor: primaryColor + '15' }]}><Feather name="download-cloud" size={28} color={primaryColor} /></View>
                <Text style={[styles.popupTitle, { color: themeColors?.textDark }]}>Importing Files</Text>
                <Text style={{ color: themeColors?.textLight, textAlign: 'center', marginBottom: 16 }} numberOfLines={1}>Current: {queue[0]?.name}</Text>
                <View style={{ width: '100%', height: 6, backgroundColor: themeColors?.inputBg, borderRadius: 3, overflow: 'hidden', marginBottom: 12 }}>
                   <Animated.View style={{ height: '100%', backgroundColor: primaryColor, width: `${((importStats.completed + importStats.skipped + importStats.failed) / importStats.total) * 100}%` }} />
                </View>
                <Text style={{ color: themeColors?.textDark, fontWeight: '800', marginBottom: 24 }}>{(importStats.completed + importStats.skipped + importStats.failed) + 1} of {importStats.total}</Text>
                <View style={{ flexDirection: 'row', gap: 12, width: '100%' }}>
                    <TouchableOpacity style={[styles.popupBtnRow, { backgroundColor: themeColors?.inputBg }]} onPress={() => setIsMinimized(true)}><Text style={{ color: themeColors?.textDark, fontWeight: '700' }}>Minimize</Text></TouchableOpacity>
                    <TouchableOpacity style={[styles.popupBtnRow, { backgroundColor: '#FEE2E2' }]} onPress={cancelAllImports}><Text style={{ color: '#EF4444', fontWeight: '700' }}>Cancel</Text></TouchableOpacity>
                </View>
             </View>
         </View>
      )}
      {duplicateAlert && (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', alignItems: 'center', zIndex: 1001 }]}>
             <View style={[styles.importPopup, { backgroundColor: themeColors?.card, paddingVertical: 32 }]}>
                <View style={[styles.iconRing, { backgroundColor: '#FEF2F2' }]}><Feather name="copy" size={28} color="#EF4444" /></View>
                <Text style={[styles.popupTitle, { color: themeColors?.textDark }]}>Duplicate Found</Text>
                <Text style={{ color: themeColors?.textDark, fontWeight: '700', fontSize: 14, textAlign: 'center', marginTop: 8 }} numberOfLines={2}>{duplicateAlert.file.name}</Text>
                <Text style={{ color: themeColors?.textLight, textAlign: 'center', marginBottom: 20, marginTop: 4 }}>This file already exists. Choose what to do.</Text>
                <TouchableOpacity activeOpacity={0.7} onPress={() => setIsApplyToAllChecked(!isApplyToAllChecked)} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 24, paddingVertical: 4, width: '100%' }}>
                   <Feather name={isApplyToAllChecked ? "check-square" : "square"} size={20} color={isApplyToAllChecked ? primaryColor : themeColors?.textLight} />
                   <Text style={{ marginLeft: 10, color: themeColors?.textDark, fontWeight: '600' }}>Apply to all duplicates</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.popupBtnVertical, { backgroundColor: primaryColor }]} onPress={() => handleDuplicateChoice('replace')}><Text style={{ color: '#FFF', fontWeight: '700' }}>Replace Existing</Text></TouchableOpacity>
                <TouchableOpacity style={[styles.popupBtnVertical, { backgroundColor: themeColors?.inputBg }]} onPress={() => handleDuplicateChoice('keep_both')}><Text style={{ color: themeColors?.textDark, fontWeight: '700' }}>Keep Both</Text></TouchableOpacity>
                <TouchableOpacity style={[styles.popupBtnVertical, { backgroundColor: 'transparent', borderWidth: 1, borderColor: '#EF4444', marginBottom: 0 }]} onPress={() => handleDuplicateChoice('skip')}><Text style={{ color: '#EF4444', fontWeight: '700' }}>Skip File</Text></TouchableOpacity>
             </View>
          </View>
      )}

      {/* 🚀 PREMIUM UPDATE AVAILABLE MODAL */}
      <Modal
        visible={Boolean(updateInfo)}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={handleDismissUpdate}
      >
        <View style={styles.updateOverlay}>
          <BlurView intensity={25} tint={isDark ? 'dark' : 'light'} style={StyleSheet.absoluteFill} />
          <View style={[styles.updateModalCard, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0' }]}>
            <View style={[styles.iconRing, { backgroundColor: primaryColor + '1A' }]}>
              <Feather name="download-cloud" size={28} color={primaryColor} />
            </View>

            <View style={[styles.versionPill, { backgroundColor: 'rgba(16, 185, 129, 0.14)', borderColor: 'rgba(16, 185, 129, 0.3)' }]}>
              <Text style={styles.versionPillText}>v{CURRENT_APP_VERSION} → v{updateInfo?.latestVersion}</Text>
            </View>

            <Text style={[styles.popupTitle, { color: isDark ? '#F8FAFC' : '#0F172A', textAlign: 'center' }]}>
              Update Available
            </Text>
            <Text style={{ color: isDark ? '#94A3B8' : '#64748B', fontSize: 13.5, textAlign: 'center', lineHeight: 20, marginBottom: 16 }}>
              A newer version of SafeLocker is ready with the latest security improvements and fixes.
            </Text>

            {updateInfo?.notes?.length > 0 && (
              <View style={[styles.notesBox, { backgroundColor: isDark ? '#1E293B' : '#F8FAFC', borderColor: isDark ? '#334155' : '#E2E8F0' }]}>
                <Text style={{ fontSize: 11, fontWeight: '800', color: primaryColor, letterSpacing: 0.8, marginBottom: 8 }}>WHAT'S NEW</Text>
                {updateInfo.notes.slice(0, 4).map((note, idx) => (
                  <View key={idx} style={{ flexDirection: 'row', alignItems: 'flex-start', marginBottom: idx === updateInfo.notes.length - 1 ? 0 : 6 }}>
                    <Feather name="check" size={13} color="#10B981" style={{ marginTop: 3, marginRight: 8 }} />
                    <Text style={{ flex: 1, fontSize: 12.5, fontWeight: '600', color: isDark ? '#CBD5E1' : '#334155', lineHeight: 18 }}>{note}</Text>
                  </View>
                ))}
              </View>
            )}

            <TouchableOpacity
              activeOpacity={0.85}
              onPress={handleOpenUpdateWebsite}
              style={[styles.updatePrimaryBtn, { backgroundColor: primaryColor }]}
            >
              <Feather name="external-link" size={16} color="#FFFFFF" style={{ marginRight: 8 }} />
              <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: '800' }}>Update Now</Text>
            </TouchableOpacity>

            {!updateInfo?.forceUpdate && (
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={handleDismissUpdate}
                style={styles.updateLaterBtn}
              >
                <Text style={{ color: isDark ? '#94A3B8' : '#64748B', fontSize: 13.5, fontWeight: '700' }}>Maybe Later</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </Modal>

    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  bottomNavContainer: { 
    position: 'absolute', 
    zIndex: 50, 
    borderRadius: 999, 
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.10,
    shadowRadius: 18,
    elevation: 10
  },
  navRow: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    height: NAV_HEIGHT, 
    width: '100%',
    paddingHorizontal: NAV_PADDING_H 
  }, 
  navItem: { 
    alignItems: 'center', 
    justifyContent: 'center', 
    width: TAB_WIDTH, 
    height: '100%', 
    zIndex: 2 
  }, 
  iconWrapper: { width: 24, height: 24, justifyContent: 'center', alignItems: 'center' }, 
  textWrapper: { height: 16, justifyContent: 'center', alignItems: 'center', marginTop: 3 },
  navText: { fontSize: 11, letterSpacing: 0.1 }, 
  activePill: { 
    position: 'absolute', 
    left: 0, 
    top: PILL_TOP_OFFSET, 
    width: PILL_WIDTH, 
    height: PILL_HEIGHT, 
    borderRadius: PILL_HEIGHT / 2, 
    zIndex: 1 
  },
  floatingChip: { position: 'absolute', left: 20, right: 20, height: 60, borderRadius: 16, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, zIndex: 100, shadowColor: '#000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.2, shadowRadius: 12, elevation: 10, borderWidth: 1 },
  importPopup: { width: '86%', borderRadius: 28, padding: 24, alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.25, shadowRadius: 20, elevation: 15 },
  iconRing: { width: 62, height: 62, borderRadius: 22, justifyContent: 'center', alignItems: 'center', marginBottom: 14 },
  popupTitle: { fontSize: 20, fontWeight: '800', marginBottom: 8 },
  popupBtnRow: { flex: 1, height: 50, borderRadius: 16, justifyContent: 'center', alignItems: 'center' },
  popupBtnVertical: { width: '100%', height: 50, borderRadius: 16, justifyContent: 'center', alignItems: 'center', marginBottom: 12 },
  successSnackbar: { position: 'absolute', left: 16, right: 16, height: 56, borderRadius: 16, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, zIndex: 9999, shadowColor: '#000', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.25, shadowRadius: 10, elevation: 12 },
  updateOverlay: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, backgroundColor: 'rgba(2, 6, 23, 0.55)' },
  updateModalCard: { width: '100%', maxWidth: 345, borderRadius: 28, padding: 24, alignItems: 'center', borderWidth: 1, shadowColor: '#000', shadowOffset: { width: 0, height: 20 }, shadowOpacity: 0.3, shadowRadius: 30, elevation: 20 },
  versionPill: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 100, borderWidth: 1, marginBottom: 12 },
  versionPillText: { color: '#10B981', fontSize: 11.5, fontWeight: '800', letterSpacing: 0.5 },
  notesBox: { width: '100%', padding: 14, borderRadius: 18, borderWidth: 1, marginBottom: 20 },
  updatePrimaryBtn: { width: '100%', height: 52, borderRadius: 16, flexDirection: 'row', justifyContent: 'center', alignItems: 'center' },
  updateLaterBtn: { width: '100%', paddingVertical: 12, marginTop: 6, alignItems: 'center' }
});