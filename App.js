// File: App.js
import 'react-native-gesture-handler'; 
import { enableScreens } from 'react-native-screens';
enableScreens(); 

import React, { useEffect, useRef, useState } from 'react';
import { AppState, View, Text, TextInput, StyleSheet, ActivityIndicator, useColorScheme } from 'react-native';
import {
  useFonts,
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
} from '@expo-google-fonts/plus-jakarta-sans';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import * as FileSystem from 'expo-file-system/legacy';

import { ThemeProvider } from './src/ThemeContext';
import { getSettings, clearActiveVaultKey, ensureVaultKey } from './src/utils/storage'; 
import { clearFileStorageCache } from './src/utils/fileStorage';
import { initDB } from './src/utils/database'; 

import AppNavigator from './src/navigation/AppNavigator'; import AppAlertModal from './src/components/AppAlertModal';

// 🛡️ PRODUCTION LOG HYGIENE: Release APK me adb logcat se koi sensitive log leak nahi hoga
if (!__DEV__) {
  console.log = () => {};
  console.warn = () => {};
  console.info = () => {};
}

// 🚀 FIX: Global variables define kiye taki app crash ya auto-lock conflict na ho
global.ignoreBackgroundLock = false;
global.isSystemAutoLock = false;
global.copyFillGraceScreen = null;

export const navigationRef = createNavigationContainerRef();

const applyGlobalFont = () => {
  if (global.__slFontApplied) return;
  global.__slFontApplied = true;

  const getFontByWeight = (weight) => {
    const w = String(weight || '400');
    if (w === '800' || w === '900') return 'PlusJakartaSans_800ExtraBold';
    if (w === '700' || w === 'bold') return 'PlusJakartaSans_700Bold';
    if (w === '600') return 'PlusJakartaSans_600SemiBold';
    if (w === '500') return 'PlusJakartaSans_500Medium';
    return 'PlusJakartaSans_400Regular';
  };

  if (typeof Text.render === 'function') {
    const oldTextRender = Text.render;
    Text.render = function (...args) {
      const origin = oldTextRender.call(this, ...args);
      const flat = StyleSheet.flatten(origin?.props?.style) || {};
      // Icon fonts (Feather, etc.) ya explicit monospace ko mat badlo
      if (flat.fontFamily) return origin;
      return React.cloneElement(origin, {
        style: [origin.props.style, { fontFamily: getFontByWeight(flat.fontWeight), fontWeight: undefined }],
      });
    };
  }

  if (typeof TextInput.render === 'function') {
    const oldInputRender = TextInput.render;
    TextInput.render = function (...args) {
      const origin = oldInputRender.call(this, ...args);
      const flat = StyleSheet.flatten(origin?.props?.style) || {};
      if (flat.fontFamily) return origin;
      return React.cloneElement(origin, {
        style: [origin.props.style, { fontFamily: getFontByWeight(flat.fontWeight), fontWeight: undefined }],
      });
    };
  }
};

