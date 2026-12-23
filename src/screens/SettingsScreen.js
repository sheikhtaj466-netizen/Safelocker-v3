// File: src/screens/SettingsScreen.js
import React, { useState, useCallback, useRef, useEffect, useContext } from 'react';
import { 
  View, Text, StyleSheet, ScrollView, TouchableOpacity, 
  Switch, Modal, TextInput, ActivityIndicator, Platform, Animated, Pressable,
  KeyboardAvoidingView, Keyboard, TouchableWithoutFeedback, Alert
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'; 
import { Feather } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from '@react-navigation/native';
import * as ScreenCapture from 'expo-screen-capture';
import { CryptoEngine } from '../utils/cryptoEngine';
import * as LocalAuthentication from 'expo-local-authentication';
import * as Haptics from 'expo-haptics';
import { Share, Linking } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { BlurView } from 'expo-blur'; 
import AsyncStorage from '@react-native-async-storage/async-storage'; 
import Svg, { Circle } from 'react-native-svg';
import appConfig from '../../app.json';
import { ThemeContext } from '../ThemeContext'; 
import PremiumGuideModal from '../components/PremiumGuideModal';

import { 
  getActiveVaultKey, clearActiveVaultKey, getSettings, updateSetting, getRecoveryEmail, getMasterPin, saveMasterPin, 
  getRecoveryCode, saveRecoveryCode, getFakePin, saveFakePin, getEmailVerified, clearAllData,
  getSessionMode, getCurrentDeviceId, getSecurityState, updateSecurityState, clearSecurityState, logActivity,
  getLockProfile, saveLockProfile, getColorHistory, saveColorHistory
} from '../utils/storage';
import { clearFileStorageCache } from '../utils/fileStorage';
import { startSmartExport, startSmartRestore } from '../backupEngine/index';
import { sendPremiumTestMail } from '../utils/mailService'; 
import { StorageAccessFramework } from 'expo-file-system/legacy';

const API_BASE_URL = 'https://safelockers.sheikhtaj3010.workers.dev';
const APP_API_SECRET = process.env.EXPO_PUBLIC_API_SECRET || '';

const CURRENT_APP_VERSION = appConfig?.expo?.version || '3.0.1';
const OFFICIAL_PORTAL_URL = 'https://sheikhtaj466-netizen.github.io/Safelocker-v3';
const VERSION_CHECK_URLS = [
  `${OFFICIAL_PORTAL_URL}/version.json`,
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

const safeApiPost = async (endpoint, payload) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(`${API_BASE_URL}${endpoint}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        ...(APP_API_SECRET ? { 'X-SafeLocker-Key': APP_API_SECRET } : {})
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    clearTimeout(timer);
    const txt = await res.text();
    try { return JSON.parse(txt); }
    catch (e) { return { success: false, message: 'Unexpected server response.' }; }
  } catch (err) {
    clearTimeout(timer);
    throw new Error(err?.name === 'AbortError' ? 'Request timed out.' : 'Unable to reach security server.');
  }
};

// NATIVE MATH LOGIC: HSL to HEX
const hslToHex = (h, s, l) => {
  l /= 100;
  const a = s * Math.min(l, 1 - l) / 100;
  const f = n => {
    const k = (n + h / 30) % 12;
    const color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * color).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`.toUpperCase();
};

const SOFT_COLORS = [
  { name: 'Soft Purple', hex: '#E9E5FF', text: '#6C4EFF' }, { name: 'Soft Blue', hex: '#E3F2FD', text: '#1E88E5' },
  { name: 'Soft Green', hex: '#E6F7EC', text: '#16A34A' }, { name: 'Soft Pink', hex: '#FCE7F3', text: '#DB2777' },
  { name: 'Soft Yellow', hex: '#FFF7CC', text: '#CA8A04' }, { name: 'Soft Teal', hex: '#E0F7F4', text: '#0D9488' }
];

const GRADIENT_COLORS = [
  { name: 'Sunset Glow', hex: '#F97316', colors: ['#EC4899', '#F97316'] }, { name: 'Ocean Flow', hex: '#00BFA6', colors: ['#06B6D4', '#0D9488'] },
  { name: 'Midnight Depth', hex: '#6366F1', colors: ['#6366F1', '#6C4EFF'] }, { name: 'Forest Fresh', hex: '#22C55E', colors: ['#84CC16', '#16A34A'] }
];

const EXTENDED_PALETTE = [
  '#EF4444', '#F97316', '#F59E0B', '#EAB308', '#84CC16', '#22C55E', '#10B981', '#14B8A6', '#06B6D4', '#0EA5E9', '#3B82F6', '#6366F1',
  '#8B5CF6', '#A855F7', '#D946EF', '#EC4899', '#F43F5E', '#9F1239', '#7F1D1D', '#7C2D12', '#713F12', '#3F6212', '#14532D', '#064E3B',
  '#164E63', '#0C4A6E', '#1E3A8A', '#312E81', '#4C1D95', '#701A75', '#831843', '#0F172A', '#334155', '#64748B', '#94A3B8', '#CBD5E1'
];

// PREMIUM COLORS QUICK SELECT
const PREMIUM_5 = [
  { name: 'Lavender', hex: '#8B5CF6' },
  { name: 'Ocean', hex: '#0EA5E9' },
  { name: 'Emerald', hex: '#10B981' },
  { name: 'Amber', hex: '#F59E0B' },
  { name: 'Rose', hex: '#F43F5E' }
];

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const SmartInputBox = ({ value, setValue, inputRef, isDark, themeColors, isError, length = 6 }) => (
  <View style={[styles.otpContainer, { marginHorizontal: -10 }]}> 
    <Pressable style={[styles.otpPressableArea, { gap: 6 }]} onPress={() => { inputRef.current?.focus(); }}>
      {Array.from({ length }).map((_, index) => {
        const isActive = value.length === index;
        const isFilled = value.length > index;
        return (
          <View key={index} style={[styles.otpDigitBoxCompact, { 
            backgroundColor: isDark ? '#1E293B' : '#F1F5F9', 
            borderColor: isError ? '#EF4444' : (isActive ? themeColors?.primary : (isFilled ? themeColors?.primary + '50' : (isDark ? '#334155' : '#E2E8F0'))),
            borderWidth: isError || isActive ? 2 : 1,
            height: 55, // 🚀 Boxes bade aur clean lagenge
            borderRadius: 12
          }]}>
            <Text style={{ color: isError ? '#EF4444' : (isDark ? '#F8FAFC' : '#0F172A'), fontSize: 26, fontWeight: 'bold' }}>
              {value[index] || ''}
            </Text>
          </View>
        );
      })}
    </Pressable>
    <TextInput 
      ref={inputRef} style={[StyleSheet.absoluteFillObject, { opacity: 0 }]} keyboardType="number-pad" autoCapitalize="none"
      maxLength={length} value={value} onChangeText={setValue} caretHidden={true} autoCorrect={false} blurOnSubmit={false}
    />
  </View>
);

export default function SettingsScreen({ navigation }) {
  const { isDark, toggleTheme, accentName, changeAccentColor, themeColors } = useContext(ThemeContext);
  const primaryColor = themeColors?.primary || '#12C7B2'; 
  const [showShareAppModal, setShowShareAppModal] = useState(false);
  const [isAppCopied, setIsAppCopied] = useState(false);

  const DISPLAY_APP_LINK = "sheikhtaj466-netizen.github.io/Safelocker-v3";
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [updateCheckStatus, setUpdateCheckStatus] = useState(null); // null | 'latest' | 'available'
  const [manualUpdateModal, setManualUpdateModal] = useState(null);

  const handleShareAppNative = async () => {
      try {
          global.ignoreBackgroundLock = true;
          await Share.share({
              message: `🔒 Check out SafeLocker v${CURRENT_APP_VERSION}! The military-grade offline vault to secure your passwords, photos, and files:\n\n${OFFICIAL_PORTAL_URL}`,
              title: `Download SafeLocker v${CURRENT_APP_VERSION}`
          });
          setTimeout(() => { global.ignoreBackgroundLock = false; }, 1500);
      } catch (error) { global.ignoreBackgroundLock = false; }
  };

  const handleCopyAppLink = async () => {
      await Clipboard.setStringAsync(OFFICIAL_PORTAL_URL);
      setIsAppCopied(true);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setTimeout(() => setIsAppCopied(false), 2000);
  };

  const handleOpenAppWeb = (customUrl = OFFICIAL_PORTAL_URL) => {
      global.ignoreBackgroundLock = true;
      Linking.openURL(customUrl || OFFICIAL_PORTAL_URL).catch(() => {
          showToast("Failed to open browser", "alert-triangle", "#EF4444");
      }).finally(() => {
          setTimeout(() => { global.ignoreBackgroundLock = false; }, 1500);
      });
  };

  const handleCheckForUpdates = async () => {
      if (isCheckingUpdate) return;
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      setIsCheckingUpdate(true);

      let data = null;
      let lastErrorType = 'NETWORK';

      for (const baseUrl of VERSION_CHECK_URLS) {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 6000);
          try {
              const res = await fetch(`${baseUrl}?t=${Date.now()}`, {
                  headers: { 'Cache-Control': 'no-cache' },
                  signal: controller.signal,
              });
              clearTimeout(timeoutId);

              if (!res.ok) {
                  lastErrorType = res.status === 404 ? 'NOT_FOUND' : 'SERVER';
                  continue;
              }

              const parsed = await res.json();
              if (parsed?.latestVersion) {
                  data = parsed;
                  break;
              }
              lastErrorType = 'INVALID';
          } catch (err) {
              clearTimeout(timeoutId);
              lastErrorType = err?.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK';
          }
      }

      setIsCheckingUpdate(false);

      if (!data) {
          if (lastErrorType === 'NOT_FOUND') {
              showToast('Update file not published on server yet.', 'alert-circle', '#F59E0B');
          } else if (lastErrorType === 'TIMEOUT') {
              showToast('Update check timed out. Try again.', 'clock', '#F59E0B');
          } else if (lastErrorType === 'SERVER' || lastErrorType === 'INVALID') {
              showToast('Update server error. Please try again later.', 'alert-triangle', '#F59E0B');
          } else {
              showToast('No internet connection to check updates.', 'wifi-off', '#F59E0B');
          }
          return;
      }

      if (isNewerVersion(data.latestVersion, CURRENT_APP_VERSION)) {
          setUpdateCheckStatus('available');
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          setManualUpdateModal({
              latestVersion: String(data.latestVersion),
              downloadUrl: data.downloadUrl || OFFICIAL_PORTAL_URL,
              notes: Array.isArray(data.notes) ? data.notes : [],
          });
      } else {
          setUpdateCheckStatus('latest');
          showToast(`You're on the latest version (v${CURRENT_APP_VERSION})`, 'check-circle', '#10B981');
      }
  };
  const insets = useSafeAreaInsets();
  const [guideModalVisible, setGuideModalVisible] = useState(false);
  const [guideType, setGuideType] = useState('export');

  const [settings, setSettings] = useState(null); 
  const [emailStatus, setEmailStatus] = useState('unverified');
  const [fakePinStatus, setFakePinStatus] = useState('unverified');
  const [isLimited, setIsLimited] = useState(false);
  const [lockProfileState, setLockProfileState] = useState('BIO_OR_PIN');
  // 🔥 BACKUP FLOW: EXPORT & IMPORT STATES
  const [showImportWarning, setShowImportWarning] = useState(false);
  const [showEmailRequiredModal, setShowEmailRequiredModal] = useState(false); 
  const [showAttachmentWarningModal, setShowAttachmentWarningModal] = useState(false); // 🚀 NAYA STATE ADDED
  const [exportModal, setExportModal] = useState(false); 
  const [securityScore, setSecurityScore] = useState(0);
  const [showAllPrivacy, setShowAllPrivacy] = useState(false);
  const strokeDashoffset = useRef(new Animated.Value(2 * Math.PI * 24)).current; 
  const scrollY = useRef(new Animated.Value(0)).current;

  const [breakdownModal, setBreakdownModal] = useState(false); 
  const [colorPickerModal, setColorPickerModal] = useState(false);
  const [livePreviewColor, setLivePreviewColor] = useState(themeColors?.primary);
  const [livePreviewName, setLivePreviewName] = useState(accentName);
  const [recentColors, setRecentColors] = useState([]);
  const [autoColorMode, setAutoColorMode] = useState(false);
  const [showCustomPicker, setShowCustomPicker] = useState(false);
  const [customHex, setCustomHex] = useState(themeColors?.primary); 

  // Hue Slider States
  const [isColorDragging, setIsColorDragging] = useState(false);
  const [hueBarWidth, setHueBarWidth] = useState(1);
  const [currentHue, setCurrentHue] = useState(260);

  const [pinModal, setPinModal] = useState(false);
  const [fakePinActionModal, setFakePinActionModal] = useState(false);
  const [fakePinModal, setFakePinModal] = useState(false);

  const [recoveryModal, setRecoveryModal] = useState(false);
  const [createRecoveryModal, setCreateRecoveryModal] = useState(false);
  const [customRecoveryCode, setCustomRecoveryCode] = useState('');
  const [recoveryCodeState, setRecoveryCodeState] = useState('');
  
  const [timerModal, setTimerModal] = useState(false);
  const [lockProfileModal, setLockProfileModal] = useState(false);
  const timerOptions = ['30 sec', '1 min', '2 min', '5 min', '10 min'];

  // 🔥 BACKUP EXPORT & IMPORT STATES
    const [isExportMinimized, setIsExportMinimized] = useState(false);
  const [isImportMinimized, setIsImportMinimized] = useState(false);
  const [isExporting, setIsExporting] = useState(false); 
  const [exportStats, setExportStats] = useState({ status: '', copiedFiles: 0, totalFiles: 0, copiedMB: 0, totalMB: 0, percent: 0 });
  const [exportSuccessData, setExportSuccessData] = useState(null);
  const [exportDestUri, setExportDestUri] = useState(null);
  const [exportDestName, setExportDestName] = useState(null);

  // 🚀 BLUEPRINT: Naye Premium UI ke flow states
  const [exportStep, setExportStep] = useState('INFO'); 
  const [backupSecretKey, setBackupSecretKey] = useState('');
  
  const [restoreSecretKeyInput, setRestoreSecretKeyInput] = useState('');
  const [restoreMethod, setRestoreMethod] = useState(null); 
  const [restoreMode, setRestoreMode] = useState('REPLACE'); 

  const generateStrongKey = () => {
      const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
      let key = '';
      for(let i=0; i<16; i++) {
          if(i > 0 && i % 4 === 0) key += '-';
          key += chars.charAt(Math.floor(Math.random() * chars.length));
      }
      setBackupSecretKey(key);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const handleSelectExportDestination = async () => {
    try {
      global.ignoreBackgroundLock = true;
      const permissions = await StorageAccessFramework.requestDirectoryPermissionsAsync();
      if (permissions.granted) {
        setExportDestUri(permissions.directoryUri);
        setExportDestName("Selected Folder");
      }
    } catch (e) { console.log(e); }
    
    // 🚀 FIX: App background se wapas aane par lock na ho, isliye 1 sec ka delay diya
    setTimeout(() => { global.ignoreBackgroundLock = false; }, 1000);
  };

  const [importModal, setImportModal] = useState(false);
  const [backupFileObj, setBackupFileObj] = useState(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzerStepText, setAnalyzerStepText] = useState('Checking backup...');
  const [importStep, setImportStep] = useState('INFO'); 
  const [importLinkedEmail, setImportLinkedEmail] = useState(null);
  const [maskedImportEmail, setMaskedImportEmail] = useState(null);
  const [importOtp, setImportOtp] = useState('');
  const [isImportLoading, setIsImportLoading] = useState(false);
  const [importStats, setImportStats] = useState({ status: '', copiedFiles: 0, totalFiles: 0, copiedMB: 0, totalMB: 0, percent: 0 });
  const importOtpInputRef = useRef(null);

  const [pendingAction, setPendingAction] = useState(null); 
  const [showRestartModal, setShowRestartModal] = useState(false);
  const [emailRecoveryModal, setEmailRecoveryModal] = useState(false);
  const [recoveryEmailInput, setRecoveryEmailInput] = useState('');
  const [recoveryOtpInput, setRecoveryOtpInput] = useState('');
  const [emailRecoveryStep, setEmailRecoveryStep] = useState(1); 
  const [isEmailRecovering, setIsEmailRecovering] = useState(false);
  const [otpCooldown, setOtpCooldown] = useState(0); 
  
  const [rawEmail, setRawEmail] = useState(''); 
  const [maskedEmail, setMaskedEmail] = useState(''); 
  const [isTestingMail, setIsTestingMail] = useState(false); 

  const [securityState, setSecurityState] = useState({ attemptCount: 0, blockUntil: 0 });
  const [lockoutTimeLeft, setLockoutTimeLeft] = useState(0);
  
  const [smartErrorVisible, setSmartErrorVisible] = useState(false);
  const [smartErrorMessage, setSmartErrorMessage] = useState('');
  const [smartErrorTitle, setSmartErrorTitle] = useState('Error');
  const [smartErrorOptions, setSmartErrorOptions] = useState({ targetModal: null, isLockout: false, isMissingHash: false });
  
  const errorScale = useRef(new Animated.Value(0.9)).current;
  const shakeAnim = useRef(new Animated.Value(0)).current;
  const lockWasOnRef = useRef(false);

  const toastTranslateY = useRef(new Animated.Value(100)).current;
  const toastOpacity = useRef(new Animated.Value(0)).current;
  const toastTimerRef = useRef(null);
  const [toastData, setToastData] = useState({ visible: false, message: '', icon: 'check-circle', color: primaryColor });
  const [showRestoreInstructions, setShowRestoreInstructions] = useState(false);

  const [resetStep, setResetStep] = useState(0); 
  const [isWiping, setIsWiping] = useState(false);
  const [wipeStatusText, setWipeStatusText] = useState('');
  const successAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    return () => { if (toastTimerRef.current) clearTimeout(toastTimerRef.current); };
  }, []);

  // Masking Helper Function
  const maskEmailString = (emailStr) => {
    if (!emailStr) return '';
    const parts = emailStr.split('@');
    if (parts.length === 2 && parts[0].length >= 3) {
       return `${parts[0].substring(0, 3)}****@${parts[1]}`;
    }
    return emailStr;
  };

  const showToast = (message, icon = 'check-circle', color = primaryColor) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToastData({ visible: true, message, icon, color });
    Haptics.notificationAsync(color === '#EF4444' ? Haptics.NotificationFeedbackType.Error : Haptics.NotificationFeedbackType.Success);
    Animated.parallel([
      Animated.spring(toastTranslateY, { toValue: 0, friction: 8, tension: 40, useNativeDriver: true }),
      Animated.timing(toastOpacity, { toValue: 1, duration: 200, useNativeDriver: true })
    ]).start();
    toastTimerRef.current = setTimeout(() => {
      Animated.parallel([
        Animated.timing(toastTranslateY, { toValue: 100, duration: 280, useNativeDriver: true }),
        Animated.timing(toastOpacity, { toValue: 0, duration: 220, useNativeDriver: true })
      ]).start(() => setToastData(prev => ({ ...prev, visible: false })));
    }, 2500); 
  };

  const triggerErrorShake = () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    Animated.sequence([
      Animated.timing(shakeAnim, { toValue: 10, duration: 50, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: -10, duration: 50, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: 10, duration: 50, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: 0, duration: 50, useNativeDriver: true })
    ]).start(); 
  };

  const showSmartError = (title, message, options = { targetModal: null, isLockout: false, isMissingHash: false }) => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    if (options.targetModal === 'PIN') setPinModal(false);
    if (options.targetModal === 'FAKE_PIN') setFakePinModal(false);
    if (options.targetModal === 'CREATE_RECOVERY') setCreateRecoveryModal(false);
    if (options.targetModal === 'IMPORT') setImportModal(false);
    if (options.targetModal === 'EMAIL_OTP') setEmailRecoveryModal(false);

    setSmartErrorTitle(title);
    setSmartErrorMessage(message);
    setSmartErrorOptions(options);
    setSmartErrorVisible(true);
    Animated.spring(errorScale, { toValue: 1, friction: 6, useNativeDriver: true }).start();
  };

  const closeSmartError = () => {
    Animated.timing(errorScale, { toValue: 0.8, duration: 150, useNativeDriver: true }).start(() => {
      setSmartErrorVisible(false);
      errorScale.setValue(0.9);
      const modal = smartErrorOptions.targetModal;
      if (modal === 'PIN') setTimeout(() => setPinModal(true), 150);
      if (modal === 'FAKE_PIN') setTimeout(() => setFakePinModal(true), 150);
      if (modal === 'CREATE_RECOVERY') setTimeout(() => setCreateRecoveryModal(true), 150);
      if (modal === 'IMPORT') setTimeout(() => setImportModal(true), 150);
      if (modal === 'EMAIL_OTP') setTimeout(() => setEmailRecoveryModal(true), 150);
    });
  };

  useFocusEffect(useCallback(() => { loadAllData(); global.activeFlow = 'NORMAL'; global.ignoreAppLock = false; }, []));
  useEffect(() => { return () => { restoreLockStateSafe(); }; }, []);
  useEffect(() => { let interval; if (otpCooldown > 0) interval = setInterval(() => { setOtpCooldown((prev) => prev - 1); }, 1000); return () => clearInterval(interval); }, [otpCooldown]);

  useEffect(() => { setLivePreviewColor(themeColors?.primary); }, [themeColors?.primary]);

  useEffect(() => {
    if (importStep === 'OTP' && importOtp.length === 6 && !isImportLoading) handleVerifyImportOTP();
  }, [importOtp]);

  useEffect(() => {
    let interval;
    if (securityState.blockUntil > 0) {
      interval = setInterval(() => {
        const now = Date.now();
        const left = Math.ceil((securityState.blockUntil - now) / 1000);
        if (left <= 0) {
          clearInterval(interval); setLockoutTimeLeft(0); clearSecurityState().then(() => setSecurityState({ attemptCount: 0, blockUntil: 0 }));
          if(smartErrorVisible && smartErrorOptions.isLockout) closeSmartError();
        } else { setLockoutTimeLeft(left); }
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [securityState.blockUntil, smartErrorVisible]);

  useEffect(() => {
    let score = 20; 
    if (settings?.fakePinEnabled || fakePinStatus !== 'unverified') score += 20;
    if (emailStatus === 'verified') score += 20;
    if (recoveryCodeState) score += 20;
    if (settings?.blockScreenshots) score += 20;

    if (score > 100) score = 100;
    setSecurityScore(score);
    
    const radius = 24;
    const circumference = 2 * Math.PI * radius;
    const offset = circumference - (score / 100) * circumference;
    
    Animated.spring(strokeDashoffset, { toValue: offset, friction: 8, tension: 40, useNativeDriver: false }).start();
  }, [settings, emailStatus, fakePinStatus, recoveryCodeState]);

  const loadAllData = async () => {
    // Purani installs me agar plaintext backup key save hui thi toh turant delete karo
    await AsyncStorage.removeItem('LAST_BACKUP_SECRET_KEY').catch(() => {});
    const s = await getSettings(); 
    const defaultSettings = { 
      blurRecents: true, motionEffects: true, autoLockTimer: '2 min',
      hidePasswords: false, blockScreenshots: false, autoBackupReset: true, backupChecksum: true
    };
    setSettings(s ? { ...defaultSettings, ...s } : defaultSettings);
    
    const mode = await getSessionMode(); setIsLimited(mode === 'LIMITED');
    const profile = await getLockProfile(); setLockProfileState(profile);
    if (s?.autoColorMode) setAutoColorMode(true);

    let email = await getRecoveryEmail();
    if (!email) email = await AsyncStorage.getItem('SAFEGALLERY_RECOVERY_EMAIL');
    if (!email) email = await AsyncStorage.getItem('RECOVERY_EMAIL');

    let verifiedStr = await AsyncStorage.getItem('SAFEGALLERY_EMAIL_VERIFIED');
    if (!verifiedStr) verifiedStr = await AsyncStorage.getItem('EMAIL_VERIFIED');
    let isVerified = (verifiedStr === 'true');

    if (isVerified && email) {
      setEmailStatus('verified');
      email = email.replace(/['"]+/g, '').trim(); 
      setRawEmail(email); 
      setMaskedEmail(maskEmailString(email));
    } 
    else if (email) setEmailStatus('pending'); 
    else setEmailStatus('unverified');
    
    const fPin = await getFakePin(); setFakePinStatus(fPin ? 'verified' : 'unverified');
    const secState = await getSecurityState(); setSecurityState(secState);
    const history = await getColorHistory(); setRecentColors(history);
    const code = await getRecoveryCode(); setRecoveryCodeState(code || '');

    if (s?.blockScreenshots) await ScreenCapture.preventScreenCaptureAsync(); else await ScreenCapture.allowScreenCaptureAsync();
  };

  const handleToggle = async (key, value) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setSettings(prev => ({ ...prev, [key]: value }));
    await updateSetting(key, value);
    
    if (key === 'darkMode') {
      if (typeof toggleTheme === 'function') toggleTheme(value); 
    }

    if (key === 'blockScreenshots') {
       value ? await ScreenCapture.preventScreenCaptureAsync() : await ScreenCapture.allowScreenCaptureAsync();
       showToast(`Screenshots ${value ? 'Blocked' : 'Allowed'}`, value ? 'shield' : 'smartphone');
       await logActivity('Settings', 'Privacy Changed', `Block screenshots set to ${value}`, 'INFO');
    }
  };

  const handleTriggerTestMail = async () => {
    if (emailStatus !== 'verified' || !rawEmail) {
      showToast('No verified email found.', 'alert-triangle', '#EF4444'); 
      return;
    }
    setIsTestingMail(true);
    try {
      const nowTime = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
      const data = await safeApiPost('/send-test-mail', {
        email: rawEmail,
        templateData: {
          subject: '✅ SafeLocker v3.0: Recovery Channel Operational',
          heading: 'Recovery Email Verified & Active',
          body: 'This is an official diagnostic message from SafeLocker v3.0 confirming that your linked recovery email is active.\n\nThis email channel is strictly used for Master PIN recovery OTPs and encrypted .slbackup verification codes.',
          statusBadge: 'Recovery Channel Active & Verified',
          context: `Source: Settings → Test Recovery Mail\nEncryption: AES-256 Zero-Knowledge\nTime: ${nowTime} IST`,
          footer: 'SafeLocker v3.0 Offline Security Vault'
        }
      });
      setIsTestingMail(false);

      if (data.success) {
        showToast('Verification mail sent to ' + maskedEmail, 'send', '#10B981');
        await logActivity('Security', 'RECOVERY_MAIL_TESTED', `Diagnostic email dispatched to ${maskedEmail}.`, 'WORKFLOW');
      } else {
        showToast(data.message || 'Recovery mail test failed.', 'alert-circle', '#EF4444');
      }
    } catch (e) {
      setIsTestingMail(false);
      showToast('Network error while sending test mail.', 'alert-circle', '#EF4444');
    }
  };

  const openColorPicker = () => { 
    setLivePreviewColor(themeColors?.primary || '#6C5CE7'); 
    setLivePreviewName(accentName || 'System Default'); 
    setCustomHex(themeColors?.primary || '#6C5CE7'); 
    setShowCustomPicker(false); 
    setColorPickerModal(true); 
  };
  
  const selectPreviewColor = (colorObj) => {
    Haptics.selectionAsync();
    // 🚀 BUG FIX: Soft colors me hamesha vibrant text color use karo taaki Light & Dark dono modes me button saaf dikhe!
    const finalColor = colorObj.text || colorObj.hex;
    setLivePreviewColor(finalColor); 
    setLivePreviewName(colorObj.name); 
    setCustomHex(finalColor); 
  };

  const handleSystemDefault = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy); 
    setAutoColorMode(false); 
    await handleToggle('autoColorMode', false);
    selectPreviewColor({ hex: '#6C5CE7', name: 'System Default' });
  };

  const handleHexInput = (text) => {
    let formatted = text.replace(/[^0-9A-Fa-f#]/g, '').toUpperCase();
    if (!formatted.startsWith('#')) formatted = '#' + formatted.replace(/#/g, '');
    if (formatted.length > 7) formatted = formatted.substring(0, 7);
    setCustomHex(formatted);
    if (formatted.length === 7 && /^#([0-9A-F]{6})$/i.test(formatted)) { 
      selectPreviewColor({ hex: formatted, name: 'Custom HEX' }); 
    }
  };

  const handleHueTouch = (e) => {
    const safeWidth = Math.max(1, hueBarWidth);
    const x = Math.max(0, Math.min(e.nativeEvent.locationX, safeWidth));
    const h = (x / safeWidth) * 360;
    setCurrentHue(h);
    const newHex = hslToHex(h, 90, 52);
    setCustomHex(newHex);
    setLivePreviewColor(newHex);
    setLivePreviewName('Custom Hue');
  };

  const handleTimeBasedToggle = async (val) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); setAutoColorMode(val); await handleToggle('autoColorMode', val);
    if (val) {
       const hr = new Date().getHours(); let newColor = '#6366F1'; let cName = 'Night Mode';
       if (hr >= 6 && hr < 12) { newColor = '#1E88E5'; cName = 'Morning Blue'; }
       else if (hr >= 12 && hr < 17) { newColor = '#0D9488'; cName = 'Afternoon Teal'; }
       else if (hr >= 17 && hr < 20) { newColor = '#F97316'; cName = 'Evening Orange'; }
       setLivePreviewColor(newColor); setLivePreviewName(cName); setCustomHex(newColor);
    }
  };

  const applySelectedTheme = async () => {
    try {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await changeAccentColor(livePreviewName, livePreviewColor);
      try {
        const newHistory = await saveColorHistory(livePreviewColor);
        if (newHistory) setRecentColors(newHistory);
      } catch (e) {}
      setColorPickerModal(false);
      showToast(`Theme changed to ${livePreviewName}`, 'aperture', livePreviewColor);
    } catch (error) { setColorPickerModal(false); }
  };

  const handleLockProfileChange = async (mode) => {
    if (mode === 'BIO_OR_PIN' || mode === 'DUAL') {
      const hasHardware = await LocalAuthentication.hasHardwareAsync(); const isEnrolled = await LocalAuthentication.isEnrolledAsync();
      if (!hasHardware || !isEnrolled) return showSmartError("Not Supported", "No Biometric hardware found on this device.");
      const auth = await LocalAuthentication.authenticateAsync({ promptMessage: 'Authenticate to verify setup', fallbackLabel: 'Use PIN' });
      if (!auth.success) return;
    }
    await saveLockProfile(mode); setLockProfileState(mode); setLockProfileModal(false);
    showToast('Security Profile Updated', 'shield');
  };
  const getProfileDisplayName = (mode) => mode === 'PIN' ? 'PIN Only' : mode === 'DUAL' ? 'Dual Mode (PIN + Bio)' : 'Biometric or PIN';

  const openFakePinMenu = () => fakePinStatus === 'verified' ? setFakePinActionModal(true) : setFakePinModal(true); 
  const disableFakePin = async () => { 
    await saveFakePin(''); setFakePinStatus('unverified'); setFakePinActionModal(false); 
    showToast('Decoy Mode Disabled', 'x-circle', '#EF4444');
  };

  const openRecoveryCode = async () => { let code = await getRecoveryCode(); if (!code) { setCustomRecoveryCode(''); setCreateRecoveryModal(true); } else { setRecoveryCodeState(code); setRecoveryModal(true); } };
  const saveCustomRecoveryCode = async () => {
    if (!/^\d{4,6}$/.test(customRecoveryCode)) return showSmartError("Invalid", "Recovery code must be 4 to 6 digits numeric.", {targetModal: 'CREATE_RECOVERY'});
    await saveRecoveryCode(customRecoveryCode); 
    setCreateRecoveryModal(false); setRecoveryCodeState(customRecoveryCode); setRecoveryModal(true); 
  };
  const copyCode = async () => { 
    await Clipboard.setStringAsync(recoveryCodeState); 
    showToast('Code Copied Securely', 'copy'); 
  };

  const restoreLockStateSafe = async () => { 
    if (lockWasOnRef.current) { await updateSetting('lockOnExit', true); lockWasOnRef.current = false; } 
    global.activeFlow = 'NORMAL'; global.ignoreAppLock = false; global.isAuthenticating = false;
  };


  const startSecureExport = async () => {
    try {
      const hasHardware = await LocalAuthentication.hasHardwareAsync(); const isEnrolled = await LocalAuthentication.isEnrolledAsync();
      if (hasHardware && isEnrolled) { 
        const auth = await LocalAuthentication.authenticateAsync({ promptMessage: 'Verify identity to Export Backup', fallbackLabel: 'Use PIN' }); 
        if (!auth.success) return; 
      }
      await executeExportCore();
    } catch(e) { setExportModal(false); showSmartError("Export Failed", "Something went wrong."); }
  };

    const executeExportCore = async () => {
    try {
      setExportStep('EXPORTING'); setIsExporting(true); setExportSuccessData(null); 
      setExportStats({ status: 'Starting...', copiedFiles: 0, totalFiles: 0, copiedMB: 0, totalMB: 0, percent: 0 });
      global.activeFlow = 'IMPORT_FLOW'; 
      await new Promise(resolve => setTimeout(resolve, 50)); 
      
      const salt = CryptoEngine.generateBackupSalt();
      const backupKeyHex = CryptoEngine.deriveBackupKey(backupSecretKey, salt);

            let emailProtectedKey = null;
      if (rawEmail) {
          const emailKeyHex = CryptoEngine.deriveBackupKey(rawEmail.toLowerCase().trim(), salt);
          const rawEncryptedKey = CryptoEngine.encryptFileChunk(backupSecretKey, emailKeyHex, salt);
          emailProtectedKey = typeof rawEncryptedKey === 'string' ? rawEncryptedKey : JSON.stringify(rawEncryptedKey);
      }

            let lastExportUiUpdate = 0;
      const result = await startSmartExport(exportDestUri, (stats) => {
          const now = Date.now();
          if (now - lastExportUiUpdate > 1200 || stats.percent >= 100) {
              lastExportUiUpdate = now;
              setExportStats(stats);
          }
      }, backupKeyHex, salt, emailProtectedKey); 
      
      if (result && result.success) { 
        setExportSuccessData(result); setIsExporting(false); setIsExportMinimized(false); setExportModal(true); 
        try { await updateSetting('lastExportDate', new Date().toISOString()); loadAllData(); } catch(e){}
      } else {
        setIsExporting(false); setExportModal(false); setIsExportMinimized(false);
        setExportStep('INFO'); // 🚀 FIX: Error aane par state Reset kar di
        if (result && !result.cancelled && result.message) showSmartError("Export Failed", result.message);
      }
      setTimeout(() => { restoreLockStateSafe(); }, 1000);
    } catch (e) { 
      setIsExporting(false); setExportModal(false); setIsExportMinimized(false);
      await restoreLockStateSafe();
      setExportStep('INFO'); // 🚀 FIX: Error aane par state Reset kar di
      showSmartError("Export Failed", "Something went wrong."); 
    }
  };

  // 🔥 BACKUP FLOW: EXPORT
  const handleExportPreCheck = async () => {
    if (isLimited) return showSmartError("Action Disabled", "Export is disabled in Limited Access Mode.");
    if (isExporting || isExportMinimized || exportStep === 'EXPORTING') {
        setIsExportMinimized(false); setExportModal(true); return;
    }
    const isEmailVerified = await getEmailVerified(); 
    if (!isEmailVerified) return setShowEmailRequiredModal(true);
    
    const s = await getSettings(); setPendingAction('EXPORT'); 
    if (s?.lockOnExit && !lockWasOnRef.current) { setShowImportWarning(true); } 
    else { setGuideType('export'); setGuideModalVisible(true); }
  };
  
  // 🔥 BACKUP FLOW: IMPORT
  const handleImportPreCheck = async () => { 
      if (importStep === 'IMPORTING' || isImportMinimized) {
          setIsImportMinimized(false); setImportModal(true); return;
      }
      const s = await getSettings(); setPendingAction('IMPORT'); 
      if (s?.lockOnExit && !lockWasOnRef.current) { setShowImportWarning(true); } 
      else { executeFilePick(); }
  };
  
  const handleDisableAndContinueFlow = async () => { 
    await updateSetting('lockOnExit', false); const s = await getSettings(); setSettings(s); lockWasOnRef.current = true; setShowImportWarning(false); 
    if (pendingAction === 'EXPORT') setExportModal(true); else if (pendingAction === 'RESET') setResetStep(1); else executeFilePick(); 
  };

  const executeFilePick = async () => {
    try {
      global.activeFlow = 'IMPORT_FLOW'; setIsAnalyzing(true); setAnalyzerStepText('Selecting Backup File...');
      let result;
      try {
        global.ignoreBackgroundLock = true;
        const DocumentPicker = require('expo-document-picker');
        result = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
      } finally {
        setTimeout(() => { global.ignoreBackgroundLock = false; }, 1500);
      }

      if (result.canceled || !result.assets) { setIsAnalyzing(false); await restoreLockStateSafe(); return; }

      const pickedAsset = result.assets[0];
      const pickedName = String(pickedAsset.name || '').toLowerCase();
      if (pickedName && !pickedName.endsWith('.slbackup') && !pickedName.endsWith('.bak')) {
          setIsAnalyzing(false); await restoreLockStateSafe();
          showSmartError("Invalid File", "Please select a valid .slbackup file.", { targetModal: null }); return;
      }

      const fileUri = pickedAsset.uri; setAnalyzerStepText('Verifying Blueprint...');
      const FileSystem = require('expo-file-system/legacy');
      const CryptoJS = require('crypto-js');
      
      const chunkB64 = await FileSystem.readAsStringAsync(fileUri, { encoding: FileSystem.EncodingType.Base64, position: 0, length: 100 * 1024 });
      const words = CryptoJS.enc.Base64.parse(chunkB64);
      const headChunk = CryptoJS.enc.Utf8.stringify(words);
      const lines = headChunk.split('\n');

      if (!lines[0].startsWith('METADATA::')) {
          setIsAnalyzing(false); await restoreLockStateSafe(); 
          showSmartError("Corrupted Backup", "Invalid file. .slbackup format not detected.", {targetModal: null}); return;
      }

      const metadataStr = lines[0].replace('METADATA::', '');
      const metadata = JSON.parse(metadataStr);

      const adaptedPayload = {
          createdTime: metadata.createdAt || new Date().toISOString(),
          totalImages: metadata.totalFiles || 0,
          totalFolders: metadata.backupVersion ? `v${metadata.backupVersion}` : 'Unknown', 
          totalSizeBytes: metadata.totalSizeBytes || 0,
          linkedEmail: metadata.linkedEmail || null,
          salt: metadata.salt || null,
          emailProtectedKey: metadata.emailProtectedKey || null 
      };
      
      setBackupFileObj({ folderUri: fileUri, payload: adaptedPayload }); 
      setImportOtp(''); setRestoreSecretKeyInput(''); setRestoreMethod(null);
      
      if (adaptedPayload.linkedEmail || rawEmail) {
          setImportLinkedEmail(adaptedPayload.linkedEmail || rawEmail);
          setMaskedImportEmail(maskEmailString(adaptedPayload.linkedEmail || rawEmail));
      } else {
          setImportLinkedEmail(null); setMaskedImportEmail(null);
      }
      setImportStep('INFO');
      
      await new Promise(resolve => setTimeout(resolve, 800)); setIsAnalyzing(false); setImportModal(true); 
    } catch (error) {
      setIsAnalyzing(false); await restoreLockStateSafe(); showSmartError("Import Error", "Unable to open the file.", {targetModal: null});
    }
  };

  const handleSendImportOTP = async () => {
    if (!importLinkedEmail) return;
    setIsImportLoading(true);
    try {
      const data = await safeApiPost('/send-otp', { email: importLinkedEmail, otpType: 'VERIFY_EMAIL' });
      setIsImportLoading(false);
      if (data.success) {
        setImportStep('OTP'); Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); setTimeout(() => importOtpInputRef.current?.focus(), 500);
      } else {
        showSmartError('OTP Error', data.message || 'Could not send verification code.', { targetModal: 'IMPORT' });
      }
    } catch (e) {
      setIsImportLoading(false);
      showSmartError('Network Error', 'Unable to reach security server. Please check your internet connection.', { targetModal: 'IMPORT' });
    }
  };

  // 🚀 SMART CHECK: Agar vault khali hai, toh "Replace/Merge" popup mat dikhao!
  const checkAndProceedToRestore = async () => {
      let hasData = false;
      try {
          const db = require('../utils/database').getDB();
          const files = db.getAllSync('SELECT id FROM files LIMIT 1') || [];
          const entries = db.getAllSync('SELECT id FROM entries LIMIT 1') || [];

          const storagePhotos = await AsyncStorage.getItem('SAFEGALLERY_PHOTOS');
          const parsedPhotos = storagePhotos ? JSON.parse(storagePhotos) : [];

          if (files.length > 0 || entries.length > 0 || parsedPhotos.length > 0) {
              hasData = true;
          }
      } catch(e){}

      if (hasData) {
          setImportStep('MODE');
      } else {
          setRestoreMode('REPLACE'); // Khali me directly replace maaro
          executeDecryption();
      }
  };

  const handleVerifyImportOTP = async () => {
    Keyboard.dismiss(); setIsImportLoading(true);
    try {
      const data = await safeApiPost('/verify-otp', { email: importLinkedEmail, otp: importOtp, otpType: 'VERIFY_EMAIL' });
      setIsImportLoading(false);
      if (data.success) { 
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); 
        checkAndProceedToRestore(); 
      } else { 
        setImportOtp(''); triggerErrorShake(); setTimeout(() => importOtpInputRef.current?.focus(), 500); 
      }
    } catch (e) { setIsImportLoading(false); setImportOtp(''); triggerErrorShake(); }
  };

  const executeDecryption = async () => {
    setImportStep('IMPORTING'); 
    setImportStats({ status: 'Starting...', copiedFiles: 0, totalFiles: 0, copiedMB: 0, totalMB: 0, percent: 0 });
    
    let backupKeyHex = null;
    const salt = backupFileObj.payload.salt || ''; 
    
    if (restoreMethod === 'KEY') {
        backupKeyHex = CryptoEngine.deriveBackupKey(restoreSecretKeyInput, salt);
    } else {
        const protectedKey = backupFileObj.payload.emailProtectedKey;
        if (protectedKey && importLinkedEmail) {
             const emailKeyHex = CryptoEngine.deriveBackupKey(importLinkedEmail.toLowerCase().trim(), salt);
             try {
                 const recoveredSecretKey = CryptoEngine.decryptFileChunk(protectedKey, emailKeyHex, salt);
                 if (recoveredSecretKey) { backupKeyHex = CryptoEngine.deriveBackupKey(recoveredSecretKey, salt); } 
                 else throw new Error();
             } catch(e) {
                 setImportModal(false); 
                 setImportStep('INFO'); // 🚀 FIX: OTP fail hone par Reset kar diya
                 showSmartError("Restore Failed", "Could not recover key via OTP. Please use Secret Key.", {targetModal: null}); return;
             }
        } else {
             setImportModal(false); 
             setImportStep('INFO'); // 🚀 FIX: Reset kar diya
             showSmartError("Restore Failed", "This backup does not have Email Recovery configured.", {targetModal: null}); return;
        }
    }

    await new Promise(resolve => setTimeout(resolve, 50)); 
    let lastUiUpdate = 0;
    const result = await startSmartRestore(backupFileObj.folderUri, (stats) => {
      const now = Date.now();
      // Minimize hone par har 1.2 second me sirf 1 baar update karega, jisse app bilkul lag nahi hoga!
      if (now - lastUiUpdate > 1200 || stats.percent >= 100) {
        lastUiUpdate = now;
        setImportStats(stats);
      }
    }, backupKeyHex, restoreMode);
    
    if (result.success) { 
      setImportModal(false); 
      setIsImportMinimized(false);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); 
      setShowRestartModal(true); 
    } else { 
      setImportModal(false); 
      setIsImportMinimized(false);
      setImportStep('INFO'); 
      showSmartError("Restore Failed", result.message || "Invalid Secret Key.", {targetModal: null}); 
    }
  };
  
  const handleResetPreCheck = async () => {
    if (emailStatus !== 'verified') {
      return showSmartError("Email Required", "You must link a recovery email before resetting to ensure a secure backup can be sent.");
    }
    const s = await getSettings(); setPendingAction('RESET');
    if (s?.lockOnExit && !lockWasOnRef.current) { setShowImportWarning(true); } else { setResetStep(1); }
  };

  const executePremiumWipe = async () => {
    const hasHardware = await LocalAuthentication.hasHardwareAsync(); 
    const isEnrolled = await LocalAuthentication.isEnrolledAsync();
    if (hasHardware && isEnrolled) {
      const auth = await LocalAuthentication.authenticateAsync({ promptMessage: 'Verify identity to permanently DESTROY Vault', fallbackLabel: 'Use Device PIN' });
      if (!auth.success) { return showToast("Wipe Cancelled", "x-circle", "#EF4444"); }
    }
    setIsWiping(true); setResetStep(2); setWipeStatusText('Erasing device data...'); 
    
    // 🚀 MAGIC FIX: Let the red erase loader appear instantly
    await new Promise(resolve => setTimeout(resolve, 50)); 
    
    try {
      await clearAllData();
      clearFileStorageCache();
      setIsWiping(false); setResetStep(3); Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Animated.spring(successAnim, { toValue: 1, friction: 5, tension: 40, useNativeDriver: true }).start();
    } catch (e) { 
      setIsWiping(false); setResetStep(0); showSmartError("Wipe Failed", "Something went wrong during the secure wipe process."); 
    }
  };

  const SettingRow = ({ icon, title, subtitle, type = 'chevron', value, onPress, state, onToggle, theme = 'security', isLast, isDangerBox, disableInLimited = false, requiredBadge = false, isLoading = false }) => {
    const bgIconColor = isDark ? '#1E293B' : (primaryColor + '15'); 
    const iconColor = primaryColor;          
    const handlePress = () => {
      if (isLoading) return;
      if (isLimited && disableInLimited) {
        showToast("Disabled in Decoy Mode", "shield-off", '#EF4444'); return;
      }
      if (type === 'toggle' && onToggle) onToggle(!state); else if(onPress) onPress();
    };
    return (
      <TouchableOpacity 
        style={[styles.row, !isLast && { borderBottomColor: isDark ? '#1E293B' : '#F1F5F9', borderBottomWidth: 1 }, isDangerBox && [styles.dangerBox, isDark && { backgroundColor: '#3D2A2A', borderColor: '#FF4D4D' }], (isLimited && disableInLimited) && { opacity: 0.4 }]} 
        activeOpacity={(isLimited && disableInLimited) || type==='toggle' ? 1 : 0.7} 
        onPress={handlePress}
      >
        <View style={styles.rowLeft}>
          <View style={[styles.iconBox, { backgroundColor: bgIconColor }]}><Feather name={icon} size={20} color={iconColor} /></View>
          <View style={{ flex: 1, paddingRight: 10, justifyContent: 'center' }}>
            <Text style={[styles.rowTitle, { color: isDark ? '#F8FAFC' : '#0F172A' }, isDangerBox && { color: '#EF4444' }]} numberOfLines={1}>{title}</Text>
            {subtitle && <Text style={[styles.rowSub, { color: isDark ? '#94A3B8' : '#64748B' }]} numberOfLines={1}>{subtitle}</Text>}
          </View>
        </View>
        <View style={styles.rowRight}>
          {isLoading ? (
            <ActivityIndicator size="small" color={iconColor} />
          ) : (
            <>
              {requiredBadge && <View style={[styles.badge, { backgroundColor: isDark ? '#1E293B' : '#ECFDF5' }]}><Text style={[styles.badgeText, { color: '#10B981' }]}>Required</Text></View>}
              {value === 'verified' && !requiredBadge && <View style={[styles.badge, { backgroundColor: isDark ? '#064E3B' : '#EAFBF3' }]}><Text style={[styles.badgeText, { color: '#2ECC71' }]}>Set</Text></View>}
              {value === 'unverified' && !requiredBadge && <View style={[styles.badge, { backgroundColor: isDark ? '#450A0A' : '#FFEAEA' }]}><Text style={[styles.badgeText, { color: '#EF4444' }]}>Not set</Text></View>}
              {value === 'pending' && !requiredBadge && <View style={[styles.badge, { backgroundColor: isDark ? '#422006' : '#FFF4EA' }]}><Text style={[styles.badgeText, { color: '#F39C12' }]}>Verify</Text></View>}
              {value === 'Active' && !requiredBadge && <View style={[styles.badge, { backgroundColor: isDark ? '#064E3B' : '#EAFBF3' }]}><Text style={[styles.badgeText, { color: '#2ECC71' }]}>Active</Text></View>}
              {value === 'Update' && !requiredBadge && <View style={[styles.badge, { backgroundColor: isDark ? 'rgba(16, 185, 129, 0.16)' : '#ECFDF5' }]}><Text style={[styles.badgeText, { color: '#10B981' }]}>Update</Text></View>}
              {typeof value === 'string' && !['verified','unverified','pending','Active','Update'].includes(value) && <Text style={[styles.rowValue, { color: isDark ? '#94A3B8' : '#64748B' }]}>{value}</Text>}
              {type === 'chevron' && <Feather name="chevron-right" size={20} color={isDark ? '#475569' : '#CBD5E1'} />}
              {type === 'toggle' && <Switch trackColor={{ false: isDark ? "#334155" : "#E2E8F0", true: primaryColor + "80" }} thumbColor={state ? primaryColor : (isDark ? "#94A3B8" : "#FFFFFF")} onValueChange={handlePress} value={!!state} disabled={isLimited && disableInLimited} style={{ transform: [{ scale: 0.9 }] }} />}
            </>
          )}
        </View>
      </TouchableOpacity>
    );
  };

  if (!settings) return null;
  const headerOpacity = scrollY.interpolate({ inputRange: [140, 180], outputRange: [0, 1], extrapolate: 'clamp' });

  return (
    <>
    <View key={primaryColor} style={[styles.containerMain, { backgroundColor: isDark ? '#020617' : '#F8FAFC' }]}>
      
      {toastData.visible && (
        <Animated.View style={[styles.premiumToast, { transform: [{ translateY: toastTranslateY }], opacity: toastOpacity }]} pointerEvents="none">
           <Feather name={toastData.icon} size={18} color={toastData.color} style={{marginRight: 8}} />
           <Text style={styles.smartToastText}>{toastData.message}</Text>
        </Animated.View>
      )}

      {smartErrorVisible && (
        <View style={[StyleSheet.absoluteFill, { zIndex: 99999, elevation: 99999 }]}>
          <View style={styles.alertOverlayBg}>
            <Animated.View style={[styles.smartErrorCard, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1, transform: [{ scale: errorScale }] }]}>
              <View style={[styles.errorIconCircle, { backgroundColor: '#FEF2F2' }]}><Feather name="alert-triangle" size={32} color="#EF4444" /></View>
              <Text style={[styles.errorTitle, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>{smartErrorTitle}</Text>
              <Text style={[styles.errorDesc, { color: isDark ? '#94A3B8' : '#64748B' }]}>{smartErrorMessage}</Text>
              {smartErrorOptions.isLockout && <Text style={[styles.timerTextDisplay, { color: themeColors?.primary }]}>Try again in {lockoutTimeLeft}s</Text>}
              <View style={styles.errorActions}>
                <TouchableOpacity style={[styles.errorBtnPrimary, { backgroundColor: primaryColor }]} activeOpacity={0.8} onPress={closeSmartError} disabled={smartErrorOptions.isLockout && lockoutTimeLeft > 0}>
                  <View style={styles.errorBtnPrimaryGradient}><Text style={styles.errorBtnTryText}>{smartErrorOptions.isLockout ? (lockoutTimeLeft > 0 ? "Locked" : "Try Again") : "Got it"}</Text></View>
                </TouchableOpacity>
              </View>
            </Animated.View>
          </View>
        </View>
      )}

      <Animated.View pointerEvents="none" style={[styles.stickyHeader, { paddingTop: insets.top, opacity: headerOpacity, backgroundColor: isDark ? 'rgba(2, 6, 23, 0.85)' : 'rgba(255,255,255,0.85)' }]}>
        <BlurView intensity={40} tint={isDark ? "dark" : "light"} style={StyleSheet.absoluteFill} />
        <View style={styles.stickyHeaderContent}>
           <Text style={[styles.stickyTitle, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>Settings</Text>
           <View style={[styles.miniScorePill, { backgroundColor: securityScore > 80 ? '#10B981' + '20' : '#F59E0B' + '20' }]}>
              <Text style={{color: securityScore > 80 ? '#10B981' : '#F59E0B', fontWeight: '800', fontSize: 12}}>{securityScore}% Secure</Text>
           </View>
        </View>
      </Animated.View>

      {/* 🚀 MAIN FIX: paddingTop se extra 60 hata kar 10 kar diya taaki title perfect jagah pe aaye */}
      <Animated.ScrollView 
        contentContainerStyle={[styles.scrollContent, { paddingTop: insets.top + 10 }]} 
        showsVerticalScrollIndicator={false} bounces={false}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true })}
        scrollEventThrottle={16}
      >
        <Text style={[styles.headerTitleMain, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>Settings</Text>

        <TouchableOpacity style={[styles.heroCard, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1 }]} onPress={() => setBreakdownModal(true)}>
           <View style={styles.heroLeft}>
              <View style={{ width: 56, height: 56, justifyContent: 'center', alignItems: 'center' }}>
                 <Svg width="56" height="56" viewBox="0 0 56 56" style={{ position: 'absolute' }}>
                   <Circle cx="28" cy="28" r="24" stroke={isDark ? '#1E293B' : '#E2E8F0'} strokeWidth="4" fill="none" />
                   <AnimatedCircle 
                     cx="28" cy="28" r="24" stroke={securityScore > 80 ? '#10B981' : '#F59E0B'} strokeWidth="4" fill="none" 
                     strokeDasharray={`${2 * Math.PI * 24}`} strokeDashoffset={strokeDashoffset} strokeLinecap="round" 
                     originX="28" originY="28" rotation="-90"
                   />
                 </Svg>
                 <Text style={[styles.scoreRingText, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>{securityScore}</Text>
              </View>
              <View style={styles.heroTextContainer}>
                 <Text style={[styles.heroScoreText, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>{securityScore}/100 Score</Text>
                 <Text style={[styles.heroSubText, { color: securityScore > 80 ? '#10B981' : '#F59E0B' }]}>{securityScore > 80 ? 'Strong protection enabled' : 'Action recommended'}</Text>
              </View>
           </View>
           <Feather name="chevron-right" size={20} color={isDark ? '#475569' : '#CBD5E1'} />
        </TouchableOpacity>

        {securityScore < 100 && (
          <View style={[styles.wizardCard, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1 }]}>
            <Text style={[styles.wizardTitle, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>Setup Completion</Text>
            <View style={styles.wizardProgressBg}>
               <Animated.View style={[styles.wizardProgressFill, { backgroundColor: primaryColor, width: `${securityScore}%` }]} />
            </View>
            <View style={styles.wizardStepsRow}>
               <View style={styles.wizardStep}><Feather name="check-circle" size={14} color="#10B981" /><Text style={[styles.wizardStepText, {color: '#10B981'}]}>Master PIN</Text></View>
               <View style={styles.wizardStep}><Feather name={emailStatus==='verified' ? "check-circle" : "circle"} size={14} color={emailStatus==='verified' ? "#10B981" : (isDark ? '#475569' : '#94A3B8')} /><Text style={[styles.wizardStepText, {color: emailStatus==='verified' ? '#10B981' : (isDark ? '#475569' : '#94A3B8')}]}>Email</Text></View>
               <View style={styles.wizardStep}><Feather name={recoveryCodeState ? "check-circle" : "circle"} size={14} color={recoveryCodeState ? "#10B981" : (isDark ? '#475569' : '#94A3B8')} /><Text style={[styles.wizardStepText, {color: recoveryCodeState ? '#10B981' : (isDark ? '#475569' : '#94A3B8')}]}>Code</Text></View>
               <View style={styles.wizardStep}><Feather name={fakePinStatus==='verified' ? "check-circle" : "circle"} size={14} color={fakePinStatus==='verified' ? "#10B981" : (isDark ? '#475569' : '#94A3B8')} /><Text style={[styles.wizardStepText, {color: fakePinStatus==='verified' ? '#10B981' : (isDark ? '#475569' : '#94A3B8')}]}>Decoy</Text></View>
            </View>
          </View>
        )}

        <Text style={[styles.sectionTitle, { color: isDark ? '#64748B' : '#94A3B8' }]}>SECURITY CONTROLS</Text>
        <View style={[styles.card, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1 }]}>
          <SettingRow disableInLimited theme="security" icon="shield" title="App Lock Profile" value={getProfileDisplayName(lockProfileState)} onPress={() => setLockProfileModal(true)} />
          <SettingRow disableInLimited theme="security" icon="key" title="Change Master PIN" onPress={() => setPinModal(true)} />
          <SettingRow disableInLimited theme="security" icon="file-text" title="Recovery Code" onPress={openRecoveryCode} />
          <SettingRow disableInLimited theme="security" icon="user-x" title="Fake PIN (Decoy)" value={fakePinStatus} onPress={openFakePinMenu} />
          <SettingRow disableInLimited theme="security" icon="activity" title="Activity Log" onPress={() => navigation.navigate('ActivityLog')} isLast />
        </View>

                <Text style={[styles.sectionTitle, { color: isDark ? '#64748B' : '#94A3B8' }]}>RECOVERY IDENTITY</Text>
        <View style={[styles.card, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1 }]}>
          <SettingRow disableInLimited theme="email" icon="mail" title="Recovery Email" subtitle={maskedEmail || 'Link email for OTP recovery'} value={emailStatus} onPress={() => navigation.navigate('EmailSetup')} />
          <SettingRow disableInLimited theme="email" icon="check-circle" title="Email OTP Recovery" subtitle="Used for Master PIN & Backup unlock" requiredBadge isLast={emailStatus !== 'verified'} />
          {emailStatus === 'verified' && (
            <SettingRow disableInLimited theme="email" icon="send" title="Test Recovery Mail" subtitle="Send diagnostic mail to verify inbox" onPress={handleTriggerTestMail} isLoading={isTestingMail} isLast />
          )}
        </View>

        <Text style={[styles.sectionTitle, { color: isDark ? '#64748B' : '#94A3B8' }]}>PRIVACY</Text>
        <View style={[styles.card, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1 }]}>
          <SettingRow theme="privacy" icon="eye-off" title="Hide passwords by default" type="toggle" state={!!settings.hidePasswords} onToggle={(v) => handleToggle('hidePasswords', v)} />
          <SettingRow theme="privacy" icon="smartphone" title="Block screenshots" type="toggle" state={!!settings.blockScreenshots} onToggle={(v) => handleToggle('blockScreenshots', v)} isLast={!showAllPrivacy} />
          {showAllPrivacy && (
            <>
              <SettingRow theme="privacy" icon="layers" title="Blur app in recents" type="toggle" state={settings.blurRecents ?? true} onToggle={(v) => handleToggle('blurRecents', v)} />
              <SettingRow theme="privacy" icon="bell-off" title="Hide sensitive notifications" type="toggle" state={settings.hideNotifs ?? true} onToggle={(v) => handleToggle('hideNotifs', v)} isLast />
            </>
          )}
          <TouchableOpacity style={[styles.expandBtn, { borderTopColor: isDark ? '#1E293B' : '#F1F5F9' }]} onPress={() => setShowAllPrivacy(!showAllPrivacy)}>
             <Text style={[styles.expandBtnText, { color: primaryColor }]}>{showAllPrivacy ? 'Show less' : 'Show 2 more'}</Text>
          </TouchableOpacity>
        </View>

        <Text style={[styles.sectionTitle, { color: isDark ? '#64748B' : '#94A3B8' }]}>DATA & BACKUP</Text>
        <View style={[styles.card, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1 }]}>
          <SettingRow disableInLimited theme="data" icon="upload-cloud" title="Export Backup" subtitle="Pack encrypted .slbackup file" onPress={handleExportPreCheck} />
          <SettingRow disableInLimited theme="data" icon="download-cloud" title="Restore Backup" subtitle="Import from .slbackup file" onPress={handleImportPreCheck} />
          <View style={{flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 14}}>
            <Text style={{color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: '600'}}>Last backup</Text>
            <Text style={{color: isDark ? '#94A3B8' : '#64748B', fontSize: 13}}>{settings?.lastExportDate ? new Date(settings.lastExportDate).toLocaleDateString() : 'Never'}</Text>
          </View>
        </View>

        <Text style={[styles.sectionTitle, { color: isDark ? '#64748B' : '#94A3B8' }]}>APPEARANCE & DEVICE</Text>
        <View style={[styles.card, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1 }]}>
          <SettingRow theme="appearance" icon="moon" title="Dark mode" type="toggle" state={isDark} onToggle={(v) => handleToggle('darkMode', v)} />
          <SettingRow theme="appearance" icon="aperture" title="Accent color" subtitle={accentName || 'System Default'} onPress={openColorPicker} />
          <SettingRow theme="appearance" icon="wind" title="Motion effects" type="toggle" state={settings.motionEffects ?? true} onToggle={(v) => handleToggle('motionEffects', v)} isLast />
        </View>

        <Text style={[styles.sectionTitle, { color: isDark ? '#64748B' : '#94A3B8' }]}>ABOUT & UPDATES</Text>
        <View style={[styles.card, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1 }]}>
          <SettingRow
            theme="about"
            icon="refresh-cw"
            title="Check for Updates"
            subtitle={
              updateCheckStatus === 'available'
                ? 'New version available on website'
                : updateCheckStatus === 'latest'
                  ? `Up to date • v${CURRENT_APP_VERSION}`
                  : `Current version v${CURRENT_APP_VERSION}`
            }
            value={updateCheckStatus === 'available' ? 'Update' : `v${CURRENT_APP_VERSION}`}
            onPress={handleCheckForUpdates}
            isLoading={isCheckingUpdate}
          />
          <SettingRow theme="about" icon="user" title="Developer" subtitle={`Shaik Taj • SafeLocker v${CURRENT_APP_VERSION}`} onPress={() => navigation.navigate('Developer')} />
          <SettingRow theme="about" icon="heart" title="Share SafeLocker" subtitle="Invite friends to secure their data" onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); setShowShareAppModal(true); }} isLast />
        </View>

        <Text style={[styles.sectionTitle, { color: isDark ? '#64748B' : '#94A3B8' }]}>SESSION & DANGER ZONE</Text>
        <View style={[styles.card, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1 }]}>
          <SettingRow
            theme="security"
            icon="lock"
            title="Lock App Now"
            subtitle="Clear active key & lock immediately"
            onPress={async () => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
              await Clipboard.setStringAsync('').catch(() => {});
              clearActiveVaultKey();
              clearFileStorageCache();
              await logActivity('Security', 'Manual Lock', 'User manually locked the app', 'INFO');
              navigation.reset({ index: 0, routes: [{ name: 'Lock' }] });
            }}
          />
          <SettingRow theme="security" icon="clock" title="Auto-lock timer" value={settings.autoLockTimer} onPress={() => setTimerModal(true)} isLast />
        </View>

        <TouchableOpacity style={[styles.dangerCard, { backgroundColor: isDark ? '#450A0A' : '#FEF2F2', borderColor: isDark ? '#7F1D1D' : '#FCA5A5', borderWidth: 1 }]} onPress={handleResetPreCheck}>
          <Feather name="trash-2" size={24} color="#EF4444" style={{marginRight: 16}} />
          <View>
             <Text style={{color: '#EF4444', fontSize: 18, fontWeight: '800'}}>Reset & Wipe Vault</Text>
             <Text style={{color: isDark ? '#FCA5A5' : '#B91C1C', fontSize: 13, marginTop: 2}}>Permanently destroy all local data</Text>
          </View>
        </TouchableOpacity>

      </Animated.ScrollView>

      {/* MODALS */}
      <PremiumGuideModal 
          visible={guideModalVisible}
          type={guideType}
          isDark={isDark}
          themeColors={themeColors}
          onClose={() => setGuideModalVisible(false)}
          onContinue={() => {
              setGuideModalVisible(false);
              setTimeout(() => {
                  if (guideType === 'export') {
                      setExportModal(true);
                  } else if (guideType === 'restore') {
                      executeFilePick();
                  }
              }, 300); 
          }}
      />
      {/* 🚀 FLOATING LIVE CHIP (For Export Minimize) */}
      {isImportMinimized && (
          <TouchableOpacity activeOpacity={0.9} onPress={() => { setIsImportMinimized(false); setImportModal(true); }} style={{ position: 'absolute', bottom: Math.max(insets.bottom + 94, 102), left: 20, right: 20, height: 64, borderRadius: 16, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, backgroundColor: isDark ? '#1E293B' : '#FFFFFF', borderColor: isDark ? '#334155' : '#E2E8F0', borderWidth: 1, elevation: 10, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 12, shadowOffset: {width: 0, height: 8}, zIndex: 99999 }}>
             <ActivityIndicator size="small" color={primaryColor} />
             <View style={{ marginLeft: 12, flex: 1 }}>
                <Text style={{ color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: '800', fontSize: 14 }}>Exporting in background...</Text>
                <Text style={{ color: primaryColor, fontSize: 12, fontWeight: '700' }}>{exportStats.copiedMB} / {exportStats.totalMB} MB ({Math.round(exportStats.percent || 0)}%)</Text>
             </View>
             <Feather name="maximize-2" size={20} color={isDark ? '#94A3B8' : '#64748B'} />
          </TouchableOpacity>
      )}

      {/* 🚀 FLOATING LIVE CHIP (For Import Minimize) */}
      {isImportMinimized && (
          <TouchableOpacity activeOpacity={0.9} onPress={() => { setIsImportMinimized(false); setImportModal(true); }} style={{ position: 'absolute', bottom: Math.max(insets.bottom + 94, 102), left: 20, right: 20, height: 64, borderRadius: 16, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, backgroundColor: isDark ? '#1E293B' : '#FFFFFF', borderColor: isDark ? '#334155' : '#E2E8F0', borderWidth: 1, elevation: 10, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 12, shadowOffset: {width: 0, height: 8}, zIndex: 99999 }}>
             <ActivityIndicator size="small" color={primaryColor} />
             <View style={{ marginLeft: 12, flex: 1 }}>
                <Text style={{ color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: '800', fontSize: 14 }}>Restoring in background...</Text>
                <Text style={{ color: primaryColor, fontSize: 12, fontWeight: '700' }}>{importStats.copiedMB} / {importStats.totalMB} MB ({Math.round(importStats.percent || 0)}%)</Text>
             </View>
             <Feather name="maximize-2" size={20} color={isDark ? '#94A3B8' : '#64748B'} />
          </TouchableOpacity>
      )}

      {/* 🚀 PRO EXPORT BACKUP MODAL (MINIMALIST BLUEPRINT) */}
      <Modal hardwareAccelerated={true} statusBarTranslucent={true} visible={exportModal} animationType="fade" transparent={true}>
        <View style={StyleSheet.absoluteFill}>
          <View style={styles.alertOverlayBg}>
            <View style={[styles.modalContent, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1, paddingHorizontal: 24 }]}>

              {exportSuccessData ? (
                <View style={{width: '100%', alignItems: 'center'}}>
                   <View style={{width: 80, height: 80, borderRadius: 40, backgroundColor: '#10B98120', justifyContent: 'center', alignItems: 'center', marginBottom: 20}}>
                      <View style={{width: 60, height: 60, borderRadius: 30, backgroundColor: '#10B981', justifyContent: 'center', alignItems: 'center'}}>
                         <Feather name="check" size={32} color="#FFF" />
                      </View>
                   </View>
                   <Text style={{fontSize: 22, fontWeight: '900', color: isDark ? '#F8FAFC' : '#0F172A', marginBottom: 12, textAlign: 'center'}}>Backup Ready! 🎉</Text>
                   <Text style={{fontSize: 14, color: isDark ? '#94A3B8' : '#64748B', textAlign: 'center', marginBottom: 24, lineHeight: 22}}>Your encrypted backup is packed into a single file.</Text>
                   
                   {/* 🚀 NAYA: Direct File Share Button */}
                   <TouchableOpacity style={{width: '100%', height: 56, backgroundColor: primaryColor, borderRadius: 100, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginBottom: 12}} onPress={async () => {
                        try {
                            global.ignoreBackgroundLock = true;
                            const Sharing = require('expo-sharing');
                            const uriToShare = exportSuccessData.fileUri || exportDestUri; 
                            if(uriToShare) {
                                await Sharing.shareAsync(uriToShare, { dialogTitle: 'Save SafeLocker Backup' });
                            }
                            setTimeout(() => { global.ignoreBackgroundLock = false; }, 1500);
                        } catch(e) { setTimeout(() => { global.ignoreBackgroundLock = false; }, 1500); }
                   }}>
                     <Feather name="share-2" size={18} color="#FFF" style={{marginRight: 8}}/>
                     <Text style={{color: '#FFF', fontSize: 16, fontWeight: '800'}}>Share / Save File</Text>
                   </TouchableOpacity>

                   <TouchableOpacity style={{width: '100%', height: 50, backgroundColor: 'transparent', borderRadius: 100, justifyContent: 'center', alignItems: 'center'}} onPress={() => { setExportModal(false); setExportSuccessData(null); setIsExporting(false); setExportStep('INFO'); setBackupSecretKey(''); }}>
                     <Text style={{color: isDark ? '#94A3B8' : '#64748B', fontSize: 16, fontWeight: '700'}}>Close</Text>
                   </TouchableOpacity>
                </View>
              ) : exportStep === 'EXPORTING' ? (
                 <View style={{width: '100%', marginBottom: 8}}>
                    <Text style={{color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: '900', fontSize: 20, marginBottom: 24, textAlign: 'center'}}>Creating Secure Backup</Text>
                    <View style={{width: '100%', height: 10, backgroundColor: isDark ? '#1E293B' : '#e2e8f0', borderRadius: 100, overflow: 'hidden', marginBottom: 16}}>
                       <View style={{ width: (exportStats && exportStats.totalFiles > 0) ? `${Math.round((exportStats.copiedFiles / exportStats.totalFiles) * 100)}%` : '0%', height: '100%', backgroundColor: primaryColor, borderRadius: 100 }} />
                    </View>
                    <View style={{flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8}}>
                       <Text style={{color: isDark ? '#94A3B8' : '#64748B', fontWeight: '700', fontSize: 13}}>Packing to file...</Text>
                       <Text style={{color: isDark ? '#94A3B8' : '#64748B', fontWeight: '700', fontSize: 13}}>{exportStats.copiedMB} / {exportStats.totalMB} MB</Text>
                    </View>
                    <Text style={{color: isDark ? '#F8FAFC' : '#0F172A', fontSize: 15, fontWeight: '800', marginTop: 16, textAlign: 'center'}}>{exportStats.status}</Text>
                    <TouchableOpacity style={{marginTop: 24, paddingVertical: 14, backgroundColor: isDark ? '#1E293B' : '#F1F5F9', borderRadius: 100, alignItems: 'center'}} onPress={() => { setExportModal(false); setTimeout(() => { setIsExportMinimized(true); }, 150); }}>
                       <Text style={{color: isDark ? '#94A3B8' : '#64748B', fontWeight: '700', fontSize: 14}}>Minimize (Run in Background)</Text>
                    </TouchableOpacity>
                 </View>
              ) : exportStep === 'CONFIRM' ? (
                <View style={{width: '100%'}}>
                  <Text style={[styles.modalTitle, { color: isDark ? '#F8FAFC' : '#0F172A', marginBottom: 20, textAlign: 'center' }]}>Ready to Export</Text>
                  
                  {/* 🚀 NAYA: Folder selection hata kar clean Format dikhaya */}
                  <View style={{borderTopWidth: 1, borderBottomWidth: 1, borderColor: isDark ? '#1E293B' : '#F1F5F9', paddingVertical: 16, marginBottom: 20}}>
                     <View style={{flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12}}>
                        <Text style={{color: isDark ? '#94A3B8' : '#64748B', fontWeight: '600'}}>Protection</Text>
                        <Text style={{color: '#10B981', fontWeight: '700'}}>Secret Key ✓</Text>
                     </View>
                     <View style={{flexDirection: 'row', justifyContent: 'space-between'}}>
                        <Text style={{color: isDark ? '#94A3B8' : '#64748B', fontWeight: '600'}}>Format</Text>
                        <Text style={{color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: '700'}}>.slbackup File</Text>
                     </View>
                  </View>

                                    <TouchableOpacity style={{width: '100%', height: 56, backgroundColor: primaryColor, borderRadius: 100, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginBottom: 12}} onPress={startSecureExport}>
                    <Text style={{color: '#FFF', fontSize: 16, fontWeight: 'bold'}}>Encrypt & Create File</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={{width: '100%', height: 50, backgroundColor: 'transparent', borderRadius: 100, justifyContent: 'center', alignItems: 'center'}} onPress={() => setExportStep('KEY')}>
                     <Text style={{color: isDark ? '#94A3B8' : '#64748B', fontSize: 16, fontWeight: '700'}}>Back</Text>
                  </TouchableOpacity>
                </View>
              ) : exportStep === 'KEY' ? (
                <View style={{width: '100%'}}>
                  <Text style={[styles.modalTitle, { color: isDark ? '#F8FAFC' : '#0F172A', textAlign: 'center' }]}>Protect Backup</Text>
                  <Text style={{color: isDark ? '#94A3B8' : '#64748B', textAlign: 'center', fontSize: 14, marginBottom: 24}}>Create a numeric Secret PIN to encrypt your backup.</Text>
                  
                  {/* 🚀 NUMERICAL KEYBOARD */}
<TextInput 
  style={[styles.premiumInput, { backgroundColor: isDark ? '#1E293B' : '#F8FAFC', color: isDark ? '#F8FAFC' : '#0F172A', borderColor: isDark ? '#334155' : '#E2E8F0', borderWidth: 1, borderRadius: 12, paddingHorizontal: 16, height: 56, fontSize: 18, marginBottom: 12, letterSpacing: 2 }]} 
  value={backupSecretKey} 
  onChangeText={setBackupSecretKey} 
  placeholder="Enter Numeric PIN" 
  placeholderTextColor={isDark ? '#64748B' : '#9CA3AF'} 
  keyboardType="number-pad" 
  secureTextEntry={true} 
  maxLength={8}
  autoCorrect={false}
  autoComplete="off"
  textContentType="oneTimeCode" 
/>
                  
                  <View style={{flexDirection: 'row', alignItems: 'center', marginBottom: 32, paddingHorizontal: 4}}>
                     <View style={{flex: 1, height: 4, backgroundColor: backupSecretKey.length >= 6 ? '#10B981' : backupSecretKey.length >= 4 ? '#F59E0B' : '#E2E8F0', borderRadius: 2, marginRight: 8}} />
                     <Text style={{fontSize: 12, fontWeight: '700', color: backupSecretKey.length >= 6 ? '#10B981' : backupSecretKey.length >= 4 ? '#F59E0B' : '#94A3B8'}}>
                        {backupSecretKey.length >= 6 ? 'Strong' : backupSecretKey.length >= 4 ? 'Fair' : 'Weak'}
                     </Text>
                  </View>
                  
                  <TouchableOpacity style={{width: '100%', height: 56, backgroundColor: backupSecretKey.length >= 4 ? primaryColor : (isDark ? '#334155' : '#E2E8F0'), borderRadius: 100, justifyContent: 'center', alignItems: 'center', marginBottom: 12}} disabled={backupSecretKey.length < 4} onPress={() => setExportStep('CONFIRM')}>
                    <Text style={{color: backupSecretKey.length >= 4 ? '#FFF' : (isDark ? '#94A3B8' : '#94A3B8'), fontSize: 16, fontWeight: 'bold'}}>Confirm Secret PIN</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={{width: '100%', height: 50, justifyContent: 'center', alignItems: 'center'}} onPress={() => setExportStep('INFO')}>
                     <Text style={{color: isDark ? '#94A3B8' : '#64748B', fontSize: 16, fontWeight: '700'}}>Back</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={{width: '100%'}}>
                  <Text style={[styles.modalTitle, { color: isDark ? '#F8FAFC' : '#0F172A', marginBottom: 20, textAlign: 'center' }]}>Backup Contents</Text>
                  <View style={{borderTopWidth: 1, borderBottomWidth: 1, borderColor: isDark ? '#1E293B' : '#F1F5F9', paddingVertical: 16, marginBottom: 20}}>
                     <Text style={{color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: '700', marginBottom: 4}}>Safe Vault ✓</Text>
                     <Text style={{color: isDark ? '#94A3B8' : '#64748B', fontSize: 13, marginBottom: 12}}>Notes • Passwords • Cards</Text>
                     <Text style={{color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: '700', marginBottom: 4}}>SafeGallery ✓</Text>
                     <Text style={{color: isDark ? '#94A3B8' : '#64748B', fontSize: 13, marginBottom: 12}}>Photos • Videos • Collections</Text>
                     <Text style={{color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: '700', marginBottom: 4}}>Documents & Settings ✓</Text>
                     <Text style={{color: isDark ? '#94A3B8' : '#64748B', fontSize: 13}}>Scanned & secure files</Text>
                  </View>
                  <TouchableOpacity style={{width: '100%', height: 56, backgroundColor: primaryColor, borderRadius: 100, justifyContent: 'center', alignItems: 'center', marginBottom: 12}} onPress={() => setExportStep('KEY')}>
                    <Text style={{color: '#FFF', fontSize: 16, fontWeight: 'bold'}}>Continue</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={{width: '100%', height: 50, justifyContent: 'center', alignItems: 'center'}} onPress={() => { setExportModal(false); setExportStep('INFO'); }}>
                     <Text style={{color: isDark ? '#94A3B8' : '#64748B', fontSize: 16, fontWeight: '700'}}>Cancel</Text>
                  </TouchableOpacity>
                </View>
              )}

            </View>
          </View>
        </View>
      </Modal>

      <Modal hardwareAccelerated={true} statusBarTranslucent={true} visible={isAnalyzing} animationType="fade" transparent={true}>
        <View style={StyleSheet.absoluteFill}>
          <View style={styles.alertOverlayBg}>
            <View style={[styles.analyzerBox, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1 }]}>
              <ActivityIndicator size="large" color={primaryColor} style={{ transform: [{scale: 1.5}], marginBottom: 20 }} />
              <Text style={[styles.analyzerTitle, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>Please Wait</Text>
              <Text style={[styles.analyzerSub, { color: isDark ? '#94A3B8' : '#64748B' }]}>{analyzerStepText}</Text>
            </View>
          </View>
        </View>
      </Modal>

      <Modal hardwareAccelerated={true} statusBarTranslucent={true} visible={showRestoreInstructions} animationType="fade" transparent={true}>
        <View style={StyleSheet.absoluteFill}>
          <View style={styles.alertOverlayBg}>
            <View style={[styles.modalContent, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1 }]}>
              <View style={{width: 64, height: 64, borderRadius: 32, backgroundColor: isDark ? '#1E293B' : '#F1F5F9', justifyContent: 'center', alignItems: 'center', marginBottom: 16}}>
                 <Feather name="folder" size={32} color={primaryColor} />
              </View>
              <Text style={[styles.modalTitle, { color: isDark ? '#F8FAFC' : '#0F172A', textAlign: 'center' }]}>How to Restore</Text>
              <View style={{backgroundColor: isDark ? '#1E293B' : '#F8FAFC', padding: 20, borderRadius: 16, marginBottom: 24, width: '100%'}}>
                 <Text style={{fontSize: 15, color: isDark ? '#CBD5E1' : '#475569', lineHeight: 24, textAlign: 'left'}}>
                   1. Select the folder named <Text style={{fontWeight: 'bold', color: primaryColor}}>SafeLocker_Backup</Text> that contains your data.{"\n"}
                   2. Click "Use this folder" and Allow access.{"\n"}
                   3. Wait a few seconds for the secure restore.
                 </Text>
              </View>
              <TouchableOpacity style={{width: '100%', height: 56, backgroundColor: primaryColor, borderRadius: 100, justifyContent: 'center', alignItems: 'center', marginBottom: 12}} onPress={() => { setShowRestoreInstructions(false); setTimeout(() => executeFilePick(), 300); }}>
                <Text style={{color: '#FFF', fontSize: 16, fontWeight: 'bold'}}>Got it, Select Folder</Text>
              </TouchableOpacity>
              <TouchableOpacity style={{width: '100%', height: 50, backgroundColor: 'transparent', borderRadius: 100, justifyContent: 'center', alignItems: 'center'}} onPress={() => setShowRestoreInstructions(false)}>
                <Text style={{color: isDark ? '#94A3B8' : '#64748B', fontSize: 15, fontWeight: '700'}}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* 🚀 IMPORT RESTORE PREVIEW MODAL (BLUEPRINT) */}
      <Modal hardwareAccelerated={true} statusBarTranslucent={true} visible={importModal} animationType="fade" transparent={true}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[StyleSheet.absoluteFill, { zIndex: 9999, elevation: 9999 }]}>
          <View style={StyleSheet.absoluteFill}>
            <View style={styles.alertOverlayBg}>
              <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
                <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', width: '100%', paddingHorizontal: 24 }}>
                  <View style={[styles.modalContent, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1, width: '100%' }]}>
                    
                    {importStep === 'INFO' && backupFileObj && (
                      <>
                        <Text style={[styles.modalTitle, { color: isDark ? '#F8FAFC' : '#0F172A', marginBottom: 20, textAlign: 'center' }]}>Backup Found</Text>
                        <View style={{width: '100%', borderTopWidth: 1, borderBottomWidth: 1, borderColor: isDark ? '#1E293B' : '#F1F5F9', paddingVertical: 16, marginBottom: 24}}>
                           <View style={{flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10}}>
                              <Text style={{color: isDark ? '#94A3B8' : '#64748B', fontWeight: '600'}}>Backup Date</Text>
                              <Text style={{color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: '700'}}>{new Date(backupFileObj.payload.createdTime).toLocaleDateString()}</Text>
                           </View>
                           <View style={{flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10}}>
                              <Text style={{color: isDark ? '#94A3B8' : '#64748B', fontWeight: '600'}}>Images & Files</Text>
                              <Text style={{color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: '700'}}>{backupFileObj.payload.totalImages}</Text>
                           </View>
                           <View style={{flexDirection: 'row', justifyContent: 'space-between'}}>
                              <Text style={{color: isDark ? '#94A3B8' : '#64748B', fontWeight: '600'}}>Size</Text>
                              <Text style={{color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: '700'}}>{(backupFileObj.payload.totalSizeBytes / (1024 * 1024)).toFixed(1)} MB</Text>
                           </View>
                        </View>
                        <Text style={{color: '#10B981', fontWeight: '700', fontSize: 14, marginBottom: 20, textAlign: 'center'}}>✓ Backup Verified</Text>
                        <View style={{flexDirection: 'row', justifyContent: 'space-between', width: '100%', gap: 10}}>
                          <TouchableOpacity style={{flex: 1, height: 56, justifyContent: 'center', alignItems: 'center', borderRadius: 100, backgroundColor: isDark ? '#1E293B' : '#F1F5F9'}} onPress={() => setImportModal(false)}>
                             <Text style={{color: isDark ? '#94A3B8' : '#64748B', fontWeight: '600'}}>Cancel</Text>
                          </TouchableOpacity>
                          <TouchableOpacity style={{flex: 1, height: 56, justifyContent: 'center', alignItems: 'center', borderRadius: 100, backgroundColor: primaryColor}} onPress={() => setImportStep('METHOD')}>
                             <Text style={{color: '#FFF', fontWeight: 'bold'}}>Continue</Text>
                          </TouchableOpacity>
                        </View>
                      </>
                    )}

                    {importStep === 'METHOD' && (
                      <View style={{width: '100%'}}>
                        <Text style={[styles.modalTitle, { color: isDark ? '#F8FAFC' : '#0F172A', textAlign: 'center' }]}>Restore Backup</Text>
                        <Text style={{color: isDark ? '#94A3B8' : '#64748B', textAlign: 'center', fontSize: 14, marginBottom: 20}}>Choose how you'd like to unlock this backup.</Text>
                        
                        <TouchableOpacity style={{width: '100%', padding: 16, borderRadius: 20, borderWidth: 1, borderColor: isDark ? '#334155' : '#E2E8F0', backgroundColor: isDark ? '#1E293B' : '#F8FAFC', marginBottom: 12}} onPress={() => { setRestoreMethod('KEY'); setImportStep('KEY_INPUT'); }}>
                           <View style={{flexDirection: 'row', alignItems: 'center', marginBottom: 6}}>
                              <Feather name="key" size={20} color={primaryColor} style={{marginRight: 10}}/>
                              <Text style={{fontSize: 16, fontWeight: '800', color: isDark ? '#F8FAFC' : '#0F172A'}}>Secret Key</Text>
                           </View>
                           <Text style={{fontSize: 13, color: isDark ? '#94A3B8' : '#64748B'}}>Use the key created when this backup was exported.</Text>
                        </TouchableOpacity>

                        {importLinkedEmail && (
                          <TouchableOpacity style={{width: '100%', padding: 16, borderRadius: 20, borderWidth: 1, borderColor: isDark ? '#334155' : '#E2E8F0', backgroundColor: isDark ? '#1E293B' : '#F8FAFC', marginBottom: 20}} onPress={() => { setRestoreMethod('OTP'); setImportStep('OTP'); handleSendImportOTP(); }}>
                             <View style={{flexDirection: 'row', alignItems: 'center', marginBottom: 6}}>
                                <Feather name="mail" size={20} color={primaryColor} style={{marginRight: 10}}/>
                                <Text style={{fontSize: 16, fontWeight: '800', color: isDark ? '#F8FAFC' : '#0F172A'}}>Email Recovery</Text>
                             </View>
                             <Text style={{fontSize: 13, color: isDark ? '#94A3B8' : '#64748B'}}>Verify the email linked to this backup.</Text>
                          </TouchableOpacity>
                        )}
                        <TouchableOpacity style={{width: '100%', height: 50, justifyContent: 'center', alignItems: 'center'}} onPress={() => setImportStep('INFO')}>
                           <Text style={{color: isDark ? '#94A3B8' : '#64748B', fontSize: 16, fontWeight: '700'}}>Back</Text>
                        </TouchableOpacity>
                      </View>
                    )}

                    {importStep === 'KEY_INPUT' && (
                      <View style={{width: '100%'}}>
                        <Text style={[styles.modalTitle, { color: isDark ? '#F8FAFC' : '#0F172A', textAlign: 'center' }]}>Enter Secret PIN</Text>
<TextInput 
  style={[styles.premiumInput, { backgroundColor: isDark ? '#1E293B' : '#F8FAFC', color: isDark ? '#F8FAFC' : '#0F172A', borderColor: isDark ? '#334155' : '#E2E8F0', borderWidth: 1, borderRadius: 12, paddingHorizontal: 16, height: 56, fontSize: 18, letterSpacing: 2, marginTop: 10, marginBottom: 24 }]} 
  value={restoreSecretKeyInput} 
  onChangeText={setRestoreSecretKeyInput} 
  placeholder="Enter Numeric PIN" 
  placeholderTextColor={isDark ? '#64748B' : '#9CA3AF'} 
  keyboardType="number-pad" 
  secureTextEntry={true} 
  maxLength={8}
  autoCorrect={false}
  autoComplete="off"
  textContentType="oneTimeCode"
/>
                        
                        <TouchableOpacity style={{width: '100%', height: 56, backgroundColor: restoreSecretKeyInput.length >= 4 ? primaryColor : (isDark ? '#334155' : '#E2E8F0'), borderRadius: 100, justifyContent: 'center', alignItems: 'center', marginBottom: 12}} disabled={restoreSecretKeyInput.length < 4} onPress={checkAndProceedToRestore}>
                          <Text style={{color: restoreSecretKeyInput.length >= 4 ? '#FFF' : (isDark ? '#94A3B8' : '#94A3B8'), fontSize: 16, fontWeight: 'bold'}}>Unlock Backup</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={{width: '100%', height: 50, justifyContent: 'center', alignItems: 'center'}} onPress={() => setImportStep('METHOD')}>
                           <Text style={{color: isDark ? '#94A3B8' : '#64748B', fontSize: 16, fontWeight: '700'}}>Back</Text>
                        </TouchableOpacity>
                      </View>
                    )}

                    {importStep === 'OTP' && (
                      <Animated.View style={{width: '100%', transform: [{ translateX: shakeAnim }]}}>
                        <Text style={[styles.modalTitle, {textAlign: 'center', color: isDark ? '#F8FAFC' : '#0F172A', fontSize: 24, marginBottom: 6 }]}>Verify Email</Text>
                        <Text style={{fontSize: 14, color: isDark ? '#94A3B8' : '#64748B', marginBottom: 24, textAlign: 'center', lineHeight: 22}}>Enter the 6-digit code sent to{"\n"}<Text style={{fontWeight: 'bold', color: isDark ? '#F8FAFC' : '#0F172A'}}>{maskedImportEmail}</Text></Text>
                        <SmartInputBox value={importOtp} setValue={setImportOtp} inputRef={importOtpInputRef} isDark={isDark} themeColors={themeColors} isError={false} length={6} />
                        {isImportLoading && <ActivityIndicator color={primaryColor} style={{ marginTop: 10, marginBottom: 10 }} />}
                        <View style={{flexDirection: 'column', width: '100%', gap: 12, marginTop: 16}}>
                          <TouchableOpacity style={{width: '100%', height: 56, justifyContent: 'center', alignItems: 'center', borderRadius: 100, backgroundColor: primaryColor}} onPress={handleVerifyImportOTP} disabled={isImportLoading || importOtp.length < 6}>
                             <Text style={{color: '#FFF', fontWeight: 'bold', fontSize: 16}}>{isImportLoading ? 'Verifying...' : 'Verify'}</Text>
                          </TouchableOpacity>
                          <TouchableOpacity style={{width: '100%', height: 56, justifyContent: 'center', alignItems: 'center', borderRadius: 100, backgroundColor: 'transparent'}} onPress={() => setImportStep('METHOD')}>
                             <Text style={{color: isDark ? '#94A3B8' : '#64748B', fontWeight: '700', fontSize: 16}}>Use Secret Key instead</Text>
                          </TouchableOpacity>
                        </View>
                      </Animated.View>
                    )}

                    {importStep === 'MODE' && (
                      <View style={{width: '100%'}}>
                        <Text style={[styles.modalTitle, { color: isDark ? '#F8FAFC' : '#0F172A', textAlign: 'center' }]}>Restore SafeLocker?</Text>
                        <Text style={{color: isDark ? '#94A3B8' : '#64748B', textAlign: 'center', fontSize: 14, marginBottom: 20}}>This will replace your current vault data with the selected backup.</Text>
                        
                        <TouchableOpacity style={{flexDirection: 'row', alignItems: 'center', width: '100%', padding: 16, borderRadius: 24, borderWidth: 1, borderColor: restoreMode === 'REPLACE' ? primaryColor : (isDark ? '#334155' : '#E2E8F0'), backgroundColor: restoreMode === 'REPLACE' ? (isDark ? '#1E293B' : '#F8FAFC') : 'transparent', marginBottom: 16}} onPress={() => setRestoreMode('REPLACE')}>
                           <Feather name={restoreMode === 'REPLACE' ? "check-circle" : "circle"} size={20} color={restoreMode === 'REPLACE' ? primaryColor : (isDark ? '#94A3B8' : '#64748B')} style={{marginRight: 12}}/>
                           <View>
                              <Text style={{fontSize: 15, fontWeight: '800', color: isDark ? '#F8FAFC' : '#0F172A'}}>Replace Existing Data</Text>
                              <Text style={{fontSize: 12, color: isDark ? '#94A3B8' : '#64748B'}}>Current data will be wiped.</Text>
                           </View>
                        </TouchableOpacity>

                        <TouchableOpacity style={{flexDirection: 'row', alignItems: 'center', width: '100%', padding: 16, borderRadius: 24, borderWidth: 1, borderColor: restoreMode === 'MERGE' ? primaryColor : (isDark ? '#334155' : '#E2E8F0'), backgroundColor: restoreMode === 'MERGE' ? (isDark ? '#1E293B' : '#F8FAFC') : 'transparent', marginBottom: 24}} onPress={() => setRestoreMode('MERGE')}>
                           <Feather name={restoreMode === 'MERGE' ? "check-circle" : "circle"} size={20} color={restoreMode === 'MERGE' ? primaryColor : (isDark ? '#94A3B8' : '#64748B')} style={{marginRight: 12}}/>
                           <View>
                              <Text style={{fontSize: 15, fontWeight: '800', color: isDark ? '#F8FAFC' : '#0F172A'}}>Merge with Existing Data</Text>
                              <Text style={{fontSize: 12, color: isDark ? '#94A3B8' : '#64748B'}}>Keep existing data and add backup.</Text>
                           </View>
                        </TouchableOpacity>

                        <TouchableOpacity style={{width: '100%', height: 56, backgroundColor: primaryColor, borderRadius: 100, justifyContent: 'center', alignItems: 'center', marginBottom: 12}} onPress={executeDecryption}>
                          <Text style={{color: '#FFF', fontSize: 16, fontWeight: 'bold'}}>Restore Backup</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={{width: '100%', height: 50, justifyContent: 'center', alignItems: 'center'}} onPress={() => setImportStep(restoreMethod === 'OTP' ? 'OTP' : 'KEY_INPUT')}>
                           <Text style={{color: isDark ? '#94A3B8' : '#64748B', fontSize: 16, fontWeight: '700'}}>Back</Text>
                        </TouchableOpacity>
                      </View>
                    )}

                    {importStep === 'IMPORTING' && (
                      <View style={{width: '100%', paddingVertical: 10}}>
                         <Text style={{color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: '900', fontSize: 20, marginBottom: 24, textAlign: 'center'}}>Restoring SafeLocker</Text>
                         <View style={{width: '100%', height: 10, backgroundColor: isDark ? '#1E293B' : '#E2E8F0', borderRadius: 100, overflow: 'hidden', marginBottom: 16}}>
                            <Animated.View style={{width: `${importStats.percent || 0}%`, height: '100%', backgroundColor: primaryColor, borderRadius: 100}} />
                         </View>
                         <View style={{flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8}}>
                            <Text style={{color: isDark ? '#94A3B8' : '#64748B', fontWeight: '700', fontSize: 13}}>Decrypting & Staging...</Text>
                            <Text style={{color: isDark ? '#94A3B8' : '#64748B', fontWeight: '700', fontSize: 13}}>{importStats.copiedMB} / {importStats.totalMB} MB</Text>
                         </View>
                         <Text style={{color: isDark ? '#F8FAFC' : '#0F172A', fontSize: 15, fontWeight: '800', marginTop: 16, textAlign: 'center'}}>{importStats.status}</Text>
                         
                         <TouchableOpacity style={{marginTop: 24, paddingVertical: 14, backgroundColor: isDark ? '#1E293B' : '#F1F5F9', borderRadius: 100, alignItems: 'center'}} onPress={() => { setImportModal(false); setTimeout(() => { setIsImportMinimized(true); }, 150); }}>
                            <Text style={{color: isDark ? '#94A3B8' : '#64748B', fontWeight: '700', fontSize: 14}}>Minimize (Run in Background)</Text>
                         </TouchableOpacity>
                      </View>
                    )}
                    
                  </View>
                </View>
              </TouchableWithoutFeedback>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* 🚀 IMAGE 3 WALA EXACT RESTORE SUCCESS MODAL */}
      <Modal hardwareAccelerated={true} statusBarTranslucent={true} visible={showRestartModal} transparent animationType="fade">
        <View style={StyleSheet.absoluteFill}>
          <View style={styles.alertOverlayBg}>
            <View style={[styles.modalContent, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1, padding: 32 }]}>
              <View style={{width: 80, height: 80, borderRadius: 40, backgroundColor: primaryColor + '20', justifyContent: 'center', alignItems: 'center', marginBottom: 24}}>
                 <View style={{width: 60, height: 60, borderRadius: 30, backgroundColor: primaryColor, justifyContent: 'center', alignItems: 'center'}}>
                    <Feather name="refresh-cw" size={28} color="#FFF" />
                 </View>
              </View>
              <Text style={{fontSize: 22, fontWeight: '900', color: isDark ? '#F8FAFC' : '#0F172A', marginBottom: 12, textAlign: 'center'}}>Restore Complete! 🎉</Text>
              <Text style={{fontSize: 15, color: isDark ? '#94A3B8' : '#64748B', textAlign: 'center', lineHeight: 22, marginBottom: 32}}>
                 Your vault data has been successfully imported. The app will now automatically restart.
              </Text>
              <TouchableOpacity style={{ width: '100%', height: 56, borderRadius: 100, backgroundColor: primaryColor, justifyContent: 'center', alignItems: 'center' }} activeOpacity={0.8} onPress={async () => { 
                  setShowRestartModal(false); 
                  await updateSetting('lockOnExit', true); 
                  navigation.reset({ index: 0, routes: [{ name: 'Lock' }] }); 
              }}>
                <Text style={{ color: '#FFF', fontSize: 16, fontWeight: '800' }}>Restart App</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>


      <Modal hardwareAccelerated={true} statusBarTranslucent={true} visible={breakdownModal} animationType="fade" transparent={true}>
        <View style={StyleSheet.absoluteFill}>
          <View style={styles.alertOverlayBg}>
            <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => setBreakdownModal(false)} />
            <View style={[styles.modalContent, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1, width: '100%', padding: 24 }]}>
              <View style={{alignItems: 'center', marginBottom: 12}}><Feather name="pie-chart" size={40} color={primaryColor} /></View>
              <Text style={[styles.modalTitle, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>Security Breakdown</Text>
              <Text style={{fontSize: 12, color: isDark ? '#94A3B8' : '#64748B', marginTop: 2, marginBottom: 10, textAlign: 'center'}}>Tap any item to improve your security</Text>
              
              <View style={{width: '100%'}}>
                <TouchableOpacity style={{flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 16, borderBottomWidth: 1, borderColor: isDark ? '#1E293B' : '#F1F5F9'}} onPress={() => { setBreakdownModal(false); setTimeout(() => setPinModal(true), 400); }}>
                  <Text style={{fontSize: 15, color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: '500'}}>Master PIN Setup</Text>
                  <View style={{flexDirection: 'row', alignItems: 'center'}}><Text style={{fontSize: 13, fontWeight: '600', color: '#10B981', marginRight: 6}}>Secured</Text><Feather name="check" size={16} color="#10B981" /></View>
                </TouchableOpacity>
                <TouchableOpacity style={{flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 16, borderBottomWidth: 1, borderColor: isDark ? '#1E293B' : '#F1F5F9'}} onPress={() => { setBreakdownModal(false); setTimeout(() => { (settings?.fakePinEnabled || fakePinStatus !== 'unverified') ? showToast('Decoy Mode is active & secured', 'check-circle', '#10B981') : setFakePinModal(true) }, 300); }}>
                  <Text style={{fontSize: 15, color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: '500'}}>Decoy Mode</Text>
                  <View style={{flexDirection: 'row', alignItems: 'center'}}><Text style={{fontSize: 13, fontWeight: '600', color: fakePinStatus === 'verified' ? '#10B981' : primaryColor, marginRight: 6}}>{fakePinStatus === 'verified' ? 'Secured' : 'Set now'}</Text><Feather name={fakePinStatus === 'verified' ? "check" : "chevron-right"} size={16} color={fakePinStatus === 'verified' ? '#10B981' : primaryColor} /></View>
                </TouchableOpacity>
                <TouchableOpacity style={{flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 16, borderBottomWidth: 1, borderColor: isDark ? '#1E293B' : '#F1F5F9'}} onPress={() => { setBreakdownModal(false); setTimeout(() => { if(emailStatus === 'verified') { showToast('Recovery Email is verified & secure', 'check-circle', '#10B981'); } else { navigation.navigate('EmailSetup'); } }, 300); }}>
                  <Text style={{fontSize: 15, color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: '500'}}>Recovery Code</Text>
                  <View style={{flexDirection: 'row', alignItems: 'center'}}><Text style={{fontSize: 13, fontWeight: '600', color: recoveryCodeState ? '#10B981' : primaryColor, marginRight: 6}}>{recoveryCodeState ? 'Secured' : 'Set now'}</Text><Feather name={recoveryCodeState ? "check" : "chevron-right"} size={16} color={recoveryCodeState ? '#10B981' : primaryColor} /></View>
                </TouchableOpacity>
                <TouchableOpacity style={{flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 16}} onPress={() => { if(!settings?.blockScreenshots) { handleToggle('blockScreenshots', true); } else { setBreakdownModal(false); } }}>
                  <Text style={{fontSize: 15, color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: '500'}}>Block Screenshots</Text>
                  <View style={{flexDirection: 'row', alignItems: 'center'}}><Text style={{fontSize: 13, fontWeight: '600', color: settings?.blockScreenshots ? '#10B981' : primaryColor, marginRight: 6}}>{settings?.blockScreenshots ? 'Secured' : 'Set now'}</Text><Feather name={settings?.blockScreenshots ? "check" : "chevron-right"} size={16} color={settings?.blockScreenshots ? '#10B981' : primaryColor} /></View>
                </TouchableOpacity>
              </View>

              <TouchableOpacity style={[styles.deviceActionBtn, { backgroundColor: primaryColor, marginTop: 14 }]} onPress={() => setBreakdownModal(false)}><Text style={{color: '#FFF', fontSize: 16, fontWeight: 'bold'}}>Got it</Text></TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* PREMIUM COLOR PICKER MODAL */}
      <Modal hardwareAccelerated={true} statusBarTranslucent={true} visible={colorPickerModal} animationType="slide" transparent={true}>
        <View style={StyleSheet.absoluteFill}>
          <View style={styles.modalOverlayBottom}>
            <View style={[styles.colorBottomSheet, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1 }]}>
              
              <View style={styles.colorHeader}>
                <View>
                  <Text style={[styles.colorModalTitle, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>Accent Color</Text>
                  <Text style={[styles.colorModalSub, { color: isDark ? '#94A3B8' : '#64748B' }]}>Customize your app theme</Text>
                </View>
                <TouchableOpacity onPress={() => setColorPickerModal(false)} style={styles.colorCloseBtn}>
                  <Feather name="x" size={24} color={isDark ? '#F8FAFC' : '#0F172A'} />
                </TouchableOpacity>
              </View>

              <View style={{ backgroundColor: isDark ? '#1E293B' : '#F8FAFC', borderRadius: 24, padding: 20, marginBottom: 16, borderWidth: 1, borderColor: isDark ? '#334155' : '#E2E8F0', zIndex: 10 }}>
                <Text style={{ color: isDark ? '#94A3B8' : '#64748B', fontSize: 11, fontWeight: '800', letterSpacing: 1.5, marginBottom: 16 }}>LIVE PREVIEW</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: livePreviewColor + '20', justifyContent: 'center', alignItems: 'center', marginRight: 14 }}>
                       <Feather name="aperture" size={20} color={livePreviewColor} />
                    </View>
                    <Text style={{ color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: '800', fontSize: 16 }}>{livePreviewName}</Text>
                  </View>
                  <Switch trackColor={{ true: livePreviewColor + '80', false: isDark ? '#334155' : '#E2E8F0' }} thumbColor={livePreviewColor} value={true} />
                </View>
                <View style={{ width: '100%', height: 48, borderRadius: 100, backgroundColor: livePreviewColor, justifyContent: 'center', alignItems: 'center', marginTop: 20, shadowColor: livePreviewColor, shadowOpacity: 0.3, shadowRadius: 8, elevation: 4 }}>
                  <Text style={{ color: '#FFF', fontWeight: '800', fontSize: 15 }}>Sample Button</Text>
                </View>
              </View>

              <ScrollView scrollEnabled={!isColorDragging} contentContainerStyle={{ paddingBottom: 140 }} showsVerticalScrollIndicator={false}>

                                <View style={{ marginBottom: 28, marginTop: 10 }}>
                  <Text style={[styles.colorSectionTitle, { color: isDark ? '#94A3B8' : '#64748B' }]}>CUSTOM HUE SLIDER</Text>
                  <View 
                    onLayout={(e) => setHueBarWidth(e.nativeEvent.layout.width)}
                    onTouchStart={(e) => { setIsColorDragging(true); handleHueTouch(e); }}
                    onTouchMove={handleHueTouch}
                    onTouchEnd={() => setIsColorDragging(false)}
                    onTouchCancel={() => setIsColorDragging(false)}
                    style={{ height: 42, borderRadius: 100, overflow: 'hidden', borderWidth: 1, borderColor: isDark ? '#334155' : '#E2E8F0', position: 'relative', justifyContent: 'center' }}
                  >
                     <LinearGradient colors={['#FF0000', '#FFFF00', '#00FF00', '#00FFFF', '#0000FF', '#FF00FF', '#FF0000']} start={{x:0, y:0}} end={{x:1, y:0}} style={StyleSheet.absoluteFill} pointerEvents="none" />
                     <View style={{ position: 'absolute', width: 32, height: 32, borderRadius: 16, backgroundColor: '#FFF', borderWidth: 3, borderColor: livePreviewColor, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 4, elevation: 5, left: Math.max(4, Math.min((currentHue / 360) * hueBarWidth - 16, hueBarWidth - 36)) }} pointerEvents="none" />
                  </View>
                </View>

                {recentColors && recentColors.length > 0 && (
                  <View style={{ marginBottom: 28 }}>
                    <Text style={[styles.colorSectionTitle, { color: isDark ? '#94A3B8' : '#64748B' }]}>RECENTLY USED</Text>
                    <View style={{ flexDirection: 'row', gap: 12, paddingHorizontal: 4 }}>
                      {recentColors.slice(0, 6).map((hexCode, idx) => (
                        <TouchableOpacity key={idx} onPress={() => selectPreviewColor({ hex: hexCode, name: 'Recent Accent' })} style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: hexCode, justifyContent: 'center', alignItems: 'center', borderWidth: livePreviewColor === hexCode ? 2.5 : 1, borderColor: livePreviewColor === hexCode ? (isDark ? '#FFF' : '#0F172A') : 'rgba(255,255,255,0.15)' }}>
                          {livePreviewColor === hexCode && <Feather name="check" size={16} color="#FFF" />}
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                )}

                <View style={styles.colorSection}>
                  <Text style={[styles.colorSectionTitle, { color: isDark ? '#94A3B8' : '#64748B' }]}>PREMIUM QUICK SELECT</Text>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 5 }}>
                    {PREMIUM_5.map((c) => {
                      const isSelected = (livePreviewColor || '#8B5CF6').toUpperCase() === c.hex.toUpperCase();
                      return (
                        <TouchableOpacity key={c.name} onPress={() => selectPreviewColor({ hex: c.hex, name: c.name })} style={{ alignItems: 'center' }}>
                          <View style={{ width: 50, height: 50, borderRadius: 25, backgroundColor: c.hex, justifyContent: 'center', alignItems: 'center', borderWidth: isSelected ? 3 : 0, borderColor: isDark ? '#F8FAFC' : '#0F172A', elevation: isSelected ? 6 : 0 }}>
                            {isSelected && <Feather name="check" size={20} color="#FFF" />}
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {!showCustomPicker ? (
                  <>
                    <View style={styles.colorSection}>
                      <Text style={[styles.colorSectionTitle, { color: isDark ? '#94A3B8' : '#64748B' }]}>SOFT UI COLORS</Text>
                      <View style={[styles.colorGrid, { paddingHorizontal: 0 }]}>
                        {SOFT_COLORS.map((c) => {
                          const isSelected = livePreviewColor === c.hex || livePreviewColor === c.text;
                          return (
                            <Pressable key={c.name} style={({pressed}) => [styles.softColorBlock, { backgroundColor: c.hex }, isSelected && { borderColor: c.text, borderWidth: 2 }, pressed && { transform: [{ scale: 0.94 }] }]} onPress={() => selectPreviewColor({ hex: c.hex, text: c.text, name: c.name })}>
                               <Text style={{color: c.text, fontWeight: '700', fontSize: 14}}>{c.name.split(' ')[1]}</Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                    <View style={styles.colorSection}>
                      <Text style={[styles.colorSectionTitle, { color: isDark ? '#94A3B8' : '#64748B' }]}>PREMIUM GRADIENTS</Text>
                      <View style={styles.gradientGrid}>
                        {GRADIENT_COLORS.map((g) => {
                          const isSelected = livePreviewName === g.name;
                          return (
                            <Pressable key={g.name} style={({pressed}) => [styles.gradientBlock, pressed && { transform: [{ scale: 0.95 }] }]} onPress={() => selectPreviewColor({ hex: g.hex, name: g.name })}>
                              <LinearGradient colors={g.colors} start={{x:0, y:0}} end={{x:1, y:1}} style={styles.gradientFill}>
                                 {isSelected && <Feather name="check-circle" size={24} color="#FFFFFF" style={{position: 'absolute', right: 12, top: 12}} />}
                                 <Text style={styles.gradientText}>{g.name}</Text>
                                 <Text style={styles.gradientSubText}>{g.colors[0]} → {g.colors[1]}</Text>
                              </LinearGradient>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>

                    <TouchableOpacity style={[styles.customPickerBtn, { borderColor: isDark ? '#1E293B' : '#E2E8F0' }]} onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); setShowCustomPicker(true); }}>
                       <Feather name="aperture" size={18} color={isDark ? '#F8FAFC' : '#0F172A'} />
                       <Text style={{color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: '700', marginLeft: 8}}>Open Custom Color Palette</Text>
                    </TouchableOpacity>
                  </>
                ) : (
                  <View style={styles.colorSection}>
                    <View style={{flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20}}>
                      <Text style={[styles.colorSectionTitle, { color: isDark ? '#94A3B8' : '#64748B', marginBottom: 0 }]}>CUSTOM HEX CODE</Text>
                      <TouchableOpacity onPress={() => setShowCustomPicker(false)}><Text style={{color: primaryColor, fontWeight: '700', fontSize: 13}}>Back to Presets</Text></TouchableOpacity>
                    </View>
                    <View style={[styles.hexInputWrapper, { backgroundColor: isDark ? '#1E293B' : '#F3F4F6' }]}>
                      <View style={[styles.hexPreviewDot, { backgroundColor: livePreviewColor }]} />
                      <TextInput style={[styles.hexInput, { color: isDark ? '#F8FAFC' : '#0F172A' }]} value={customHex} onChangeText={handleHexInput} placeholder="#HEXCODE" placeholderTextColor={isDark ? '#64748B' : '#9CA3AF'} maxLength={7} autoCapitalize="characters" />
                    </View>
                    <Text style={[styles.colorSectionTitle, { color: isDark ? '#94A3B8' : '#64748B', marginTop: 24, marginBottom: 12 }]}>EXTENDED PALETTE</Text>
                    <View style={styles.spectrumGrid}>
                      {EXTENDED_PALETTE.map((hx, idx) => {
                        const isSelected = livePreviewColor === hx;
                        return (
                          <View key={idx} style={styles.spectrumBlockWrapper}>
                            <Pressable style={({pressed}) => [styles.spectrumBlock, { backgroundColor: hx }, isSelected && styles.spectrumBlockSelected, pressed && { transform: [{ scale: 0.85 }] }]} onPress={() => { selectPreviewColor({ hex: hx, name: 'Custom' }); setCustomHex(hx); }}>
                              {isSelected && <Feather name="check" size={16} color="#FFFFFF" style={{textShadowColor: 'rgba(0,0,0,0.5)', textShadowRadius: 2, textShadowOffset: {width: 0, height: 1}}} />}
                            </Pressable>
                          </View>
                        );
                      })}
                    </View>
                  </View>
                )}
              </ScrollView>
              
              <View style={[styles.floatingActionBox, { backgroundColor: isDark ? 'rgba(15, 23, 42, 0.85)' : 'rgba(255, 255, 255, 0.9)', borderColor: isDark ? '#1E293B' : '#E2E8F0' }]}>
                <BlurView intensity={20} tint={isDark ? "dark" : "light"} style={StyleSheet.absoluteFill} />
                
                <TouchableOpacity style={[styles.floatingResetBtn, { backgroundColor: isDark ? '#1E293B' : '#F1F5F9' }]} onPress={handleSystemDefault}>
                  <Feather name="rotate-ccw" size={20} color={isDark ? '#F8FAFC' : '#0F172A'} />
                </TouchableOpacity>
                
                <TouchableOpacity style={[styles.floatingApplyBtn, { backgroundColor: livePreviewColor }]} onPress={applySelectedTheme}>
                  <Text style={styles.floatingApplyText}>Apply Theme</Text>
                </TouchableOpacity>
              </View>

            </View>
          </View>
        </View>
      </Modal>

      <Modal hardwareAccelerated={true} statusBarTranslucent={true} visible={lockProfileModal} animationType="fade" transparent={true}>
        <View style={StyleSheet.absoluteFill}>
          <View style={styles.modalOverlayCenter}>
            <View style={[styles.modalContent, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1 }]}>
              <View style={{alignItems: 'center', marginBottom: 12}}><Feather name="shield" size={32} color={primaryColor} /></View>
              <Text style={[styles.modalTitle, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>App Lock Profile</Text>
              <Text style={[styles.modalSub, { color: isDark ? '#94A3B8' : '#64748B' }]}>Select your preferred security level.</Text>
              <TouchableOpacity style={[styles.timerOptBtn, { borderBottomColor: isDark ? '#1E293B' : '#F1F5F9' }]} onPress={() => handleLockProfileChange('BIO_OR_PIN')}>
                <Text style={[styles.timerOptText, { color: isDark ? '#F8FAFC' : '#0F172A' }, lockProfileState === 'BIO_OR_PIN' && {color: primaryColor, fontWeight: '700'}]}>Biometric or PIN (Default)</Text>
                {lockProfileState === 'BIO_OR_PIN' && <Feather name="check-circle" size={18} color={primaryColor} />}
              </TouchableOpacity>
              <TouchableOpacity style={[styles.timerOptBtn, { borderBottomColor: isDark ? '#1E293B' : '#F1F5F9' }]} onPress={() => handleLockProfileChange('PIN')}>
                <Text style={[styles.timerOptText, { color: isDark ? '#F8FAFC' : '#0F172A' }, lockProfileState === 'PIN' && {color: primaryColor, fontWeight: '700'}]}>PIN Only</Text>
                {lockProfileState === 'PIN' && <Feather name="check-circle" size={18} color={primaryColor} />}
              </TouchableOpacity>
              <TouchableOpacity style={[styles.timerOptBtn, { borderBottomColor: isDark ? '#1E293B' : '#F1F5F9' }]} onPress={() => handleLockProfileChange('DUAL')}>
                <View>
                   <Text style={[styles.timerOptText, { color: isDark ? '#F8FAFC' : '#0F172A' }, lockProfileState === 'DUAL' && {color: primaryColor, fontWeight: '700'}]}>Dual Mode (High Security)</Text>
                   <Text style={{fontSize: 12, color: isDark ? '#64748B' : '#94A3B8', marginTop: 4}}>Requires both PIN and Fingerprint.</Text>
                </View>
                {lockProfileState === 'DUAL' && <Feather name="check-circle" size={18} color={primaryColor} />}
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setLockProfileModal(false)} style={{marginTop: 20, alignItems: 'center'}}><Text style={{color: isDark ? '#94A3B8' : '#64748B', fontWeight: '600'}}>Cancel</Text></TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal hardwareAccelerated={true} statusBarTranslucent={true} visible={timerModal} animationType="fade" transparent={true}>
        <View style={StyleSheet.absoluteFill}>
          <View style={styles.modalOverlayCenter}>
            <View style={[styles.modalContent, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1 }]}>
              <Text style={[styles.modalTitle, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>Auto-lock Timer</Text>
              <Text style={[styles.modalSub, { color: isDark ? '#94A3B8' : '#64748B' }]}>Select inactivity time before vault locks.</Text>
              {timerOptions.map(opt => (
                <TouchableOpacity key={opt} style={[styles.timerOptBtn, { borderBottomColor: isDark ? '#1E293B' : '#F1F5F9' }]} onPress={() => { handleToggle('autoLockTimer', opt); setTimerModal(false); }}>
                  <Text style={[styles.timerOptText, { color: isDark ? '#F8FAFC' : '#0F172A' }, settings?.autoLockTimer === opt && {color: primaryColor, fontWeight: '700'}]}>{opt}</Text>
                  {settings?.autoLockTimer === opt && <Feather name="check-circle" size={18} color={primaryColor} />}
                </TouchableOpacity>
              ))}
              <TouchableOpacity onPress={() => setTimerModal(false)} style={{marginTop: 20, alignItems: 'center'}}><Text style={{color: isDark ? '#94A3B8' : '#64748B', fontWeight: '600'}}>Cancel</Text></TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal hardwareAccelerated={true} statusBarTranslucent={true} visible={showEmailRequiredModal} animationType="fade" transparent={true}>
        <View style={StyleSheet.absoluteFill}>
          <View style={styles.modalOverlayCenter}>
            <View style={[styles.modalContent, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1 }]}>
              <View style={{width: 64, height: 64, borderRadius: 32, backgroundColor: isDark ? '#1E293B' : '#F1F5F9', justifyContent: 'center', alignItems: 'center', marginBottom: 16}}><Feather name="mail" size={32} color={primaryColor} /></View>
              <Text style={[styles.modalTitle, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>Email Required</Text>
              <Text style={[styles.modalSub, {textAlign: 'center', color: isDark ? '#94A3B8' : '#64748B'}]}>To ensure your data can be recovered, please link your email before exporting a backup.</Text>
              <TouchableOpacity style={{width: '100%', height: 54, backgroundColor: primaryColor, borderRadius: 100, justifyContent: 'center', alignItems: 'center', marginBottom: 12}} onPress={() => { setShowEmailRequiredModal(false); navigation.navigate('EmailSetup'); }}><Text style={{color: '#FFF', fontSize: 16, fontWeight: 'bold'}}>Link Email Now</Text></TouchableOpacity>
              <TouchableOpacity style={{width: '100%', height: 50, backgroundColor: 'transparent', borderRadius: 100, justifyContent: 'center', alignItems: 'center'}} onPress={() => setShowEmailRequiredModal(false)}><Text style={{color: isDark ? '#94A3B8' : '#64748B', fontSize: 16, fontWeight: '700'}}>Cancel</Text></TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal hardwareAccelerated={true} statusBarTranslucent={true} visible={createRecoveryModal} animationType="slide" transparent={true}>
        <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={StyleSheet.absoluteFill}>
            <View style={styles.modalOverlayCenter}>
              <View style={[styles.modalContent, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1 }]}>
                <View style={{alignItems: 'center', marginBottom: 16}}><Feather name="shield" size={40} color={primaryColor} /></View>
                <Text style={[styles.modalTitle, {textAlign: 'center', color: isDark ? '#F8FAFC' : '#0F172A' }]}>Set Recovery Code</Text>
                <Text style={[styles.modalSub, {textAlign: 'center', color: isDark ? '#94A3B8' : '#64748B'}]}>Enter a 4–6 digit numeric code. This will help recover your vault if you forget your PIN.</Text>
                <TextInput style={[styles.modalInput, { backgroundColor: isDark ? '#1E293B' : '#F8FAFC', borderColor: isDark ? '#334155' : '#E2E8F0', color: isDark ? '#F8FAFC' : '#0F172A' }]} keyboardType="numeric" maxLength={6} placeholder=" • • • • " placeholderTextColor={isDark ? '#64748B' : '#9CA3AF'} value={customRecoveryCode} onChangeText={setCustomRecoveryCode} />
                <View style={{flexDirection: 'row', justifyContent: 'space-between', marginTop: 10, width: '100%', gap: 10}}>
                  <TouchableOpacity style={[styles.modalBtnCancel, { backgroundColor: isDark ? '#1E293B' : '#F1F5F9' }]} onPress={() => { Keyboard.dismiss(); setTimeout(() => { setCreateRecoveryModal(false); }, 150); }}><Text style={{color: isDark ? '#94A3B8' : '#64748B', fontWeight: '600'}}>Cancel</Text></TouchableOpacity>
                  <TouchableOpacity style={[styles.modalBtnAction, { backgroundColor: primaryColor }]} onPress={() => { Keyboard.dismiss(); setTimeout(() => { saveCustomRecoveryCode(); }, 150); }}><Text style={{color: '#FFF', fontWeight: 'bold'}}>Save Code</Text></TouchableOpacity>
                </View>
              </View>
            </View>
          </KeyboardAvoidingView>
        </TouchableWithoutFeedback>
      </Modal>

      <Modal hardwareAccelerated={true} statusBarTranslucent={true} visible={recoveryModal} animationType="fade" transparent={true}>
        <View style={StyleSheet.absoluteFill}>
          <View style={styles.modalOverlayCenter}>
            <View style={[styles.modalContent, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1 }]}>
              <View style={{alignItems: 'center', marginBottom: 16}}><Feather name="shield" size={40} color={primaryColor} /></View>
              <Text style={[styles.modalTitle, {textAlign: 'center', color: isDark ? '#F8FAFC' : '#0F172A' }]}>Recovery Code</Text>
              <Text style={[styles.modalSub, {textAlign: 'center', color: '#EF4444', fontWeight: 'bold'}]}>IMPORTANT: Do not forget this. Save it offline securely.</Text>
              <View style={[styles.codeBox, { borderColor: primaryColor, backgroundColor: isDark ? '#1E293B' : '#F8FAFC' }]}><Text style={[styles.codeText, { color: primaryColor }]}>{recoveryCodeState}</Text></View>
              <TouchableOpacity style={[styles.copyBtnFull, { backgroundColor: primaryColor }]} onPress={copyCode}><Feather name="copy" size={18} color="#FFF" style={{marginRight: 8}} /><Text style={{color: '#FFF', fontWeight: 'bold', fontSize: 16}}>I have saved this securely</Text></TouchableOpacity>
              <TouchableOpacity onPress={() => setRecoveryModal(false)} style={{marginTop: 16, alignItems: 'center'}}><Text style={{color: isDark ? '#94A3B8' : '#64748B', fontWeight: '600'}}>Close</Text></TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal hardwareAccelerated={true} statusBarTranslucent={true} visible={showImportWarning} animationType="fade" transparent={true}>
        <View style={StyleSheet.absoluteFill}>
          <View style={styles.modalOverlayCenter}>
            <View style={[styles.modalContent, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1 }]}>
              <View style={{width: 64, height: 64, borderRadius: 32, backgroundColor: isDark ? '#1E293B' : '#F1F5F9', justifyContent: 'center', alignItems: 'center', marginBottom: 16}}><Feather name="alert-triangle" size={32} color={primaryColor} /></View>
              <Text style={[styles.modalTitle, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>Secure Session Required</Text>
              <Text style={[styles.modalSub, {textAlign: 'center', color: isDark ? '#94A3B8' : '#64748B'}]}>This action requires uninterrupted access. Auto-lock may interrupt the process.</Text>
              <View style={{flexDirection: 'row', backgroundColor: isDark ? '#1E293B' : '#F8FAFC', padding: 12, borderRadius: 16, marginBottom: 24, width: '100%', alignItems: 'flex-start'}}><Feather name="info" size={14} color={isDark ? '#94A3B8' : '#64748B'} /><Text style={{fontSize: 12, color: isDark ? '#94A3B8' : '#64748B', marginLeft: 8, flex: 1, lineHeight: 18}}>Lock will be restored automatically after the process completes.</Text></View>
              <TouchableOpacity style={{width: '100%', height: 56, backgroundColor: primaryColor, borderRadius: 100, justifyContent: 'center', alignItems: 'center', marginBottom: 12}} onPress={handleDisableAndContinueFlow}><Text style={{color: '#FFF', fontSize: 15, fontWeight: 'bold'}}>Disable Lock & Continue</Text></TouchableOpacity>
              <TouchableOpacity style={{width: '100%', height: 50, backgroundColor: 'transparent', borderRadius: 100, justifyContent: 'center', alignItems: 'center'}} onPress={() => setShowImportWarning(false)}><Text style={{color: isDark ? '#94A3B8' : '#64748B', fontSize: 15, fontWeight: '700'}}>Cancel</Text></TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <ChangeMasterPinModal visible={pinModal} onClose={() => setPinModal(false)} isDark={isDark} themeColors={themeColors} onSaveSuccess={() => { setPinModal(false); showToast('Master PIN updated', 'key'); }} />
      <SetupFakePinModal visible={fakePinModal} onClose={() => setFakePinModal(false)} isDark={isDark} themeColors={themeColors} onSaveSuccess={() => { setFakePinModal(false); setFakePinStatus('verified'); showToast('Decoy Mode Active', 'user-x'); }} />
      
      <Modal hardwareAccelerated={true} statusBarTranslucent={true} visible={fakePinActionModal} animationType="fade" transparent={true}>
        <View style={StyleSheet.absoluteFill}>
          <View style={styles.modalOverlayCenter}>
            <View style={[styles.modalContent, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1 }]}>
              <View style={{alignItems: 'center', marginBottom: 16}}><Feather name="user-check" size={40} color={primaryColor} /></View>
              <Text style={[styles.modalTitle, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>Fake PIN</Text>
              <Text style={[styles.modalSub, { color: isDark ? '#94A3B8' : '#64748B' }]}>Decoy mode is currently active.</Text>
              <TouchableOpacity style={{ flexDirection: 'row', alignItems: 'center', width: '100%', height: 60, borderBottomWidth: 1, borderBottomColor: isDark ? '#1E293B' : '#F1F5F9' }} onPress={() => { setFakePinActionModal(false); setFakePinModal(true); }}>
                <Feather name="edit-2" size={24} color={primaryColor} style={{ marginRight: 16 }} />
                <Text style={{ fontSize: 16, fontWeight: '600', color: isDark ? '#F8FAFC' : '#0F172A' }}>Change Fake PIN</Text>
              </TouchableOpacity>
              <TouchableOpacity style={{ flexDirection: 'row', alignItems: 'center', width: '100%', height: 60 }} onPress={disableFakePin}>
                <Feather name="x-circle" size={24} color="#EF4444" style={{ marginRight: 16 }} />
                <Text style={{ fontSize: 16, fontWeight: '600', color: '#EF4444' }}>Disable Fake PIN</Text>
              </TouchableOpacity>
              <TouchableOpacity style={{ width: '100%', height: 54, backgroundColor: isDark ? '#1E293B' : '#F1F5F9', borderRadius: 100, justifyContent: 'center', alignItems: 'center', marginTop: 16 }} onPress={() => setFakePinActionModal(false)}>
                <Text style={{ color: isDark ? '#94A3B8' : '#64748B', fontWeight: '700' }}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>


      <Modal hardwareAccelerated={true} statusBarTranslucent={true} visible={resetStep > 0} animationType="fade" transparent={true}>
        <View style={StyleSheet.absoluteFill}>
          <View style={styles.alertOverlayBg}>
            <View style={[styles.premiumResetModalCompact, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1 }]}>
              {resetStep === 1 && (
                <>
                  <View style={styles.resetHeaderRow}>
                    <View style={[styles.dangerIconCircle, { backgroundColor: '#FEF2F2' }]}><Feather name="alert-triangle" size={32} color="#EF4444" /></View>
                  </View>
                  <Text style={[styles.resetModalTitleCompact, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>Wipe Vault?</Text>
                  <Text style={[styles.resetModalDescCompact, { color: isDark ? '#94A3B8' : '#64748B', marginBottom: 24 }]}>This will permanently delete ALL passwords, photos, and files. This action CANNOT be undone.</Text>
                  <View style={styles.resetBtnRow}>
                    <TouchableOpacity style={[styles.resetBtnCancelHalf, { backgroundColor: isDark ? '#1E293B' : '#F1F5F9' }]} onPress={() => setResetStep(0)}>
                      <Text style={{ color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: '700' }}>Cancel</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.resetBtnActionHalf} onPress={executePremiumWipe}>
                      <Text style={{ color: '#FFF', fontWeight: '800' }}>Wipe Data</Text>
                    </TouchableOpacity>
                  </View>
                </>
              )}
              {resetStep === 2 && (
                <View style={{ alignItems: 'center', paddingVertical: 20 }}>
                  <ActivityIndicator size="large" color="#EF4444" style={{ marginBottom: 16, transform: [{scale: 1.5}] }} />
                  <Text style={{ color: isDark ? '#F8FAFC' : '#0F172A', fontSize: 18, fontWeight: '800' }}>{wipeStatusText || 'Erasing data...'}</Text>
                </View>
              )}
              {resetStep === 3 && (
                <View style={{ alignItems: 'center', paddingVertical: 10 }}>
                  <View style={[styles.dangerIconCircle, { backgroundColor: '#ECFDF5' }]}><Feather name="check" size={32} color="#10B981" /></View>
                  <Text style={[styles.resetModalTitleCompact, { color: isDark ? '#F8FAFC' : '#0F172A', marginBottom: 8 }]}>Vault Destroyed</Text>
                  <Text style={[styles.resetModalDescCompact, { color: isDark ? '#94A3B8' : '#64748B', textAlign: 'center', marginBottom: 24 }]}>All data has been wiped. App will now restart.</Text>
                  <TouchableOpacity style={[styles.resetBtnActionHalf, { width: '100%', backgroundColor: primaryColor }]} onPress={() => { setResetStep(0); navigation.reset({ index: 0, routes: [{ name: 'Lock' }] }); }}>
                    <Text style={{ color: '#FFF', fontWeight: '800' }}>Restart App</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          </View>
        </View>
      </Modal>
      <Modal visible={showShareAppModal} transparent statusBarTranslucent animationType="fade" onRequestClose={() => setShowShareAppModal(false)}>
        <View style={[StyleSheet.absoluteFill, { zIndex: 120000 }]}>
          <BlurView intensity={30} tint="dark" style={[StyleSheet.absoluteFill, { justifyContent: 'center', alignItems: 'center' }]}>
            <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => setShowShareAppModal(false)} />
            <View style={{ width: '88%', backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderRadius: 28, padding: 24, shadowColor: '#000', shadowOffset: {width: 0, height: 10}, shadowOpacity: 0.3, shadowRadius: 20, borderWidth: 1, borderColor: isDark ? '#1E293B' : '#E2E8F0' }}>
               <View style={{ alignItems: 'center', marginBottom: 20, paddingTop: 10 }}>
                  <View style={{ width: 68, height: 68, borderRadius: 24, backgroundColor: primaryColor + '15', justifyContent: 'center', alignItems: 'center', marginBottom: 16 }}>
                      <Feather name="send" size={30} color={primaryColor} style={{ marginLeft: -3, marginTop: 2 }} />
                  </View>
                  <Text style={{ fontSize: 22, fontWeight: '900', color: isDark ? '#F8FAFC' : '#0F172A', marginBottom: 8, textAlign: 'center', letterSpacing: -0.5 }}>Share The Security</Text>
                  <Text style={{ color: isDark ? '#94A3B8' : '#64748B', textAlign: 'center', fontSize: 14, lineHeight: 21, paddingHorizontal: 10 }}>Help your friends and family protect their digital lives with SafeLocker.</Text>
               </View>
               <TouchableOpacity activeOpacity={0.8} onPress={handleCopyAppLink} style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: isDark ? '#1E293B' : '#F8FAFC', paddingHorizontal: 16, paddingVertical: 14, borderRadius: 18, marginBottom: 22, borderWidth: 1, borderColor: isDark ? '#334155' : '#E2E8F0' }}>
                  <View style={{ width: 28, height: 28, borderRadius: 10, backgroundColor: primaryColor + '20', justifyContent: 'center', alignItems: 'center', marginRight: 12 }}>
                     <Feather name="shield" size={14} color={primaryColor} />
                  </View>
                  <Text style={{ flex: 1, color: isDark ? '#F8FAFC' : '#0F172A', fontSize: 15, fontWeight: '800', letterSpacing: 0.2 }} numberOfLines={1}>SafeLocker Official</Text>
                  <View style={{ backgroundColor: isAppCopied ? '#10B981' : primaryColor + '15', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 100 }}>
                     <Text style={{ color: isAppCopied ? '#FFF' : primaryColor, fontSize: 12, fontWeight: '800' }}>{isAppCopied ? 'Copied!' : 'Copy Link'}</Text>
                  </View>
               </TouchableOpacity>
               <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
                  <TouchableOpacity onPress={() => handleOpenAppWeb(OFFICIAL_PORTAL_URL)} style={{ flex: 1, height: 54, borderRadius: 16, backgroundColor: isDark ? '#1E293B' : '#F1F5F9', justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: isDark ? '#334155' : '#E2E8F0' }}>
                     <Feather name="globe" size={20} color={isDark ? '#F8FAFC' : '#0F172A'} style={{ marginBottom: 4 }} />
                     <Text style={{ color: isDark ? '#F8FAFC' : '#0F172A', fontSize: 11, fontWeight: '700' }}>Open Web</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={handleShareAppNative} style={{ flex: 1.5, height: 54, borderRadius: 16, backgroundColor: primaryColor, justifyContent: 'center', alignItems: 'center', flexDirection: 'row', shadowColor: primaryColor, shadowOffset: {width: 0, height: 4}, shadowOpacity: 0.3, shadowRadius: 8, elevation: 4 }}>
                     <Feather name="share-2" size={18} color="#FFF" style={{ marginRight: 8 }} />
                     <Text style={{ color: '#FFF', fontSize: 15, fontWeight: '800' }}>Share Now</Text>
                  </TouchableOpacity>
               </View>
            </View>
          </BlurView>
        </View>
      </Modal>

      {/* 🚀 MANUAL CHECK-FOR-UPDATES MODAL */}
      <Modal
        visible={Boolean(manualUpdateModal)}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => setManualUpdateModal(null)}
      >
        <View style={[StyleSheet.absoluteFill, { zIndex: 125000 }]}>
          <BlurView intensity={30} tint={isDark ? 'dark' : 'light'} style={[StyleSheet.absoluteFill, { justifyContent: 'center', alignItems: 'center', padding: 24, backgroundColor: 'rgba(2, 6, 23, 0.55)' }]}>
            <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => setManualUpdateModal(null)} />
            <View style={{ width: '100%', maxWidth: 345, backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderRadius: 28, padding: 24, alignItems: 'center', borderWidth: 1, borderColor: isDark ? '#1E293B' : '#E2E8F0', elevation: 20 }}>
              <View style={{ width: 64, height: 64, borderRadius: 22, backgroundColor: primaryColor + '1A', justifyContent: 'center', alignItems: 'center', marginBottom: 14 }}>
                <Feather name="download-cloud" size={28} color={primaryColor} />
              </View>

              <View style={{ paddingHorizontal: 12, paddingVertical: 5, borderRadius: 100, backgroundColor: 'rgba(16, 185, 129, 0.14)', borderWidth: 1, borderColor: 'rgba(16, 185, 129, 0.3)', marginBottom: 12 }}>
                <Text style={{ color: '#10B981', fontSize: 11.5, fontWeight: '800', letterSpacing: 0.4 }}>
                  v{CURRENT_APP_VERSION} → v{manualUpdateModal?.latestVersion}
                </Text>
              </View>

              <Text style={{ fontSize: 21, fontWeight: '900', color: isDark ? '#F8FAFC' : '#0F172A', marginBottom: 8, textAlign: 'center' }}>
                Update Available
              </Text>
              <Text style={{ color: isDark ? '#94A3B8' : '#64748B', fontSize: 13.5, textAlign: 'center', lineHeight: 20, marginBottom: 16 }}>
                A newer SafeLocker build is ready to download from the official website.
              </Text>

              {manualUpdateModal?.notes?.length > 0 && (
                <View style={{ width: '100%', padding: 14, borderRadius: 18, backgroundColor: isDark ? '#1E293B' : '#F8FAFC', borderWidth: 1, borderColor: isDark ? '#334155' : '#E2E8F0', marginBottom: 20 }}>
                  <Text style={{ fontSize: 11, fontWeight: '800', color: primaryColor, letterSpacing: 0.8, marginBottom: 8 }}>WHAT'S NEW</Text>
                  {manualUpdateModal.notes.slice(0, 4).map((note, idx) => (
                    <View key={idx} style={{ flexDirection: 'row', alignItems: 'flex-start', marginBottom: idx === manualUpdateModal.notes.length - 1 ? 0 : 6 }}>
                      <Feather name="check" size={13} color="#10B981" style={{ marginTop: 3, marginRight: 8 }} />
                      <Text style={{ flex: 1, fontSize: 12.5, fontWeight: '600', color: isDark ? '#CBD5E1' : '#334155', lineHeight: 18 }}>{note}</Text>
                    </View>
                  ))}
                </View>
              )}

              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => {
                  const url = manualUpdateModal?.downloadUrl || OFFICIAL_PORTAL_URL;
                  setManualUpdateModal(null);
                  handleOpenAppWeb(url);
                }}
                style={{ width: '100%', height: 52, borderRadius: 16, backgroundColor: primaryColor, flexDirection: 'row', justifyContent: 'center', alignItems: 'center' }}
              >
                <Feather name="external-link" size={16} color="#FFFFFF" style={{ marginRight: 8 }} />
                <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: '800' }}>Update Now</Text>
              </TouchableOpacity>

              <TouchableOpacity
                activeOpacity={0.7}
                onPress={() => setManualUpdateModal(null)}
                style={{ width: '100%', paddingVertical: 12, marginTop: 6, alignItems: 'center' }}
              >
                <Text style={{ color: isDark ? '#94A3B8' : '#64748B', fontSize: 13.5, fontWeight: '700' }}>Maybe Later</Text>
              </TouchableOpacity>
            </View>
          </BlurView>
        </View>
      </Modal>
    </View>
</>
  );
};

const ChangeMasterPinModal = ({ visible, onClose, isDark, themeColors, onSaveSuccess }) => {
  const [pinStep, setPinStep] = useState(1);
  const [tempPins, setTempPins] = useState({ current: '', new: '', confirm: '' });
  const [errorMsg, setErrorMsg] = useState('');
  const [failedTries, setFailedTries] = useState(0);
  const [lockoutUntil, setLockoutUntil] = useState(0);
  const pinInputRef = useRef(null);

  useEffect(() => {
    if (visible) {
      setPinStep(1); setTempPins({ current: '', new: '', confirm: '' }); setErrorMsg('');
      if (lockoutUntil && Date.now() >= lockoutUntil) {
        setFailedTries(0);
        setLockoutUntil(0);
      }
      setTimeout(() => pinInputRef.current?.focus(), 300);
    }
  }, [visible]);

  const handleNext = async () => {
    const actualPin = await getMasterPin();
    if (pinStep === 1) {
      if (lockoutUntil && Date.now() < lockoutUntil) {
        const secs = Math.ceil((lockoutUntil - Date.now()) / 1000);
        setErrorMsg(`Too many wrong attempts. Try again in ${secs}s.`);
        return;
      }
      const isCooldownOver = lockoutUntil && Date.now() >= lockoutUntil;
      if (isCooldownOver) { setFailedTries(0); setLockoutUntil(0); }

      if (tempPins.current === actualPin) { setFailedTries(0); setLockoutUntil(0); setPinStep(2); setErrorMsg(''); }
      else {
        const nextTries = (isCooldownOver ? 0 : failedTries) + 1;
        setFailedTries(nextTries);
        if (nextTries >= 3) {
          setLockoutUntil(Date.now() + 30000);
          setErrorMsg('3 failed attempts. Wait 30s before trying again.');
        } else {
          setErrorMsg(`Incorrect Current PIN! (${nextTries}/3)`);
        }
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        setTempPins({...tempPins, current: ''});
      }
    }
    else if (pinStep === 2) { 
      if (!/^\d{4}$/.test(tempPins.new)) { setErrorMsg('PIN must be 4 numeric digits.'); return; }
      const fakePin = await getFakePin();
      if (fakePin && tempPins.new === fakePin) {
        setErrorMsg('Master PIN cannot be same as Fake PIN!');
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        return;
      }
      setPinStep(3); setErrorMsg('');
    } 
    else if (pinStep === 3) {
      if (tempPins.new === tempPins.confirm) {
        let activeKey = getActiveVaultKey();
        if (!activeKey) {
          try { activeKey = await CryptoEngine.getVaultKey(actualPin); } catch (e) {}
        }
        const success = activeKey ? await CryptoEngine.resetPinWithRecovery(activeKey, tempPins.new) : false;
        
        if (success) {
          await saveMasterPin(tempPins.new);
          await logActivity('Security', 'MASTER_PIN_CHANGED', 'Master PIN was updated from Settings.', 'CRITICAL');
          onSaveSuccess();
        } else {
          setErrorMsg('Encryption sync error. Data is safe. Try again.');
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        }
      } else { 
        setErrorMsg('PINs do not match.'); 
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        setPinStep(2); 
        setTempPins({ ...tempPins, confirm: '' }); 
      }
    }
  };

  if(!visible) return null;
  return (
    <Modal hardwareAccelerated={true} statusBarTranslucent={true} visible={visible} animationType="fade" transparent={true}>
      <View style={StyleSheet.absoluteFill}>
        <View style={styles.alertOverlayBg}>
          <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
            <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{width: '100%', alignItems: 'center'}}>
              <View style={[styles.modalContent, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1, width: '100%' }]}>
                <View style={{alignItems: 'center', marginBottom: 16}}><Feather name="key" size={40} color={themeColors?.primary} /></View>
                <Text style={[styles.modalTitle, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>Change Master PIN</Text>
                <Text style={styles.modalSub}>{pinStep === 1 ? 'Enter CURRENT PIN' : pinStep === 2 ? 'Create NEW 4-digit PIN' : 'Confirm NEW PIN'}</Text>
                <Pressable style={styles.otpContainer} onPress={() => pinInputRef.current?.focus()}>
                  <View style={[styles.otpPressableArea, { pointerEvents: 'none' }]}>
                    {[0, 1, 2, 3].map((index) => {
                      const val = pinStep === 1 ? tempPins.current : pinStep === 2 ? tempPins.new : tempPins.confirm;
                      return (
                        <View key={index} style={[styles.otpDigitBoxCompact, { flex: 1, height: 64, marginHorizontal: 4, backgroundColor: isDark ? '#1E293B' : '#F8FAFC', borderColor: errorMsg ? '#EF4444' : (val.length === index ? themeColors?.primary : (isDark ? '#334155' : '#E2E8F0')), borderWidth: val.length === index || errorMsg ? 2 : 1 }]}>
                          <Text style={{ fontSize: 24, color: isDark ? '#F8FAFC' : '#0F172A' }}>{val[index] ? '●' : ''}</Text>
                        </View>
                      );
                    })}
                  </View>
                  <TextInput ref={pinInputRef} style={[StyleSheet.absoluteFillObject, { opacity: 0 }]} keyboardType="number-pad" maxLength={4} value={pinStep === 1 ? tempPins.current : pinStep === 2 ? tempPins.new : tempPins.confirm} onChangeText={(val) => { const clean = val.replace(/[^0-9]/g, ''); setTempPins({ ...tempPins, [pinStep === 1 ? 'current' : pinStep === 2 ? 'new' : 'confirm']: clean }); setErrorMsg(''); }} caretHidden={true} />
                </Pressable>
                {errorMsg ? <Text style={{color: '#EF4444', fontWeight: '700', marginBottom: 12}}>{errorMsg}</Text> : null}
                <View style={{flexDirection: 'row', justifyContent: 'space-between', marginTop: 10, width: '100%', gap: 10}}>
                  <TouchableOpacity style={[styles.modalBtnCancel, { backgroundColor: isDark ? '#1E293B' : '#F1F5F9' }]} onPress={() => { Keyboard.dismiss(); setTimeout(() => { onClose(); }, 150); }}><Text style={{color: isDark ? '#94A3B8' : '#64748B', fontWeight: '600'}}>Cancel</Text></TouchableOpacity>
                  <TouchableOpacity style={[styles.modalBtnAction, { backgroundColor: themeColors?.primary }]} onPress={() => { Keyboard.dismiss(); setTimeout(() => { handleNext(); }, 150); }}><Text style={{color: '#FFF', fontWeight: 'bold'}}>Next</Text></TouchableOpacity>
                </View>
              </View>
            </KeyboardAvoidingView>
          </TouchableWithoutFeedback>
        </View>
      </View>
    </Modal>
  );
};

const SetupFakePinModal = ({ visible, onClose, isDark, themeColors, onSaveSuccess }) => {
  const [fakePinStep, setFakePinStep] = useState(1);
  const [tempFakePins, setTempFakePins] = useState({ new: '', confirm: '' });
  const [errorMsg, setErrorMsg] = useState('');
  const fakePinInputRef = useRef(null);

  useEffect(() => {
    if (visible) {
      setFakePinStep(1); setTempFakePins({ new: '', confirm: '' }); setErrorMsg('');
      setTimeout(() => fakePinInputRef.current?.focus(), 300);
    }
  }, [visible]);

  const handleNext = async () => {
    if (fakePinStep === 1) {
      if (tempFakePins.new.length !== 4) return setErrorMsg("PIN must be 4 digits.");
      const actualPin = await getMasterPin(); 
      if (tempFakePins.new === actualPin) {
        setErrorMsg("Fake PIN cannot be same as Master PIN!"); Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error); return;
      }
      setFakePinStep(2); setErrorMsg('');
    } else if (fakePinStep === 2) {
      if (tempFakePins.new === tempFakePins.confirm) {
        await saveFakePin(tempFakePins.new); 
        onSaveSuccess();
      } else { 
        setErrorMsg("PINs do not match."); Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        setFakePinStep(1); setTempFakePins({ new: '', confirm: '' }); 
      }
    }
  };

  if(!visible) return null;
  return (
    <Modal hardwareAccelerated={true} statusBarTranslucent={true} visible={visible} animationType="fade" transparent={true}>
      <View style={StyleSheet.absoluteFill}>
        <View style={styles.alertOverlayBg}>
          <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
            <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{width: '100%', alignItems: 'center'}}>
              <View style={[styles.modalContent, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1, width: '100%' }]}>
                <View style={{alignItems: 'center', marginBottom: 16}}><Feather name="user-x" size={40} color={themeColors?.primary} /></View>
                <Text style={[styles.modalTitle, {textAlign: 'center', color: isDark ? '#F8FAFC' : '#0F172A' }]}>Setup Fake PIN</Text>
                <Text style={[styles.modalSub, {textAlign: 'center', color: isDark ? '#94A3B8' : '#64748B'}]}>{fakePinStep === 1 ? 'Create a 4-digit Fake PIN for Decoy Mode.' : 'Confirm your Fake PIN.'}</Text>
                <Pressable style={styles.otpContainer} onPress={() => fakePinInputRef.current?.focus()}>
                  <View style={[styles.otpPressableArea, { pointerEvents: 'none' }]}>
                    {[0, 1, 2, 3].map((index) => {
                      const val = fakePinStep === 1 ? tempFakePins.new : tempFakePins.confirm;
                      return (
                        <View key={index} style={[styles.otpDigitBoxCompact, { flex: 1, height: 64, marginHorizontal: 4, backgroundColor: isDark ? '#1E293B' : '#F8FAFC', borderColor: errorMsg ? '#EF4444' : (val.length === index ? themeColors?.primary : (isDark ? '#334155' : '#E2E8F0')), borderWidth: val.length === index || errorMsg ? 2 : 1 }]}>
                          <Text style={{ fontSize: 24, color: isDark ? '#F8FAFC' : '#0F172A' }}>{val[index] ? '●' : ''}</Text>
                        </View>
                      );
                    })}
                  </View>
                  <TextInput ref={fakePinInputRef} style={[StyleSheet.absoluteFillObject, { opacity: 0 }]} keyboardType="number-pad" maxLength={4} value={fakePinStep === 1 ? tempFakePins.new : tempFakePins.confirm} onChangeText={(val) => { const clean = val.replace(/[^0-9]/g, ''); setTempFakePins({ ...tempFakePins, [fakePinStep === 1 ? 'new' : 'confirm']: clean }); setErrorMsg(''); }} caretHidden={true} />
                </Pressable>
                {errorMsg ? <Text style={{color: '#EF4444', fontWeight: '700', marginBottom: 12}}>{errorMsg}</Text> : null}
                <View style={{flexDirection: 'row', justifyContent: 'space-between', marginTop: 10, width: '100%', gap: 10}}>
                  <TouchableOpacity style={[styles.modalBtnCancel, { backgroundColor: isDark ? '#1E293B' : '#F1F5F9' }]} onPress={() => { Keyboard.dismiss(); setTimeout(() => { onClose(); }, 150); }}><Text style={{color: isDark ? '#94A3B8' : '#64748B', fontWeight: '600'}}>Cancel</Text></TouchableOpacity>
                  <TouchableOpacity style={[styles.modalBtnAction, { backgroundColor: themeColors?.primary }]} onPress={() => { Keyboard.dismiss(); setTimeout(() => { handleNext(); }, 150); }}><Text style={{color: '#FFF', fontWeight: 'bold'}}>Save</Text></TouchableOpacity>
                </View>
              </View>
            </KeyboardAvoidingView>
          </TouchableWithoutFeedback>
        </View>
      </View>        
    </Modal>
  );
};

