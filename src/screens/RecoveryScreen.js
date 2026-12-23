// File: src/screens/RecoveryScreen.js
import React, { useState, useEffect, useRef, useContext } from 'react';
import { 
  View, Text, StyleSheet, TouchableOpacity, TextInput, 
  Alert, ActivityIndicator, KeyboardAvoidingView, Platform, Animated, Pressable, Keyboard, Modal
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { BlurView } from 'expo-blur'; 

import { ThemeContext } from '../ThemeContext';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { showAppAlert } from '../components/AppAlertModal';
import {
  getRecoveryEmail, getEmailVerified, getRecoveryCode, getFakePin,
  saveMasterPin, clearAllData, clearSecurityState, logActivity
} from '../utils/storage';
import { clearFileStorageCache } from '../utils/fileStorage';

import { getDB } from '../utils/database';
import { CryptoEngine } from '../utils/cryptoEngine';

const API_BASE_URL = 'https://safelockers.sheikhtaj3010.workers.dev';
const APP_API_SECRET = process.env.EXPO_PUBLIC_API_SECRET || '';
const CODE_LOCK_KEY = 'RECOVERY_CODE_LOCK_UNTIL';
const OTP_SEC_KEY = 'SAFELOCKER_RECOVERY_OTP_SEC_V1';
const MAX_OTP_ATTEMPTS = 5;
const OTP_LOCKOUT_MS = 15 * 60 * 1000;
const MAX_OTP_SENDS_PER_HOUR = 5;
const OTP_COOLDOWN_STEPS = [30, 60, 120];

const formatLockClock = (totalSec) => {
  const s = Math.max(0, totalSec);
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

const readOtpSecState = async () => {
  try {
    const raw = await AsyncStorage.getItem(OTP_SEC_KEY);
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

const writeOtpSecState = async (state) => {
  try { await AsyncStorage.setItem(OTP_SEC_KEY, JSON.stringify(state)); } catch (e) {}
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
    try { return { ...JSON.parse(txt), status: res.status }; }
    catch (e) { return { success: false, status: res.status, message: 'Server returned an invalid response.' }; }
  } catch (err) {
    clearTimeout(timer);
    throw new Error(err?.name === 'AbortError' ? 'Request timed out. Check your connection.' : 'Unable to reach security server.');
  }
};

// 🔥 SMART BOX FOR 6-DIGIT EMAIL OTP
const SmartInputBox = ({ value, setValue, inputRef, isDark, themeColors, isError, disabled = false, length = 6 }) => (
  <View style={[styles.otpContainer, disabled && { opacity: 0.45 }]}>
    <View style={[styles.otpPressableArea, { pointerEvents: 'none' }]}>
      {Array.from({ length }).map((_, index) => {
        const isActive = !disabled && value.length === index;
        const isFilled = value.length > index;
        return (
          <View key={index} style={[styles.otpDigitBox, { 
            backgroundColor: isDark ? themeColors.inputBg : '#FFFFFF', 
            borderColor: disabled ? (isDark ? '#334155' : '#E2E8F0') : (isError ? '#EF4444' : (isActive ? themeColors.primary : (isFilled ? themeColors.primary + '60' : (isDark ? '#334155' : '#E5E7EB')))),
            borderWidth: (!disabled && (isError || isActive)) ? 2 : 1.5,
          }]}>
            <Text style={[styles.otpDigitText, { color: isError ? '#EF4444' : (isDark ? '#FFF' : '#111827'), fontSize: 24 }]}>
              {value[index] || ''}
            </Text>
          </View>
        );
      })}
    </View>
    <TextInput 
      ref={inputRef} 
      editable={!disabled}
      pointerEvents={disabled ? 'none' : 'auto'}
      style={[StyleSheet.absoluteFillObject, { opacity: 0 }]} 
      keyboardType="numeric" autoCapitalize="none"
      maxLength={length} value={value} 
      onChangeText={(v) => { if (!disabled) setValue(v.replace(/[^0-9]/g, '')); }} 
      caretHidden={true} autoCorrect={false} blurOnSubmit={false}
    />
  </View>
);

export default function RecoveryScreen({ navigation }) {
  const { isDark, themeColors } = useContext(ThemeContext);
  const primaryColor = themeColors?.primary || '#A78BFA'; 

  const [step, setStep] = useState('OPTIONS'); 
  const [otpPurpose, setOtpPurpose] = useState(''); 
  const [loading, setLoading] = useState(false);
  
  const [savedEmail, setSavedEmail] = useState(null);
  const [isEmailVerified, setIsEmailVerified] = useState(false);
  const [savedCode, setSavedCode] = useState(null);

  const [otp, setOtp] = useState('');
  const [inputCode, setInputCode] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');

  const [isError, setIsError] = useState(false);
  const [successModalVisible, setSuccessModalVisible] = useState(false);
  const [resendTimer, setResendTimer] = useState(0);
  const [otpAttempts, setOtpAttempts] = useState(0);
  const [otpLockLeft, setOtpLockLeft] = useState(0);
  const [otpErrorMsg, setOtpErrorMsg] = useState('');
  const lastOtpPurposeRef = useRef(''); 
  
  // 💡 STATE FOR INFO POPUP
  // 💡 STATE FOR INFO POPUP & RESET FLOW
  const [infoModalVisible, setInfoModalVisible] = useState(false);
  const [resetWarningVisible, setResetWarningVisible] = useState(false);
  const [finalConfirmVisible, setFinalConfirmVisible] = useState(false);
  const [resetSuccessVisible, setResetSuccessVisible] = useState(false);
  
  // Animations
  const shakeAnim = useRef(new Animated.Value(0)).current;
  const wipeFadeAnim = useRef(new Animated.Value(0)).current;
  const successScale = useRef(new Animated.Value(0.5)).current;
  const successOpacity = useRef(new Animated.Value(0)).current;
  const infoScale = useRef(new Animated.Value(0.85)).current;
  const infoOpacity = useRef(new Animated.Value(0)).current;

  const otpInputRef = useRef(null);
  const codeInputRef = useRef(null);

  const syncOtpSecurityState = async () => {
    const sec = await readOtpSecState();
    const now = Date.now();
    setOtpAttempts(sec.attempts);
    setOtpLockLeft(sec.lockUntil > now ? Math.ceil((sec.lockUntil - now) / 1000) : 0);
    setResendTimer(sec.resendUntil > now ? Math.ceil((sec.resendUntil - now) / 1000) : 0);
    if (sec.lockUntil > now) {
      setOtpErrorMsg('Too many failed attempts. Verification is temporarily locked.');
    } else if (sec.attempts > 0) {
      const rem = MAX_OTP_ATTEMPTS - sec.attempts;
      setOtpErrorMsg(`${rem} ${rem === 1 ? 'attempt' : 'attempts'} remaining`);
    } else {
      setOtpErrorMsg('');
    }
  };

  useEffect(() => {
    loadRecoveryMethods();
    syncOtpSecurityState();
  }, []);

  useEffect(() => {
    if (resendTimer <= 0 && otpLockLeft <= 0) return;
    const interval = setInterval(() => {
      setResendTimer(prev => (prev > 0 ? prev - 1 : 0));
      setOtpLockLeft(prev => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, [resendTimer > 0, otpLockLeft > 0]);

  useEffect(() => {
    if (otpLockLeft === 0 && otpAttempts >= MAX_OTP_ATTEMPTS) {
      setOtpAttempts(0);
      setOtpErrorMsg('');
    }
  }, [otpLockLeft]);

  const loadRecoveryMethods = async () => {
    const email = await getRecoveryEmail();
    const verified = await getEmailVerified();
    const code = await getRecoveryCode();
    
    setSavedEmail(email);
    setIsEmailVerified(verified);
    setSavedCode(code);
  };

  const triggerErrorShake = () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    setIsError(true);
    Animated.sequence([
      Animated.timing(shakeAnim, { toValue: 10, duration: 50, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: -10, duration: 50, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: 10, duration: 50, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: 0, duration: 50, useNativeDriver: true })
    ]).start(() => setIsError(false)); 
  };

  // 💡 INFO POPUP CONTROLS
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

  useEffect(() => {
    if (step === 'EMAIL_OTP' && otp.length === 6 && !loading && otpLockLeft === 0) handleVerifyOTP();
  }, [otp, otpLockLeft]);

  useEffect(() => {
    if (step === 'CODE_ENTRY' && inputCode.length >= 4 && !loading) {
        const cleanSaved = savedCode ? savedCode.replace(/[^0-9]/g, '') : '';
        if(cleanSaved && inputCode.length === cleanSaved.length) {
            handleVerifyCode();
        }
    }
  }, [inputCode]);

  const handleSendOTP = async (purpose, isResend = false) => {
    if (!isEmailVerified || !savedEmail) {
      if (purpose === 'RESET_VAULT') {
        setResetWarningVisible(false);
        setFinalConfirmVisible(true);
        return;
      }
      return showAppAlert("Not Available", "You haven't verified a recovery email.");
    }

    const sec = await readOtpSecState();
    const now = Date.now();

    if (sec.lockUntil > now) {
      const remSec = Math.ceil((sec.lockUntil - now) / 1000);
      setOtpLockLeft(remSec);
      setOtpAttempts(MAX_OTP_ATTEMPTS);
      setResetWarningVisible(false);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return showAppAlert('Verification Locked', `Too many failed OTP attempts. Please wait ${formatLockClock(remSec)} before trying again.`);
    }

    if (sec.resendUntil > now) {
      const waitSec = Math.ceil((sec.resendUntil - now) / 1000);
      setResendTimer(waitSec);
      if (!isResend && lastOtpPurposeRef.current === purpose) {
        setResetWarningVisible(false);
        setOtpPurpose(purpose);
        setStep('EMAIL_OTP');
        setTimeout(() => otpInputRef.current?.focus(), 400);
        return;
      }
      return showAppAlert('Please Wait', `A code was recently sent. Please wait ${waitSec}s before requesting another.`);
    }

    if (sec.sendHistory.length >= MAX_OTP_SENDS_PER_HOUR) {
      const oldest = Math.min(...sec.sendHistory);
      const waitMins = Math.max(1, Math.ceil((oldest + 3600000 - now) / 60000));
      setResetWarningVisible(false);
      return showAppAlert('Hourly Limit Reached', `For your security, max ${MAX_OTP_SENDS_PER_HOUR} OTP requests are allowed per hour. Try again in ${waitMins} min.`);
    }

    setLoading(true);
    try {
      const data = await safeApiPost('/send-otp', {
        email: savedEmail,
        otpType: purpose === 'RESET_VAULT' ? 'VAULT_WIPE' : 'RECOVERY'
      });
      setLoading(false);

      if (data.success) {
        const stepIdx = Math.min(sec.consecutiveSends, OTP_COOLDOWN_STEPS.length - 1);
        const cooldownSec = OTP_COOLDOWN_STEPS[stepIdx];
        const nextSec = {
          ...sec,
          resendUntil: Date.now() + cooldownSec * 1000,
          sendHistory: [...sec.sendHistory, Date.now()],
          consecutiveSends: sec.consecutiveSends + 1
        };
        await writeOtpSecState(nextSec);

        lastOtpPurposeRef.current = purpose;
        setResetWarningVisible(false);
        setOtpPurpose(purpose);
        setStep('EMAIL_OTP');
        setOtp('');
        setResendTimer(cooldownSec);
        if (sec.attempts === 0) setOtpErrorMsg('');
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        setTimeout(() => otpInputRef.current?.focus(), 500);
      } else {
        if (data.status === 429 && data.retryAfter) {
          const waitSec = Number(data.retryAfter) || 60;
          await writeOtpSecState({ ...sec, resendUntil: Date.now() + waitSec * 1000 });
          setResendTimer(waitSec);
        }
        showAppAlert('Error', data.message || 'Could not send OTP.');
      }
    } catch (e) {
      setLoading(false);
      showAppAlert('Network Error', e.message || 'Unable to reach security server.');
    }
  };

  const handleVerifyOTP = async () => {
    if (otp.length !== 6 || loading) return;

    const sec = await readOtpSecState();
    const now = Date.now();
    if (sec.lockUntil > now) {
      const remSec = Math.ceil((sec.lockUntil - now) / 1000);
      setOtpLockLeft(remSec);
      setOtp('');
      return;
    }

    Keyboard.dismiss();
    setLoading(true);
    try {
      const data = await safeApiPost('/verify-otp', {
        email: savedEmail,
        otp,
        otpType: otpPurpose === 'RESET_VAULT' ? 'VAULT_WIPE' : 'RECOVERY'
      });
      setLoading(false);

      if (data.success) {
        await writeOtpSecState({
          ...sec,
          attempts: 0,
          lockUntil: 0,
          resendUntil: 0,
          consecutiveSends: 0
        });
        lastOtpPurposeRef.current = '';
        setOtpAttempts(0);
        setOtpLockLeft(0);
        setOtpErrorMsg('');
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        if (otpPurpose === 'RESET_VAULT') setFinalConfirmVisible(true);
        else setStep('NEW_PIN');
      } else {
        setOtp('');
        if (data.status === 429 || data.locked) {
          const lockSec = Number(data.retryAfter) || Math.ceil(OTP_LOCKOUT_MS / 1000);
          await writeOtpSecState({ ...sec, attempts: 0, lockUntil: Date.now() + lockSec * 1000 });
          setOtpAttempts(MAX_OTP_ATTEMPTS);
          setOtpLockLeft(lockSec);
          setOtpErrorMsg(data.message || 'Too many failed attempts. Locked temporarily.');
          await logActivity('Security', 'OTP_BRUTEFORCE_LOCK', 'Recovery OTP locked by server rate limit.', 'CRITICAL');
          triggerErrorShake();
          return;
        }

        const nextAttempts = sec.attempts + 1;
        if (nextAttempts >= MAX_OTP_ATTEMPTS) {
          const lockSec = Math.ceil(OTP_LOCKOUT_MS / 1000);
          await writeOtpSecState({ ...sec, attempts: 0, lockUntil: Date.now() + OTP_LOCKOUT_MS });
          setOtpAttempts(MAX_OTP_ATTEMPTS);
          setOtpLockLeft(lockSec);
          setOtpErrorMsg('Too many failed attempts. OTP verification locked for 15 minutes.');
          await logActivity('Security', 'OTP_BRUTEFORCE_LOCK', '5 failed recovery OTP attempts. Locked for 15 minutes.', 'CRITICAL');
          triggerErrorShake();
        } else {
          const remaining = MAX_OTP_ATTEMPTS - nextAttempts;
          await writeOtpSecState({ ...sec, attempts: nextAttempts });
          setOtpAttempts(nextAttempts);
          const serverMsg = String(data.message || '').toLowerCase();
          setOtpErrorMsg(
            serverMsg.includes('expired')
              ? `Code expired • ${remaining} ${remaining === 1 ? 'attempt' : 'attempts'} left`
              : `Incorrect code • ${remaining} ${remaining === 1 ? 'attempt' : 'attempts'} remaining`
          );
          await logActivity('Security', 'FAILED_RECOVERY_OTP', `Invalid recovery OTP attempt (${nextAttempts}/${MAX_OTP_ATTEMPTS}).`, 'CRITICAL');
          triggerErrorShake();
          setTimeout(() => otpInputRef.current?.focus(), 400);
        }
      }
    } catch (e) {
      setLoading(false);
      setOtp('');
      setOtpErrorMsg(e.message || 'Network error. Please try again.');
      triggerErrorShake();
    }
  };

  const codeAttemptsRef = useRef(0);

  const handleVerifyCode = async () => {
    if (!inputCode.trim()) return;

    // 🛡️ RATE LIMITING: 5 galat attempts par 60s persistent lockout
    const lockUntilStr = await AsyncStorage.getItem(CODE_LOCK_KEY);
    if (lockUntilStr) {
      const remaining = Math.ceil((parseInt(lockUntilStr, 10) - Date.now()) / 1000);
      if (remaining > 0) {
        showAppAlert('Too Many Attempts', `Please wait ${remaining}s before trying again.`);
        setInputCode('');
        return;
      }
      await AsyncStorage.removeItem(CODE_LOCK_KEY);
    }

    const cleanInput = inputCode.replace(/[^0-9]/g, '');
    const cleanSaved = savedCode ? savedCode.replace(/[^0-9]/g, '') : '';

    if (cleanInput === cleanSaved && cleanSaved !== '') {
      codeAttemptsRef.current = 0;
      await AsyncStorage.removeItem(CODE_LOCK_KEY);
      Keyboard.dismiss();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setStep('NEW_PIN');
    } else {
      codeAttemptsRef.current += 1;
      await logActivity('Security', 'FAILED_RECOVERY_CODE', `Invalid offline recovery code attempt (${codeAttemptsRef.current}/5).`, 'CRITICAL');
      if (codeAttemptsRef.current >= 5) {
        await AsyncStorage.setItem(CODE_LOCK_KEY, String(Date.now() + 60000));
        codeAttemptsRef.current = 0;
        showAppAlert('Temporarily Locked', '5 failed attempts. Wait 60 seconds before trying again.');
      }
      setInputCode('');
      triggerErrorShake();
      setTimeout(() => codeInputRef.current?.focus(), 500);
    }
  };

  const initiateSafeReset = () => {
    // 🚀 Blueprint Logic: OS Alert ki jagah apna Premium Custom Modal dikhao
    setResetWarningVisible(true);
  };

  const startWipingProcess = () => {
    setFinalConfirmVisible(false); // Final confirmation modal close karo
    setStep('WIPING_ANIMATION');
    Animated.timing(wipeFadeAnim, { toValue: 1, duration: 800, useNativeDriver: true }).start(async () => {
      try {
        await clearAllData();
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        // 🚀 Blueprint Logic: Wipe hone ke baad Success Modal dikhao, phir 'Create New PIN' pe bhejo
        setTimeout(() => { 
          setStep('OPTIONS'); 
          setResetSuccessVisible(true); 
        }, 1500);
      } catch (error) { showAppAlert("Error", "Could not complete vault reset."); setStep('OPTIONS'); }
    });
  };

  const showPremiumSuccess = () => {
    setSuccessModalVisible(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    Animated.parallel([
      Animated.spring(successScale, { toValue: 1, friction: 6, tension: 40, useNativeDriver: true }),
      Animated.timing(successOpacity, { toValue: 1, duration: 250, useNativeDriver: true })
    ]).start();

    setTimeout(() => {
      Animated.timing(successOpacity, { toValue: 0, duration: 200, useNativeDriver: true }).start(() => {
         setSuccessModalVisible(false);
         navigation.replace('Lock');
      });
    }, 1800);
  };

  const handleSetNewPin = async () => {
    if (newPin.length !== 4 || confirmPin.length !== 4) return;
    if (newPin !== confirmPin) {
       triggerErrorShake(); setNewPin(''); setConfirmPin('');
       return showAppAlert("Error", "PINs do not match.");
    }

    const fakePin = await getFakePin();
    if (fakePin && newPin === fakePin) {
      triggerErrorShake(); setNewPin(''); setConfirmPin('');
      return showAppAlert("PIN Conflict", "Master PIN cannot match your Decoy PIN.");
    }

    setLoading(true);
    try {
      const masterKey = await CryptoEngine.recoverVaultKey();
      
      if (masterKey) {
        await CryptoEngine.resetPinWithRecovery(masterKey, newPin);
        await saveMasterPin(newPin);
        await clearSecurityState();
        await logActivity('Security', 'MASTER_PIN_RECOVERED', 'Master PIN was successfully reset via Account Recovery.', 'CRITICAL');
        setLoading(false);
        showPremiumSuccess(); 
      } else {
        setLoading(false);
        showAppAlert("Security Alert", "Recovery token is missing or corrupted.");
      }
    } catch (error) {
      setLoading(false);
      showAppAlert("System Error", "Failed to secure vault with new PIN.");
    }
  };

  const getMaskedEmail = (email) => {
    if (!email) return '';
    const [name, domain] = email.split('@');
    if (name.length <= 3) return email; 
    return `${name.substring(0, 2)}****${name.slice(-2)}@${domain}`;
  };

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
              <Text style={[styles.infoSub, { color: themeColors.textLight }]}>Having trouble finding your recovery code?</Text>
              
              <View style={styles.infoListContainer}>
                <View style={styles.infoRow}>
                  <Feather name="alert-circle" size={20} color={primaryColor} style={styles.infoRowIcon} />
                  <View style={styles.infoTextContainer}>
                    <Text style={[styles.infoRowTitle, { color: isDark ? '#E2E8F0' : '#1F2937' }]}>Check Spam or Junk</Text>
                    <Text style={[styles.infoRowSub, { color: isDark ? '#94A3B8' : '#6B7280' }]}>Automated security emails often get flagged by providers like Gmail. Please check your spam folder.</Text>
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

              <TouchableOpacity style={[styles.btn, { backgroundColor: primaryColor, height: 52, marginTop: 10, width: '100%' }]} onPress={closeInfoPopup}>
                <Text style={styles.btnText}>I Understand</Text>
              </TouchableOpacity>
            </Animated.View>
          </View>
        </Modal>
      )}

      {/* 🚀 PREMIUM SUCCESS OVERLAY */}
      {successModalVisible && (
        <Modal transparent animationType="none" visible={true}>
          <BlurView intensity={50} tint="dark" style={styles.premiumSuccessOverlay}>
            <Animated.View style={[styles.successCard, { backgroundColor: isDark ? themeColors.card : '#FFFFFF', transform: [{ scale: successScale }], opacity: successOpacity }]}>
              <View style={styles.successIconBox}><Feather name="check" size={40} color="#10B981" /></View>
              <Text style={[styles.successTitle, { color: isDark ? '#FFF' : '#111827' }]}>PIN Updated</Text>
              <Text style={[styles.successSub, { color: themeColors.textLight }]}>Your vault is now secured with your new PIN.</Text>
            </Animated.View>
          </BlurView>
        </Modal>
      )}

      {/* 🚀 1. Safe Reset Warning Popup */}
      {resetWarningVisible && (
        <Modal transparent animationType="fade" visible={true} onRequestClose={() => setResetWarningVisible(false)}>
          <View style={styles.premiumSuccessOverlay}>
            <BlurView intensity={30} tint={isDark ? "dark" : "light"} style={StyleSheet.absoluteFill} />
            <View style={[styles.infoCard, { backgroundColor: isDark ? themeColors.card : '#FFFFFF', borderColor: isDark ? '#334155' : '#E2E8F0', padding: 24 }]}>
              <View style={[styles.infoIconBox, { backgroundColor: '#FEF2F2', width: 64, height: 64, borderRadius: 32 }]}>
                <Feather name="alert-triangle" size={32} color="#EF4444" />
              </View>
              <Text style={[styles.infoTitle, { color: isDark ? '#FFF' : '#111827', marginTop: 10, fontSize: 22, textAlign: 'center' }]}>Safe Reset Vault</Text>
              <Text style={[styles.infoSub, { color: themeColors.textLight, marginTop: 10, textAlign: 'center', lineHeight: 22 }]}>
                This will permanently delete all encrypted data stored in your vault. This action cannot be undone. To continue, verify your identity using the email OTP.
              </Text>
              <View style={{ width: '100%', flexDirection: 'row', gap: 12, marginTop: 20 }}>
                <TouchableOpacity style={{ flex: 1, height: 50, borderRadius: 100, backgroundColor: isDark ? '#1E293B' : '#F1F5F9', justifyContent: 'center', alignItems: 'center' }} onPress={() => setResetWarningVisible(false)}>
                  <Text style={{ color: isDark ? '#94A3B8' : '#64748B', fontWeight: '700' }}>Cancel</Text>
                </TouchableOpacity>
                {/* 🚀 FIX: Loading Animation ab button ke andar aayega */}
                <TouchableOpacity 
                  style={{ flex: 1, height: 50, borderRadius: 100, backgroundColor: loading ? primaryColor + '80' : primaryColor, justifyContent: 'center', alignItems: 'center' }} 
                  onPress={() => handleSendOTP('RESET_VAULT')}
                  disabled={loading}
                >
                  {loading ? <ActivityIndicator color="#FFF" /> : <Text style={{ color: '#FFF', fontWeight: 'bold' }}>Send OTP</Text>}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}

      {/* 🚀 2. Final Confirmation Popup (After OTP) */}
      {finalConfirmVisible && (
        <Modal transparent animationType="fade" visible={true} onRequestClose={() => setFinalConfirmVisible(false)}>
          <View style={styles.premiumSuccessOverlay}>
            <BlurView intensity={30} tint={isDark ? "dark" : "light"} style={StyleSheet.absoluteFill} />
            <View style={[styles.infoCard, { backgroundColor: isDark ? themeColors.card : '#FFFFFF', borderColor: isDark ? '#334155' : '#E2E8F0', padding: 24 }]}>
              <View style={[styles.infoIconBox, { backgroundColor: '#FEF2F2', width: 64, height: 64, borderRadius: 32 }]}>
                <Feather name="trash-2" size={32} color="#EF4444" />
              </View>
              <Text style={[styles.infoTitle, { color: isDark ? '#FFF' : '#111827', marginTop: 10, fontSize: 22, textAlign: 'center' }]}>Final Confirmation</Text>
              <Text style={[styles.infoSub, { color: themeColors.textLight, marginTop: 10, textAlign: 'center', lineHeight: 22 }]}>
                Your identity has been verified. Do you really want to reset your vault? All encrypted data will be permanently deleted.
              </Text>
              <View style={{ width: '100%', flexDirection: 'row', gap: 12, marginTop: 20 }}>
                <TouchableOpacity style={{ flex: 1, height: 50, borderRadius: 100, backgroundColor: isDark ? '#1E293B' : '#F1F5F9', justifyContent: 'center', alignItems: 'center' }} onPress={() => { setFinalConfirmVisible(false); setStep('OPTIONS'); }}>
                  <Text style={{ color: isDark ? '#94A3B8' : '#64748B', fontWeight: '700' }}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={{ flex: 1, height: 50, borderRadius: 100, backgroundColor: '#EF4444', justifyContent: 'center', alignItems: 'center' }} onPress={startWipingProcess}>
                  <Text style={{ color: '#FFF', fontWeight: 'bold' }}>Reset Vault</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}

      {/* 🚀 3. Reset Success Popup */}
      {resetSuccessVisible && (
        <Modal transparent animationType="fade" visible={true}>
          <View style={styles.premiumSuccessOverlay}>
            <BlurView intensity={30} tint={isDark ? "dark" : "light"} style={StyleSheet.absoluteFill} />
            <View style={[styles.infoCard, { backgroundColor: isDark ? themeColors.card : '#FFFFFF', borderColor: isDark ? '#334155' : '#E2E8F0', padding: 24 }]}>
              <View style={[styles.infoIconBox, { backgroundColor: '#EAFBF3', width: 64, height: 64, borderRadius: 32 }]}>
                <Feather name="check" size={36} color="#2ECC71" />
              </View>
              <Text style={[styles.infoTitle, { color: isDark ? '#FFF' : '#111827', marginTop: 10, fontSize: 22, textAlign: 'center' }]}>Vault Reset Successfully</Text>
              <Text style={[styles.infoSub, { color: themeColors.textLight, marginTop: 10, textAlign: 'center', lineHeight: 22 }]}>
                Your vault is now empty. Create a new Master PIN to continue using SafeLocker.
              </Text>
              {/* 🚀 FIX: Ab ye direct LockScreen pe bhejega fresh setup ke liye */}
              <TouchableOpacity style={{ width: '100%', height: 50, borderRadius: 100, backgroundColor: primaryColor, justifyContent: 'center', alignItems: 'center', marginTop: 20 }} onPress={() => { setResetSuccessVisible(false); navigation.replace('Lock'); }}>
                <Text style={{ color: '#FFF', fontWeight: 'bold' }}>Create New PIN</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      )}

      {/* HEADER */}
      {step !== 'WIPING_ANIMATION' && (
        <View style={[styles.header, { paddingTop: Platform.OS === 'android' ? 20 : 0 }]}>
          <TouchableOpacity onPress={() => step === 'OPTIONS' ? navigation.goBack() : setStep('OPTIONS')} style={[styles.actionBtn, { backgroundColor: isDark ? themeColors.inputBg : '#FFFFFF', borderColor: isDark ? themeColors.separator : '#E5E7EB' }]}>
            <Feather name="arrow-left" size={22} color={isDark ? '#FFF' : '#111827'} />
          </TouchableOpacity>
          <Text style={[styles.headerTitle, { color: isDark ? '#FFF' : '#111827' }]}>{step === 'EMAIL_OTP' ? 'Recovery Email' : 'Account Recovery'}</Text>
          {step === 'EMAIL_OTP' ? (
            <TouchableOpacity onPress={showInfoPopup} style={[styles.actionBtn, { backgroundColor: isDark ? themeColors.inputBg : '#FFFFFF', borderColor: isDark ? themeColors.separator : '#E5E7EB' }]}>
              <Feather name="info" size={22} color={isDark ? '#FFF' : '#111827'} />
            </TouchableOpacity>
          ) : (
            <View style={{ width: 44, height: 44 }} />
          )}
        </View>
      )}

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Animated.ScrollView contentContainerStyle={{ flexGrow: 1, paddingBottom: 40 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          
          {/* OPTIONS SCREEN */}
          {step === 'OPTIONS' && (
            <View style={styles.content}>
              <View style={[styles.iconCircle, { backgroundColor: themeColors.primaryLight }]}><Feather name="shield" size={40} color={primaryColor} /></View>
              <Text style={[styles.title, { color: isDark ? '#FFF' : '#111827' }]}>Forgot Master PIN?</Text>
              <Text style={[styles.subtitle, { color: themeColors.textLight }]}>Choose a secure method to verify your identity and restore access to your vault.</Text>

              <TouchableOpacity style={[styles.optionCard, { backgroundColor: isDark ? themeColors.card : '#FFFFFF', borderColor: otpLockLeft > 0 ? 'rgba(239, 68, 68, 0.35)' : (isDark ? themeColors.separator : '#F3F4F6') }, (!isEmailVerified || loading) && { opacity: 0.6 }]} activeOpacity={0.7} onPress={() => handleSendOTP('RECOVER_PIN')} disabled={loading}>
                <View style={[styles.optionIcon, { backgroundColor: otpLockLeft > 0 ? 'rgba(239, 68, 68, 0.14)' : primaryColor + '15' }]}><Feather name={otpLockLeft > 0 ? "lock" : "mail"} size={24} color={otpLockLeft > 0 ? '#EF4444' : primaryColor} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.optionTitle, { color: isDark ? '#FFF' : '#111827' }]}>Email Recovery</Text>
                  <Text style={[styles.optionSub, { color: otpLockLeft > 0 ? '#EF4444' : themeColors.textLight }]}>
                    {otpLockLeft > 0
                      ? `Locked for ${formatLockClock(otpLockLeft)}`
                      : (isEmailVerified ? (loading ? 'Sending OTP...' : `Send OTP to ${getMaskedEmail(savedEmail)}`) : 'Not setup')}
                  </Text>
                </View>
                {loading ? (
                  <ActivityIndicator size="small" color={primaryColor} />
                ) : (
                  <Feather name={otpLockLeft > 0 ? "clock" : "chevron-right"} size={20} color={otpLockLeft > 0 ? '#EF4444' : themeColors.textLight} />
                )}
              </TouchableOpacity>

              <TouchableOpacity style={[styles.optionCard, { backgroundColor: isDark ? themeColors.card : '#FFFFFF', borderColor: isDark ? themeColors.separator : '#F3F4F6' }]} activeOpacity={0.7} onPress={() => { setStep('CODE_ENTRY'); setTimeout(() => codeInputRef.current?.focus(), 500); }}>
                <View style={[styles.optionIcon, { backgroundColor: '#10B98115' }]}><Feather name="key" size={24} color="#10B981" /></View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.optionTitle, { color: isDark ? '#FFF' : '#111827' }]}>Use Recovery Code</Text>
                  <Text style={[styles.optionSub, { color: themeColors.textLight }]}>Enter your offline security key</Text>
                </View>
                <Feather name="chevron-right" size={20} color={themeColors.textLight} />
              </TouchableOpacity>

              <View style={{ marginTop: 40, alignItems: 'center' }}>
                <Text style={{ color: themeColors.textLight, fontSize: 13, marginBottom: 12 }}>Lost all recovery access?</Text>
                <TouchableOpacity onPress={initiateSafeReset}>
                  <Text style={{ color: '#EF4444', fontWeight: '700', fontSize: 15 }}>Safe Reset Vault</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* OTP SCREEN */}
          {step === 'EMAIL_OTP' && (
            <View style={styles.content}>
              <View style={[styles.iconCircle, { backgroundColor: (otpLockLeft > 0 || otpPurpose === 'RESET_VAULT') ? 'rgba(239, 68, 68, 0.14)' : primaryColor + '15' }]}>
                <Feather name={otpLockLeft > 0 ? "lock" : (otpPurpose === 'RESET_VAULT' ? "alert-triangle" : "shield")} size={36} color={(otpLockLeft > 0 || otpPurpose === 'RESET_VAULT') ? "#EF4444" : primaryColor} />
              </View>
              
              <Text style={[styles.title, { color: isDark ? '#FFF' : '#111827' }]}>
                {otpLockLeft > 0 ? 'Verification Locked' : 'Verify Identity'}
              </Text>
              <Text style={[styles.subtitle, { color: themeColors.textLight, marginBottom: 22 }]}>
                {otpLockLeft > 0
                  ? 'Too many incorrect attempts detected. Access is paused to protect your vault.'
                  : `Enter the 6-digit code sent to ${getMaskedEmail(savedEmail)}`}
              </Text>
              
              <Animated.View style={{ width: '100%', transform: [{ translateX: shakeAnim }], marginBottom: 12 }}>
                <SmartInputBox value={otp} setValue={setOtp} inputRef={otpInputRef} isDark={isDark} themeColors={themeColors} isError={isError} disabled={otpLockLeft > 0} length={6} />
              </Animated.View>

              {otpLockLeft > 0 ? (
                <View style={[styles.lockBannerCard, { backgroundColor: isDark ? 'rgba(239, 68, 68, 0.12)' : '#FEF2F2', borderColor: isDark ? 'rgba(239, 68, 68, 0.35)' : '#FECACA' }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
                    <Feather name="shield-off" size={16} color="#EF4444" style={{ marginRight: 8 }} />
                    <Text style={{ fontSize: 13, fontWeight: '800', color: '#EF4444', letterSpacing: 0.3 }}>SECURITY COOLDOWN ACTIVE</Text>
                  </View>
                  <Text style={{ fontSize: 28, fontWeight: '900', color: isDark ? '#F8FAFC' : '#0F172A', letterSpacing: 2, marginVertical: 4, fontVariant: ['tabular-nums'] }}>
                    {formatLockClock(otpLockLeft)}
                  </Text>
                  <Text style={{ fontSize: 12, fontWeight: '600', color: isDark ? '#94A3B8' : '#64748B', textAlign: 'center' }}>
                    Wait for timer to finish or use your offline Recovery Code.
                  </Text>
                  {otpPurpose !== 'RESET_VAULT' && (
                    <TouchableOpacity onPress={() => { setStep('CODE_ENTRY'); setTimeout(() => codeInputRef.current?.focus(), 400); }} style={{ marginTop: 12, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 100, backgroundColor: isDark ? '#1E293B' : '#FFFFFF', borderWidth: 1, borderColor: isDark ? '#334155' : '#E2E8F0' }}>
                      <Text style={{ fontSize: 12.5, fontWeight: '800', color: primaryColor }}>Use Offline Recovery Code →</Text>
                    </TouchableOpacity>
                  )}
                </View>
              ) : (
                <>
                  {otpErrorMsg !== '' && (
                    <View style={[styles.attemptPill, {
                      backgroundColor: (MAX_OTP_ATTEMPTS - otpAttempts) <= 1 ? 'rgba(239, 68, 68, 0.12)' : 'rgba(245, 158, 11, 0.12)',
                      borderColor: (MAX_OTP_ATTEMPTS - otpAttempts) <= 1 ? 'rgba(239, 68, 68, 0.35)' : 'rgba(245, 158, 11, 0.35)'
                    }]}>
                      <Feather name="alert-circle" size={14} color={(MAX_OTP_ATTEMPTS - otpAttempts) <= 1 ? '#EF4444' : '#F59E0B'} style={{ marginRight: 7 }} />
                      <Text style={{ fontSize: 12.5, fontWeight: '800', color: (MAX_OTP_ATTEMPTS - otpAttempts) <= 1 ? '#EF4444' : '#D97706' }}>
                        {otpErrorMsg}
                      </Text>
                    </View>
                  )}

                  <TouchableOpacity 
                    style={[
                      styles.btn, 
                      { backgroundColor: otp.length === 6 && !loading ? primaryColor : primaryColor + '40', marginTop: 6 },
                      (otp.length !== 6 || loading) && { elevation: 0, shadowOpacity: 0 }
                    ]} 
                    onPress={handleVerifyOTP}
                    disabled={otp.length !== 6 || loading}
                  >
                    {loading ? <ActivityIndicator color="#FFF" /> : (
                      <Text style={[styles.btnText, (otp.length !== 6 || loading) && { opacity: 0.8 }]}>
                        {otpPurpose === 'RESET_VAULT' ? 'Verify & Continue' : 'Verify Identity'}
                      </Text>
                    )}
                  </TouchableOpacity>

                  <View style={styles.footerInfoBox}>
                    {resendTimer > 0 ? (
                      <Text style={[styles.resendText, { color: isDark ? '#9CA3AF' : '#4B5563' }]}>Resend code in <Text style={{ fontWeight: '800', fontVariant: ['tabular-nums'] }}>{resendTimer}s</Text></Text>
                    ) : (
                      <TouchableOpacity disabled={loading} onPress={() => handleSendOTP(otpPurpose, true)}>
                        <Text style={[styles.resendActiveText, { color: primaryColor }]}>Resend Code</Text>
                      </TouchableOpacity>
                    )}
                    
                    <View style={styles.spamNoteRow}>
                      <Feather name="info" size={14} color={isDark ? '#9CA3AF' : '#9CA3AF'} style={{ marginTop: 2 }} />
                      <Text style={[styles.spamNoteText, { color: isDark ? '#9CA3AF' : '#9CA3AF' }]}>Not in your inbox? Please check your spam folder.</Text>
                    </View>
                  </View>
                </>
              )}
            </View>
          )}

          {/* CODE ENTRY SCREEN */}
          {step === 'CODE_ENTRY' && (
            <View style={styles.content}>
              <View style={[styles.iconCircle, { backgroundColor: '#10B98115' }]}><Feather name="key" size={40} color="#10B981" /></View>
              <Text style={[styles.title, { color: isDark ? '#FFF' : '#111827' }]}>Recovery Code</Text>
              <Text style={[styles.subtitle, { color: themeColors.textLight }]}>Enter your 4 to 6 digit offline recovery code.</Text>
              
              <Animated.View style={{ width: '100%', transform: [{ translateX: shakeAnim }] }}>
                <TextInput 
                  ref={codeInputRef}
                  style={[styles.input, { backgroundColor: isDark ? themeColors.inputBg : '#FFFFFF', color: isDark ? '#FFF' : '#111827', borderColor: isError ? '#EF4444' : (isDark ? themeColors.separator : '#E5E7EB') }]} 
                  value={inputCode} 
                  onChangeText={(v) => { setInputCode(v); setIsError(false); }} 
                  keyboardType="number-pad" 
                  maxLength={6} 
                  placeholder="• • • • • •" 
                  placeholderTextColor={themeColors.textLight} 
                  autoFocus 
                />
              </Animated.View>

              {/* 🔥 FIXED SHADOW BLEED LOGIC HERE */}
              <TouchableOpacity 
                style={[
                  styles.btn, 
                  { backgroundColor: inputCode.length >= 4 && !loading ? primaryColor : primaryColor + '40', marginTop: 24 },
                  (inputCode.length < 4 || loading) && { elevation: 0, shadowOpacity: 0 }
                ]} 
                onPress={handleVerifyCode}
                disabled={inputCode.length < 4 || loading}
              >
                <Text style={[styles.btnText, (inputCode.length < 4 || loading) && { opacity: 0.8 }]}>Verify Code</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* NEW PIN SCREEN */}
          {step === 'NEW_PIN' && (
            <View style={styles.content}>
              <View style={[styles.iconCircle, { backgroundColor: '#EAFBF3' }]}><Feather name="check" size={40} color="#2ECC71" /></View>
              <Text style={[styles.title, { color: isDark ? '#FFF' : '#111827' }]}>Identity Verified</Text>
              <Text style={[styles.subtitle, { color: themeColors.textLight }]}>Create a new 4-digit Master PIN to secure your vault. No data will be lost.</Text>
              
              <Animated.View style={{ width: '100%', transform: [{ translateX: shakeAnim }] }}>
                {/* 🚀 FIX: Forced Numeric Keyboard and Strict Number Filter applied */}
                <TextInput style={[styles.input, { backgroundColor: isDark ? themeColors.inputBg : '#FFFFFF', color: isDark ? '#FFF' : '#111827', borderColor: isError ? '#EF4444' : (isDark ? themeColors.separator : '#E5E7EB') }]} value={newPin} onChangeText={(v) => { setNewPin(v.replace(/[^0-9]/g, '')); setIsError(false); }} keyboardType="numeric" maxLength={4} placeholder="New PIN" placeholderTextColor={themeColors.textLight} secureTextEntry autoFocus />
                <TextInput style={[styles.input, { marginTop: 16, backgroundColor: isDark ? themeColors.inputBg : '#FFFFFF', color: isDark ? '#FFF' : '#111827', borderColor: isError ? '#EF4444' : (isDark ? themeColors.separator : '#E5E7EB') }]} value={confirmPin} onChangeText={(v) => { setConfirmPin(v.replace(/[^0-9]/g, '')); setIsError(false); }} keyboardType="numeric" maxLength={4} placeholder="Confirm PIN" placeholderTextColor={themeColors.textLight} secureTextEntry />
              </Animated.View>

              {loading ? (
                <ActivityIndicator color={primaryColor} style={{ marginTop: 30 }} size="large" />
              ) : (
                /* 🔥 FIXED SHADOW BLEED LOGIC HERE */
                <TouchableOpacity 
                  style={[
                    styles.btn, 
                    { backgroundColor: newPin.length === 4 && confirmPin.length === 4 ? primaryColor : primaryColor + '40', marginTop: 24 },
                    (newPin.length < 4 || confirmPin.length < 4) && { elevation: 0, shadowOpacity: 0 }
                  ]} 
                  onPress={handleSetNewPin} 
                  disabled={newPin.length < 4 || confirmPin.length < 4}
                >
                  <Text style={[styles.btnText, (newPin.length < 4 || confirmPin.length < 4) && { opacity: 0.8 }]}>Save New PIN</Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {step === 'WIPING_ANIMATION' && (
             <Animated.View style={[styles.content, { flex: 1, justifyContent: 'center', opacity: wipeFadeAnim, marginTop: 100 }]}>
               <ActivityIndicator size="large" color="#EF4444" />
               <Text style={[styles.title, { color: isDark ? '#FFF' : '#111827', marginTop: 24 }]}>Securely Erasing Data...</Text>
               <Text style={[styles.subtitle, { color: themeColors.textLight }]}>Please do not close the app. Ensuring no traces are left behind.</Text>
             </Animated.View>
          )}

        </Animated.ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingBottom: 16 },
  actionBtn: { width: 44, height: 44, borderRadius: 14, justifyContent: 'center', alignItems: 'center', borderWidth: 1 },
  headerTitle: { fontSize: 18, fontWeight: '800' },
  content: { paddingHorizontal: 24, paddingTop: 20, alignItems: 'center' },
  iconCircle: { width: 88, height: 88, borderRadius: 28, justifyContent: 'center', alignItems: 'center', marginBottom: 24 },
  title: { fontSize: 26, fontWeight: '900', marginBottom: 12, textAlign: 'center', letterSpacing: -0.5 },
  subtitle: { fontSize: 15, textAlign: 'center', lineHeight: 22, marginBottom: 32, fontWeight: '500' },
  optionCard: { width: '100%', flexDirection: 'row', alignItems: 'center', padding: 18, borderRadius: 24, marginBottom: 16, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.03, shadowRadius: 10, elevation: 2, borderWidth: 1 },
  optionIcon: { width: 48, height: 48, borderRadius: 14, justifyContent: 'center', alignItems: 'center', marginRight: 16 },
  optionTitle: { fontSize: 16, fontWeight: '800', marginBottom: 4 },
  optionSub: { fontSize: 13, fontWeight: '600' },
  
  input: { width: '100%', height: 60, borderRadius: 16, paddingHorizontal: 20, borderWidth: 1.5, letterSpacing: 10, textAlign: 'center', fontSize: 24, fontWeight: 'bold' },
  btn: { width: '100%', height: 56, borderRadius: 16, justifyContent: 'center', alignItems: 'center', shadowColor: '#A78BFA', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.3, shadowRadius: 12, elevation: 8 },
  btnText: { color: '#FFF', fontSize: 16, fontWeight: '800', letterSpacing: 0.5 },
  
  otpContainer: { width: '100%', marginBottom: 16, alignItems: 'center' },
  otpPressableArea: { flexDirection: 'row', justifyContent: 'space-between', width: '100%', gap: 8 },
  otpDigitBox: { flex: 1, aspectRatio: 0.85, borderRadius: 16, justifyContent: 'center', alignItems: 'center' },
  otpDigitText: { fontWeight: '900' },
  hiddenInput: { position: 'absolute', opacity: 0, width: 1, height: 1 },

  footerInfoBox: { alignItems: 'center', marginTop: 32, width: '100%' },
  resendText: { fontSize: 15, fontWeight: '600', marginBottom: 16 },
  resendActiveText: { fontSize: 15, fontWeight: '800', marginBottom: 16 },
  spamNoteRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'center', gap: 6, paddingHorizontal: 10 },
  spamNoteText: { fontSize: 12, fontWeight: '500', textAlign: 'center', lineHeight: 18, flexShrink: 1 },

  premiumSuccessOverlay: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,0.5)' },
  successCard: { width: '100%', maxWidth: 280, padding: 28, borderRadius: 28, alignItems: 'center', shadowColor: '#000', shadowOffset: {width: 0, height: 16}, shadowOpacity: 0.2, shadowRadius: 24, elevation: 15, borderWidth: 1, borderColor: 'rgba(16, 185, 129, 0.2)' },
  successIconBox: { width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(16, 185, 129, 0.12)', justifyContent: 'center', alignItems: 'center', marginBottom: 20 },
  successTitle: { fontSize: 20, fontWeight: '900', marginBottom: 6, letterSpacing: -0.5 },
  successSub: { fontSize: 14, textAlign: 'center', fontWeight: '500', lineHeight: 22 },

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
  attemptPill: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 100, borderWidth: 1, marginBottom: 14 },
  lockBannerCard: { width: '100%', padding: 20, borderRadius: 24, borderWidth: 1, alignItems: 'center', marginTop: 6 }
});