export default function App() {
  const colorScheme = useColorScheme();
  const [fontsLoaded] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
  });

  if (fontsLoaded) applyGlobalFont();
  const appState = useRef(AppState.currentState);
  const backgroundTime = useRef(null);
  
  const [appIsInactive, setAppIsInactive] = useState(false);
  const [blurEnabled, setBlurEnabled] = useState(true);
  const [isDbReady, setIsDbReady] = useState(false);
  const [isForceLocked, setIsForceLocked] = useState(false); 

  const clearSecureCache = async () => {
    try {
      const cacheDir = await FileSystem.readDirectoryAsync(FileSystem.cacheDirectory);
      // 🚀 FAST STARTUP FIX: Saari temp files ek sath parallel delete hongi, app instant khulega!
      const deletePromises = cacheDir
        .filter(file => file.startsWith('secure_temp_') || file.startsWith('share_temp_') || file.startsWith('ext_'))
        .map(file => FileSystem.deleteAsync(FileSystem.cacheDirectory + file, { idempotent: true }));
      
      if (deletePromises.length > 0) {
        await Promise.all(deletePromises);
      }
    } catch (e) {
      console.log("Cache clear error:", e);
    }
  };

  useEffect(() => {
    const setupDatabase = async () => {
      try {
        await initDB();
        await clearSecureCache(); 
        setIsDbReady(true);
      } catch (error) {
        console.error("Database Init Error:", error);
        setIsDbReady(true); 
      }
    };
    
    setupDatabase();

    const checkBlurSettings = async () => {
      const s = await getSettings();
      if (s && s.blurRecents !== undefined) {
        setBlurEnabled(s.blurRecents);
      }
    };
    checkBlurSettings();

    const subscription = AppState.addEventListener('change', async nextAppState => {
      const prevAppState = appState.current;
      appState.current = nextAppState; // 🚀 Turant update — Android double-event instant lock fix

      if (nextAppState.match(/inactive|background/)) {
        if (!backgroundTime.current) {
          backgroundTime.current = Date.now();
        }
        if (!global.ignoreBackgroundLock && global.activeFlow !== 'IMPORT_FLOW') {
          setAppIsInactive(true);
        }
        return;
      }

      if (nextAppState === 'active') {
        checkBlurSettings();
        setTimeout(() => setAppIsInactive(false), 150);

        if (!prevAppState.match(/inactive|background/)) {
          return;
        }

        const leftAt = backgroundTime.current;
        backgroundTime.current = null;

        const isCurrentlyLocked = () => {
          if (!navigationRef.isReady()) return true;
          const routeName = navigationRef.getCurrentRoute()?.name;
          return routeName === 'Lock' || routeName === 'Recovery';
        };

        const forceLock = () => {
          global.isSystemAutoLock = true;
          global.copyFillGraceScreen = null;
          setIsForceLocked(true);
          // 🛡️ Lock hote hi Vault Key aur decrypted filenames dono RAM se clear honge
          clearActiveVaultKey();
          clearFileStorageCache();
          try {
            if (navigationRef.isReady()) {
              const currentRoute = navigationRef.getCurrentRoute();
              if (currentRoute && currentRoute.name !== 'Lock') {
                navigationRef.reset({ index: 0, routes: [{ name: 'Lock' }] });
              }
            }
          } catch (error) {
            console.log("Navigation error bach gaya!");
          }
          setTimeout(() => {
            setIsForceLocked(false);
            global.isSystemAutoLock = false;
          }, 500);
        };

        if (global.ignoreBackgroundLock || global.activeFlow === 'IMPORT_FLOW') {
          if (!isCurrentlyLocked()) await ensureVaultKey();
          setTimeout(() => { global.ignoreBackgroundLock = false; }, 500);
          return;
        }

        if (!leftAt) {
          if (!isCurrentlyLocked()) await ensureVaultKey();
          return;
        }

        const timeAwaySeconds = (Date.now() - leftAt) / 1000;
        const currentRouteName = navigationRef.isReady()
          ? (navigationRef.getCurrentRoute()?.name || '')
          : '';

        // 🛡️ Sirf Add/Edit Form aur Entry Details screen par 30-second grace window
        const isCopyFillGraceScreen = Boolean(global.copyFillGraceScreen) || [
          'Form',
          'FormScreen',
          'AddEntry',
          'EntryDetail',
          'EntryDetailScreen',
          'EntryDetails',
          'Detail',
          'Details',
          'DetailScreen',
        ].includes(currentRouteName);

        if (isCopyFillGraceScreen) {
          if (timeAwaySeconds >= 30 || timeAwaySeconds < 0) {
            forceLock();
          } else if (!isCurrentlyLocked()) {
            await ensureVaultKey();
          }
          return;
        }

        const settings = await getSettings();
        let timeLimit = 120;
        if (settings?.autoLockTimer === '30 sec') timeLimit = 30;
        if (settings?.autoLockTimer === '1 min') timeLimit = 60;
        if (settings?.autoLockTimer === '2 min') timeLimit = 120;
        if (settings?.autoLockTimer === '5 min') timeLimit = 300;
        if (settings?.autoLockTimer === '10 min') timeLimit = 600;

        if (settings?.lockOnExit || timeAwaySeconds >= timeLimit || timeAwaySeconds < 0) {
          forceLock();
        } else if (!isCurrentlyLocked()) {
          await ensureVaultKey();
        }
      }
    });

    return () => subscription.remove();
  }, []);

  if (!isDbReady || !fontsLoaded) {
    const isDarkTheme = colorScheme === 'dark';
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: isDarkTheme ? '#020617' : '#FFFFFF' }}>
        <ActivityIndicator size="large" color="#6C63FF" />
      </View>
    );
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <NavigationContainer ref={navigationRef}>
            <AppNavigator />
          </NavigationContainer>
          <AppAlertModal />
        </ThemeProvider>
      </SafeAreaProvider>

      {(appIsInactive || isForceLocked) && blurEnabled && (
        <View style={[StyleSheet.absoluteFill, { zIndex: 99999, elevation: 99999 }]} pointerEvents="auto">
          <BlurView intensity={100} tint="dark" style={StyleSheet.absoluteFill} />
        </View>
      )}
    </GestureHandlerRootView>
  );
}