const styles = StyleSheet.create({
  containerMain: { flex: 1, width: '100%', height: '100%' }, 
  scrollContent: { paddingBottom: 80 }, 
  headerTitleMain: { fontSize: 32, fontWeight: '800', letterSpacing: -0.5, paddingHorizontal: 20, marginBottom: 20 },
  
  heroCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 104, marginHorizontal: 20, borderRadius: 24, paddingHorizontal: 20, marginBottom: 24 },
  heroLeft: { flexDirection: 'row', alignItems: 'center' },
  scoreRingText: { fontSize: 16, fontWeight: '800' },
  heroTextContainer: { marginLeft: 16 },
  heroScoreText: { fontSize: 20, fontWeight: '800' },
  heroSubText: { fontSize: 12, fontWeight: '700', marginTop: 2 },
  
  wizardCard: { marginHorizontal: 20, borderRadius: 24, padding: 24, marginBottom: 24 },
  wizardTitle: { fontSize: 16, fontWeight: '800', marginBottom: 16 },
  wizardProgressBg: { width: '100%', height: 6, borderRadius: 3, backgroundColor: '#E2E8F0', marginBottom: 16, overflow: 'hidden' },
  wizardProgressFill: { height: '100%', borderRadius: 3 },
  wizardStepsRow: { flexDirection: 'row', justifyContent: 'space-between' },
  wizardStep: { alignItems: 'center' },
  wizardStepText: { fontSize: 11, fontWeight: '700', marginTop: 6 },

  sectionTitle: { fontSize: 12, fontWeight: '800', letterSpacing: 1.5, marginTop: 12, marginBottom: 12, marginLeft: 24 },
  card: { width: '90%', alignSelf: 'center', borderRadius: 24, paddingVertical: 8, marginBottom: 28, overflow: 'hidden' },
  dangerCard: { width: '90%', alignSelf: 'center', borderRadius: 24, paddingVertical: 20, paddingHorizontal: 24, marginBottom: 140, marginTop: 10, flexDirection: 'row', alignItems: 'center' },
  expandBtn: { paddingVertical: 16, alignItems: 'center', borderTopWidth: 1 },
  expandBtnText: { fontSize: 14, fontWeight: '700' },
  
  row: { width: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 14, paddingHorizontal: 20 },
  rowLeft: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  iconBox: { width: 50, height: 50, borderRadius: 25, justifyContent: 'center', alignItems: 'center', marginRight: 16 }, 
  rowTitle: { fontSize: 16, fontWeight: '600', flexShrink: 1 },
  rowSub: { fontSize: 12, marginTop: 4 },
  rowRight: { flexDirection: 'row', alignItems: 'center' },
  rowValue: { fontSize: 14, marginRight: 8, fontWeight: '600' },
  badge: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 100, marginRight: 8 }, 
  badgeText: { fontSize: 11, fontWeight: '800' },
  dangerBox: { borderRadius: 24, paddingHorizontal: 16, marginTop: 8, marginBottom: 8, borderWidth: 1 },
  
  smartToggleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, height: 56 },
  smartToggleText: { fontSize: 15, fontWeight: '600' },

  stickyHeader: { position: 'absolute', top: 0, left: 0, right: 0, height: Platform.OS === 'ios' ? 100 : 90, zIndex: 100 },
  stickyHeaderContent: { flex: 1, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', paddingHorizontal: 20, paddingBottom: 14 },
  stickyTitle: { fontSize: 20, fontWeight: '800' },
  miniScorePill: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 100 },

  modalOverlayCenter: { flex: 1, backgroundColor: 'rgba(0,0,0,0.85)', justifyContent: 'center', alignItems: 'center', padding: 24 },
  modalContent: { width: '100%', borderRadius: 28, padding: 24, alignItems: 'center', overflow: 'hidden' },
  modalTitle: { fontSize: 24, fontWeight: '900', marginBottom: 10 },
  modalSub: { fontSize: 15, marginBottom: 24, lineHeight: 22, textAlign: 'center' },
  modalInput: { height: 60, borderRadius: 100, fontSize: 24, fontWeight: 'bold', letterSpacing: 10, marginBottom: 24, borderWidth: 1, width: '100%', textAlign: 'center', paddingHorizontal: 24 },
  modalBtnCancel: { flex: 1, height: 56, justifyContent: 'center', alignItems: 'center', borderRadius: 100 },
  modalBtnAction: { flex: 1, height: 56, justifyContent: 'center', alignItems: 'center', borderRadius: 100 },
  codeBox: { borderStyle: 'dashed', borderWidth: 2, padding: 20, borderRadius: 24, alignItems: 'center', marginBottom: 24, width: '100%' },
  codeText: { fontSize: 20, fontWeight: '800', letterSpacing: 4 },
  copyBtnFull: { width: '100%', height: 58, borderRadius: 100, flexDirection: 'row', justifyContent: 'center', alignItems: 'center' },
  timerOptBtn: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 16, borderBottomWidth: 1, width: '100%' },
  timerOptText: { fontSize: 16, fontWeight: '600' },
  
  breakdownRow: { flexDirection: 'row', justifyContent: 'space-between', width: '100%', paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: 'rgba(150,150,150,0.1)' },
  deviceActionBtn: { width: '100%', height: 56, borderRadius: 100, justifyContent: 'center', alignItems: 'center' },

  smartErrorCard: { width: '100%', borderRadius: 28, padding: 28, alignItems: 'center' },
  errorIconCircle: { width: 72, height: 72, borderRadius: 36, justifyContent: 'center', alignItems: 'center', marginBottom: 20 },
  errorTitle: { fontSize: 24, fontWeight: '900', marginBottom: 10, textAlign: 'center' },
  errorDesc: { fontSize: 15, textAlign: 'center', lineHeight: 22, marginBottom: 32 },
  timerTextDisplay: { fontSize: 14, fontWeight: '700', textAlign: 'center', marginBottom: 24 },
  errorActions: { width: '100%', flexDirection: 'column', alignItems: 'center', gap: 14 },
  errorBtnPrimary: { width: '100%', height: 56, borderRadius: 100 },
  errorBtnPrimaryGradient: { flex: 1, borderRadius: 100, justifyContent: 'center', alignItems: 'center' },
  errorBtnTryText: { color: '#FFF', fontSize: 16, fontWeight: '800' },
  errorBtnTrySecondary: { width: '100%', height: 56, borderRadius: 100, backgroundColor: '#F3F4F6', justifyContent: 'center', alignItems: 'center' },
  errorBtnTryTextSecondary: { color: '#4B5563', fontSize: 16, fontWeight: '700' },

  otpContainer: { width: '100%', marginBottom: 24, alignItems: 'center' },
  otpPressableArea: { flexDirection: 'row', justifyContent: 'space-between', width: '100%', gap: 10 },
  otpDigitBoxCompact: { flex: 1, aspectRatio: 0.85, borderRadius: 16, justifyContent: 'center', alignItems: 'center' },

  pulseCircle: { width: 100, height: 100, borderRadius: 50, borderWidth: 1.5, justifyContent: 'center', alignItems: 'center', marginBottom: 24 },
  iconCircle: { width: 80, height: 80, borderRadius: 40, justifyContent: 'center', alignItems: 'center' },
  alertTitle: { fontSize: 26, fontWeight: '900', textAlign: 'center', marginBottom: 12 },
  alertMessage: { fontSize: 15, textAlign: 'center', fontWeight: '500', marginBottom: 32, lineHeight: 22 },

  analyzerBox: { width: 240, padding: 28, borderRadius: 36, alignItems: 'center' },
  analyzerTitle: { fontSize: 18, fontWeight: '800', marginBottom: 6 },
  analyzerSub: { fontSize: 14, textAlign: 'center', fontWeight: '500' },

  modalOverlayBottom: { flex: 1, backgroundColor: 'rgba(0,0,0,0.85)', justifyContent: 'flex-end' },
  colorBottomSheet: { width: '100%', height: '90%', borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 24, paddingTop: 24 },
  colorHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 },
  colorModalTitle: { fontSize: 26, fontWeight: '800', marginBottom: 6 },
  colorModalSub: { fontSize: 15, fontWeight: '600' },
  colorCloseBtn: { width: 44, height: 44, justifyContent: 'center', alignItems: 'flex-end' },
  
  colorSection: { marginBottom: 32 },
  colorSectionTitle: { fontSize: 12, fontWeight: '800', letterSpacing: 1.5, marginBottom: 16, marginLeft: 4 },
  
  colorGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 14 },
  softColorBlock: { width: '48%', height: 76, borderRadius: 24, justifyContent: 'center', alignItems: 'center' },
  gradientGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 14 },
  gradientBlock: { width: '48%', height: 100, borderRadius: 24, overflow: 'hidden' },
  gradientFill: { flex: 1, justifyContent: 'flex-end', padding: 14 },
  gradientText: { color: '#FFF', fontSize: 15, fontWeight: '800', textShadowColor: 'rgba(0,0,0,0.3)', textShadowOffset: {width: 0, height: 1}, textShadowRadius: 3, marginBottom: 4 },
  gradientSubText: { color: 'rgba(255,255,255,0.9)', fontSize: 11, fontWeight: '700' },

  hexInputWrapper: { flexDirection: 'row', alignItems: 'center', height: 60, borderRadius: 100, paddingHorizontal: 20, marginBottom: 12 },
  hexPreviewDot: { width: 28, height: 28, borderRadius: 14, marginRight: 14 },
  hexInput: { flex: 1, fontSize: 20, fontWeight: '800', letterSpacing: 1.5 },

  spectrumGrid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6 },
  spectrumBlockWrapper: { width: '16.666%', padding: 6 }, 
  spectrumBlock: { width: '100%', aspectRatio: 1, borderRadius: 16, justifyContent: 'center', alignItems: 'center' },
  spectrumBlockSelected: { borderWidth: 3, borderColor: '#FFF' },

  customPickerBtn: { width: '100%', height: 60, borderRadius: 100, borderWidth: 1.5, borderStyle: 'dashed', flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: 12 },

  floatingActionBox: {
    position: 'absolute',
    bottom: 24,
    left: 20,
    right: 20,
    flexDirection: 'row',
    alignItems: 'center',
    padding: 8,
    borderRadius: 100,
    borderWidth: 1,
    overflow: 'hidden'
  },
  floatingResetBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  floatingApplyBtn: {
    flex: 1,
    height: 48,
    borderRadius: 100,
    justifyContent: 'center',
    alignItems: 'center',
  },
  floatingApplyText: {
    color: '#FFF',
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 0.5
  },

  premiumToast: { 
    position: 'absolute', bottom: 110, left: 20, right: 20, zIndex: 9999999,
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 14, 
    borderRadius: 20, backgroundColor: '#0F172A', 
    borderWidth: 1, borderColor: '#1E293B', elevation: 12
  },
  smartToastText: { flex: 1, flexShrink: 1, color: '#FFFFFF', fontSize: 13.5, fontWeight: '700', lineHeight: 19 },

  alertOverlayBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.85)', justifyContent: 'center', alignItems: 'center', padding: 24 },
  
  premiumResetModalCompact: { width: '100%', borderRadius: 28, padding: 24 },
  resetHeaderRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 20 },
  dangerIconSmall: { width: 56, height: 56, borderRadius: 28, justifyContent: 'center', alignItems: 'center', marginRight: 16 },
  dangerIconCircle: { width: 72, height: 72, borderRadius: 36, justifyContent: 'center', alignItems: 'center', marginBottom: 20 },
  resetModalTitleCompact: { fontSize: 24, fontWeight: '900' },
  resetModalDescCompact: { fontSize: 14, marginTop: 4 },
  resetBtnRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  resetBtnActionHalf: { flex: 1, height: 56, borderRadius: 100, backgroundColor: '#EF4444', justifyContent: 'center', alignItems: 'center' },
  resetBtnCancelHalf: { flex: 1, height: 56, borderRadius: 100, justifyContent: 'center', alignItems: 'center' }
});