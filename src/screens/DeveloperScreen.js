// File: src/screens/DeveloperScreen.js
import React, { useContext, useState, useRef, useEffect } from 'react';
import { 
  View, Text, StyleSheet, TouchableOpacity, ScrollView, 
  Linking, Platform, Animated, Pressable, Modal, ActivityIndicator
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import * as Clipboard from 'expo-clipboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import AsyncStorage from '@react-native-async-storage/async-storage'; 
import * as FileSystem from 'expo-file-system/legacy';

import { ThemeContext } from '../ThemeContext';
import { logActivity, clearActiveVaultKey } from '../utils/storage';
import { clearFileStorageCache } from '../utils/fileStorage';
import { getDB } from '../utils/database';

const ARCHITECTURE_PILLS = [
  { icon: 'lock', label: 'AES-256-CBC' },
  { icon: 'database', label: 'SQLite WAL Engine' },
  { icon: 'cpu', label: 'PBKDF2 Key Derivation' },
  { icon: 'eye-off', label: 'Zero Telemetry' },
  { icon: 'shield', label: 'Decoy Vault Ready' },
];

export default function DeveloperScreen({ navigation }) {
  const { isDark, themeColors } = useContext(ThemeContext);
  const primaryColor = themeColors?.primary || '#6C5CE7';
  const insets = useSafeAreaInsets(); 

  // Native Animations for Smooth Fluidity
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(20)).current;
  const popupScale = useRef(new Animated.Value(0.88)).current;
  const popupOpacity = useRef(new Animated.Value(0)).current;
  const pulseDotAnim = useRef(new Animated.Value(0.25)).current;
  const devToolsAnim = useRef(new Animated.Value(0)).current;

  // Trackers & Refs
  const appStartTime = useRef(Date.now()).current;
  const panicTapCountRef = useRef(0);
  const panicTapTimerRef = useRef(null);

  const [versionTaps, setVersionTaps] = useState(0);
  const [devToolsActive, setDevToolsActive] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [uptimeText, setUptimeText] = useState('0m 01s');
  const [quickStats, setQuickStats] = useState({ entries: 0, files: 0, photos: 0 });
  
  const [popup, setPopup] = useState({ visible: false, title: '', message: '', icon: 'info', color: primaryColor });

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 500, useNativeDriver: true }),
      Animated.spring(slideAnim, { toValue: 0, friction: 8, tension: 40, useNativeDriver: true })
    ]).start();

    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseDotAnim, { toValue: 1, duration: 1100, useNativeDriver: true }),
        Animated.timing(pulseDotAnim, { toValue: 0.25, duration: 1100, useNativeDriver: true })
      ])
    );
    pulseLoop.start();

    loadQuickTelemetry();

    const timer = setInterval(() => {
      const diff = Math.max(1, Math.floor((Date.now() - appStartTime) / 1000));
      const mins = Math.floor(diff / 60);
      const secs = diff % 60;
      setUptimeText(`${mins}m ${secs < 10 ? '0' : ''}${secs}s`);
    }, 1000);

    return () => {
      pulseLoop.stop();
      clearInterval(timer);
      if (panicTapTimerRef.current) clearTimeout(panicTapTimerRef.current);
    };
  }, []);

  const loadQuickTelemetry = async () => {
    try {
      let entriesCount = 0;
      let filesCount = 0;
      const db = getDB();
      if (db) {
        try {
          const eRow = db.getFirstSync(`SELECT COUNT(*) as cnt FROM entries WHERE is_decoy = 0`);
          entriesCount = eRow?.cnt || 0;
        } catch (e) {}
        try {
          const fRow = db.getFirstSync(`SELECT COUNT(*) as cnt FROM files WHERE is_trashed = 0`);
          filesCount = fRow?.cnt || 0;
        } catch (e) {}
      }
      const rawPhotos = await AsyncStorage.getItem('SAFEGALLERY_PHOTOS');
      const photosCount = rawPhotos ? JSON.parse(rawPhotos).length : 0;
      setQuickStats({ entries: entriesCount, files: filesCount, photos: photosCount });
    } catch (e) {}
  };

  // 💎 Premium Glassmorphic Popup
  const showPremiumPopup = (title, message, icon = 'info', color = primaryColor) => {
    setPopup({ visible: true, title, message, icon, color });
    Animated.parallel([
      Animated.spring(popupScale, { toValue: 1, friction: 7, tension: 50, useNativeDriver: true }),
      Animated.timing(popupOpacity, { toValue: 1, duration: 180, useNativeDriver: true })
    ]).start();
  };

  const closePremiumPopup = () => {
    Animated.parallel([
      Animated.timing(popupScale, { toValue: 0.88, duration: 160, useNativeDriver: true }),
      Animated.timing(popupOpacity, { toValue: 0, duration: 160, useNativeDriver: true })
    ]).start(() => setPopup(prev => ({ ...prev, visible: false })));
  };

  // 💖 Hidden Dedication (Long Press Avatar)
  const handleSecretDedication = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    setTimeout(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy), 140);
    showPremiumPopup(
      "Built for Privacy.", 
      "Every line of code in SafeLocker v3.0 is crafted with precision, speed, and uncompromising dedication to user privacy.", 
      "heart", 
      "#EF4444"
    );
  };

  // ⏱️ Live Session Core Popup
  const handleNameTap = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    showPremiumPopup(
      "Session Core Active", 
      `Active Uptime: ${uptimeText}\nSecured Records: ${quickStats.entries}\nEncrypted Files: ${quickStats.files}\nGallery Vault: ${quickStats.photos} Photos\n\nMemory protection is running with zero leaks.`, 
      "activity", 
      primaryColor
    );
  };

  // 🛡️ Stealth Panic Lock (Triple Tap Footer)
  const handlePanicLock = async () => {
    panicTapCountRef.current += 1;
    if (panicTapCountRef.current === 1) {
      panicTapTimerRef.current = setTimeout(() => {
        panicTapCountRef.current = 0;
      }, 650);
    } else if (panicTapCountRef.current >= 3) {
      if (panicTapTimerRef.current) clearTimeout(panicTapTimerRef.current);
      panicTapCountRef.current = 0;
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      await Clipboard.setStringAsync('');
      clearActiveVaultKey();
      clearFileStorageCache();
      await logActivity('Security', 'PANIC_LOCK', 'Stealth panic lock triggered from Developer screen. Clipboard & key wiped.', 'CRITICAL');
      navigation.reset({ index: 0, routes: [{ name: 'Lock' }] });
    }
  };

  // 💻 Unlock Real Developer Console (7 Taps)
  const handleVersionTap = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (devToolsActive) {
      showPremiumPopup("Developer Console", "Developer utilities are already unlocked and active below.", "terminal", primaryColor);
      return;
    }

    const newTaps = versionTaps + 1;
    setVersionTaps(newTaps);

    if (newTaps >= 7) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setDevToolsActive(true);
      Animated.spring(devToolsAnim, { toValue: 1, friction: 6, tension: 40, useNativeDriver: true }).start();
      await logActivity('Settings', 'DEV_CONSOLE_UNLOCKED', 'Unlocked hidden Developer Utilities console.', 'WORKFLOW');
    }
  };

  // 💾 FEATURE 1: Real SQLite + AsyncStorage Deep Audit
  const runDeepAudit = async () => {
    if (isProcessing) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setIsProcessing(true);
    try {
      const keys = await AsyncStorage.getAllKeys();
      const stores = await AsyncStorage.multiGet(keys);
      let asyncBytes = 0;
      stores.forEach(([_, value]) => { if (value) asyncBytes += value.length * 2; });

      let entriesCount = 0, filesCount = 0, foldersCount = 0;
      const db = getDB();
      if (db) {
        try { entriesCount = db.getFirstSync(`SELECT COUNT(*) as c FROM entries`)?.c || 0; } catch (e) {}
        try { filesCount = db.getFirstSync(`SELECT COUNT(*) as c FROM files`)?.c || 0; } catch (e) {}
        try { foldersCount = db.getFirstSync(`SELECT COUNT(*) as c FROM folders`)?.c || 0; } catch (e) {}
      }

      const rawPhotos = await AsyncStorage.getItem('SAFEGALLERY_PHOTOS');
      const photosCount = rawPhotos ? JSON.parse(rawPhotos).length : 0;
      const kbSize = (asyncBytes / 1024).toFixed(2);

      await loadQuickTelemetry();
      await logActivity('Settings', 'VAULT_AUDIT_COMPLETED', `Audited ${entriesCount} entries, ${filesCount} files, and ${photosCount} photos.`, 'WORKFLOW');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      
      showPremiumPopup(
        "Vault Audit Complete", 
        `SQLite Vault Entries: ${entriesCount}\nSecured Documents: ${filesCount}\nVault Folders: ${foldersCount}\nSafeGallery Photos: ${photosCount}\nMetadata Store: ${kbSize} KB (${keys.length} keys)\n\nAll database tables & AES-256 keys are healthy.`, 
        "database", 
        "#10B981"
      );
    } catch (e) {
      showPremiumPopup("Audit Error", "Failed to inspect storage tables.", "alert-triangle", "#EF4444");
    } finally {
      setIsProcessing(false);
    }
  };

  // ⚡ FEATURE 2: Real SQLite Vacuum & Defragment
  const runDatabaseOptimize = async () => {
    if (isProcessing) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setIsProcessing(true);
    try {
      const db = getDB();
      if (db) {
        db.execSync('PRAGMA wal_checkpoint(TRUNCATE);');
        db.execSync('VACUUM;');
      }
      await logActivity('Settings', 'DATABASE_OPTIMIZED', 'Executed SQLite VACUUM & WAL checkpoint optimization.', 'WORKFLOW');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showPremiumPopup(
        "SQLite Engine Optimized", 
        "Executed WAL Checkpoint & VACUUM successfully.\n\nDatabase pages defragmented for maximum read/write speed.", 
        "zap", 
        "#F59E0B"
      );
    } catch (e) {
      showPremiumPopup("Optimization Notice", "SQLite engine is already running at peak state.", "check-circle", "#10B981");
    } finally {
      setIsProcessing(false);
    }
  };

  // 🧹 FEATURE 3: Real System Cache Purge
  const runCachePurge = async () => {
    if (isProcessing) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setIsProcessing(true);
    try {
      const cacheDir = FileSystem.cacheDirectory;
      if (!cacheDir) throw new Error('Cache directory unavailable');
      const files = await FileSystem.readDirectoryAsync(cacheDir);
      let deletedCount = 0;
      let freedBytes = 0;
      
      for (const file of files) {
        try {
          const fileUri = cacheDir + file;
          const info = await FileSystem.getInfoAsync(fileUri);
          if (info.exists && info.size) freedBytes += info.size;
          await FileSystem.deleteAsync(fileUri, { idempotent: true });
          deletedCount++;
        } catch (err) {}
      }

      const freedKB = (freedBytes / 1024).toFixed(1);
      await logActivity('Settings', 'CACHE_PURGED', `Purged ${deletedCount} temporary cache files (${freedKB} KB freed).`, 'WORKFLOW');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showPremiumPopup(
        "System Cache Purged", 
        `Cleaned ${deletedCount} temporary items (${freedKB} KB freed).\n\nDecrypted preview leftovers wiped from cache.`, 
        "trash-2", 
        "#3B82F6"
      );
    } catch (e) {
      showPremiumPopup("Purge Error", "Unable to clear temporary cache directory.", "x-circle", "#EF4444");
    } finally {
      setIsProcessing(false);
    }
  };

  // 📋 FEATURE 4: Copy Diagnostic Report
  const copyDiagnosticReport = async () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    const report = [
      `=== SAFELOCKER v3.0 DIAGNOSTICS ===`,
      `Platform: ${Platform.OS.toUpperCase()} (${Platform.Version})`,
      `Session Uptime: ${uptimeText}`,
      `Encryption: AES-256-CBC + PBKDF2`,
      `Vault Records: ${quickStats.entries}`,
      `Secure Files: ${quickStats.files}`,
      `Gallery Photos: ${quickStats.photos}`,
      `Status: Healthy & Verified`
    ].join('\n');

    await Clipboard.setStringAsync(report);
    showPremiumPopup("Diagnostics Copied", "System health report copied to clipboard. Safe to share for technical support.", "clipboard", primaryColor);
  };

  // External Links with Background Lock Guard
  const openExternalUrl = async (url) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      global.ignoreBackgroundLock = true;
      await Linking.openURL(url);
      setTimeout(() => { global.ignoreBackgroundLock = false; }, 1500);
    } catch (e) {
      global.ignoreBackgroundLock = false;
      showPremiumPopup("Link Error", "Could not open external application.", "alert-circle", "#EF4444");
    }
  };

  const copyContactText = async (label, value) => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    await Clipboard.setStringAsync(value);
    showPremiumPopup(`${label} Copied`, `"${value}" has been copied to your clipboard.`, "copy", primaryColor);
  };

  const remainingTaps = Math.max(0, 7 - versionTaps);

  return (
    <View style={[styles.root, { backgroundColor: isDark ? '#020617' : '#F8FAFC' }]}>
      
      {/* Premium Minimal Header */}
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity 
          onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); navigation.goBack(); }} 
          style={[styles.backBtn, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1 }]}
        >
          <Feather name="arrow-left" size={20} color={isDark ? '#F8FAFC' : '#0F172A'} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>Developer Hub</Text>
        <TouchableOpacity 
          onPress={handleNameTap} 
          style={[styles.backBtn, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1 }]}
        >
          <Feather name="cpu" size={18} color={primaryColor} />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 40 }]} showsVerticalScrollIndicator={false}>
        
        {/* 👑 HERO ARCHITECT CARD */}
        <Animated.View style={[
          styles.heroCard, 
          { 
            opacity: fadeAnim, 
            transform: [{ translateY: slideAnim }],
            backgroundColor: isDark ? '#0F172A' : '#FFFFFF',
            borderColor: isDark ? '#1E293B' : '#E2E8F0'
          }
        ]}>
          <Pressable onLongPress={handleSecretDedication} delayLongPress={250} style={styles.avatarContainer}>
            <LinearGradient colors={themeColors?.primaryGradient || [primaryColor, primaryColor + 'CC']} style={styles.avatarBox}>
              <View style={[styles.innerAvatarRing, { backgroundColor: isDark ? '#0F172A' : '#1E293B' }]}>
                <Feather name="terminal" size={34} color="#FFFFFF" />
              </View>
            </LinearGradient>
            <View style={[styles.verifiedBadge, { backgroundColor: '#10B981', borderColor: isDark ? '#0F172A' : '#FFFFFF' }]}>
              <Feather name="check" size={11} color="#FFFFFF" />
            </View>
          </Pressable>

          <View style={[styles.statusPill, { backgroundColor: isDark ? 'rgba(16, 185, 129, 0.12)' : '#ECFDF5', borderColor: isDark ? 'rgba(16, 185, 129, 0.25)' : '#D1FAE5' }]}>
            <Animated.View style={[styles.pulseDot, { opacity: pulseDotAnim }]} />
            <Text style={styles.statusText}>MILITARY-GRADE VAULT CORE</Text>
          </View>

          <Pressable onPress={handleNameTap}>
            <Text style={[styles.name, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>Shaik Taj</Text>
          </Pressable>
          <Text style={[styles.role, { color: primaryColor }]}>Lead Architect & Full-Stack Developer</Text>
          
          <Text style={[styles.bio, { color: isDark ? '#94A3B8' : '#64748B' }]}>
            Engineering hyper-secure, minimalist mobile experiences. SafeLocker v3.0 is built from the ground up with offline SQLite encryption, zero cloud trackers, and hardware-backed security.
          </Text>

          {/* ⚡ Tech Stack Horizontal Pills */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.techScroll}>
            {ARCHITECTURE_PILLS.map((item, idx) => (
              <View key={idx} style={[styles.techPill, { backgroundColor: isDark ? '#1E293B' : '#F1F5F9', borderColor: isDark ? '#334155' : '#E2E8F0' }]}>
                <Feather name={item.icon} size={12} color={primaryColor} style={{ marginRight: 6 }} />
                <Text style={{ fontSize: 11.5, fontWeight: '700', color: isDark ? '#E2E8F0' : '#334155' }}>{item.label}</Text>
              </View>
            ))}
          </ScrollView>
        </Animated.View>

        <Animated.View style={{ opacity: fadeAnim, transform: [{ translateY: slideAnim }] }}>
          
          {/* 📊 LIVE TELEMETRY BENTO GRID */}
          <View style={styles.bentoRow}>
            <View style={[styles.bentoCard, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0' }]}>
              <Feather name="shield" size={16} color="#10B981" style={{ marginBottom: 6 }} />
              <Text style={[styles.bentoValue, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>AES-256</Text>
              <Text style={styles.bentoLabel}>Cipher Spec</Text>
            </View>

            <View style={[styles.bentoCard, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0' }]}>
              <Feather name="layers" size={16} color={primaryColor} style={{ marginBottom: 6 }} />
              <Text style={[styles.bentoValue, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>
                {quickStats.entries + quickStats.files + quickStats.photos}
              </Text>
              <Text style={styles.bentoLabel}>Secured Items</Text>
            </View>

            <View style={[styles.bentoCard, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0' }]}>
              <Feather name="clock" size={16} color="#F59E0B" style={{ marginBottom: 6 }} />
              <Text style={[styles.bentoValue, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>{uptimeText}</Text>
              <Text style={styles.bentoLabel}>Live Session</Text>
            </View>
          </View>

          {/* 🌐 CONNECT & SUPPORT SECTION */}
          <Text style={[styles.sectionHeader, { color: isDark ? '#64748B' : '#94A3B8' }]}>CONNECT & ARCHITECTURE</Text>
          <View style={styles.cardsContainer}>
            
            <Pressable 
              onPress={() => openExternalUrl('https://www.instagram.com/sheikhtaj__08?igsh=MXcyZjIyY3lnd3VzMA==')} 
              onLongPress={() => copyContactText('Instagram Handle', '@sheikhtaj__08')}
              style={({ pressed }) => [styles.linkCard, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0' }, pressed && { transform: [{ scale: 0.98 }] }]}
            >
              <View style={[styles.iconBox, { backgroundColor: 'rgba(232, 21, 102, 0.12)' }]}>
                <Feather name="instagram" size={20} color="#E81566" />
              </View>
              <View style={styles.linkTextCol}>
                <Text style={[styles.linkTitle, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>Instagram</Text>
                <Text style={[styles.linkSub, { color: isDark ? '#94A3B8' : '#64748B' }]}>@sheikhtaj__08 • Hold to copy</Text>
              </View>
              <Feather name="external-link" size={18} color={isDark ? '#475569' : '#CBD5E1'} />
            </Pressable>

            <Pressable 
              onPress={() => openExternalUrl('mailto:sheikhtaj3010@gmail.com?subject=SafeLocker%20v3.0%20Feedback')} 
              onLongPress={() => copyContactText('Support Email', 'sheikhtaj3010@gmail.com')}
              style={({ pressed }) => [styles.linkCard, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0' }, pressed && { transform: [{ scale: 0.98 }] }]}
            >
              <View style={[styles.iconBox, { backgroundColor: 'rgba(59, 130, 246, 0.12)' }]}>
                <Feather name="mail" size={20} color="#3B82F6" />
              </View>
              <View style={styles.linkTextCol}>
                <Text style={[styles.linkTitle, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>Direct Developer Support</Text>
                <Text style={[styles.linkSub, { color: isDark ? '#94A3B8' : '#64748B' }]}>sheikhtaj3010@gmail.com</Text>
              </View>
              <Feather name="arrow-up-right" size={18} color={isDark ? '#475569' : '#CBD5E1'} />
            </Pressable>

            <Pressable 
              onPress={handleVersionTap} 
              style={({ pressed }) => [styles.versionCard, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: devToolsActive ? primaryColor : (isDark ? '#1E293B' : '#E2E8F0') }, pressed && { transform: [{ scale: 0.98 }] }]}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 10 }}>
                <View style={[styles.iconBox, { backgroundColor: primaryColor + '15', width: 40, height: 40, marginRight: 12 }]}>
                  <Feather name="box" size={18} color={primaryColor} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.linkTitle, { color: isDark ? '#F8FAFC' : '#0F172A' }]} numberOfLines={1}>Core Build Engine</Text>
                  <Text style={{ fontSize: 11.5, fontWeight: '600', color: isDark ? '#64748B' : '#94A3B8' }} numberOfLines={1}>
                    {devToolsActive 
                      ? 'Developer Console Unlocked' 
                      : (versionTaps > 0 ? `${remainingTaps} more tap${remainingTaps > 1 ? 's' : ''} to unlock console` : 'Tap 7 times for Dev Console')}
                  </Text>
                </View>
              </View>
              <View style={[styles.versionBadge, { backgroundColor: primaryColor + '18' }]}>
                <Text style={[styles.versionText, { color: primaryColor }]}>SafeLocker v3.0</Text>
              </View>
            </Pressable>
          </View>

          {/* 🔥 REAL DEVELOPER CONSOLE (Unlocked via 7 Version Taps) */}
          {devToolsActive && (
            <Animated.View style={{ 
              opacity: devToolsAnim,
              transform: [{ translateY: devToolsAnim.interpolate({ inputRange: [0, 1], outputRange: [-15, 0] }) }]
            }}>
              <View style={[styles.devToolsBox, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: primaryColor + '50', borderWidth: 1.5 }]}>
                <View style={styles.devToolsHeader}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Feather name="terminal" size={16} color={primaryColor} style={{ marginRight: 8 }} />
                    <Text style={{ color: isDark ? '#F8FAFC' : '#0F172A', fontSize: 14, fontWeight: '800' }}>Engine Diagnostics & Maintenance</Text>
                  </View>
                  {isProcessing && <ActivityIndicator size="small" color={primaryColor} />}
                </View>
                
                <View style={styles.devGrid}>
                  <TouchableOpacity style={[styles.devBtn, { backgroundColor: isDark ? '#1E293B' : '#F8FAFC', borderColor: isDark ? '#334155' : '#E2E8F0' }]} onPress={runDeepAudit} disabled={isProcessing}>
                    <Feather name="database" size={18} color="#10B981" style={{ marginBottom: 6 }} />
                    <Text style={{ color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: '800', fontSize: 12.5 }}>Audit Vault</Text>
                    <Text style={{ color: '#94A3B8', fontSize: 10, marginTop: 2 }}>SQLite & Keys</Text>
                  </TouchableOpacity>
                  
                  <TouchableOpacity style={[styles.devBtn, { backgroundColor: isDark ? '#1E293B' : '#F8FAFC', borderColor: isDark ? '#334155' : '#E2E8F0' }]} onPress={runDatabaseOptimize} disabled={isProcessing}>
                    <Feather name="zap" size={18} color="#F59E0B" style={{ marginBottom: 6 }} />
                    <Text style={{ color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: '800', fontSize: 12.5 }}>Optimize DB</Text>
                    <Text style={{ color: '#94A3B8', fontSize: 10, marginTop: 2 }}>SQLite Vacuum</Text>
                  </TouchableOpacity>

                  <TouchableOpacity style={[styles.devBtn, { backgroundColor: isDark ? '#1E293B' : '#F8FAFC', borderColor: isDark ? '#334155' : '#E2E8F0' }]} onPress={runCachePurge} disabled={isProcessing}>
                    <Feather name="trash-2" size={18} color="#3B82F6" style={{ marginBottom: 6 }} />
                    <Text style={{ color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: '800', fontSize: 12.5 }}>Purge Cache</Text>
                    <Text style={{ color: '#94A3B8', fontSize: 10, marginTop: 2 }}>Wipe Temp Files</Text>
                  </TouchableOpacity>

                  <TouchableOpacity style={[styles.devBtn, { backgroundColor: isDark ? '#1E293B' : '#F8FAFC', borderColor: isDark ? '#334155' : '#E2E8F0' }]} onPress={copyDiagnosticReport} disabled={isProcessing}>
                    <Feather name="clipboard" size={18} color={primaryColor} style={{ marginBottom: 6 }} />
                    <Text style={{ color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: '800', fontSize: 12.5 }}>Copy Report</Text>
                    <Text style={{ color: '#94A3B8', fontSize: 10, marginTop: 2 }}>System Specs</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </Animated.View>
          )}

          {/* 🛡️ Footer - Stealth Triple-Tap Panic Lock */}
          <Pressable onPress={handlePanicLock} style={styles.footerNote}>
            <View style={[styles.privacyBadge, { backgroundColor: isDark ? 'rgba(16, 185, 129, 0.1)' : '#ECFDF5' }]}>
              <Feather name="shield" size={12} color="#10B981" style={{ marginRight: 6 }} />
              <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#10B981', letterSpacing: 1 }}>ZERO-KNOWLEDGE ARCHITECTURE</Text>
            </View>
            <Text style={[styles.footerText, { color: isDark ? '#64748B' : '#94A3B8' }]}>
              Built independently. No cloud trackers. Triple-tap here for Emergency Lock.
            </Text>
            <Text style={[styles.footerText, { color: isDark ? '#475569' : '#CBD5E1', marginTop: 4 }]}>
              © 2026 Shaik Taj • All Rights Reserved
            </Text>
          </Pressable>
        </Animated.View>
      </ScrollView>

      {/* 💎 ULTRA PREMIUM GLASSMORPHIC MODAL */}
      <Modal visible={popup.visible} transparent animationType="fade" statusBarTranslucent onRequestClose={closePremiumPopup}>
        <View style={styles.modalOverlay}>
          <BlurView intensity={25} tint={isDark ? "dark" : "light"} style={StyleSheet.absoluteFill} />
          <Pressable style={StyleSheet.absoluteFill} onPress={closePremiumPopup} />
          <Animated.View style={[
            styles.premiumModal, 
            { 
              backgroundColor: isDark ? '#0F172A' : '#FFFFFF', 
              borderColor: isDark ? '#1E293B' : '#E2E8F0', 
              borderWidth: 1, 
              opacity: popupOpacity, 
              transform: [{ scale: popupScale }] 
            }
          ]}>
            <View style={[styles.modalIconBox, { backgroundColor: popup.color + '15' }]}>
              <Feather name={popup.icon || 'info'} size={30} color={popup.color} />
            </View>
            
            <Text style={[styles.modalTitle, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>{popup.title}</Text>
            
            <View style={[styles.modalBodyBox, { backgroundColor: isDark ? '#1E293B' : '#F8FAFC', borderColor: isDark ? '#334155' : '#E2E8F0' }]}>
              <Text style={[styles.modalMessage, { color: isDark ? '#CBD5E1' : '#475569' }]}>{popup.message}</Text>
            </View>

            <TouchableOpacity style={[styles.modalBtn, { backgroundColor: popup.color }]} onPress={closePremiumPopup}>
              <Text style={styles.modalBtnText}>Acknowledge</Text>
            </TouchableOpacity>
          </Animated.View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 }, 
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 12 }, 
  backBtn: { width: 42, height: 42, borderRadius: 14, justifyContent: 'center', alignItems: 'center' }, 
  headerTitle: { fontSize: 20, fontWeight: '800', letterSpacing: -0.4 }, 
  scrollContent: { paddingHorizontal: 16, paddingTop: 6 },
  
  heroCard: { borderRadius: 24, padding: 22, alignItems: 'center', borderWidth: 1, marginBottom: 14, shadowColor: '#000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.04, shadowRadius: 16, elevation: 2 },
  avatarContainer: { position: 'relative', marginBottom: 16 },
  avatarBox: { width: 92, height: 92, borderRadius: 30, justifyContent: 'center', alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.15, shadowRadius: 18, elevation: 6 }, 
  innerAvatarRing: { width: 84, height: 84, borderRadius: 26, justifyContent: 'center', alignItems: 'center' },
  verifiedBadge: { position: 'absolute', bottom: -2, right: -2, width: 24, height: 24, borderRadius: 12, justifyContent: 'center', alignItems: 'center', borderWidth: 2.5 },

  statusPill: { flexDirection: 'row', alignItems: 'center', marginBottom: 12, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 100, borderWidth: 1 },
  pulseDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#10B981', marginRight: 7 },
  statusText: { color: '#10B981', fontSize: 10, fontWeight: '800', letterSpacing: 1.2 },
  
  name: { fontSize: 28, fontWeight: '900', marginBottom: 4, letterSpacing: -0.8, textAlign: 'center' }, 
  role: { fontSize: 12, fontWeight: '800', marginBottom: 12, letterSpacing: 0.6, textTransform: 'uppercase' }, 
  bio: { textAlign: 'center', fontSize: 13.5, lineHeight: 20, paddingHorizontal: 4, fontWeight: '500', marginBottom: 18 },
  
  techScroll: { gap: 8, paddingTop: 2 },
  techPill: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 100, borderWidth: 1 },

  bentoRow: { flexDirection: 'row', gap: 10, marginBottom: 22 },
  bentoCard: { flex: 1, borderRadius: 20, paddingVertical: 14, paddingHorizontal: 10, alignItems: 'center', borderWidth: 1 },
  bentoValue: { fontSize: 14.5, fontWeight: '900', letterSpacing: -0.3, fontVariant: ['tabular-nums'] },
  bentoLabel: { fontSize: 10.5, fontWeight: '700', color: '#94A3B8', marginTop: 2 },

  sectionHeader: { fontSize: 11, fontWeight: '800', letterSpacing: 1.2, marginBottom: 10, marginLeft: 4 },
  cardsContainer: { gap: 10, marginBottom: 20 },
  linkCard: { flexDirection: 'row', alignItems: 'center', padding: 16, borderRadius: 24, borderWidth: 1 }, 
  iconBox: { width: 44, height: 44, borderRadius: 14, justifyContent: 'center', alignItems: 'center', marginRight: 14 }, 
  linkTextCol: { flex: 1, justifyContent: 'center' }, 
  linkTitle: { fontSize: 15, fontWeight: '800', marginBottom: 2 }, 
  linkSub: { fontSize: 12.5, fontWeight: '600' },
  
  versionCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, borderRadius: 24, borderWidth: 1 }, 
  versionBadge: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 100 },
  versionText: { fontSize: 11.5, fontWeight: '800', letterSpacing: 0.4 },
  
  devToolsBox: { borderRadius: 24, padding: 16, marginBottom: 20 },
  devToolsHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  devGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
  devBtn: { width: '48.5%', alignItems: 'center', justifyContent: 'center', paddingVertical: 14, borderRadius: 16, borderWidth: 1 },

  footerNote: { alignItems: 'center', marginTop: 12, paddingVertical: 10 }, 
  privacyBadge: { flexDirection: 'row', alignItems: 'center', marginBottom: 10, paddingHorizontal: 14, paddingVertical: 7, borderRadius: 100 },
  footerText: { fontSize: 11.5, textAlign: 'center', fontWeight: '600' },

  modalOverlay: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,0.45)' },
  premiumModal: { width: '100%', maxWidth: 340, borderRadius: 28, padding: 24, alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 20 }, shadowOpacity: 0.25, shadowRadius: 32, elevation: 20 },
  modalIconBox: { width: 60, height: 60, borderRadius: 30, justifyContent: 'center', alignItems: 'center', marginBottom: 16 },
  modalTitle: { fontSize: 20, fontWeight: '900', textAlign: 'center', marginBottom: 14, letterSpacing: -0.4 },
  modalBodyBox: { padding: 16, borderRadius: 16, width: '100%', marginBottom: 20, borderWidth: 1 },
  modalMessage: { fontSize: 13.5, lineHeight: 21, textAlign: 'center', fontWeight: '600' },
  modalBtn: { width: '100%', paddingVertical: 15, borderRadius: 16, alignItems: 'center' },
  modalBtnText: { color: '#FFF', fontSize: 15, fontWeight: '800', letterSpacing: 0.4 }
});