// File: src/screens/LockScreen.js
import React, { useState, useEffect, useRef, useContext, useCallback } from 'react';
import { 
  View, Text, StyleSheet, Modal, Animated, Alert, AppState, 
  Pressable, TouchableOpacity, Platform, BackHandler
} from 'react-native';
import { Feather, MaterialIcons } from '@expo/vector-icons'; 
import * as LocalAuthentication from 'expo-local-authentication';
import * as Haptics from 'expo-haptics';
import { BlurView } from 'expo-blur';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage'; 

import { 
  getMasterPin, setSessionMode, updateSetting, 
  saveMasterPin, getFakePin, getLockProfile, logActivity,
  setActiveVaultKey, clearActiveVaultKey, ensureVaultKey,
  getSecurityState, updateSecurityState 
} from '../utils/storage';
import { ThemeContext } from '../ThemeContext';
import { CryptoEngine } from '../utils/cryptoEngine'; 

const WEAK_PINS = ['0000', '1111', '2222', '3333', '4444', '5555', '6666', '7777', '8888', '9999', '1234', '4321', '2580', '0852'];

const shuffleDigits = () => {
  const arr = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
};

// 🚀 BUTTER-SMOOTH MEMOIZED KEYPAD BUTTON (Moved outside component so it never re-mounts on key press!)
const KeypadButton = React.memo(({ num, onPress, icon, onLongPress, isDark, disabled }) => {
  const scaleAnim = useRef(new Animated.Value(1)).current;
  const bgOpacity = useRef(new Animated.Value(0)).current; 
  
  const handlePressIn = () => { 
    if (disabled) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (onPress) onPress(); 
    Animated.parallel([
      Animated.spring(scaleAnim, { toValue: 0.86, speed: 45, bounciness: 8, useNativeDriver: true }),
      Animated.timing(bgOpacity, { toValue: 1, duration: 80, useNativeDriver: true })
    ]).start(); 
  };

  const handlePressOut = () => { 
    Animated.parallel([
      Animated.spring(scaleAnim, { toValue: 1, speed: 35, bounciness: 10, useNativeDriver: true }),
      Animated.timing(bgOpacity, { toValue: 0, duration: 220, useNativeDriver: true })
    ]).start(); 
  };

  return (
    <Pressable 
      onPressIn={handlePressIn} 
      onPressOut={handlePressOut} 
      onLongPress={disabled ? undefined : onLongPress}
      delayLongPress={380}
      disabled={disabled}
      hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} 
    >
      <Animated.View style={[styles.padButton, { transform: [{ scale: scaleAnim }] }]}>
        <Animated.View style={[
          StyleSheet.absoluteFill, 
          { 
            borderRadius: 37, 
            backgroundColor: isDark ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.06)', 
            opacity: bgOpacity 
          }
        ]} />
        {icon ? icon : (
          <Text style={[styles.padButtonText, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>{num}</Text>
        )}
      </Animated.View>
    </Pressable>
  );
});

