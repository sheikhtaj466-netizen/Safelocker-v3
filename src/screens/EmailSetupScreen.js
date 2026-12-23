// File: src/screens/EmailSetupScreen.js
import React, { useState, useEffect, useRef, useContext } from 'react';
import { 
  View, Text, StyleSheet, SafeAreaView, TextInput, 
  TouchableOpacity, ActivityIndicator, Alert, Animated, Platform, Pressable, Modal,
  KeyboardAvoidingView, ScrollView, Keyboard 
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient'; 
import * as Haptics from 'expo-haptics';
import { BlurView } from 'expo-blur';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { ThemeContext } from '../ThemeContext';
import { updateSetting, getSettings, logActivity } from '../utils/storage'; 
import { showAppAlert } from '../components/AppAlertModal';

const API_BASE_URL = 'https://safelockers.sheikhtaj3010.workers.dev';

const BP_COLORS = {
  primary: '#6C5CE7', success: '#10B981', danger: '#EF4444',
  textMain: '#111827', textSub: '#6B7280', inputBg: '#F3F4F6',
  bg: '#FAFAFB', cardBorder: '#E5E7EB', modalBorder: '#FECACA'
};

const SETUP_OTP_SEC_KEY = 'SAFELOCKER_EMAIL_SETUP_OTP_SEC_V1';
const MAX_OTP_ATTEMPTS = 5;
const OTP_LOCKOUT_MS = 15 * 60 * 1000;
const MAX_OTP_SENDS_PER_HOUR = 5;
const OTP_COOLDOWN_STEPS = [30, 60, 120];

const formatLockClock = (totalSec) => {
  const s = Math.max(0, totalSec);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

const readSetupOtpSec = async () => {
  try {
    const raw = await AsyncStorage.getItem(SETUP_OTP_SEC_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const now = Date.now();
    const sendHistory = Array.isArray(parsed.sendHistory)
      ? parsed.sendHistory.filter(ts => now - ts < 3600000)
      : [];
    const lockUntil = parsed.lockUntil && parsed.lockUntil > now ? parsed.lockUntil : 0;
    const resendUntil = parsed.resendUntil && parsed.resendUntil > now ? parsed.resendUntil : 0;
    const attempts = lockUntil > 0 ? MAX_OTP_ATTEMPTS : (parsed.attempts || 0);
    return {
      attempts: parsed.lockUntil && parsed.lockUntil <= now ? 0 : attempts,
      lockUntil,
      resendUntil,
      sendHistory,
      consecutiveSends: sendHistory.length === 0 ? 0 : (parsed.consecutiveSends || 0)
    };
  } catch (e) {
    return { attempts: 0, lockUntil: 0, resendUntil: 0, sendHistory: [], consecutiveSends: 0 };
  }
};

const writeSetupOtpSec = async (state) => {
  try { await AsyncStorage.setItem(SETUP_OTP_SEC_KEY, JSON.stringify(state)); } catch (e) {}
};

const OTPInputBox = ({ value, setValue, inputRef, isDark, themeColors, isDanger, disabled = false }) => {
  const activeColor = isDanger ? '#EF4444' : (themeColors?.primary || '#6C5CE7');
  return (
    <View style={styles.otpContainer}>
      <Pressable style={styles.otpContainerInner} onPress={() => !disabled && inputRef.current?.focus()}>
        <View style={[styles.otpPressableArea, { pointerEvents: 'none' }]}>
          {[0, 1, 2, 3, 4, 5].map((index) => {
            const isActive = !disabled && value.length === index;
            const isFilled = value.length > index;
            return (
              <View key={index} style={[styles.otpDigitBoxCompact, { 
                backgroundColor: disabled ? (isDark ? '#0F172A' : '#F1F5F9') : (isDark ? '#1E293B' : '#F8FAFC'), 
                borderColor: disabled ? (isDark ? '#1E293B' : '#E2E8F0') : (isActive ? activeColor : (isFilled ? activeColor + '60' : (isDark ? '#334155' : '#E2E8F0')))
              }]}>
                <Text style={[styles.otpDigitText, { color: disabled ? (isDark ? '#475569' : '#94A3B8') : (isDark ? '#F8FAFC' : '#0F172A') }]}>{value[index] || ''}</Text>
              </View>
            );
          })}
        </View>
        <TextInput 
          ref={inputRef}
          editable={!disabled}
          pointerEvents={disabled ? 'none' : 'auto'}
          style={[StyleSheet.absoluteFillObject, { opacity: 0 }]} 
          keyboardType="number-pad" 
          maxLength={6} 
          value={value} 
          onChangeText={(v) => { if (!disabled) setValue(v.replace(/[^0-9]/g, '')); }} 
          caretHidden={true} 
          autoCorrect={false} 
          blurOnSubmit={false}
        />
      </Pressable>
    </View>
  );
};

// Cloudflare me APP_API_SECRET set karne ke baad same key EXPO_PUBLIC_API_SECRET me daalna
const APP_API_SECRET = process.env.EXPO_PUBLIC_API_SECRET || '';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const safeJson = async (res) => {
  const txt = await res.text();
  try { return { ...JSON.parse(txt), status: res.status }; }
  catch (e) { return { success: false, status: res.status, message: 'Server returned an unexpected response.' }; }
};

const fetchWithRetry = async (url, options = {}, retries = 2) => {
  const customHeaders = {
    'Accept': 'application/json',
    'Content-Type': 'application/json',
    ...(APP_API_SECRET ? { 'X-SafeLocker-Key': APP_API_SECRET } : {}),
    ...(options.headers || {})
  };

  for (let i = 0; i < retries; i++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(url, { ...options, headers: customHeaders, signal: controller.signal });
      clearTimeout(timer);
      return response;
    } catch (error) {
      clearTimeout(timer);
      if (i === retries - 1) {
        throw new Error(error?.name === 'AbortError' ? "Request timed out. Check your internet." : "Unable to reach security server. Please check your internet connection.");
      }
      await new Promise(resolve => setTimeout(resolve, 1500));
    }
  }
};

export default function EmailSetupScreen({ route, navigation }) {
  const { isDark, themeColors } = useContext(ThemeContext);
  const primaryColor = themeColors?.primary || '#12C7B2';
  
  const [viewState, setViewState] = useState('LOADING'); 
  const [currentEmail, setCurrentEmail] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [otp, setOtp] = useState('');
  
  const [isLoading, setIsLoading] = useState(false);
  const [isChangingEmail, setIsChangingEmail] = useState(false); 
  const [isRemovingEmail, setIsRemovingEmail] = useState(false); 
  const [isMainActionLoading, setIsMainActionLoading] = useState(false); 
  const [isRemoveActionLoading, setIsRemoveActionLoading] = useState(false); 
  const [loadingText, setLoadingText] = useState(''); 

  const [timeLeft, setTimeLeft] = useState(0);
  const [otpAttempts, setOtpAttempts] = useState(0);
  const [otpLockLeft, setOtpLockLeft] = useState(0);
  const [otpErrorMsg, setOtpErrorMsg] = useState('');
  const lastSentEmailRef = useRef('');
  const otpShakeAnim = useRef(new Animated.Value(0)).current;
  const [isSuccess, setIsSuccess] = useState(false);
  const [showFullEmail, setShowFullEmail] = useState(false);
  const [isTestingMail, setIsTestingMail] = useState(false);

  const handleQuickTestMail = async () => {
    if (!currentEmail || isTestingMail) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setIsTestingMail(true);
    try {
      const nowTime = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
      const res = await fetchWithRetry(`${API_BASE_URL}/send-test-mail`, {
        method: 'POST',
        body: JSON.stringify({
          email: currentEmail,
          templateData: {
            subject: '✅ SafeLocker v3.0: Recovery Email Active',
            heading: 'Recovery Email Operational',
            body: 'Your recovery email is securely linked with SafeLocker v3.0.\n\nAll future Master PIN reset codes and encrypted backup verification OTPs will be delivered to this inbox.',
            statusBadge: 'Verified & Active Channel',
            context: `Source: Recovery Email Screen\nSecurity: AES-256 Zero-Knowledge\nTime: ${nowTime} IST`,
            footer: 'SafeLocker v3.0 Security Engine'
          }
        })
      });
      const data = await safeJson(res);
      setIsTestingMail(false);
      if (data.success) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        showAppAlert('Test Mail Sent ✓', `A verification email has been sent to ${maskEmailSmart(currentEmail)}. Please check your inbox.`);
      } else {
        showAppAlert('Test Failed', data.message || 'Could not send test email.');
      }
    } catch (e) {
      setIsTestingMail(false);
      showAppAlert('Network Error', e.message);
    }
  };

  const [changeEmailModalVisible, setChangeEmailModalVisible] = useState(false); 
  const [removeEmailModalVisible, setRemoveEmailModalVisible] = useState(false); 
  const [showCongratsModal, setShowCongratsModal] = useState(false); 
  const [showRemoveCongratsModal, setShowRemoveCongratsModal] = useState(false); 
  const [showOnboardingCompleteModal, setShowOnboardingCompleteModal] = useState(false);
  
  const [infoModalVisible, setInfoModalVisible] = useState(false);

  const [showSecureSessionWarning, setShowSecureSessionWarning] = useState(false);
  const [pendingAction, setPendingAction] = useState(null);

  const [oldOtp, setOldOtp] = useState(''); 
  const [removeOtp, setRemoveOtp] = useState(''); 

  const scaleAnim = useRef(new Animated.Value(0)).current; 
  const sadScaleAnim = useRef(new Animated.Value(0)).current; 
  const changeEmailScaleAnim = useRef(new Animated.Value(0)).current;
  const removeEmailScaleAnim = useRef(new Animated.Value(0)).current;
  const smileSlideAnim = useRef(new Animated.Value(-100)).current;
  const sadSlideAnim = useRef(new Animated.Value(-100)).current;
  const infoScale = useRef(new Animated.Value(0.85)).current;
  const infoOpacity = useRef(new Animated.Value(0)).current;

  const otpInputRef = useRef(null);
  const oldOtpInputRef = useRef(null);
  const removeOtpInputRef = useRef(null);
  const lockWasOnRef = useRef(false);

  const isFirstTimeSetup = useRef(false);

  const syncSetupOtpSec = async () => {
    const sec = await readSetupOtpSec();
    const now = Date.now();
    setOtpAttempts(sec.attempts);
    setOtpLockLeft(sec.lockUntil > now ? Math.ceil((sec.lockUntil - now) / 1000) : 0);
    setTimeLeft(sec.resendUntil > now ? Math.ceil((sec.resendUntil - now) / 1000) : 0);
    if (sec.lockUntil > now) setOtpErrorMsg('Verification locked for 15 minutes.');
    else if (sec.attempts > 0) setOtpErrorMsg(`${MAX_OTP_ATTEMPTS - sec.attempts} attempts remaining`);
    else setOtpErrorMsg('');
  };

  const triggerOtpShake = () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    Animated.sequence([
      Animated.timing(otpShakeAnim, { toValue: 10, duration: 50, useNativeDriver: true }),
      Animated.timing(otpShakeAnim, { toValue: -10, duration: 50, useNativeDriver: true }),
      Animated.timing(otpShakeAnim, { toValue: 10, duration: 50, useNativeDriver: true }),
      Animated.timing(otpShakeAnim, { toValue: 0, duration: 50, useNativeDriver: true })
    ]).start();
  };

  useEffect(() => {
    loadEmailData();
    syncSetupOtpSec();
    return () => { global.otpSessionActive = false; global.otpSessionExpiry = null; restoreLockStateSafe(); };
  }, []);

  const loadEmailData = async () => {
    try {
      const savedEmail = await AsyncStorage.getItem('SAFEGALLERY_RECOVERY_EMAIL') || await AsyncStorage.getItem('RECOVERY_EMAIL');
      const isVerified = await AsyncStorage.getItem('SAFEGALLERY_EMAIL_VERIFIED') || await AsyncStorage.getItem('EMAIL_VERIFIED');
      if (savedEmail && isVerified === 'true') {
        isFirstTimeSetup.current = false;
        setCurrentEmail(savedEmail); 
        setViewState('MANAGE');
      } else { 
        isFirstTimeSetup.current = !!route?.params?.isFromOnboarding; 
        setViewState('ADD'); 
      }
    } catch (e) { 
      isFirstTimeSetup.current = !!route?.params?.isFromOnboarding; 
      setViewState('ADD'); 
    }
  };

  useEffect(() => {
    if (timeLeft <= 0 && otpLockLeft <= 0) return;
    const interval = setInterval(() => {
      setTimeLeft(prev => (prev > 0 ? prev - 1 : 0));
      setOtpLockLeft(prev => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, [timeLeft > 0, otpLockLeft > 0]);

  useEffect(() => {
    if (timeLeft === 0 && viewState === 'OTP') { global.otpSessionActive = false; }
  }, [timeLeft, viewState]);

  useEffect(() => {
    if (otpLockLeft === 0 && otpAttempts >= MAX_OTP_ATTEMPTS) {
      setOtpAttempts(0);
      setOtpErrorMsg('');
    }
  }, [otpLockLeft]);

  useEffect(() => { if (otp.length === 6 && !isLoading && !isSuccess && otpLockLeft === 0) verifyOtp(); }, [otp, otpLockLeft]);
  useEffect(() => { if (changeEmailModalVisible && oldOtp.length === 6 && !isChangingEmail && otpLockLeft === 0) verifyOldOtp(); }, [oldOtp, changeEmailModalVisible, otpLockLeft]);
  useEffect(() => { if (removeEmailModalVisible && removeOtp.length === 6 && !isRemovingEmail && otpLockLeft === 0) verifyRemoveOtp(); }, [removeOtp, removeEmailModalVisible, otpLockLeft]);

  const restoreLockStateSafe = async () => { 
    if (lockWasOnRef.current) { await updateSetting('lockOnExit', true); lockWasOnRef.current = false; } 
    global.activeFlow = 'NORMAL'; global.ignoreAppLock = false; global.isAuthenticating = false;
  };

  const showInfoPopup = () => {
    setInfoModalVisible(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Animated.parallel([
      Animated.spring(infoScale, { toValue: 1, friction: 7, tension: 50, useNativeDriver: true }),
      Animated.timing(infoOpacity, { toValue: 1, duration: 200, useNativeDriver: true })
    ]).start();
  };

  const closeInfoPopup = () => {
    Animated.parallel([
      Animated.timing(infoScale, { toValue: 0.85, duration: 200, useNativeDriver: true }),
      Animated.timing(infoOpacity, { toValue: 0, duration: 200, useNativeDriver: true })
    ]).start(() => setInfoModalVisible(false));
  };

  const runSmileAnimationFlow = () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); setShowCongratsModal(true);
    Animated.parallel([ Animated.spring(scaleAnim, { toValue: 1, tension: 50, friction: 7, useNativeDriver: true }), Animated.spring(smileSlideAnim, { toValue: 0, tension: 65, friction: 10, useNativeDriver: true }) ]).start();
  };

  const runSadAnimationFlow = () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning); setShowRemoveCongratsModal(true);
    Animated.parallel([ Animated.spring(sadScaleAnim, { toValue: 1, tension: 50, friction: 7, useNativeDriver: true }), Animated.spring(sadSlideAnim, { toValue: 0, tension: 65, friction: 10, useNativeDriver: true }) ]).start();
  };

  const maskEmailSmart = (emailText) => {
    if (!emailText || !emailText.includes('@')) return emailText;
    const [name, domain] = emailText.split('@');
    if (name.length <= 2) return `${name}***@${domain}`;
    return `${name.substring(0, 2)}****${name.slice(-2)}@${domain}`;
  };

  const checkSendRateLimit = async (targetEmail, allowResume = false) => {
    const sec = await readSetupOtpSec();
    const now = Date.now();
    if (sec.lockUntil > now) {
      const remSec = Math.ceil((sec.lockUntil - now) / 1000);
      setOtpLockLeft(remSec);
      setOtpAttempts(MAX_OTP_ATTEMPTS);
      showAppAlert('Verification Locked', `Too many failed OTP attempts. Please wait ${formatLockClock(remSec)} before trying again.`);
      return { ok: false };
    }
    if (sec.resendUntil > now) {
      const waitSec = Math.ceil((sec.resendUntil - now) / 1000);
      setTimeLeft(waitSec);
      if (allowResume && lastSentEmailRef.current === targetEmail) {
        return { ok: false, resume: true, waitSec };
      }
      showAppAlert('Please Wait', `A code was recently sent. Please wait ${waitSec}s before requesting another.`);
      return { ok: false };
    }
    if (sec.sendHistory.length >= MAX_OTP_SENDS_PER_HOUR) {
      const oldest = Math.min(...sec.sendHistory);
      const waitMins = Math.max(1, Math.ceil((oldest + 3600000 - now) / 60000));
      showAppAlert('Hourly Limit Reached', `Max ${MAX_OTP_SENDS_PER_HOUR} OTP requests allowed per hour. Try again in ${waitMins} min.`);
      return { ok: false };
    }
    return { ok: true, sec };
  };

  const recordSendSuccess = async (sec, targetEmail) => {
    const stepIdx = Math.min(sec.consecutiveSends, OTP_COOLDOWN_STEPS.length - 1);
    const cooldownSec = OTP_COOLDOWN_STEPS[stepIdx];
    await writeSetupOtpSec({
      ...sec,
      resendUntil: Date.now() + cooldownSec * 1000,
      sendHistory: [...sec.sendHistory, Date.now()],
      consecutiveSends: sec.consecutiveSends + 1
    });
    lastSentEmailRef.current = targetEmail;
    setTimeLeft(cooldownSec);
    if (sec.attempts === 0) setOtpErrorMsg('');
    return cooldownSec;
  };

  const resetAttemptsOnVerifySuccess = async () => {
    const sec = await readSetupOtpSec();
    await writeSetupOtpSec({ ...sec, attempts: 0, lockUntil: 0, resendUntil: 0, consecutiveSends: 0 });
    lastSentEmailRef.current = '';
    setOtpAttempts(0);
    setOtpLockLeft(0);
    setOtpErrorMsg('');
  };

  const handleFailedVerifyAttempt = async (data, actionLabel) => {
    const sec = await readSetupOtpSec();
    if (data?.status === 429 || data?.locked) {
      const lockSec = Number(data.retryAfter) || Math.ceil(OTP_LOCKOUT_MS / 1000);
      await writeSetupOtpSec({ ...sec, attempts: 0, lockUntil: Date.now() + lockSec * 1000 });
      setOtpAttempts(MAX_OTP_ATTEMPTS);
      setOtpLockLeft(lockSec);
      setOtpErrorMsg(data.message || 'Too many failed attempts. Locked temporarily.');
      await logActivity('Security', 'OTP_BRUTEFORCE_LOCK', `${actionLabel} OTP locked by server rate limit.`, 'CRITICAL');
      triggerOtpShake();
      return true;
    }

    const nextAttempts = sec.attempts + 1;
    if (nextAttempts >= MAX_OTP_ATTEMPTS) {
      const lockSec = Math.ceil(OTP_LOCKOUT_MS / 1000);
      await writeSetupOtpSec({ ...sec, attempts: 0, lockUntil: Date.now() + OTP_LOCKOUT_MS });
      setOtpAttempts(MAX_OTP_ATTEMPTS);
      setOtpLockLeft(lockSec);
      setOtpErrorMsg('Too many failed attempts. Locked for 15 minutes.');
      await logActivity('Security', 'OTP_BRUTEFORCE_LOCK', `5 failed ${actionLabel} OTP attempts. Locked for 15 minutes.`, 'CRITICAL');
      triggerOtpShake();
      return true;
    }

    const remaining = MAX_OTP_ATTEMPTS - nextAttempts;
    await writeSetupOtpSec({ ...sec, attempts: nextAttempts });
    setOtpAttempts(nextAttempts);
    setOtpErrorMsg(`Incorrect OTP • ${remaining} ${remaining === 1 ? 'attempt' : 'attempts'} remaining`);
    await logActivity('Security', 'FAILED_EMAIL_OTP', `Invalid ${actionLabel} OTP attempt (${nextAttempts}/${MAX_OTP_ATTEMPTS}).`, 'IMPORTANT');
    triggerOtpShake();
    return false;
  };

  const sendOtp = async (isResend = false) => {
    Keyboard.dismiss(); 
    const cleanEmail = newEmail.toLowerCase().trim();
    if (!EMAIL_REGEX.test(cleanEmail)) return showAppAlert('Invalid', 'Please enter a valid email address.');
    if (cleanEmail === currentEmail) return showAppAlert('Already Linked', 'This email is already linked.');

    const check = await checkSendRateLimit(cleanEmail, !isResend);
    if (!check.ok) {
      if (check.resume) {
        setViewState('OTP');
        setTimeout(() => otpInputRef.current?.focus(), 400);
      }
      return;
    }

    setIsLoading(true); setLoadingText('Connecting to server...'); 
    try {
      const res = await fetchWithRetry(`${API_BASE_URL}/send-otp`, { method: 'POST', body: JSON.stringify({ email: cleanEmail, otpType: 'VERIFY_EMAIL' }) });
      const data = await safeJson(res);
      setIsLoading(false); setLoadingText('');
      if (data.success) {
        await recordSendSuccess(check.sec, cleanEmail);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        global.otpSessionActive = true; global.otpSessionExpiry = Date.now() + 5 * 60000; 
        setViewState('OTP'); setOtp(''); setTimeout(() => otpInputRef.current?.focus(), 600); 
      } else { showAppAlert('Email Error', data.message || 'Could not send OTP.'); }
    } catch (e) { setIsLoading(false); setLoadingText(''); showAppAlert('Connection Failed', e.message); }
  };

  const verifyOtp = async () => {
    if (otp.length !== 6 || isLoading || otpLockLeft > 0) return;
    setIsLoading(true);
    try {
      const cleanEmail = newEmail.toLowerCase().trim();
      const res = await fetchWithRetry(`${API_BASE_URL}/verify-otp`, { method: 'POST', body: JSON.stringify({ email: cleanEmail, otp }) });
      const data = await safeJson(res);
      if (data.success) {
        Keyboard.dismiss();
        await resetAttemptsOnVerifySuccess();
        await AsyncStorage.setItem('SAFEGALLERY_RECOVERY_EMAIL', cleanEmail); 
        await AsyncStorage.setItem('RECOVERY_EMAIL', cleanEmail);
        await AsyncStorage.setItem('SAFEGALLERY_EMAIL_VERIFIED', 'true');
        await AsyncStorage.setItem('EMAIL_VERIFIED', 'true');
        await updateSetting('recoveryEmail', cleanEmail); 
        await updateSetting('emailRecovery', true);
        await logActivity('Security', 'RECOVERY_EMAIL_LINKED', `Verified recovery email (${maskEmailSmart(cleanEmail)}).`, 'IMPORTANT');

        setCurrentEmail(cleanEmail); global.otpSessionActive = false; setIsLoading(false); setIsSuccess(true);
        runSmileAnimationFlow();

        setTimeout(() => {
          setShowCongratsModal(false); scaleAnim.setValue(0); smileSlideAnim.setValue(-100); setIsSuccess(false);
          if (isFirstTimeSetup.current) { setShowOnboardingCompleteModal(true); } else { setViewState('MANAGE'); }
        }, 2000); 
      } else { 
        setIsLoading(false); setOtp('');
        const isLockedNow = await handleFailedVerifyAttempt(data, 'Email Link');
        if (isLockedNow) Keyboard.dismiss();
      }
    } catch (error) { setIsLoading(false); setOtp(''); showAppAlert('Network Error', error.message); }
  };

  const handleSecurePreCheck = async (actionType) => {
    const s = await getSettings();
    setPendingAction(actionType);
    if (s?.lockOnExit && !lockWasOnRef.current) {
      setShowSecureSessionWarning(true);
    } else {
      executePendingAction(actionType);
    }
  };

  const handleDisableAndContinueFlow = async () => {
    await updateSetting('lockOnExit', false);
    lockWasOnRef.current = true;
    setShowSecureSessionWarning(false);
    executePendingAction(pendingAction);
  };

  const executePendingAction = (action) => {
    if (action === 'CHANGE_EMAIL') initiateChangeEmail();
    else if (action === 'REMOVE_EMAIL') initiateRemoveEmail();
  };

  const initiateChangeEmail = async () => {
    const check = await checkSendRateLimit(currentEmail, false);
    if (!check.ok) { await restoreLockStateSafe(); return; }
    setIsMainActionLoading(true);
    try {
      const res = await fetchWithRetry(`${API_BASE_URL}/send-otp`, { method: 'POST', body: JSON.stringify({ email: currentEmail, otpType: 'VERIFY_EMAIL' }) });
      const data = await safeJson(res);
      setIsMainActionLoading(false);
      if (data.success) {
        await recordSendSuccess(check.sec, currentEmail);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        global.activeFlow = 'OTP_FLOW'; global.ignoreAppLock = true;
        setOldOtp(''); setChangeEmailModalVisible(true);
        Animated.spring(changeEmailScaleAnim, { toValue: 1, tension: 50, friction: 7, useNativeDriver: true }).start();
      } else { showAppAlert('Error', data.message || 'Failed to send OTP.'); }
    } catch (e) { setIsMainActionLoading(false); showAppAlert('Network Error', e.message); }
  };

  const verifyOldOtp = async () => {
    if (oldOtp.length !== 6 || isChangingEmail || otpLockLeft > 0) return;
    setIsChangingEmail(true);
    try {
      const res = await fetchWithRetry(`${API_BASE_URL}/verify-otp`, { method: 'POST', body: JSON.stringify({ email: currentEmail, otp: oldOtp }) });
      const data = await safeJson(res);
      setIsChangingEmail(false);
      if (data.success) {
        Keyboard.dismiss();
        await resetAttemptsOnVerifySuccess();
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        setChangeEmailModalVisible(false); changeEmailScaleAnim.setValue(0);
        await restoreLockStateSafe(); 
        setNewEmail(''); isFirstTimeSetup.current = false; setViewState('ADD');
      } else {
        setOldOtp('');
        const isLockedNow = await handleFailedVerifyAttempt(data, 'Email Change');
        if (isLockedNow) Keyboard.dismiss();
      }
    } catch (e) { setIsChangingEmail(false); setOldOtp(''); showAppAlert('Error', e.message); }
  };

  const initiateRemoveEmail = async () => {
    const check = await checkSendRateLimit(currentEmail, false);
    if (!check.ok) { await restoreLockStateSafe(); return; }
    setIsRemoveActionLoading(true);
    try {
      const res = await fetchWithRetry(`${API_BASE_URL}/send-otp`, { method: 'POST', body: JSON.stringify({ email: currentEmail, otpType: 'VERIFY_EMAIL' }) });
      const data = await safeJson(res);
      setIsRemoveActionLoading(false);
      if (data.success) {
        await recordSendSuccess(check.sec, currentEmail);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        global.activeFlow = 'OTP_FLOW'; global.ignoreAppLock = true;
        setRemoveOtp(''); setRemoveEmailModalVisible(true);
        Animated.spring(removeEmailScaleAnim, { toValue: 1, tension: 50, friction: 7, useNativeDriver: true }).start();
      } else { showAppAlert('Error', data.message || 'Failed to send OTP.'); }
    } catch (e) { setIsRemoveActionLoading(false); showAppAlert('Network Error', e.message); }
  };

  const verifyRemoveOtp = async () => {
    if (removeOtp.length !== 6 || isRemovingEmail || otpLockLeft > 0) return;
    setIsRemovingEmail(true);
    try {
      const res = await fetchWithRetry(`${API_BASE_URL}/verify-otp`, { method: 'POST', body: JSON.stringify({ email: currentEmail, otp: removeOtp }) });
      const data = await safeJson(res);
      setIsRemovingEmail(false);
      if (data.success) {
        Keyboard.dismiss();
        await resetAttemptsOnVerifySuccess();
        await AsyncStorage.multiRemove(['RECOVERY_EMAIL', 'EMAIL_VERIFIED', 'SAFEGALLERY_RECOVERY_EMAIL', 'SAFEGALLERY_EMAIL_VERIFIED']);
        await updateSetting('recoveryEmail', ''); await updateSetting('emailRecovery', false);
        await logActivity('Security', 'RECOVERY_EMAIL_REMOVED', 'Recovery email was unlinked from vault.', 'CRITICAL');
        await restoreLockStateSafe(); 
        setRemoveEmailModalVisible(false); removeEmailScaleAnim.setValue(0);
        runSadAnimationFlow();
        setTimeout(() => { 
          setShowRemoveCongratsModal(false); sadScaleAnim.setValue(0); sadSlideAnim.setValue(-100); 
          setCurrentEmail(''); setNewEmail(''); isFirstTimeSetup.current = true; setViewState('ADD'); 
        }, 2200); 
      } else {
        setRemoveOtp('');
        const isLockedNow = await handleFailedVerifyAttempt(data, 'Email Removal');
        if (isLockedNow) Keyboard.dismiss();
      }
    } catch (e) { setIsRemovingEmail(false); setRemoveOtp(''); showAppAlert('Error', e.message); }
  };

  const handleBackPress = () => {
    Keyboard.dismiss();
    if (isFirstTimeSetup.current && viewState === 'ADD') { showAppAlert("Action Required", "Linking an email is mandatory to secure your vault against data loss."); return; }
    global.otpSessionActive = false;
    if (viewState === 'OTP') setViewState('ADD');
    else if (viewState === 'ADD' && currentEmail) setViewState('MANAGE');
    else navigation.goBack();
  };

  if (viewState === 'LOADING') return (<View style={[styles.container, {backgroundColor: isDark ? '#020617' : '#F8FAFC', justifyContent: 'center', alignItems: 'center'}]}><ActivityIndicator size="large" color={themeColors.primary} /></View>);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: isDark ? '#020617' : '#F8FAFC' }]}>
      
      {/* 🚀 PREMIUM INFO GUIDE OVERLAY (I-BUTTON POPUP) */}
      {infoModalVisible && (
        <Modal transparent animationType="fade" visible={true} onRequestClose={closeInfoPopup}>
          <View style={styles.premiumSuccessOverlay}>
            <BlurView intensity={25} tint={isDark ? "dark" : "light"} style={StyleSheet.absoluteFill} />
            <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={closeInfoPopup} />
            
            <Animated.View style={[styles.infoCard, { backgroundColor: isDark ? themeColors.card : '#FFFFFF', borderColor: isDark ? '#334155' : '#E2E8F0', transform: [{ scale: infoScale }], opacity: infoOpacity }]}>
              
              <View style={[styles.infoIconBox, { backgroundColor: primaryColor + '15' }]}>
                <Feather name="mail" size={28} color={primaryColor} />
              </View>
              
              <Text style={[styles.infoTitle, { color: isDark ? '#FFF' : '#111827' }]}>OTP Delivery Guide</Text>
              <Text style={[styles.infoSub, { color: themeColors.textLight }]}>Having trouble finding your verification code?</Text>
              
              <View style={styles.infoListContainer}>
                <View style={styles.infoRow}>
                  <Feather name="alert-circle" size={20} color={primaryColor} style={styles.infoRowIcon} />
                  <View style={styles.infoTextContainer}>
                    <Text style={[styles.infoRowTitle, { color: isDark ? '#E2E8F0' : '#1F2937' }]}>Check Spam or Junk</Text>
                    <Text style={[styles.infoRowSub, { color: isDark ? '#94A3B8' : '#6B7280' }]}>Automated verification emails often get flagged by providers like Gmail. Please check your spam folder.</Text>
                  </View>
                </View>
                
                <View style={styles.infoRow}>
                  <Feather name="check-circle" size={20} color={primaryColor} style={styles.infoRowIcon} />
                  <View style={styles.infoTextContainer}>
                    <Text style={[styles.infoRowTitle, { color: isDark ? '#E2E8F0' : '#1F2937' }]}>Mark as "Not Spam"</Text>
                    <Text style={[styles.infoRowSub, { color: isDark ? '#94A3B8' : '#6B7280' }]}>If you find the OTP in spam, mark it as safe. This ensures future recovery codes arrive directly in your inbox.</Text>
                  </View>
                </View>

                <View style={styles.infoRow}>
                  <Feather name="clock" size={20} color={primaryColor} style={styles.infoRowIcon} />
                  <View style={styles.infoTextContainer}>
                    <Text style={[styles.infoRowTitle, { color: isDark ? '#E2E8F0' : '#1F2937' }]}>Network Delays</Text>
                    <Text style={[styles.infoRowSub, { color: isDark ? '#94A3B8' : '#6B7280' }]}>Sometimes mail servers experience heavy traffic. It may take up to 2 minutes for the email to arrive.</Text>
                  </View>
                </View>
              </View>

              <TouchableOpacity style={[styles.primaryBtn, { backgroundColor: primaryColor, height: 52, marginTop: 10, width: '100%' }]} onPress={closeInfoPopup}>
                <Text style={styles.btnText}>I Understand</Text>
              </TouchableOpacity>

            </Animated.View>
          </View>
        </Modal>
      )}

      {/* HEADER */}
      <View style={styles.header}>
        <TouchableOpacity onPress={handleBackPress} style={[styles.backBtn, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0' }]}>
          <Feather name="arrow-left" size={20} color={isDark ? '#F8FAFC' : '#0F172A'} />
        </TouchableOpacity>
        
        <Text style={[styles.headerTitle, { color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: '800' }]}>Recovery Email</Text>
        
        <TouchableOpacity onPress={showInfoPopup} style={[styles.backBtn, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0' }]}>
          <Feather name="info" size={20} color={primaryColor} />
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={[styles.scrollContent, viewState === 'MANAGE' && { justifyContent: 'flex-start', paddingTop: 12 }]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          
                  {/* 🚀 ULTRA-PREMIUM LUXURY "MANAGE" SCREEN v3.0 */}
          {viewState === 'MANAGE' && (
            <View style={{ width: '100%', alignItems: 'center', paddingBottom: 36, marginTop: 6 }}>
              
              {/* Top Status Pill */}
              <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: '#10B98115', borderColor: '#10B98135', borderWidth: 1, paddingHorizontal: 12, paddingVertical: 5, borderRadius: 100, marginBottom: 18 }}>
                <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: '#10B981', marginRight: 6 }} />
                <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#10B981', letterSpacing: 0.8 }}>ZERO-KNOWLEDGE RECOVERY ACTIVE</Text>
              </View>

              {/* Double-Ring Glowing Shield Emblem */}
              <View style={{ width: 96, height: 96, borderRadius: 32, backgroundColor: primaryColor + '12', justifyContent: 'center', alignItems: 'center', marginBottom: 20, borderWidth: 1, borderColor: primaryColor + '28' }}>
                <View style={{ width: 66, height: 66, borderRadius: 22, backgroundColor: primaryColor, justifyContent: 'center', alignItems: 'center', shadowColor: primaryColor, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.35, shadowRadius: 14, elevation: 8 }}>
                  <Feather name="shield" size={30} color="#FFF" />
                </View>
              </View>

              <Text style={[styles.title, { color: isDark ? '#F8FAFC' : '#0F172A', fontSize: 26, marginBottom: 6 }]}>Vault Secured</Text>
              <Text style={[styles.subtitle, { color: isDark ? '#94A3B8' : '#64748B', paddingHorizontal: 12, marginBottom: 24 }]}>
                Your recovery email is linked and encrypted. It authorizes PIN resets and backup unlocks.
              </Text>

              {/* Luxury Email Identity Card with Show/Hide Eye Toggle */}
              <View style={{ width: '100%', backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderRadius: 24, padding: 22, marginBottom: 20, borderWidth: 1, borderColor: isDark ? '#1E293B' : '#E2E8F0', shadowColor: '#000', shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.05, shadowRadius: 20, elevation: 4 }}>
                
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: '#10B98115', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 100 }}>
                    <Feather name="check-circle" size={14} color="#10B981" />
                    <Text style={{ fontSize: 11, fontWeight: '800', color: '#10B981', letterSpacing: 0.8, marginLeft: 6, textTransform: 'uppercase' }}>Verified Identity</Text>
                  </View>

                  <TouchableOpacity 
                    onPress={() => { Haptics.selectionAsync(); setShowFullEmail(!showFullEmail); }}
                    style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 100, backgroundColor: isDark ? '#1E293B' : '#F1F5F9' }}
                  >
                    <Feather name={showFullEmail ? "eye-off" : "eye"} size={13} color={isDark ? '#94A3B8' : '#64748B'} />
                    <Text style={{ fontSize: 11, fontWeight: '700', color: isDark ? '#94A3B8' : '#64748B', marginLeft: 5 }}>
                      {showFullEmail ? 'Hide' : 'Show'}
                    </Text>
                  </TouchableOpacity>
                </View>

                <Text style={{ fontSize: 20, fontWeight: '800', color: isDark ? '#F8FAFC' : '#0F172A', letterSpacing: -0.3, marginBottom: 18 }} numberOfLines={1} adjustsFontSizeToFit>
                  {showFullEmail ? currentEmail : maskEmailSmart(currentEmail)}
                </Text>

                {/* Active Security Features Mini-Pills */}
                <View style={{ borderTopWidth: 1, borderTopColor: isDark ? '#1E293B' : '#F1F5F9', paddingTop: 14, flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: isDark ? '#1E293B' : '#F8FAFC', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10 }}>
                    <Feather name="key" size={12} color={primaryColor} style={{ marginRight: 5 }} />
                    <Text style={{ fontSize: 11, fontWeight: '700', color: isDark ? '#CBD5E1' : '#475569' }}>PIN Recovery</Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: isDark ? '#1E293B' : '#F8FAFC', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10 }}>
                    <Feather name="upload-cloud" size={12} color={primaryColor} style={{ marginRight: 5 }} />
                    <Text style={{ fontSize: 11, fontWeight: '700', color: isDark ? '#CBD5E1' : '#475569' }}>Backup Unlock</Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: isDark ? '#1E293B' : '#F8FAFC', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10 }}>
                    <Feather name="lock" size={12} color={primaryColor} style={{ marginRight: 5 }} />
                    <Text style={{ fontSize: 11, fontWeight: '700', color: isDark ? '#CBD5E1' : '#475569' }}>OTP Guard</Text>
                  </View>
                </View>
              </View>

              {/* Action Buttons Stack */}
              <View style={{ width: '100%', gap: 12 }}>
                
                {/* 1. Send Test Recovery Email Button */}
                <TouchableOpacity 
                  style={[styles.primaryBtn, { backgroundColor: primaryColor, height: 56, borderRadius: 16, shadowColor: primaryColor, shadowOpacity: 0.25 }]} 
                  onPress={handleQuickTestMail} 
                  disabled={isTestingMail}
                >
                  {isTestingMail ? <ActivityIndicator color="#FFF" /> : (
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                      <Feather name="send" size={18} color="#FFF" style={{ marginRight: 10 }} />
                      <Text style={{ color: '#FFF', fontSize: 15, fontWeight: '800' }}>Send Test Recovery Mail</Text>
                    </View>
                  )}
                </TouchableOpacity>

                {/* 2. Update Recovery Email Button */}
                <TouchableOpacity 
                  style={[styles.primaryBtn, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1, elevation: 0, shadowOpacity: 0, height: 56, borderRadius: 16 }]} 
                  onPress={() => handleSecurePreCheck('CHANGE_EMAIL')} 
                  disabled={isMainActionLoading}
                >
                  {isMainActionLoading ? <ActivityIndicator color={primaryColor} /> : (
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                      <Feather name="edit-3" size={18} color={isDark ? '#F8FAFC' : '#0F172A'} style={{ marginRight: 10 }} />
                      <Text style={{ color: isDark ? '#F8FAFC' : '#0F172A', fontSize: 15, fontWeight: '800' }}>Update Recovery Email</Text>
                    </View>
                  )}
                </TouchableOpacity>
                
                {/* 3. Remove Security Button */}
                <TouchableOpacity 
                  style={[styles.primaryBtn, { backgroundColor: isDark ? '#450A0A80' : '#FEF2F2', borderColor: isDark ? '#7F1D1D60' : '#FECACA', borderWidth: 1, elevation: 0, shadowOpacity: 0, height: 56, borderRadius: 16 }]} 
                  onPress={() => handleSecurePreCheck('REMOVE_EMAIL')} 
                  disabled={isRemoveActionLoading}
                >
                  {isRemoveActionLoading ? <ActivityIndicator color="#EF4444" /> : (
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                      <Feather name="trash-2" size={18} color="#EF4444" style={{ marginRight: 10 }} />
                      <Text style={{ color: '#EF4444', fontSize: 15, fontWeight: '800' }}>Unlink Recovery Email</Text>
                    </View>
                  )}
                </TouchableOpacity>

              </View>
            </View>
          )}   

          {viewState === 'ADD' && (
            <View style={styles.centerBlock}>
              <View style={[styles.iconShieldLarge, { backgroundColor: themeColors.primary + '15' }]}><Feather name="mail" size={32} color={themeColors.primary} /></View>
              <Text style={[styles.title, { color: isDark ? '#FFF' : '#111827' }]}>Link Recovery Email</Text>
              <Text style={[styles.subtitle, { color: themeColors.textLight }]}>Adding an email ensures you can recover your vault if you forget your Master PIN.</Text>
              <TextInput style={[styles.inputBox, { backgroundColor: isDark ? themeColors.inputBg : '#FFF', color: isDark ? '#FFF' : '#111827', borderColor: isDark ? themeColors.separator : '#E5E7EB' }]} placeholder="Enter new email address" placeholderTextColor={themeColors.textLight} keyboardType="email-address" autoCapitalize="none" value={newEmail} onChangeText={setNewEmail} />
              
              <TouchableOpacity 
                style={[
                  styles.primaryBtn, 
                  { backgroundColor: newEmail.includes('@') && !isLoading ? themeColors.primary : themeColors.primary + '40' },
                  (!newEmail.includes('@') || isLoading) && { elevation: 0, shadowOpacity: 0 }
                ]} 
                onPress={sendOtp} 
                disabled={isLoading || !newEmail.includes('@')}
              >
                {isLoading ? ( <View style={{flexDirection: 'row', alignItems: 'center'}}><ActivityIndicator color="#FFF" style={{marginRight: 8}} /><Text style={{color: '#FFF', fontWeight: 'bold'}}>{loadingText || 'Sending...'}</Text></View> ) : ( <Text style={[styles.btnText, !newEmail.includes('@') && {opacity: 0.8}]}>Send Code</Text> )}
              </TouchableOpacity>
            </View>
          )}

          {viewState === 'OTP' && (
            <View style={styles.centerBlock}>
              <View style={[styles.iconShieldLarge, { backgroundColor: otpLockLeft > 0 ? 'rgba(239, 68, 68, 0.14)' : themeColors.primary + '15' }]}>
                <Feather name={otpLockLeft > 0 ? "lock" : "shield"} size={32} color={otpLockLeft > 0 ? "#EF4444" : themeColors.primary} />
              </View>
              <Text style={[styles.title, { color: isDark ? '#FFF' : '#111827' }]}>
                {otpLockLeft > 0 ? 'Verification Locked' : 'Verify Email'}
              </Text>
              <Text style={[styles.subtitle, { color: themeColors.textLight, marginBottom: 24 }]}>
                {otpLockLeft > 0 ? 'Too many wrong attempts. Please wait before trying again.' : `Code sent to ${maskEmailSmart(newEmail)}`}
              </Text>
              
              <Animated.View style={{ width: '100%', transform: [{ translateX: otpShakeAnim }] }}>
                <OTPInputBox value={otp} setValue={setOtp} inputRef={otpInputRef} isDark={isDark} themeColors={themeColors} disabled={otpLockLeft > 0} />
              </Animated.View>

              {otpLockLeft > 0 ? (
                <View style={[styles.lockBannerCard, { backgroundColor: isDark ? 'rgba(239, 68, 68, 0.12)' : '#FEF2F2', borderColor: isDark ? 'rgba(239, 68, 68, 0.35)' : '#FECACA' }]}>
                  <Text style={{ fontSize: 12, fontWeight: '800', color: '#EF4444', letterSpacing: 0.5 }}>SECURITY LOCKOUT ACTIVE</Text>
                  <Text style={{ fontSize: 28, fontWeight: '900', color: isDark ? '#F8FAFC' : '#0F172A', letterSpacing: 2, marginVertical: 4, fontVariant: ['tabular-nums'] }}>
                    {formatLockClock(otpLockLeft)}
                  </Text>
                  <Text style={{ fontSize: 12, fontWeight: '600', color: isDark ? '#94A3B8' : '#64748B', textAlign: 'center' }}>
                    Please wait for the timer to expire.
                  </Text>
                </View>
              ) : (
                <>
                  {otpErrorMsg !== '' && (
                    <View style={[styles.attemptPill, {
                      backgroundColor: (MAX_OTP_ATTEMPTS - otpAttempts) <= 1 ? 'rgba(239, 68, 68, 0.12)' : 'rgba(245, 158, 11, 0.12)',
                      borderColor: (MAX_OTP_ATTEMPTS - otpAttempts) <= 1 ? 'rgba(239, 68, 68, 0.35)' : 'rgba(245, 158, 11, 0.35)'
                    }]}>
                      <Feather name="alert-circle" size={14} color={(MAX_OTP_ATTEMPTS - otpAttempts) <= 1 ? '#EF4444' : '#F59E0B'} style={{ marginRight: 6 }} />
                      <Text style={{ fontSize: 12.5, fontWeight: '800', color: (MAX_OTP_ATTEMPTS - otpAttempts) <= 1 ? '#EF4444' : '#D97706' }}>{otpErrorMsg}</Text>
                    </View>
                  )}

                  <TouchableOpacity 
                    style={[
                      styles.primaryBtn, 
                      { backgroundColor: otp.length === 6 && !isLoading ? themeColors.primary : themeColors.primary + '40' },
                      (otp.length !== 6 || isLoading) && { elevation: 0, shadowOpacity: 0 }
                    ]} 
                    onPress={verifyOtp} 
                    disabled={isLoading || otp.length !== 6}
                  >
                    {isLoading ? <ActivityIndicator color="#FFF" /> : <Text style={[styles.btnText, otp.length !== 6 && {opacity: 0.8}]}>Verify & Save</Text>}
                  </TouchableOpacity>

                  <View style={{ alignItems: 'center', marginBottom: 24, marginTop: 24 }}>
                    <TouchableOpacity disabled={timeLeft > 0 || isLoading} onPress={() => sendOtp(true)} style={{ marginBottom: 8 }}>
                      <Text style={{ fontSize: 14, color: timeLeft > 0 ? themeColors.textLight : themeColors.primary, fontWeight: '700' }}>
                        {timeLeft > 0 ? `Resend code in ${timeLeft}s` : 'Resend Code'}
                      </Text>
                    </TouchableOpacity>
                    <View style={{ flexDirection: 'row', alignItems: 'center', opacity: 0.6 }}><Feather name="info" size={12} color={themeColors.textLight} style={{ marginRight: 6 }} /><Text style={{ fontSize: 11, color: themeColors.textLight, fontWeight: '500', letterSpacing: 0.2 }}>Not in your inbox? Please check your spam folder.</Text></View>
                  </View>
                </>
              )}
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      {/* --- MODALS --- */}
      <Modal visible={showSecureSessionWarning} animationType="fade" transparent={true}>
        <View style={styles.modalOverlayCenter}>
          <View style={[styles.modalContent, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF' }]}>
            <View style={{width: 64, height: 64, borderRadius: 32, backgroundColor: primaryColor + '15', justifyContent: 'center', alignItems: 'center', marginBottom: 16}}><Feather name="alert-triangle" size={32} color={primaryColor} /></View>
            <Text style={[styles.modalTitle, { color: themeColors.textDark }]}>Secure Session Required</Text>
            <Text style={[styles.modalSub, {textAlign: 'center'}]}>This action requires uninterrupted access. Auto-lock may interrupt the process.</Text>
            <View style={{flexDirection: 'row', backgroundColor: themeColors.inputBg, padding: 12, borderRadius: 12, marginBottom: 24, width: '100%', alignItems: 'flex-start'}}><Feather name="info" size={14} color={themeColors.textLight} /><Text style={{fontSize: 12, color: themeColors.textLight, marginLeft: 8, flex: 1, lineHeight: 18}}>Lock will be restored automatically after the process completes.</Text></View>
            <TouchableOpacity style={{width: '100%', height: 50, backgroundColor: themeColors.primary, borderRadius: 14, justifyContent: 'center', alignItems: 'center', marginBottom: 12}} onPress={handleDisableAndContinueFlow}><Text style={{color: '#FFF', fontSize: 15, fontWeight: 'bold'}}>Disable Lock & Continue</Text></TouchableOpacity>
            <TouchableOpacity style={{width: '100%', height: 50, backgroundColor: 'transparent', borderRadius: 14, justifyContent: 'center', alignItems: 'center'}} onPress={() => setShowSecureSessionWarning(false)}><Text style={{color: themeColors.textLight, fontSize: 15, fontWeight: '700'}}>Cancel</Text></TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal
        visible={changeEmailModalVisible}
        transparent
        statusBarTranslucent
        animationType="fade"
        onShow={() => { if (otpLockLeft === 0) setTimeout(() => oldOtpInputRef.current?.focus(), 200); }}
      >
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalOverlayCenter}>
          <Animated.View style={[styles.premiumResetModalCompact, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderWidth: 1, borderColor: isDark ? '#1E293B' : '#E2E8F0', transform: [{ scale: changeEmailScaleAnim }] }]}>
            <View style={styles.resetHeaderRow}>
              <View style={[styles.dangerIconSmall, { backgroundColor: otpLockLeft > 0 ? 'rgba(239, 68, 68, 0.14)' : themeColors.primary + '15' }]}>
                <Feather name={otpLockLeft > 0 ? "lock" : "shield"} size={24} color={otpLockLeft > 0 ? '#EF4444' : themeColors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.resetModalTitleCompact, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>
                  {otpLockLeft > 0 ? 'Verification Locked' : 'Security Check'}
                </Text>
                <Text style={[styles.resetModalDescCompact, { color: otpLockLeft > 0 ? '#EF4444' : (isDark ? '#94A3B8' : '#64748B') }]}>
                  {otpLockLeft > 0 ? 'Too many incorrect attempts' : `OTP sent to: ${maskEmailSmart(currentEmail)}`}
                </Text>
              </View>
            </View>

            {otpLockLeft > 0 ? (
              <>
                <View style={[styles.modalLockBox, { backgroundColor: isDark ? 'rgba(239, 68, 68, 0.10)' : '#FEF2F2', borderColor: isDark ? 'rgba(239, 68, 68, 0.30)' : '#FECACA' }]}>
                  <Text style={{ fontSize: 11, fontWeight: '800', color: '#EF4444', letterSpacing: 0.8 }}>TRY AGAIN IN</Text>
                  <Text style={{ fontSize: 30, fontWeight: '900', color: isDark ? '#F8FAFC' : '#0F172A', marginVertical: 4, letterSpacing: 2, fontVariant: ['tabular-nums'] }}>
                    {formatLockClock(otpLockLeft)}
                  </Text>
                  <Text style={{ fontSize: 12, fontWeight: '600', color: isDark ? '#94A3B8' : '#64748B', textAlign: 'center' }}>
                    OTP verification is paused for security.
                  </Text>
                </View>
                <TouchableOpacity
                  style={[styles.resetBtnCancelHalf, { width: '100%', flex: 0, backgroundColor: isDark ? '#1E293B' : '#F1F5F9' }]}
                  onPress={async () => { Keyboard.dismiss(); setChangeEmailModalVisible(false); changeEmailScaleAnim.setValue(0); setOldOtp(''); await restoreLockStateSafe(); }}
                >
                  <Text style={{ color: isDark ? '#F8FAFC' : '#0F172A', fontSize: 15, fontWeight: '800' }}>Close</Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <Animated.View style={{ width: '100%', transform: [{ translateX: otpShakeAnim }] }}>
                  <OTPInputBox value={oldOtp} setValue={setOldOtp} inputRef={oldOtpInputRef} isDark={isDark} themeColors={themeColors} />
                </Animated.View>
                {otpErrorMsg !== '' && (
                  <Text style={{ color: '#EF4444', fontSize: 12.5, fontWeight: '700', textAlign: 'center', marginTop: -18, marginBottom: 16 }}>{otpErrorMsg}</Text>
                )}
                <View style={styles.resetBtnRow}>
                  <TouchableOpacity
                    style={[styles.resetBtnCancelHalf, { backgroundColor: isDark ? '#1E293B' : '#F1F5F9' }]}
                    onPress={async () => { Keyboard.dismiss(); setChangeEmailModalVisible(false); changeEmailScaleAnim.setValue(0); setOldOtp(''); await restoreLockStateSafe(); }}
                  >
                    <Text style={{ color: isDark ? '#94A3B8' : '#64748B', fontSize: 15, fontWeight: '700' }}>Cancel</Text>
                  </TouchableOpacity>
                  
                  <TouchableOpacity 
                    style={[
                      styles.resetBtnActionHalf, 
                      { backgroundColor: oldOtp.length === 6 ? themeColors.primary : themeColors.primary + '40' },
                      oldOtp.length !== 6 && { elevation: 0, shadowOpacity: 0 }
                    ]} 
                    onPress={verifyOldOtp} 
                    disabled={isChangingEmail || oldOtp.length !== 6}
                  >
                    {isChangingEmail ? <ActivityIndicator color="#FFF" /> : <Text style={{ color: '#FFF', fontSize: 15, fontWeight: '800', opacity: oldOtp.length !== 6 ? 0.8 : 1 }}>Verify</Text>}
                  </TouchableOpacity>
                </View>
              </>
            )}
          </Animated.View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        visible={removeEmailModalVisible}
        transparent
        statusBarTranslucent
        animationType="fade"
        onShow={() => { if (otpLockLeft === 0) setTimeout(() => removeOtpInputRef.current?.focus(), 200); }}
      >
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalOverlayCenter}>
          <Animated.View style={[styles.premiumResetModalCompact, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderWidth: 1, borderColor: isDark ? '#1E293B' : '#E2E8F0', transform: [{ scale: removeEmailScaleAnim }] }]}>
            <View style={styles.resetHeaderRow}>
              <View style={[styles.dangerIconSmall, { backgroundColor: 'rgba(239, 68, 68, 0.14)' }]}>
                <Feather name={otpLockLeft > 0 ? "lock" : "trash-2"} size={24} color="#EF4444" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.resetModalTitleCompact, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>
                  {otpLockLeft > 0 ? 'Verification Locked' : 'Remove Email'}
                </Text>
                <Text style={[styles.resetModalDescCompact, { color: otpLockLeft > 0 ? '#EF4444' : (isDark ? '#94A3B8' : '#64748B') }]}>
                  {otpLockLeft > 0 ? 'Too many incorrect attempts' : `OTP sent to: ${maskEmailSmart(currentEmail)}`}
                </Text>
              </View>
            </View>

            {otpLockLeft > 0 ? (
              <>
                <View style={[styles.modalLockBox, { backgroundColor: isDark ? 'rgba(239, 68, 68, 0.10)' : '#FEF2F2', borderColor: isDark ? 'rgba(239, 68, 68, 0.30)' : '#FECACA' }]}>
                  <Text style={{ fontSize: 11, fontWeight: '800', color: '#EF4444', letterSpacing: 0.8 }}>TRY AGAIN IN</Text>
                  <Text style={{ fontSize: 30, fontWeight: '900', color: isDark ? '#F8FAFC' : '#0F172A', marginVertical: 4, letterSpacing: 2, fontVariant: ['tabular-nums'] }}>
                    {formatLockClock(otpLockLeft)}
                  </Text>
                  <Text style={{ fontSize: 12, fontWeight: '600', color: isDark ? '#94A3B8' : '#64748B', textAlign: 'center' }}>
                    OTP verification is paused for security.
                  </Text>
                </View>
                <TouchableOpacity
                  style={[styles.resetBtnCancelHalf, { width: '100%', flex: 0, backgroundColor: isDark ? '#1E293B' : '#F1F5F9' }]}
                  onPress={async () => { Keyboard.dismiss(); setRemoveEmailModalVisible(false); removeEmailScaleAnim.setValue(0); setRemoveOtp(''); await restoreLockStateSafe(); }}
                >
                  <Text style={{ color: isDark ? '#F8FAFC' : '#0F172A', fontSize: 15, fontWeight: '800' }}>Close</Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <Animated.View style={{ width: '100%', transform: [{ translateX: otpShakeAnim }] }}>
                  <OTPInputBox value={removeOtp} setValue={setRemoveOtp} inputRef={removeOtpInputRef} isDark={isDark} themeColors={themeColors} isDanger />
                </Animated.View>
                {otpErrorMsg !== '' && (
                  <Text style={{ color: '#EF4444', fontSize: 12.5, fontWeight: '700', textAlign: 'center', marginTop: -18, marginBottom: 16 }}>{otpErrorMsg}</Text>
                )}
                <View style={styles.resetBtnRow}>
                  <TouchableOpacity
                    style={[styles.resetBtnCancelHalf, { backgroundColor: isDark ? '#1E293B' : '#F1F5F9' }]}
                    onPress={async () => { Keyboard.dismiss(); setRemoveEmailModalVisible(false); removeEmailScaleAnim.setValue(0); setRemoveOtp(''); await restoreLockStateSafe(); }}
                  >
                    <Text style={{ color: isDark ? '#94A3B8' : '#64748B', fontSize: 15, fontWeight: '700' }}>Cancel</Text>
                  </TouchableOpacity>
                  
                  <TouchableOpacity 
                    style={[
                      styles.resetBtnActionHalf, 
                      { backgroundColor: removeOtp.length === 6 ? '#EF4444' : '#EF4444' + '40' },
                      removeOtp.length !== 6 && { elevation: 0, shadowOpacity: 0 }
                    ]} 
                    onPress={verifyRemoveOtp} 
                    disabled={isRemovingEmail || removeOtp.length !== 6}
                  >
                    {isRemovingEmail ? <ActivityIndicator color="#FFF" /> : <Text style={{ color: '#FFF', fontSize: 15, fontWeight: '800', opacity: removeOtp.length !== 6 ? 0.8 : 1 }}>Remove</Text>}
                  </TouchableOpacity>
                </View>
              </>
            )}
          </Animated.View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal visible={removeEmailModalVisible} transparent statusBarTranslucent animationType="fade" onShow={() => setTimeout(() => removeOtpInputRef.current?.focus(), 200)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalOverlayCenter}>
          <Animated.View style={[styles.premiumResetModalCompact, { backgroundColor: themeColors.card, transform: [{ scale: removeEmailScaleAnim }, { translateX: otpShakeAnim }] }]}>
            <View style={styles.resetHeaderRow}>
              <View style={[styles.dangerIconSmall, { backgroundColor: '#FEE2E2' }]}><Feather name={otpLockLeft > 0 ? "lock" : "trash-2"} size={24} color="#EF4444" /></View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.resetModalTitleCompact, { color: themeColors.textDark }]}>{otpLockLeft > 0 ? `Locked (${formatLockClock(otpLockLeft)})` : 'Remove Email'}</Text>
                <Text style={[styles.resetModalDescCompact, { color: otpLockLeft > 0 ? '#EF4444' : themeColors.textLight }]}>{otpLockLeft > 0 ? 'Too many wrong attempts' : `OTP sent to: ${maskEmailSmart(currentEmail)}`}</Text>
              </View>
            </View>
            <OTPInputBox value={removeOtp} setValue={setRemoveOtp} inputRef={removeOtpInputRef} isDark={isDark} themeColors={themeColors} isDanger disabled={otpLockLeft > 0} />
            {otpErrorMsg !== '' && otpLockLeft === 0 && (
              <Text style={{ color: '#EF4444', fontSize: 12.5, fontWeight: '700', textAlign: 'center', marginTop: -18, marginBottom: 16 }}>{otpErrorMsg}</Text>
            )}
            <View style={styles.resetBtnRow}>
              <TouchableOpacity style={[styles.resetBtnCancelHalf, { backgroundColor: themeColors.inputBg }]} onPress={async () => { setRemoveEmailModalVisible(false); await restoreLockStateSafe(); }}><Text style={{ color: themeColors.textLight, fontSize: 15, fontWeight: '700' }}>Cancel</Text></TouchableOpacity>
              
              <TouchableOpacity 
                style={[
                  styles.resetBtnActionHalf, 
                  { backgroundColor: removeOtp.length === 6 && otpLockLeft === 0 ? '#EF4444' : '#EF4444' + '40' },
                  (removeOtp.length !== 6 || otpLockLeft > 0) && { elevation: 0, shadowOpacity: 0 }
                ]} 
                onPress={verifyRemoveOtp} 
                disabled={isRemovingEmail || removeOtp.length !== 6 || otpLockLeft > 0}
              >
                {isRemovingEmail ? <ActivityIndicator color="#FFF" /> : <Text style={{ color: '#FFF', fontSize: 15, fontWeight: '800', opacity: (removeOtp.length !== 6 || otpLockLeft > 0) ? 0.8 : 1 }}>Remove</Text>}
              </TouchableOpacity>
            </View>
          </Animated.View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal visible={removeEmailModalVisible} transparent animationType="fade" onShow={() => setTimeout(() => removeOtpInputRef.current?.focus(), 200)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalOverlayCenter}>
          <Animated.View style={[styles.premiumResetModalCompact, { backgroundColor: themeColors.card, transform: [{ scale: removeEmailScaleAnim }] }]}>
            <View style={styles.resetHeaderRow}>
              <View style={[styles.dangerIconSmall, { backgroundColor: '#FEE2E2' }]}><Feather name="trash-2" size={24} color="#EF4444" /></View>
              <View style={{ flex: 1 }}><Text style={[styles.resetModalTitleCompact, { color: themeColors.textDark }]}>Remove Email</Text><Text style={[styles.resetModalDescCompact, { color: themeColors.textLight }]}>OTP sent to: {maskEmailSmart(currentEmail)}</Text></View>
            </View>
            <OTPInputBox value={removeOtp} setValue={setRemoveOtp} inputRef={removeOtpInputRef} isDark={isDark} themeColors={themeColors} isDanger />
            <View style={styles.resetBtnRow}>
              <TouchableOpacity style={[styles.resetBtnCancelHalf, { backgroundColor: themeColors.inputBg }]} onPress={async () => { setRemoveEmailModalVisible(false); await restoreLockStateSafe(); }}><Text style={{ color: themeColors.textLight, fontSize: 15, fontWeight: '700' }}>Cancel</Text></TouchableOpacity>
              
              <TouchableOpacity 
                style={[
                  styles.resetBtnActionHalf, 
                  { backgroundColor: removeOtp.length === 6 ? '#EF4444' : '#EF4444' + '40' },
                  removeOtp.length !== 6 && { elevation: 0, shadowOpacity: 0 }
                ]} 
                onPress={verifyRemoveOtp} 
                disabled={isRemovingEmail || removeOtp.length !== 6}
              >
                {isRemovingEmail ? <ActivityIndicator color="#FFF" /> : <Text style={{ color: '#FFF', fontSize: 15, fontWeight: '800', opacity: removeOtp.length !== 6 ? 0.8 : 1 }}>Remove</Text>}
              </TouchableOpacity>
            </View>
          </Animated.View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal visible={showCongratsModal} transparent animationType="fade">
        <View style={styles.modalOverlayCenter}>
          <Animated.View style={[styles.congratsCard, { backgroundColor: themeColors.card, transform: [{ scale: scaleAnim }] }]}>
            <Animated.View style={{ alignItems: 'center', justifyContent: 'center', position: 'relative', transform: [{translateY: smileSlideAnim}] }}><Animated.Text style={{fontSize: 64, position: 'absolute', top: -110}}>🎉</Animated.Text><Text style={[styles.congratsTitle, { color: themeColors.textDark, fontWeight: '900', marginTop: 15 }]}>Verified!</Text></Animated.View>
            <Text style={[styles.congratsSub, {color: themeColors.textLight}]}>Your email has been securely linked. Redirecting...</Text>
            <ActivityIndicator size="small" color="#10B981" style={{marginTop: 10}} />
          </Animated.View>
        </View>
      </Modal>

      <Modal visible={showRemoveCongratsModal} transparent animationType="fade">
        <View style={styles.modalOverlayCenter}>
          <Animated.View style={[styles.congratsCard, { backgroundColor: themeColors.card, transform: [{ scale: sadScaleAnim }] }]}>
            <Animated.View style={{ alignItems: 'center', justifyContent: 'center', position: 'relative', transform: [{translateY: sadSlideAnim}] }}><Animated.Text style={{fontSize: 64, position: 'absolute', top: -110}}>🗑️</Animated.Text><Text style={[styles.congratsTitle, { color: themeColors.textDark, fontWeight: '900', marginTop: 15 }]}>Removed</Text></Animated.View>
            <Text style={[styles.congratsSub, {color: themeColors.textLight}]}>Your recovery email has been successfully removed. Redirecting...</Text>
            <ActivityIndicator size="small" color={BP_COLORS.danger} style={{marginTop: 10}} />
          </Animated.View>
        </View>
      </Modal>

      <Modal visible={showOnboardingCompleteModal} transparent animationType="fade">
        <View style={styles.modalOverlayCenter}>
          <View style={[styles.premiumModal, { backgroundColor: isDark ? themeColors.card : '#FFFFFF' }]}>
            <View style={[styles.pulseCircle, { borderColor: primaryColor + '40', backgroundColor: primaryColor + '10' }]}>
              <View style={[styles.iconCircle, { backgroundColor: primaryColor }]}><Feather name="shield" size={36} color="#FFF" /></View>
            </View>
            <Text style={[styles.alertTitle, { color: themeColors.textDark }]}>Setup Complete 🛡️</Text>
            <Text style={[styles.alertMessage, { color: themeColors.textLight }]}>Your vault is now fully secured with email recovery. Please lock and enter to access your private vault.</Text>
            <TouchableOpacity style={{ width: '100%', height: 60, borderRadius: 16, overflow: 'hidden' }} activeOpacity={0.8} onPress={() => { setShowOnboardingCompleteModal(false); navigation.reset({ index: 0, routes: [{ name: 'Lock' }] }); }}>
              <LinearGradient colors={[primaryColor, primaryColor + 'DD']} style={{ flex: 1, flexDirection: 'row', justifyContent: 'center', alignItems: 'center' }}>
                <Text style={{ color: '#FFF', fontSize: 18, fontWeight: '800', letterSpacing: 0.5 }}>Lock & Enter</Text>
                <Feather name="lock" size={20} color="#FFF" style={{ marginLeft: 8 }} />
              </LinearGradient>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 }, 
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: Platform.OS === 'android' ? 40 : 20, paddingBottom: 10 }, 
  backBtn: { width: 44, height: 44, borderRadius: 14, justifyContent: 'center', alignItems: 'center', elevation: 2, borderWidth: 1, borderColor: 'rgba(156, 163, 175, 0.15)' }, 
  headerTitle: { flex: 1, fontSize: 18, fontWeight: '700', textAlign: 'center' }, 
  scrollContent: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 24 }, centerBlock: { width: '100%', alignItems: 'center', paddingBottom: 40 },
  
  iconShieldLarge: { width: 72, height: 72, borderRadius: 24, justifyContent: 'center', alignItems: 'center', marginBottom: 24 }, 
  title: { fontSize: 26, fontWeight: '800', marginBottom: 12, textAlign: 'center', letterSpacing: -0.5 }, subtitle: { fontSize: 15, textAlign: 'center', lineHeight: 22, marginBottom: 32, paddingHorizontal: 10 },
  inputBox: { width: '100%', height: 60, borderRadius: 16, fontSize: 16, paddingHorizontal: 20, marginBottom: 24, borderWidth: 1 }, 
  primaryBtn: { width: '100%', height: 56, borderRadius: 16, justifyContent: 'center', alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 8, elevation: 5 }, btnText: { color: '#FFF', fontSize: 16, fontWeight: '800' },
  
  otpContainer: { width: '100%', marginBottom: 32, alignItems: 'center' },
  otpContainerInner: { width: '100%', height: 64, position: 'relative' },
  otpPressableArea: { flexDirection: 'row', justifyContent: 'space-between', width: '100%', gap: 10 }, 
  otpDigitBoxCompact: { flex: 1, height: 60, borderRadius: 16, justifyContent: 'center', alignItems: 'center', borderWidth: 1.5 }, 
  otpDigitText: { fontSize: 24, fontWeight: '800' }, 
  
  modalOverlayCenter: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', padding: 24 }, 
  modalContent: { width: '100%', borderRadius: 28, padding: 28, shadowColor: '#000', shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.15, shadowRadius: 24, elevation: 12, alignItems: 'center', overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  modalTitle: { fontSize: 22, fontWeight: '800', marginBottom: 10 },
  modalSub: { fontSize: 15, marginBottom: 24, lineHeight: 22, textAlign: 'center', color: '#6B7280' },
  congratsCard: { width: '85%', borderRadius: 28, padding: 28, alignItems: 'center', elevation: 15 }, congratsIconBox: { width: 80, height: 80, borderRadius: 40, justifyContent: 'center', alignItems: 'center', marginBottom: 20 }, congratsTitle: { fontSize: 28, fontWeight: '800', marginBottom: 10 }, congratsSub: { fontSize: 15, color: '#6B7280', textAlign: 'center', lineHeight: 22, marginBottom: 16 },
  premiumModal: { width: '100%', borderRadius: 28, padding: 28, alignItems: 'center', elevation: 20, overflow: 'hidden' }, pulseCircle: { width: 100, height: 100, borderRadius: 50, borderWidth: 1.5, justifyContent: 'center', alignItems: 'center', marginBottom: 24 }, iconCircle: { width: 80, height: 80, borderRadius: 40, justifyContent: 'center', alignItems: 'center' }, alertTitle: { fontSize: 26, fontWeight: '900', textAlign: 'center', marginBottom: 12 }, alertMessage: { fontSize: 15, textAlign: 'center', fontWeight: '500', marginBottom: 32, lineHeight: 22 },

  premiumResetModalCompact: { width: '100%', borderRadius: 28, padding: 20, shadowColor: '#000', shadowOffset: { width: 0, height: 20 }, shadowOpacity: 0.15, shadowRadius: 30, elevation: 15 },
  resetHeaderRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 24 },
  dangerIconSmall: { width: 48, height: 48, borderRadius: 24, justifyContent: 'center', alignItems: 'center', marginRight: 14 },
  resetModalTitleCompact: { fontSize: 22, fontWeight: '800' },
  resetModalDescCompact: { fontSize: 13, marginTop: 2 },
  resetBtnRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  resetBtnActionHalf: { flex: 1, height: 56, borderRadius: 16, justifyContent: 'center', alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.15, shadowRadius: 8, elevation: 5 },
  resetBtnCancelHalf: { flex: 1, height: 56, borderRadius: 16, justifyContent: 'center', alignItems: 'center' },

  premiumSuccessOverlay: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,0.5)' },
  infoCard: { width: '100%', maxWidth: 340, padding: 24, borderRadius: 28, alignItems: 'center', shadowColor: '#000', shadowOffset: {width: 0, height: 20}, shadowOpacity: 0.25, shadowRadius: 30, elevation: 20, borderWidth: 1 },
  infoIconBox: { width: 64, height: 64, borderRadius: 24, justifyContent: 'center', alignItems: 'center', marginBottom: 20 },
  infoTitle: { fontSize: 22, fontWeight: '900', marginBottom: 6, letterSpacing: -0.5, textAlign: 'center' },
  infoSub: { fontSize: 14, textAlign: 'center', fontWeight: '500', marginBottom: 24 },
  infoListContainer: { width: '100%', gap: 16, marginBottom: 24 },
  infoRow: { flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: 4 },
  infoRowIcon: { marginTop: 2, marginRight: 12 },
  infoTextContainer: { flex: 1 },
  infoRowTitle: { fontSize: 15, fontWeight: '800', marginBottom: 4 },
  infoRowSub: { fontSize: 13, lineHeight: 20, fontWeight: '500' },
  attemptPill: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 100, borderWidth: 1, marginTop: -12, marginBottom: 18 },
  lockBannerCard: { width: '100%', padding: 20, borderRadius: 24, borderWidth: 1, alignItems: 'center', marginTop: -8 },
  modalLockBox: { width: '100%', paddingVertical: 18, paddingHorizontal: 16, borderRadius: 20, borderWidth: 1, alignItems: 'center', marginBottom: 18 }
});