export default function LockScreen({ navigation }) {
  const { isDark, themeColors } = useContext(ThemeContext);
  const primaryColor = themeColors?.primary || '#8B5CF6';

  const [pin, setPin] = useState('');
  const [savedPin, setSavedPin] = useState(null); 
  const [fakePinState, setFakePinState] = useState(null); 
  const [lockProfile, setLockProfile] = useState('BIO_OR_PIN'); 
  
  const [isFirstTime, setIsFirstTime] = useState(false);
  const [setupStep, setSetupStep] = useState(1); 
  const [tempSetupPin, setTempSetupPin] = useState('');

  const [isError, setIsError] = useState(false);
  const [dynamicSubtitle, setDynamicSubtitle] = useState("Enter PIN to unlock");
  const [attempts, setAttempts] = useState(0);
  const [lockoutTimer, setLockoutTimer] = useState(0);
  const [appState, setAppState] = useState(AppState.currentState);
  
  const [savedEmail, setSavedEmail] = useState('');
  const [mandatoryEmailModal, setMandatoryEmailModal] = useState(false);
  const [pendingVaultMode, setPendingVaultMode] = useState('FULL');

  // 🎲 Anti-Spy Scramble Keypad State
  const [isScrambled, setIsScrambled] = useState(false);
  const [digitOrder, setDigitOrder] = useState(['1', '2', '3', '4', '5', '6', '7', '8', '9', '0']);

  const entranceAnim = useRef(new Animated.Value(0)).current;
  const shakeAnim = useRef(new Animated.Value(0)).current;
  const dotScales = useRef([
    new Animated.Value(0.6), 
    new Animated.Value(0.6), 
    new Animated.Value(0.6), 
    new Animated.Value(0.6)
  ]).current;
  
  const [isDecrypting, setIsDecrypting] = useState(false);
  const decryptPulseAnim = useRef(new Animated.Value(0.3)).current;
  const idleTimer = useRef(null);
  const isBioActiveRef = useRef(false);
  const [isBioActive, setIsBioActive] = useState(false);
  const hasAutoPromptedBioRef = useRef(false);
  const returningFromEmailSetupRef = useRef(false);
  const isSetupLoadedRef = useRef(false);
  const isNavigatingRef = useRef(false);

  // 🚫 Block Android Hardware Back Button ONLY when LockScreen is focused (Recovery/EmailSetup par Back chalega)
  useEffect(() => {
    const backSub = BackHandler.addEventListener('hardwareBackPress', () => {
      return navigation.isFocused();
    });
    return () => backSub.remove();
  }, [navigation]);

  useEffect(() => {
    if (isDecrypting) {
      const loop = Animated.loop(
        Animated.sequence([
          Animated.timing(decryptPulseAnim, { toValue: 1, duration: 350, useNativeDriver: true }),
          Animated.timing(decryptPulseAnim, { toValue: 0.3, duration: 350, useNativeDriver: true })
        ])
      );
      loop.start();
      return () => loop.stop();
    } else {
      decryptPulseAnim.stopAnimation();
      decryptPulseAnim.setValue(0.3);
    }
  }, [isDecrypting]);

  useEffect(() => {
    const unsubscribe = navigation.addListener('focus', async () => { 
      isNavigatingRef.current = false;
      // 🚀 ANTI-DATA-LOSS FIX: EmailSetup se wapas aane par key safe rahegi aur seedha unlock hoga
      if (returningFromEmailSetupRef.current) {
        returningFromEmailSetupRef.current = false;
        await ensureVaultKey();
        await checkAndProceed(pendingVaultMode);
        return;
      }
      clearActiveVaultKey();
      hasAutoPromptedBioRef.current = false;
      await loadInitialSetup(); 
      entranceAnim.setValue(0);
      Animated.spring(entranceAnim, { toValue: 1, tension: 50, friction: 8, useNativeDriver: true }).start();
    });
    return unsubscribe;
  }, [navigation, pendingVaultMode]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', nextAppState => {
      setAppState(nextAppState);
    });
    return () => { 
      subscription.remove(); 
      clearTimeout(idleTimer.current); 
    };
  }, []);

  useEffect(() => {
    dotScales.forEach((anim, index) => {
      const isFilled = index < pin.length;
      Animated.spring(anim, { 
        toValue: isFilled ? 1.22 : 0.6, 
        speed: 32, 
        bounciness: 12, 
        useNativeDriver: true 
      }).start();
    });
  }, [pin]);

  useEffect(() => {
    if (pin.length === 4) {
      const timer = setTimeout(() => {
        if (isFirstTime) handleSetupFlow(pin); 
        else verifyPin(pin); 
      }, 20);
      return () => clearTimeout(timer);
    }
  }, [pin, isFirstTime, setupStep]); 

  useEffect(() => {
    let interval;
    if (lockoutTimer > 0) {
      interval = setInterval(() => {
        setLockoutTimer(prev => {
          if (prev <= 1) {
            setDynamicSubtitle("Enter PIN to unlock");
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [lockoutTimer]);

  const loadInitialSetup = async () => {
    global.isDecoyMode = false; 
    setIsDecrypting(false);
    setPin('');
    
    const savedScramble = await AsyncStorage.getItem('LOCK_SCRAMBLE_ENABLED');
    if (savedScramble === 'true') {
      setIsScrambled(true);
      setDigitOrder(shuffleDigits());
    }

    const security = await getSecurityState();
    let isCurrentlyBlocked = false;
    if (security.blockUntil > Date.now()) {
      const remainingSeconds = Math.ceil((security.blockUntil - Date.now()) / 1000);
      setLockoutTimer(remainingSeconds);
      setAttempts(security.attemptCount);
      isCurrentlyBlocked = true;
    } else if (security.attemptCount > 0 && security.blockUntil !== 0 && security.blockUntil < Date.now()) {
      await updateSecurityState(0, 0);
      setAttempts(0);
    } else {
      setAttempts(security.attemptCount || 0);
    }

    const fPin = await getFakePin(); 
    setFakePinState(fPin);
    const profile = await getLockProfile(); 
    setLockProfile(profile);
    
    const e = await AsyncStorage.getItem('SAFEGALLERY_RECOVERY_EMAIL') || await AsyncStorage.getItem('RECOVERY_EMAIL');
    setSavedEmail(e || '');

    const p = await getMasterPin();
    if (p) {
      setSavedPin(p); 
      setIsFirstTime(false); 
      setDynamicSubtitle("Enter PIN to unlock");
      isSetupLoadedRef.current = true;
      // 🚀 SECURITY FIX: Biometric sirf tab auto-trigger hoga jab Lockout Timer 0 ho!
      if (profile === 'BIO_OR_PIN' && !mandatoryEmailModal && !isCurrentlyBlocked && !hasAutoPromptedBioRef.current) {
        hasAutoPromptedBioRef.current = true;
        setTimeout(() => triggerBiometric(true), 450);
      }
    } else {
      setSavedPin(null); 
      setIsFirstTime(true); 
      setSetupStep(1); 
      setTempSetupPin(''); 
      setPin('');
      setDynamicSubtitle("Create 4-digit Master PIN");
      isSetupLoadedRef.current = true;
    }
  };

  const toggleScrambleMode = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const nextState = !isScrambled;
    setIsScrambled(nextState);
    setDigitOrder(nextState ? shuffleDigits() : ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0']);
    await AsyncStorage.setItem('LOCK_SCRAMBLE_ENABLED', nextState ? 'true' : 'false');
  };

  const checkAndProceed = async (mode) => {
    setPendingVaultMode(mode);
    const currentEmail = await AsyncStorage.getItem('SAFEGALLERY_RECOVERY_EMAIL') || await AsyncStorage.getItem('RECOVERY_EMAIL') || savedEmail;
    
    if (!currentEmail || currentEmail.trim() === '') {
      setIsDecrypting(false);
      setMandatoryEmailModal(true); 
    } else {
      setSavedEmail(currentEmail);
      setMandatoryEmailModal(false); 
      unlockVault(mode); 
    }
  };

  const handleGoToEmailSetup = () => { 
    returningFromEmailSetupRef.current = true;
    setMandatoryEmailModal(false); 
    navigation.navigate('EmailSetup', { isFromOnboarding: true }); 
  };

  const unlockVault = async (mode) => {
    if (isNavigatingRef.current) return;
    isNavigatingRef.current = true;
    clearTimeout(idleTimer.current);
    global.isDecoyMode = (mode === 'LIMITED'); 
    
    // Ensure key is ready in memory before entering MainDashboard
    if (mode === 'FULL') {
      await ensureVaultKey();
    }

    Animated.timing(entranceAnim, { toValue: 0, duration: 110, useNativeDriver: true }).start(() => {
      setIsDecrypting(false);
      navigation.replace('MainDashboard'); 
    });

    setTimeout(() => {
      updateSetting('lastUnlocked', `Today • ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
      setSessionMode(mode); 
      logActivity('Security', 'VAULT_UNLOCKED', `Vault unlocked in ${mode === 'LIMITED' ? 'Decoy' : 'Full'} Mode.`, 'WORKFLOW');
    }, 80);
  };

  const triggerMainShake = () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    Animated.sequence([
      Animated.timing(shakeAnim, { toValue: -12, duration: 45, useNativeDriver: true }), 
      Animated.timing(shakeAnim, { toValue: 12, duration: 45, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: -8, duration: 45, useNativeDriver: true }), 
      Animated.timing(shakeAnim, { toValue: 8, duration: 45, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: 0, duration: 45, useNativeDriver: true })
    ]).start();
  };

  const resetIdleTimer = useCallback(() => {
    clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => { 
      setPin(prev => prev.length > 0 ? '' : prev); 
    }, 6000);
  }, []);

  const handleKeyPress = useCallback((num) => {
    if (!isSetupLoadedRef.current || lockoutTimer > 0 || isDecrypting) return; 
    resetIdleTimer();
    
    setPin(prev => {
      if (prev.length >= 4) return prev; 
      setIsError(false);
      return prev + num; 
    });
  }, [lockoutTimer, isDecrypting, resetIdleTimer]);

  const finishPinSetup = async (enteredPin) => {
    setIsDecrypting(true);
    setTimeout(async () => {
      try {
        await CryptoEngine.setupVaultKey(enteredPin);
        const vaultKey = await CryptoEngine.getVaultKey(enteredPin);
        setActiveVaultKey(vaultKey); 
        await saveMasterPin(enteredPin); 
        setSavedPin(enteredPin); 
        setIsFirstTime(false);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        await logActivity('Security', 'MASTER_PIN_CREATED', 'Initial 4-digit Master PIN configured.', 'IMPORTANT');
        checkAndProceed('FULL');
      } catch (e) { 
        setIsDecrypting(false);
        Alert.alert("Encryption Error", "Failed to generate vault keys. Please try again."); 
      }
    }, 30);
  };

  const handleSetupFlow = async (enteredPin) => {
    if (setupStep === 1) {
      if (WEAK_PINS.includes(enteredPin)) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        Alert.alert(
          "Weak PIN Detected",
          `"${enteredPin}" is commonly guessed. Do you want to choose a stronger PIN?`,
          [
            { text: "Choose Stronger", style: "cancel", onPress: () => setPin('') },
            { 
              text: "Use Anyway", 
              style: "destructive", 
              onPress: () => {
                setTempSetupPin(enteredPin);
                setPin('');
                setSetupStep(2);
                setDynamicSubtitle("Confirm Master PIN");
              }
            }
          ]
        );
        return;
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); 
      setTempSetupPin(enteredPin);
      setPin(''); 
      setSetupStep(2); 
      setDynamicSubtitle("Confirm Master PIN");
    } else if (setupStep === 2) {
      if (enteredPin === tempSetupPin) {
        await finishPinSetup(enteredPin);
      } else {
        setIsError(true); 
        triggerMainShake(); 
        setDynamicSubtitle('PINs do not match');
        setTimeout(() => { 
          setPin(''); 
          setTempSetupPin(''); 
          setSetupStep(1); 
          setIsError(false); 
          setDynamicSubtitle("Create 4-digit Master PIN"); 
        }, 950);
      }
    }
  };

  const verifyPin = async (enteredPin) => {
    if (enteredPin === savedPin) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); 
      setIsDecrypting(true);
      setDynamicSubtitle(""); 
      
      setTimeout(() => {
        requestAnimationFrame(async () => {
          let vaultKey;
          try { vaultKey = await CryptoEngine.getVaultKey(enteredPin); } catch (e) {}

          if (vaultKey) {
            setActiveVaultKey(vaultKey);
            await updateSecurityState(0, 0); 
            
            if (lockProfile === 'DUAL') {
              executeDualBiometric('FULL'); 
            } else { 
              setAttempts(0); 
              checkAndProceed('FULL'); 
            } 
          } else {
            setIsDecrypting(false);
            Alert.alert(
              "Sync Error", 
              "PIN matched but encryption key failed to decrypt. Please use 'Forgot PIN?' recovery."
            ); 
            setPin('');
            setDynamicSubtitle("Enter PIN to unlock");
          }
        });
      }, 45); 
    } 
    else if (fakePinState && enteredPin === fakePinState) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setIsDecrypting(true);
      setDynamicSubtitle("");
      
      setTimeout(() => {
        requestAnimationFrame(async () => {
          const decoyKey = CryptoEngine.deriveKeyFromPin(enteredPin); 
          setActiveVaultKey(decoyKey); 
          await updateSecurityState(0, 0); 
          
          if (lockProfile === 'DUAL') {
            executeDualBiometric('LIMITED'); 
          } else { 
            setAttempts(0); 
            await logActivity('Security', 'DECOY_MODE_ACCESS', 'Decoy Vault accessed via Fake PIN.', 'CRITICAL'); 
            checkAndProceed('LIMITED'); 
          }
        });
      }, 45);
    } 
    else {
      setIsError(true); 
      triggerMainShake();
      if (isScrambled) setDigitOrder(shuffleDigits());
      
      const newAttempts = attempts + 1; 
      setAttempts(newAttempts);
      
      let penaltyTime = 0;
      if (newAttempts >= 10) penaltyTime = 120; 
      else if (newAttempts >= 5) penaltyTime = 30; 
      
      if (penaltyTime > 0) {
        const blockUntil = Date.now() + (penaltyTime * 1000);
        await updateSecurityState(newAttempts, blockUntil); 
        setLockoutTimer(penaltyTime);
        setDynamicSubtitle(newAttempts >= 10 ? "Security Lockout Active" : "Too many failed attempts");
      } else {
        await updateSecurityState(newAttempts, 0); 
        setDynamicSubtitle(newAttempts >= 3 ? `Warning: ${5 - newAttempts} attempts left before lockout` : "Enter PIN to unlock");
      }

      await logActivity('Security', 'FAILED_UNLOCK_ATTEMPT', `Invalid PIN attempt (${newAttempts}/10).`, 'CRITICAL');
      setTimeout(() => { setPin(''); setIsError(false); }, 750); 
    }
  };

  const handleDelete = useCallback(() => {
    if (isDecrypting || lockoutTimer > 0) return;
    resetIdleTimer();
    setPin(prev => {
      if (prev.length > 0) {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        setIsError(false);
        return prev.slice(0, -1);
      }
      return prev;
    });
  }, [isDecrypting, lockoutTimer, resetIdleTimer]);

  const clearAllPin = useCallback(() => { 
    if (isDecrypting || lockoutTimer > 0) return;
    setPin(prev => {
      if (prev.length > 0) {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        setIsError(false);
        return '';
      }
      return prev;
    });
  }, [isDecrypting, lockoutTimer]);

  const executeDualBiometric = async (sessionMode) => {
    try {
      const hasHardware = await LocalAuthentication.hasHardwareAsync(); 
      const isEnrolled = await LocalAuthentication.isEnrolledAsync();
      if (hasHardware && isEnrolled) {
        isBioActiveRef.current = true;
        global.ignoreBackgroundLock = true;
        const auth = await LocalAuthentication.authenticateAsync({ 
          promptMessage: 'Dual Security: Verify Biometric', 
          fallbackLabel: 'Use PIN', 
          disableDeviceFallback: true 
        });
        isBioActiveRef.current = false;
        setTimeout(() => { global.ignoreBackgroundLock = false; }, 800);

        if (auth.success) {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); 
          setIsDecrypting(true);
          setAttempts(0);
          setTimeout(() => { checkAndProceed(sessionMode); }, 20);
        } else {
          setIsDecrypting(false);
          clearActiveVaultKey();
          setIsError(true); 
          triggerMainShake(); 
          setDynamicSubtitle("Biometric verification failed");
          await logActivity('Security', 'BIOMETRIC_FAILED', 'Dual verification biometric failed.', 'CRITICAL');
          setTimeout(() => { setPin(''); setIsError(false); setDynamicSubtitle("Enter PIN to unlock"); }, 1400);
        }
      } else { 
        checkAndProceed(sessionMode); 
      }
    } catch (e) { 
      isBioActiveRef.current = false;
      global.ignoreBackgroundLock = false;
      setIsDecrypting(false); 
      setPin(''); 
    }
  };

  const triggerBiometric = async (isAutoTrigger = false) => {
    // 🚀 SECURITY LOCKOUT GUARD: Never allow biometric if lockoutTimer > 0!
    if (isFirstTime || mandatoryEmailModal || isDecrypting || lockoutTimer > 0 || isBioActiveRef.current) return; 
    if (!isAutoTrigger && lockProfile === 'PIN') return; 
    if (!isAutoTrigger && lockProfile === 'DUAL') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      Alert.alert('Dual Security Active', 'Please enter your 4-digit Master PIN first, then verify biometric.');
      return;
    }

    try {
      const hasHardware = await LocalAuthentication.hasHardwareAsync(); 
      const isEnrolled = await LocalAuthentication.isEnrolledAsync();
      if (hasHardware && isEnrolled) {
        isBioActiveRef.current = true;
        global.ignoreBackgroundLock = true;
        const auth = await LocalAuthentication.authenticateAsync({ 
          promptMessage: 'Unlock SafeLocker Vault', 
          fallbackLabel: 'Use PIN', 
          disableDeviceFallback: true 
        });
        isBioActiveRef.current = false;
        setTimeout(() => { global.ignoreBackgroundLock = false; }, 800);

        if (auth.success) {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          setIsDecrypting(true); 
          setDynamicSubtitle(""); 

          setTimeout(() => {
            requestAnimationFrame(async () => {
              const p = await getMasterPin();
              let vaultKey;
              try { vaultKey = await CryptoEngine.getVaultKey(p); } catch (e) {}
              
              if (vaultKey) {
                setActiveVaultKey(vaultKey);
                await updateSecurityState(0, 0);
                setAttempts(0);
                await checkAndProceed('FULL'); 
              } else {
                setIsDecrypting(false);
                Alert.alert("Encryption Sync Error", "Vault Key decryption failed. Please enter your PIN.");
              }
            });
          }, 30);
        } else if (!isAutoTrigger) {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
          await logActivity('Security', 'BIOMETRIC_FAILED', 'Biometric unlock attempt failed.', 'CRITICAL');
        }
      }
    } catch (e) { 
      isBioActiveRef.current = false;
      global.ignoreBackgroundLock = false;
      setIsDecrypting(false); 
      setPin(''); 
    }
  };

  const openRecoveryModal = () => { 
    if (lockoutTimer > 0) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); 
    navigation.navigate('Recovery'); 
  };

  const row1 = digitOrder.slice(0, 3);
  const row2 = digitOrder.slice(3, 6);
  const row3 = digitOrder.slice(6, 9);
  const lastDigit = digitOrder[9];

  const profileBadgeText = lockProfile === 'DUAL' 
    ? 'DUAL GUARD (PIN + BIO)' 
    : (lockProfile === 'PIN' ? 'PIN GUARD ONLY' : 'BIOMETRIC + PIN');

  return (
    <View style={[styles.containerMain, { backgroundColor: isDark ? '#020617' : '#FFFFFF' }]}>
      
      {/* Background Privacy Shield (Ignored when system fingerprint modal is open) */}
      {appState !== 'active' && !isBioActive && (
        <View style={[StyleSheet.absoluteFill, { zIndex: 9999 }]}>
          <BlurView intensity={100} style={StyleSheet.absoluteFill} tint={isDark ? "dark" : "light"} />
          <View style={{ flex: 1, backgroundColor: isDark ? 'rgba(2,6,23,0.75)' : 'rgba(255,255,255,0.75)', justifyContent: 'center', alignItems: 'center' }}>
            <View style={[styles.blurShieldBox, { borderColor: primaryColor + '40', backgroundColor: primaryColor + '15' }]}>
              <Feather name="shield" size={46} color={primaryColor} />
            </View>
            <Text style={{ marginTop: 16, fontSize: 20, fontWeight: '900', color: isDark ? '#F8FAFC' : '#0F172A', letterSpacing: -0.5 }}>
              SafeLocker Protected
            </Text>
          </View>
        </View>
      )}

      <SafeAreaView style={styles.safeAreaFlex}>
        <Animated.View style={[
          styles.mainContent, 
          { 
            opacity: entranceAnim, 
            transform: [{ translateY: entranceAnim.interpolate({ inputRange: [0, 1], outputRange: [30, 0] }) }] 
          }
        ]}>
          
          {/* 🛡️ Top Branding & Security Profile Pill */}
          <View style={styles.topBlock}>
            {!isFirstTime && (
              <View style={[styles.securityModePill, { backgroundColor: isDark ? '#0F172A' : '#F1F5F9', borderColor: isDark ? '#1E293B' : '#E2E8F0' }]}>
                <Feather name="shield" size={11} color={primaryColor} style={{ marginRight: 5 }} />
                <Text style={{ fontSize: 10, fontWeight: '800', color: isDark ? '#94A3B8' : '#64748B', letterSpacing: 0.8 }}>
                  {profileBadgeText}
                </Text>
              </View>
            )}

            <View style={[styles.lockHeroCircle, { backgroundColor: primaryColor + '15', borderColor: primaryColor + '30' }]}>
              <Feather name={isFirstTime ? "shield" : (isDecrypting ? "unlock" : "lock")} size={28} color={primaryColor} />
            </View>

            <Text style={[styles.appName, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>SafeLocker</Text>
            {!isDecrypting && (
              <Text style={[
                styles.subtitle, 
                { color: attempts >= 3 ? '#F59E0B' : (isDark ? '#94A3B8' : '#64748B') }
              ]}>
                {isFirstTime ? (setupStep === 1 ? "Create 4-digit Master PIN" : "Confirm Master PIN") : dynamicSubtitle}
              </Text>
            )}
          </View>

          {/* 🔘 Animated PIN Dots & Lockout Status */}
          <Animated.View style={[styles.pinDisplayContainer, { transform: [{ translateX: shakeAnim }] }]}>
            {isDecrypting && (
              <Animated.View style={[styles.decryptingBadge, { opacity: decryptPulseAnim, backgroundColor: primaryColor + '18' }]}>
                <Feather name="unlock" size={14} color={primaryColor} />
                <Text style={[styles.decryptingText, { color: primaryColor }]}>Decrypting Vault...</Text>
              </Animated.View>
            )}

            {lockoutTimer > 0 ? (
              <View style={[styles.lockoutBox, { backgroundColor: isDark ? '#450A0A' : '#FEF2F2', borderColor: '#EF444440', borderWidth: 1 }]}>
                <Feather name="alert-octagon" size={15} color="#EF4444" />
                <Text style={styles.lockoutText}>Vault Locked • Wait {lockoutTimer}s</Text>
              </View>
            ) : isError ? (
              <Text style={[styles.errorText, { color: '#EF4444' }]}>
                {isFirstTime ? 'PINs do not match' : 'Incorrect PIN'}
              </Text>
            ) : (
              <View style={[styles.dotsContainer, isDecrypting && { opacity: 0.35 }]}>
                {[0, 1, 2, 3].map(i => (
                  <View key={i} style={styles.dotWrapper}>
                    <Animated.View style={[
                      styles.dotFluid, 
                      { 
                        backgroundColor: pin.length > i ? primaryColor : (isDark ? '#334155' : '#E2E8F0'), 
                        transform: [{ scale: dotScales[i] }], 
                        shadowColor: pin.length > i ? primaryColor : 'transparent' 
                      }
                    ]} />
                  </View>
                ))}
              </View>
            )}
          </Animated.View>

          {/* 🔑 Forgot PIN & Anti-Spy Scramble Toggle Row */}
          <View style={styles.utilityRow}>
            {!isFirstTime && !isDecrypting && lockoutTimer === 0 && (
              <>
                <Pressable 
                  onPress={toggleScrambleMode} 
                  style={({ pressed }) => [
                    styles.scramblePill, 
                    { 
                      backgroundColor: isScrambled ? (primaryColor + '18') : (isDark ? '#0F172A' : '#F8FAFC'),
                      borderColor: isScrambled ? primaryColor : (isDark ? '#1E293B' : '#E2E8F0')
                    },
                    pressed && { opacity: 0.75 }
                  ]}
                >
                  <Feather name="shuffle" size={12} color={isScrambled ? primaryColor : (isDark ? '#94A3B8' : '#64748B')} style={{ marginRight: 5 }} />
                  <Text style={{ fontSize: 11.5, fontWeight: '700', color: isScrambled ? primaryColor : (isDark ? '#94A3B8' : '#64748B') }}>
                    {isScrambled ? 'Scrambled ON' : 'Scramble Keypad'}
                  </Text>
                </Pressable>

                <Pressable onPress={openRecoveryModal} style={({ pressed }) => [styles.forgotBtn, pressed && { opacity: 0.7 }]}>
                  <Text style={[styles.forgotPinText, { color: primaryColor }]}>Forgot PIN?</Text>
                </Pressable>
              </>
            )}
          </View>

          {/* 🔢 High-Speed Numeric Keypad */}
          <View style={[styles.keypadWrapper, (isDecrypting || lockoutTimer > 0) && { opacity: 0.45 }]} pointerEvents={(isDecrypting || lockoutTimer > 0) ? 'none' : 'auto'}>
            {[row1, row2, row3].map((row, i) => (
              <View key={i} style={styles.padRow}>
                {row.map(num => (
                  <KeypadButton 
                    key={num} 
                    num={num} 
                    isDark={isDark}
                    disabled={isDecrypting || lockoutTimer > 0}
                    onPress={() => handleKeyPress(num)} 
                  />
                ))}
              </View>
            ))}
            <View style={styles.padRow}>
              {isFirstTime ? (
                <View style={styles.emptyButtonSpace} />
              ) : (
                <KeypadButton 
                  isDark={isDark}
                  disabled={isDecrypting || lockoutTimer > 0}
                  onPress={() => triggerBiometric(false)} 
                  icon={
                    <MaterialIcons 
                      name="fingerprint" 
                      size={30} 
                      color={lockProfile === 'BIO_OR_PIN' ? primaryColor : (isDark ? '#475569' : '#94A3B8')} 
                    />
                  } 
                />
              )}
              <KeypadButton 
                num={lastDigit} 
                isDark={isDark}
                disabled={isDecrypting || lockoutTimer > 0}
                onPress={() => handleKeyPress(lastDigit)} 
              />
              <KeypadButton 
                isDark={isDark}
                disabled={isDecrypting || lockoutTimer > 0}
                onPress={handleDelete} 
                onLongPress={clearAllPin} 
                icon={<Feather name="delete" size={24} color={isDark ? '#F8FAFC' : '#0F172A'} />} 
              />
            </View>
          </View>
        </Animated.View>
      </SafeAreaView>

      {/* 📧 Mandatory Recovery Email Onboarding Modal */}
      <Modal visible={mandatoryEmailModal} transparent animationType="fade">
        <View style={styles.modalOverlayCenter}>
          <View style={[styles.onboardingCard, { backgroundColor: isDark ? (themeColors?.card || '#0F172A') : '#FFFFFF', borderColor: isDark ? '#334155' : '#E2E8F0' }]}>
            <View style={[styles.onboardingIconBox, { backgroundColor: primaryColor + '15' }]}>
              <Feather name="mail" size={32} color={primaryColor} />
            </View>
            <Text style={[styles.onboardingTitle, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>Action Required</Text>
            <Text style={[styles.onboardingSub, { color: isDark ? '#94A3B8' : '#64748B' }]}>
              Adding a recovery email is mandatory to protect your encrypted vault against forgotten PINs.
            </Text>
            <TouchableOpacity style={[styles.onboardingBtnActionFull, { backgroundColor: primaryColor }]} onPress={handleGoToEmailSetup}>
              <Text style={styles.onboardingBtnTextAction}>Set up Recovery Email</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

    </View>
  );
}

const styles = StyleSheet.create({
  containerMain: { flex: 1 }, 
  safeAreaFlex: { flex: 1 }, 
  mainContent: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: 12 }, 
  
  topBlock: { alignItems: 'center', width: '100%', marginBottom: 8 }, 
  securityModePill: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 5, borderRadius: 100, borderWidth: 1, marginBottom: 14 },
  lockHeroCircle: { width: 62, height: 62, borderRadius: 22, borderWidth: 1, justifyContent: 'center', alignItems: 'center', marginBottom: 12 },
  appName: { fontSize: 25, fontWeight: '900', letterSpacing: -0.5 }, 
  subtitle: { fontSize: 13.5, marginTop: 5, fontWeight: '600', minHeight: 20, textAlign: 'center', paddingHorizontal: 24 },
  
  pinDisplayContainer: { minHeight: 38, justifyContent: 'center', alignItems: 'center', marginTop: 22, marginBottom: 14 }, 
  decryptingBadge: { position: 'absolute', top: -32, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 5, borderRadius: 100 },
  decryptingText: { fontSize: 12, fontWeight: '800', marginLeft: 6, letterSpacing: 0.4 },

  dotsContainer: { flexDirection: 'row', gap: 22 }, 
  dotWrapper: { width: 16, height: 16, justifyContent: 'center', alignItems: 'center' },
  dotFluid: { width: 13, height: 13, borderRadius: 6.5, shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.3, shadowRadius: 6, elevation: 3 },
  
  errorText: { fontSize: 14, fontWeight: '800' }, 
  lockoutBox: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 9, borderRadius: 100 }, 
  lockoutText: { color: '#EF4444', fontSize: 13, fontWeight: '800', marginLeft: 8 },
  
  utilityRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14, minHeight: 36, marginBottom: 18 }, 
  scramblePill: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 100, borderWidth: 1 },
  forgotBtn: { paddingVertical: 6, paddingHorizontal: 8 },
  forgotPinText: { fontSize: 13, fontWeight: '800' },
  
  keypadWrapper: { alignItems: 'center', marginBottom: 10 }, 
  padRow: { flexDirection: 'row', gap: 24, marginBottom: 14 }, 
  padButton: { width: 74, height: 74, borderRadius: 37, justifyContent: 'center', alignItems: 'center', backgroundColor: 'transparent' }, 
  padButtonText: { fontSize: 31, fontWeight: '400', fontFamily: Platform.OS === 'ios' ? 'HelveticaNeue-Light' : 'sans-serif-light' }, 
  emptyButtonSpace: { width: 74, height: 74 },
  
  blurShieldBox: { width: 96, height: 96, borderRadius: 30, justifyContent: 'center', alignItems: 'center', borderWidth: 1 },
  
  modalOverlayCenter: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'center', alignItems: 'center', padding: 24 }, 
  onboardingCard: { width: '100%', maxWidth: 340, borderRadius: 36, padding: 28, alignItems: 'center', borderWidth: 1 }, 
  onboardingIconBox: { width: 68, height: 68, borderRadius: 34, justifyContent: 'center', alignItems: 'center', marginBottom: 20 }, 
  onboardingTitle: { fontSize: 22, fontWeight: '900', marginBottom: 10, textAlign: 'center', letterSpacing: -0.4 }, 
  onboardingSub: { fontSize: 14, textAlign: 'center', lineHeight: 22, marginBottom: 28, fontWeight: '500' }, 
  onboardingBtnActionFull: { width: '100%', height: 54, justifyContent: 'center', alignItems: 'center', borderRadius: 100, shadowColor: '#000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.2, shadowRadius: 12, elevation: 8 }, 
  onboardingBtnTextAction: { color: '#FFF', fontSize: 15, fontWeight: '800', letterSpacing: 0.4 }
});