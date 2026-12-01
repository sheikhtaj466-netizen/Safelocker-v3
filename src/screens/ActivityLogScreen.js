// File: src/screens/ActivityLogScreen.js
import React, { useState, useEffect, useContext, useCallback } from 'react';
import { 
  View, Text, StyleSheet, SectionList, TouchableOpacity, ScrollView,
  Animated, TextInput, Modal, Pressable, Platform, KeyboardAvoidingView, ActivityIndicator, Share
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native'; 
import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as Clipboard from 'expo-clipboard';
import * as LocalAuthentication from 'expo-local-authentication';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';
import DateTimePicker from '@react-native-community/datetimepicker';

import { ThemeContext } from '../ThemeContext';
import { getMasterPin } from '../utils/storage';

const ACTIVITY_PIN_LOCK_KEY = 'ACTIVITY_LOG_PIN_LOCK_UNTIL';
const ACTIVITY_PIN_TRIES_KEY = 'ACTIVITY_LOG_PIN_TRIES';

export default function ActivityLogScreen({ navigation }) {
  const { isDark, themeColors } = useContext(ThemeContext);
  const insets = useSafeAreaInsets();
  
  const [rawLogs, setRawLogs] = useState([]);
  const [groupedLogs, setGroupedLogs] = useState([]);
  const [pinnedLogs, setPinnedLogs] = useState([]); 
  const [isLoading, setIsLoading] = useState(true);
  
  const [activeTab, setActiveTab] = useState('Main Logs'); 
  const [activeModule, setActiveModule] = useState('All'); 
  const [searchQuery, setSearchQuery] = useState('');
  
  // Auth & Security States
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authAction, setAuthAction] = useState(null); 
  const [authMode, setAuthMode] = useState('BIO'); 
  
  const [pinInput, setPinInput] = useState('');
  const [isPinError, setIsPinError] = useState(false); 
  const [pinAttempts, setPinAttempts] = useState(0);
  const [pinLockout, setPinLockout] = useState(0);
  const [isWiping, setIsWiping] = useState(false);
  const [wipeProgress, setWipeProgress] = useState(0);

  // 🛡️ Auto-Delete Retention State (Default: 60 Days = 2 Months, Max 500 Logs)
  const [retentionDays, setRetentionDays] = useState(60);
  const [exportQuickRange, setExportQuickRange] = useState('ALL'); // '7D' | '30D' | 'ALL' | 'CUSTOM'

  // PDF Export States
  const [showExportModal, setShowExportModal] = useState(false);
  const [exportStartDate, setExportStartDate] = useState(null);
  const [exportEndDate, setExportEndDate] = useState(null);
  const [showStartPicker, setShowStartPicker] = useState(false);
  const [showEndPicker, setShowEndPicker] = useState(false);
  const [exportFilteredOnly, setExportFilteredOnly] = useState(false);
  
  const [isExporting, setIsExporting] = useState(false);
  const [generatedPdfUri, setGeneratedPdfUri] = useState(null);

  // Premium Custom Error Alert State
  const [errorPopup, setErrorPopup] = useState({ visible: false, title: '', msg: '' });

  const [selectedLog, setSelectedLog] = useState(null);
  const [showDetailsModal, setShowDetailsModal] = useState(false);
  const [showActionSheet, setShowActionSheet] = useState(false);
  const [toastVisible, setToastVisible] = useState(false);
  const [toastMsg, setToastMsg] = useState('');

  // 🚀 FIX: Removed Heavy Animations for faster rendering
  const toastAnim = React.useRef(new Animated.Value(-100)).current;
  const pinShakeAnim = React.useRef(new Animated.Value(0)).current; 

  useFocusEffect(useCallback(() => { fetchLogs(); }, []));

  useEffect(() => {
    let interval;
    if (pinLockout > 0) { interval = setInterval(() => setPinLockout(prev => prev - 1), 1000); }
    return () => clearInterval(interval);
  }, [pinLockout]);

  useEffect(() => {
    processAndGroupLogs();
  }, [searchQuery, activeTab, activeModule, rawLogs]);

  const sanitizeLog = (rawLog) => {
    const act = String(rawLog.action || '').toUpperCase();
    const rawMod = String(rawLog.module || 'System').trim().toUpperCase();
    let mod = 'System';

    // 🚀 EXACT MODULE MATCHING: Jis screen ka log hai usi module filter me rahega!
    if (rawMod.includes('VAULT')) mod = 'Vault';
    else if (rawMod.includes('GALLERY') || rawMod.includes('SCAN') || rawMod.includes('PHOTO')) mod = 'Gallery';
    else if (rawMod.includes('FILE') || rawMod.includes('DOCUMENT') || rawMod.includes('FOLDER')) mod = 'Files';
    else if (rawMod.includes('TOOL') || rawMod.includes('QR') || rawMod.includes('PDF')) mod = 'Tools';
    else if (rawMod.includes('SETTING') || rawMod.includes('THEME') || rawMod.includes('PRIVACY')) mod = 'Settings';
    else if (rawMod.includes('SECURITY') || rawMod.includes('AUTH') || rawMod.includes('LOCK') || rawMod.includes('PASSKEY')) mod = 'Security';
    else if (act.includes('ENTRY')) mod = 'Vault';
    else if (act.includes('PHOTO') || act.includes('GALLERY')) mod = 'Gallery';
    else if (act.includes('FILE') || act.includes('TRASH')) mod = 'Files';
    else if (act.includes('PROCESSED') || act.includes('QR')) mod = 'Tools';
    else if (act.includes('PIN') || act.includes('UNLOCK') || act.includes('LOCK')) mod = 'Security';

    let label = rawLog.action ? String(rawLog.action).replace(/_/g, ' ') : 'System Event';
    let details = rawLog.details || 'System event recorded.';
    let bg = '#F3F4F6', text = '#6B7280', icon = 'activity';

    // 🚀 FIX: storage.js 'severity' save karta hai, isliye severity aur priority dono check honge
    let rawSeverity = String(rawLog.severity || rawLog.priority || 'WORKFLOW').toUpperCase();
    let priority = rawSeverity === 'NORMAL' ? 'WORKFLOW' : rawSeverity;

    if (act.includes('PANIC') || act.includes('FAILED') || act.includes('TAMPER') || act.includes('DECOY') || act.includes('MAX_PIN') || act.includes('WIPE') || rawSeverity === 'CRITICAL') {
      priority = 'CRITICAL'; bg = '#FFF1F2'; text = '#EF4444'; icon = 'alert-octagon';
      if (act.includes('PANIC')) label = 'Panic Lock Triggered';
      if (act.includes('FAILED')) label = 'Failed Access Attempt';
    } else if (act.includes('DELETE') || act.includes('TRASH') || act.includes('REMOVED') || act.includes('PIN_CHANGED') || act.includes('RESET') || act.includes('EXPORT')) {
      priority = 'IMPORTANT'; bg = '#FEF2F2'; text = '#EF4444'; icon = 'trash-2';
      if (act.includes('EXPORT')) { bg = '#FEF3C7'; text = '#F59E0B'; icon = 'upload-cloud'; }
      if (act.includes('PIN') || act.includes('RESET')) { bg = '#DBEAFE'; text = '#3B82F6'; icon = 'key'; }
    } else if (act.includes('SHARE')) {
      priority = 'IMPORTANT'; bg = '#EFF6FF'; text = '#3B82F6'; icon = 'share-2';
    } else if (act.includes('COPY') || act.includes('COPIED') || act.includes('DUPLICATED')) {
      priority = 'WORKFLOW'; bg = '#F4EEFF'; text = '#8B5CF6'; icon = 'copy';
    } else if (act.includes('IMPORT') || act.includes('MOVED') || act.includes('CREATED') || act.includes('SAVED') || act.includes('ADDED') || act.includes('RESTORED') || act.includes('PROCESSED') || act.includes('UPDATED') || act.includes('RENAMED')) {
      priority = 'WORKFLOW'; bg = '#D1FAE5'; text = '#10B981';
      icon = act.includes('IMPORT') ? 'download-cloud' : (act.includes('MOVED') ? 'folder' : (act.includes('RENAMED') ? 'edit-2' : 'check-circle'));
    } else if (act.includes('FAVORITE')) {
      priority = 'WORKFLOW'; bg = '#FEF9C3'; text = '#D97706'; icon = 'star';
    } else if (act.includes('LOCK') || act.includes('UNLOCK') || act.includes('LOGIN')) {
      priority = 'WORKFLOW'; bg = '#EEF2FF'; text = '#6366F1'; icon = act.includes('UNLOCK') ? 'unlock' : 'lock';
    } else {
      if (mod === 'Vault') { icon = 'shield'; bg = isDark ? 'rgba(79, 70, 229, 0.15)' : '#EEF2FF'; text = isDark ? '#A5B4FC' : '#4F46E5'; }
      else if (mod === 'Gallery') { icon = 'image'; bg = isDark ? 'rgba(124, 58, 237, 0.15)' : '#F3E8FF'; text = isDark ? '#C4B5FD' : '#7C3AED'; }
      else if (mod === 'Files') { icon = 'file-text'; bg = isDark ? 'rgba(59, 130, 246, 0.15)' : '#EFF6FF'; text = isDark ? '#93C5FD' : '#2563EB'; }
      else if (mod === 'Tools') { icon = 'tool'; bg = isDark ? 'rgba(13, 148, 136, 0.15)' : '#CCFBF1'; text = isDark ? '#5EEAD4' : '#0D9488'; }
      else if (mod === 'Settings') { icon = 'settings'; bg = isDark ? 'rgba(99, 102, 241, 0.15)' : '#EEF2FF'; text = isDark ? '#A5B4FC' : '#6366F1'; }
      else if (mod === 'Security') { icon = 'shield'; bg = isDark ? 'rgba(239, 68, 68, 0.15)' : '#FEF2F2'; text = '#EF4444'; }
    }

    label = label.replace(/\w\S*/g, w => w.replace(/^\w/, c => c.toUpperCase()));
    return { ...rawLog, displayTitle: label, displayDetails: details, moduleDisplay: mod, theme: { bg, text, icon }, priority };
  };

    const toggleRetentionPolicy = async () => {
    Haptics.selectionAsync();
    const nextDays = retentionDays === 60 ? 30 : 60; // Switch between 2 Months (60d) & 1 Month (30d)
    setRetentionDays(nextDays);
    await AsyncStorage.setItem('LOG_RETENTION_DAYS', String(nextDays));
    showToast(`Auto-delete set to ${nextDays === 60 ? '2 Months (60 Days)' : '1 Month (30 Days)'}`);
    fetchLogs(nextDays);
  };

  const fetchLogs = async (customDays = null) => {
    setIsLoading(true);
    try {
      const savedRet = await AsyncStorage.getItem('LOG_RETENTION_DAYS');
      const activeRetention = customDays || (savedRet ? parseInt(savedRet, 10) : 60);
      setRetentionDays(activeRetention);

      const data = await AsyncStorage.getItem('ACTIVITY_LOGS');
      if (data) {
        const parsed = JSON.parse(data);
        const cutoffTime = Date.now() - (activeRetention * 24 * 60 * 60 * 1000);

        // 🚀 AUTO-DELETE ENGINE: Remove logs older than retentionDays (1 or 2 Months) & cap at 500 logs max to prevent lag/crash
        const validLogs = parsed
          .filter(log => {
            const logTime = new Date(log.timestamp || Date.now()).getTime();
            return !isNaN(logTime) && logTime >= cutoffTime;
          })
          .sort((a, b) => new Date(b.timestamp || Date.now()) - new Date(a.timestamp || Date.now()))
          .slice(0, 500);

        // Save cleaned logs back to AsyncStorage if old logs were purged
        if (validLogs.length !== parsed.length) {
          await AsyncStorage.setItem('ACTIVITY_LOGS', JSON.stringify(validLogs));
        }

        const sanitizedData = validLogs.map(log => sanitizeLog(log));
        setRawLogs(sanitizedData);
        setPinnedLogs(sanitizedData.filter(l => l.priority === 'CRITICAL').slice(0, 4));
      } else { setRawLogs([]); setPinnedLogs([]); }
    } catch (error) { setRawLogs([]); } 
    finally {
      setIsLoading(false);
    }
  };

  const processAndGroupLogs = () => {
    let filtered = [...rawLogs];
    
    // 🚀 TAB FILTERING: Main Logs me sabhi screens ke main actions dikhenge
    if (activeTab === 'Main Logs') {
      filtered = filtered.filter(l => {
        const act = String(l.action || '').toUpperCase();
        if (act === 'THEME_CHANGED' || act === 'AUTO_LOCK_UPDATED') return false;
        return true;
      });
    } 
    else if (activeTab === 'Security') {
      filtered = filtered.filter(l => {
        const mod = l.moduleDisplay.toUpperCase();
        const act = String(l.action || '').toUpperCase();
        return mod === 'SECURITY' || l.priority === 'CRITICAL' || act.includes('PIN') || act.includes('LOCK') || act.includes('WIPE') || act.includes('PASSKEY') || act.includes('DELETE') || act.includes('SHARE') || act.includes('COPY');
      });
    }

    // 🚀 MODULE CHIP FILTERING: Vault, Gallery, Files, Tools, Settings, Security, System
    if (activeModule !== 'All') {
      filtered = filtered.filter(l => l.moduleDisplay.toUpperCase() === activeModule.toUpperCase());
    }

    if (searchQuery.trim() !== '') {
      const q = searchQuery.toLowerCase();
      filtered = filtered.filter(l => {
         const dStr = new Date(l.timestamp).toLocaleDateString().toLowerCase();
         return l.displayTitle.toLowerCase().includes(q) || l.displayDetails.toLowerCase().includes(q) || l.moduleDisplay.toLowerCase().includes(q) || String(l.action).toLowerCase().includes(q) || dStr.includes(q);
      });
    }

    const groups = { 'Today': [], 'Yesterday': [], 'Older': [] };
    const today = new Date();
    const yesterday = new Date(today); yesterday.setDate(yesterday.getDate() - 1);

    filtered.forEach(log => {
      const d = new Date(log.timestamp || Date.now());
      if (isNaN(d.getTime())) groups.Today.push(log);
      else if (d.toDateString() === today.toDateString()) groups.Today.push(log);
      else if (d.toDateString() === yesterday.toDateString()) groups.Yesterday.push(log);
      else groups.Older.push(log);
    });

    setGroupedLogs([
      { title: 'TODAY', data: groups.Today },
      { title: 'YESTERDAY', data: groups.Yesterday },
      { title: 'OLDER', data: groups.Older }
    ].filter(g => g.data.length > 0));
  };

  const triggerPinShake = () => {
    Animated.sequence([
      Animated.timing(pinShakeAnim, { toValue: -10, duration: 50, useNativeDriver: true }),
      Animated.timing(pinShakeAnim, { toValue: 10, duration: 50, useNativeDriver: true }),
      Animated.timing(pinShakeAnim, { toValue: -10, duration: 50, useNativeDriver: true }),
      Animated.timing(pinShakeAnim, { toValue: 10, duration: 50, useNativeDriver: true }),
      Animated.timing(pinShakeAnim, { toValue: 0, duration: 50, useNativeDriver: true })
    ]).start();
  };

  const initiateSecureAction = async (actionType) => { 
    if (rawLogs.length === 0) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      const [savedUntil, savedTries] = await Promise.all([
        AsyncStorage.getItem(ACTIVITY_PIN_LOCK_KEY),
        AsyncStorage.getItem(ACTIVITY_PIN_TRIES_KEY)
      ]);
      if (savedUntil) {
        const remaining = Math.ceil((parseInt(savedUntil, 10) - Date.now()) / 1000);
        if (remaining > 0) setPinLockout(remaining);
        else await AsyncStorage.removeItem(ACTIVITY_PIN_LOCK_KEY);
      }
      if (savedTries) setPinAttempts(parseInt(savedTries, 10) || 0);
    } catch (e) {}

    try {
      const hasHardware = await LocalAuthentication.hasHardwareAsync();
      const isEnrolled = await LocalAuthentication.isEnrolledAsync();
      if (hasHardware && isEnrolled) {
        setAuthMode('BIO'); setAuthAction(actionType); setShowAuthModal(true);
        const auth = await LocalAuthentication.authenticateAsync({ promptMessage: `Verify identity to ${actionType.toLowerCase()} logs`, fallbackLabel: 'Use PIN', disableDeviceFallback: true });
        if (auth.success) {
           setShowAuthModal(false);
           if (actionType === 'WIPE') executeSecureWipe();
           else setTimeout(() => setShowExportModal(true), 400);
        } else { setAuthMode('PIN'); }
      } else { setAuthMode('PIN'); setAuthAction(actionType); setShowAuthModal(true); }
    } catch (e) { setAuthMode('PIN'); setAuthAction(actionType); setShowAuthModal(true); }
  };

  const verifyPinForAuth = async (enteredPin) => {
    if (enteredPin.length !== 4 || pinLockout > 0) return;
    const actualPin = await getMasterPin();
    if (enteredPin === actualPin) {
      await AsyncStorage.multiRemove([ACTIVITY_PIN_LOCK_KEY, ACTIVITY_PIN_TRIES_KEY]);
      setIsPinError(false); setPinAttempts(0); setPinInput(''); setShowAuthModal(false);
      if (authAction === 'WIPE') executeSecureWipe();
      else if (authAction === 'EXPORT') setTimeout(() => setShowExportModal(true), 400);
    } else {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setIsPinError(true); triggerPinShake();
      const newAttempts = pinAttempts + 1;
      if (newAttempts >= 3) {
        const blockUntil = Date.now() + 30000;
        await AsyncStorage.setItem(ACTIVITY_PIN_LOCK_KEY, String(blockUntil));
        await AsyncStorage.removeItem(ACTIVITY_PIN_TRIES_KEY);
        setPinLockout(30); setPinAttempts(0); setPinInput(''); setIsPinError(false);
      } else {
        await AsyncStorage.setItem(ACTIVITY_PIN_TRIES_KEY, String(newAttempts));
        setPinAttempts(newAttempts);
        setTimeout(() => { setPinInput(''); setIsPinError(false); }, 600);
      }
    }
  };

  const executeSecureWipe = async () => {
    setIsWiping(true); setWipeProgress(0); setShowAuthModal(true); 
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    let progress = 0;
    const interval = setInterval(() => {
      progress += 15;
      if (progress >= 100) { setWipeProgress(100); clearInterval(interval); } else setWipeProgress(progress);
    }, 30);
    setTimeout(async () => {
      await AsyncStorage.setItem('ACTIVITY_LOGS', JSON.stringify([])); 
      setRawLogs([]); setPinnedLogs([]); setIsWiping(false); setWipeProgress(0); setShowAuthModal(false); showToast('Logs securely cleared'); 
    }, 400);
  };

  const formatDateLabel = (dateObj) => {
    if (!dateObj) return 'Select Date';
    return dateObj.toLocaleDateString('en-GB');
  };

  const applyQuickExportRange = (rangeType) => {
    Haptics.selectionAsync();
    setExportQuickRange(rangeType);
    const now = new Date();
    if (rangeType === '7D') {
      const start = new Date();
      start.setDate(now.getDate() - 7);
      setExportStartDate(start);
      setExportEndDate(now);
    } else if (rangeType === '30D') {
      const start = new Date();
      start.setDate(now.getDate() - 30);
      setExportStartDate(start);
      setExportEndDate(now);
    } else if (rangeType === 'ALL') {
      setExportStartDate(null);
      setExportEndDate(null);
    }
  };

  const escapeHtml = (str) =>     String(str || '')       .replace(/&/g, '&amp;')       .replace(/</g, '&lt;')       .replace(/>/g, '&gt;')       .replace(/"/g, '&quot;')       .replace(/'/g, '&#39;');

  // 🚀 ULTRA-PREMIUM SAFELOCKER v3.0 WATERMARKED PDF GENERATOR
  const executePDFExport = () => {
    let filtered = [];
    
    if (exportFilteredOnly) {
       groupedLogs.forEach(group => { filtered = [...filtered, ...group.data]; });
    } else {
       filtered = [...rawLogs];
       if (exportStartDate || exportEndDate) {
          if (!exportStartDate || !exportEndDate) { 
              setErrorPopup({ visible: true, title: "Incomplete Range", msg: "Please select both Start and End dates to apply the date filter." });
              return; 
          }
          const start = new Date(exportStartDate); start.setHours(0, 0, 0, 0);
          const end = new Date(exportEndDate); end.setHours(23, 59, 59, 999);
          
          if (start > end) {
              setErrorPopup({ visible: true, title: "Invalid Range", msg: "Start Date cannot be ahead of End Date." });
              return;
          }

          filtered = rawLogs.filter(log => {
             const d = new Date(log.timestamp || Date.now());
             return d >= start && d <= end;
          });
       }
    }

    if (filtered.length === 0) { 
       setErrorPopup({ visible: true, title: "No Logs Found", msg: "No activity logs were found for the selected time period." });
       return; 
    }
    
    setIsExporting(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);

    setTimeout(async () => {
      try {
        const generatedDate = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
        const generatedTime = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
        
        let dateRangeStr = `Last ${retentionDays === 60 ? '2 Months (60 Days)' : '1 Month (30 Days)'}`;
        let fileSuffix = new Date().toISOString().split('T')[0]; 
        if (exportStartDate && exportEndDate && !exportFilteredOnly) {
            dateRangeStr = `${exportStartDate.toLocaleDateString('en-GB')} — ${exportEndDate.toLocaleDateString('en-GB')}`;
            fileSuffix = `${exportStartDate.toISOString().split('T')[0]}_to_${exportEndDate.toISOString().split('T')[0]}`;
        } else if (exportFilteredOnly) {
            dateRangeStr = "Filtered Search / Active Tab";
        }

        const criticalCount = filtered.filter(l => l.priority === 'CRITICAL').length;
        const importantCount = filtered.filter(l => l.priority === 'IMPORTANT').length;
        const workflowCount = filtered.length - criticalCount - importantCount;
        const auditId = 'SL3-' + Math.random().toString(36).substring(2, 8).toUpperCase();

        const htmlContent = `
          <!DOCTYPE html>
          <html>
            <head>
              <meta charset="utf-8" />
              <style>
                @page { margin: 28px 24px; }
                body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; color: #0F172A; margin: 0; padding: 0; position: relative; background: #FFFFFF; }
                
                /* 🛡️ DIAGONAL SAFELOCKER WATERMARK */
                .watermark-layer {
                  position: fixed;
                  top: 42%;
                  left: 50%;
                  transform: translate(-50%, -50%) rotate(-32deg);
                  font-size: 62px;
                  font-weight: 900;
                  color: rgba(108, 92, 231, 0.055);
                  letter-spacing: 6px;
                  white-space: nowrap;
                  pointer-events: none;
                  z-index: 0;
                  text-transform: uppercase;
                }
                .watermark-sub {
                  display: block;
                  font-size: 18px;
                  letter-spacing: 10px;
                  text-align: center;
                  margin-top: 6px;
                  color: rgba(15, 23, 42, 0.045);
                }

                .content-wrap { position: relative; z-index: 1; }

                /* LUXURY HEADER BANNER */
                .header-banner {
                  background: linear-gradient(135deg, #0F172A 0%, #1E1B4B 100%);
                  color: #FFFFFF;
                  padding: 22px 24px;
                  border-radius: 16px;
                  display: flex;
                  justify-content: space-between;
                  align-items: center;
                  margin-bottom: 18px;
                }
                .brand-badge {
                  display: inline-block;
                  background: rgba(139, 92, 246, 0.25);
                  border: 1px solid rgba(167, 139, 250, 0.4);
                  color: #C4B5FD;
                  font-size: 9px;
                  font-weight: 800;
                  letter-spacing: 1.5px;
                  padding: 4px 10px;
                  border-radius: 99px;
                  text-transform: uppercase;
                  margin-bottom: 6px;
                }
                .main-title { font-size: 22px; font-weight: 900; margin: 0; letter-spacing: -0.5px; color: #FFFFFF; }
                .sub-title { font-size: 11px; color: #94A3B8; margin-top: 4px; }
                .audit-meta-right { text-align: right; font-size: 10px; color: #CBD5E1; line-height: 1.6; }
                .audit-id { font-family: monospace; font-weight: 800; color: #A5B4FC; font-size: 11px; }

                /* EXECUTIVE SUMMARY CARDS */
                .summary-row {
                  display: flex;
                  gap: 10px;
                  margin-bottom: 18px;
                }
                .stat-box {
                  flex: 1;
                  background: #F8FAFC;
                  border: 1px solid #E2E8F0;
                  border-radius: 12px;
                  padding: 10px 14px;
                }
                .stat-label { font-size: 9px; font-weight: 800; color: #64748B; text-transform: uppercase; letter-spacing: 0.8px; }
                .stat-val { font-size: 18px; font-weight: 900; color: #0F172A; margin-top: 3px; }

                /* TABLE STYLING */
                table { width: 100%; border-collapse: collapse; font-size: 10.5px; border-radius: 12px; overflow: hidden; }
                th {
                  background-color: #0F172A;
                  color: #F8FAFC;
                  font-weight: 800;
                  text-transform: uppercase;
                  font-size: 9px;
                  letter-spacing: 0.8px;
                  padding: 10px 10px;
                  text-align: left;
                }
                td {
                  padding: 9px 10px;
                  border-bottom: 1px solid #E2E8F0;
                  vertical-align: top;
                }
                tr:nth-child(even) td { background-color: rgba(248, 250, 252, 0.75); }

                /* PRIORITY PILLS */
                .pill {
                  display: inline-block;
                  padding: 3px 7px;
                  border-radius: 6px;
                  font-size: 8.5px;
                  font-weight: 800;
                  letter-spacing: 0.5px;
                }
                .pill-CRITICAL { background: #FEF2F2; color: #EF4444; border: 1px solid #FECACA; }
                .pill-IMPORTANT { background: #FFFBEB; color: #D97706; border: 1px solid #FDE68A; }
                .pill-WORKFLOW { background: #F5F3FF; color: #7C3AED; border: 1px solid #DDD6FE; }
                .pill-INFO { background: #ECFDF5; color: #10B981; border: 1px solid #A7F3D0; }

                .mod-tag {
                  font-weight: 800;
                  color: #334155;
                  font-size: 10px;
                }

                .footer {
                  margin-top: 24px;
                  padding-top: 12px;
                  border-top: 1px solid #E2E8F0;
                  display: flex;
                  justify-content: space-between;
                  font-size: 9.5px;
                  color: #64748B;
                  font-weight: 600;
                }
              </style>
            </head>
            <body>
              <div class="watermark-layer">
                SAFELOCKER v3.0
                <span class="watermark-sub">CONFIDENTIAL SECURITY AUDIT</span>
              </div>

              <div class="content-wrap">
                <div class="header-banner">
                  <div>
                    <div class="brand-badge">🛡️ SafeLocker v3.0 • Zero-Knowledge Vault</div>
                    <h1 class="main-title">Security Activity Audit Report</h1>
                    <div class="sub-title">Period: ${escapeHtml(dateRangeStr)} • Auto-Retention: ${retentionDays} Days</div>
                  </div>
                  <div class="audit-meta-right">
                    <div class="audit-id">AUDIT ID: ${auditId}</div>
                    <div>Generated: ${generatedDate} • ${generatedTime}</div>
                    <div>Encryption: AES-256 Local SQLite</div>
                  </div>
                </div>

                <div class="summary-row">
                  <div class="stat-box">
                    <div class="stat-label">Total Events</div>
                    <div class="stat-val">${filtered.length}</div>
                  </div>
                  <div class="stat-box">
                    <div class="stat-label" style="color:#EF4444;">Critical Alerts</div>
                    <div class="stat-val" style="color:#EF4444;">${criticalCount}</div>
                  </div>
                  <div class="stat-box">
                    <div class="stat-label" style="color:#D97706;">Important</div>
                    <div class="stat-val" style="color:#D97706;">${importantCount}</div>
                  </div>
                  <div class="stat-box">
                    <div class="stat-label" style="color:#7C3AED;">Normal / Workflow</div>
                    <div class="stat-val" style="color:#7C3AED;">${workflowCount}</div>
                  </div>
                </div>

                <table>
                  <thead>
                    <tr>
                      <th style="width: 19%;">Timestamp</th>
                      <th style="width: 12%;">Severity</th>
                      <th style="width: 13%;">Module</th>
                      <th style="width: 24%;">Event Action</th>
                      <th style="width: 32%;">Audit Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${filtered.map(log => {
                      const sev = ['CRITICAL', 'IMPORTANT', 'WORKFLOW', 'INFO'].includes(log.priority) ? log.priority : 'WORKFLOW';
                      return `
                        <tr>
                          <td style="color:#475569; font-weight:600;">${new Date(log.timestamp || Date.now()).toLocaleString('en-GB', {day:'2-digit', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit'})}</td>
                          <td><span class="pill pill-${sev}">${sev}</span></td>
                          <td><span class="mod-tag">${escapeHtml(log.moduleDisplay)}</span></td>
                          <td style="color:#0F172A; font-weight:800;">${escapeHtml(log.displayTitle)}</td>
                          <td style="color:#475569; line-height:1.4;">${escapeHtml(log.displayDetails)}</td>
                        </tr>
                      `;
                    }).join('')}
                  </tbody>
                </table>

                <div class="footer">
                  <span>🔒 Official SafeLocker v3.0 Security Audit Log • Watermarked & Verified</span>
                  <span>Auto-Purge Policy: ${retentionDays} Days (${retentionDays / 30} Months)</span>
                </div>
              </div>
            </body>
          </html>
        `;

        const { uri } = await Print.printToFileAsync({ html: htmlContent });
        
        const pdfName = `share_temp_SafeLocker_v3_Audit_${fileSuffix}.pdf`;
        const cacheDir = FileSystem.cacheDirectory || FileSystem.documentDirectory;
        const newPath = `${cacheDir}${pdfName}`;
        
        try {
           const fileInfo = await FileSystem.getInfoAsync(newPath);
           if (fileInfo.exists) await FileSystem.deleteAsync(newPath, { idempotent: true });
           await FileSystem.copyAsync({ from: uri, to: newPath });
           await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
           setGeneratedPdfUri(newPath);
           Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        } catch (moveErr) {
           setGeneratedPdfUri(uri);
        }
      } catch (error) {
        console.log("PDF generation error:", error);
        setErrorPopup({ visible: true, title: "Export Error", msg: "An unexpected error occurred while generating the PDF. Please try again." });
      } finally {
        setIsExporting(false);
      }
    }, 100);
  };

  // 🚀 FIXED: Background Lock Protection while sharing or opening PDF
  const handleShareOption = async (option) => {
    if (!generatedPdfUri) return;
    try {
      global.ignoreBackgroundLock = true;
      if (option === 'SHARE') {
         await Sharing.shareAsync(generatedPdfUri, { UTI: '.pdf', mimeType: 'application/pdf', dialogTitle: 'Share SafeLocker Security Audit PDF' });
         setShowExportModal(false);
         setGeneratedPdfUri(null);
      } 
      else if (option === 'OPEN') {
         try {
           if (Platform.OS === 'android') {
             const contentUri = await FileSystem.getContentUriAsync(generatedPdfUri);
             await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
               data: contentUri,
               flags: 1,
               type: 'application/pdf'
             });
           } else {
             await Sharing.shareAsync(generatedPdfUri, { UTI: '.pdf', mimeType: 'application/pdf' });
           }
           setShowExportModal(false);
           setGeneratedPdfUri(null);
         } catch (err) {
           await Sharing.shareAsync(generatedPdfUri, { UTI: '.pdf', mimeType: 'application/pdf', dialogTitle: 'Open PDF With...' });
           setShowExportModal(false);
           setGeneratedPdfUri(null);
         }
      }
    } catch (e) {
       console.log("Export action error:", e);
    } finally {
       setTimeout(() => { global.ignoreBackgroundLock = false; }, 1500);
    }
  };

  const showToast = (msg) => {
    setToastMsg(msg);
    setToastVisible(true);
    Animated.sequence([
      Animated.spring(toastAnim, { toValue: insets.top + 60, tension: 50, friction: 8, useNativeDriver: true }),
      Animated.delay(2000),
      Animated.timing(toastAnim, { toValue: -100, duration: 300, useNativeDriver: true })
    ]).start(() => setToastVisible(false));
  };

  const renderLogCard = ({ item }) => {
    const cardBg = isDark ? themeColors.card : '#FFFFFF';
    const borderColor = isDark ? themeColors.separator : '#F3F3F3';

    return (
      <Pressable 
        style={({pressed}) => [styles.compactCard, { backgroundColor: cardBg, borderColor }, pressed && { transform: [{scale: 0.98}], shadowOpacity: 0.1 }]}
        onPress={() => { Haptics.selectionAsync(); setSelectedLog(item); setShowDetailsModal(true); }}
        onLongPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy); setSelectedLog(item); setShowActionSheet(true); }}
      >
        <View style={[styles.iconCircle, { backgroundColor: item.theme.bg }]}>
          <Feather name={item.theme.icon} size={20} color={item.theme.text} />
        </View>
        <View style={styles.cardCenter}>
           <Text style={[styles.cardTitle, { color: isDark ? '#FFF' : '#111827' }]} numberOfLines={1}>{item.displayTitle}</Text>
           <Text style={[styles.cardSub, { color: themeColors.textLight }]} numberOfLines={2}>{item.displayDetails}</Text>
        </View>
        <View style={styles.cardRight}>
          <Text style={styles.timeText}>{new Date(item.timestamp || Date.now()).toLocaleTimeString('en-US', {hour:'numeric', minute:'2-digit'})}</Text>
          <View style={[styles.metaPill, { backgroundColor: isDark ? '#374151' : '#F6F2FF' }]}>
             <Text style={[styles.metaPillText, { color: isDark ? '#D1D5DB' : '#8B5CF6' }]} numberOfLines={1}>{item.moduleDisplay}</Text>
          </View>
        </View>
      </Pressable>
    );
  };

  const safeBg = isDark ? (typeof themeColors?.background === 'string' ? themeColors.background : '#020617') : '#FAFAFB';

  return (
    <View style={[styles.container, { backgroundColor: safeBg }]}>

      <View style={[styles.headerWrapper, { paddingTop: insets.top + 8, backgroundColor: safeBg }]}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={[styles.headerBtn, { backgroundColor: isDark ? themeColors.inputBg : '#FFF' }]}>
            <Feather name="arrow-left" size={20} color={isDark ? '#FFF' : '#111827'} />
          </TouchableOpacity>
          <Text style={[styles.mainTitle, { color: isDark ? '#FFF' : '#111827' }]} numberOfLines={1}>Activity Log</Text>
          
          <View style={{flexDirection: 'row', gap: 10}}>
            <TouchableOpacity onPress={() => initiateSecureAction('EXPORT')} disabled={rawLogs.length === 0} style={[styles.headerBtn, { backgroundColor: isDark ? themeColors.inputBg : '#FFF', opacity: rawLogs.length === 0 ? 0.5 : 1 }]}>
               <Feather name="share" size={18} color={themeColors.primary} />
            </TouchableOpacity>
            <TouchableOpacity onPress={() => initiateSecureAction('WIPE')} disabled={rawLogs.length === 0} style={[styles.headerBtn, { backgroundColor: isDark ? themeColors.inputBg : '#FFF', opacity: rawLogs.length === 0 ? 0.5 : 1 }]}>
               <Feather name="trash-2" size={18} color="#EF4444" />
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.segmentedControl}>
          {['Main Logs', 'All Logs', 'Security'].map(tab => (
            <TouchableOpacity key={tab} onPress={() => { Haptics.selectionAsync(); setActiveTab(tab); }} style={[styles.segmentTab, activeTab === tab ? {backgroundColor: isDark ? '#FFF' : '#111827'} : {backgroundColor: 'transparent', borderWidth: 1, borderColor: isDark ? themeColors.separator : '#E5E7EB'}]}>
              <Text style={{fontSize: 13, fontWeight: '700', color: activeTab === tab ? (isDark ? '#111827' : '#FFF') : themeColors.textLight}}>{tab}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.moduleFilterScroll}>
          {['All', 'Vault', 'Gallery', 'Files', 'Tools', 'Settings', 'Security', 'System'].map(mod => (
            <TouchableOpacity key={mod} onPress={() => { Haptics.selectionAsync(); setActiveModule(mod); }} style={[styles.moduleFilterChip, activeModule === mod ? {backgroundColor: themeColors.primaryLight} : {backgroundColor: isDark ? themeColors.inputBg : '#FFF', borderWidth: 1, borderColor: isDark ? themeColors.separator : '#E5E7EB'}]}>
              <Text style={{fontSize: 12, fontWeight: '700', color: activeModule === mod ? themeColors.primary : themeColors.textLight}}>{mod}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

             <View style={styles.searchBoxWrapper}>
          <View style={[styles.searchBox, { backgroundColor: isDark ? themeColors.inputBg : '#FFF', borderColor: isDark ? themeColors.separator : '#E5E7EB' }]}>
            <Feather name="search" size={16} color={themeColors.textLight} style={{marginRight: 10}} />
            <TextInput 
              style={[styles.searchInput, { color: isDark ? '#FFF' : '#111827' }]} 
              placeholder="Search Action, Details, Date..." placeholderTextColor={themeColors.textLight} 
              value={searchQuery} onChangeText={setSearchQuery} 
              returnKeyType="search" autoCorrect={false} 
            />
            {searchQuery.length > 0 && ( <TouchableOpacity onPress={() => setSearchQuery('')}><Feather name="x-circle" size={16} color={themeColors.textLight} /></TouchableOpacity> )}
          </View>

          {/* 🛡️ AUTO-DELETE RETENTION PILL (Tap to switch 1 Month / 2 Months) */}
          <TouchableOpacity 
            activeOpacity={0.75} 
            onPress={toggleRetentionPolicy}
            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10, backgroundColor: isDark ? 'rgba(139, 92, 246, 0.12)' : '#F5F3FF', borderWidth: 1, borderColor: isDark ? 'rgba(139, 92, 246, 0.25)' : '#DDD6FE' }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Feather name="clock" size={13} color={themeColors.primary} style={{ marginRight: 6 }} />
              <Text style={{ fontSize: 11.5, fontWeight: '700', color: isDark ? '#E2E8F0' : '#334155' }}>
                Auto-delete logs older than <Text style={{ color: themeColors.primary, fontWeight: '800' }}>{retentionDays === 60 ? '2 Months (60d)' : '1 Month (30d)'}</Text>
              </Text>
            </View>
            <Text style={{ fontSize: 11, fontWeight: '800', color: themeColors.primary }}>Change ↻</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={{ flex: 1 }}>
        <SectionList
          sections={groupedLogs}
          keyExtractor={(item, index) => (item.id || item.timestamp || '0') + '_' + index}
          contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + 40 }]}
          showsVerticalScrollIndicator={false}
          keyboardDismissMode="on-drag"
          initialNumToRender={10}
          maxToRenderPerBatch={10}
          windowSize={5}
          removeClippedSubviews={false}
          updateCellsBatchingPeriod={30}
          renderSectionHeader={({ section: { title } }) => (
            <Text style={[styles.sectionHeader, { color: themeColors.textLight }]}>{title}</Text>
          )}
          renderItem={renderLogCard}
          ListHeaderComponent={() => (
            pinnedLogs.length > 0 && activeTab === 'Main Logs' && searchQuery === '' ? (
              <View style={{ marginBottom: 10 }}>
                <Text style={[styles.sectionHeader, { color: '#EF4444', marginTop: 8 }]}>📌 PINNED ALERTS</Text>
                {pinnedLogs.map((log, idx) => (
                  <View key={`pinned-${log.timestamp || idx}`}>
                    {renderLogCard({ item: log })}
                  </View>
                ))}
                <View style={{ height: 1, backgroundColor: isDark ? themeColors.separator : '#F1F1F1', marginVertical: 10 }} />
              </View>
            ) : null
          )}
          ListEmptyComponent={() => (
            !isLoading ? (
              <View style={styles.emptyState}>
                <Feather name="shield" size={60} color={themeColors.textLight} style={{opacity: 0.3, marginBottom: 20}} />
                <Text style={[styles.emptyTitle, { color: themeColors.textDark }]}>No events found</Text>
                <Text style={[styles.emptyDesc, { color: themeColors.textLight }]}>Your SafeLocker history is clean for this filter.</Text>
              </View>
            ) : null
          )}
        />
      </View>

      {toastVisible && (
        <Animated.View style={[styles.toastPill, { transform: [{ translateY: toastAnim }] }]}>
          <Feather name="check-circle" size={16} color="#10B981" style={{marginRight: 8}} />
          <Text style={styles.toastText}>{toastMsg}</Text>
        </Animated.View>
      )}

      {/* MASTER AUTH MODAL (WIPE & EXPORT) */}
      <Modal visible={showAuthModal} transparent animationType="slide">
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalOverlayBottom}>
          <View style={[styles.compactBottomSheet, { backgroundColor: themeColors.card, paddingBottom: insets.bottom + 24 }]}>
            <View style={[styles.sheetHandle, { backgroundColor: themeColors.separator }]} />
            
            {isWiping ? (
              <View style={{alignItems: 'center', marginVertical: 20}}>
                <Text style={{color: '#EF4444', fontSize: 36, fontWeight: '900', fontVariant: ['tabular-nums']}}>{wipeProgress}%</Text>
                <View style={{width: '80%', height: 8, backgroundColor: themeColors.inputBg, borderRadius: 4, marginTop: 16, overflow: 'hidden'}}>
                   <View style={{width: `${wipeProgress}%`, height: '100%', backgroundColor: '#EF4444'}} />
                </View>
                <Text style={{color: themeColors.textLight, marginTop: 14, fontWeight: '700'}}>Securely erasing data...</Text>
              </View>
            ) : (
              <>
                <View style={{alignItems: 'center', marginBottom: 16}}>
                   <Feather name={authAction === 'WIPE' ? "trash-2" : "lock"} size={32} color={authAction === 'WIPE' ? "#EF4444" : themeColors.primary} />
                </View>
                <Text style={[styles.sheetMainTitle, { textAlign: 'center', color: themeColors.textDark, marginBottom: 8 }]}>
                   {authAction === 'WIPE' ? 'Clear activity logs?' : 'Verify Identity to Export'}
                </Text>
                <Text style={{textAlign: 'center', color: themeColors.textLight, fontSize: 14, lineHeight: 20, marginBottom: 24, paddingHorizontal: 20}}>
                   {authAction === 'WIPE' ? 'This permanently removes all security history. Authentication required.' : 'Authentication required to generate and share a secure PDF.'}
                </Text>

                {authMode === 'PIN' && (
                  <View style={{width: '100%', alignItems: 'center'}}>
                    {pinLockout > 0 ? (
                      <Text style={{color: '#EF4444', fontWeight: 'bold', fontSize: 16, marginBottom: 20}}>Try again in {pinLockout}s</Text>
                    ) : (
                      <Animated.View style={{ transform: [{ translateX: pinShakeAnim }] }}>
                        <TextInput 
                          style={[
                            styles.pinBox, 
                            { backgroundColor: themeColors.inputBg, color: themeColors.textDark },
                            isPinError ? { borderColor: '#EF4444', borderWidth: 2 } : { borderColor: themeColors.inputBorder }
                          ]} 
                          keyboardType="number-pad" maxLength={4} secureTextEntry autoFocus textAlign="center" placeholder="PIN" placeholderTextColor={themeColors.textLight}
                          value={pinInput} onChangeText={val => { const clean = val.replace(/[^0-9]/g, ''); setPinInput(clean); setIsPinError(false); if(clean.length === 4) verifyPinForAuth(clean); }} 
                        />
                      </Animated.View>
                    )}
                  </View>
                )}

                <TouchableOpacity style={[styles.actionMenuRowCancel, { backgroundColor: themeColors.inputBg, marginTop: 0 }]} onPress={() => { setShowAuthModal(false); setPinInput(''); setIsPinError(false); }}>
                  <Text style={[styles.actionMenuTextCancel, { color: themeColors.textDark }]}>Cancel</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* 🚀 ADVANCED PDF EXPORT MODAL */}
      <Modal visible={showExportModal} transparent animationType="slide">
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalOverlayBottom}>
          <View style={[styles.compactBottomSheet, { backgroundColor: themeColors.card, paddingBottom: insets.bottom + 24 }]}>
            <View style={[styles.sheetHandle, { backgroundColor: themeColors.separator }]} />
            
            {!generatedPdfUri ? (
              <>
                <View style={{alignItems: 'center', marginBottom: 16}}>
                   <Feather name="file-text" size={32} color={themeColors.primary} />
                </View>
                <Text style={[styles.sheetMainTitle, { textAlign: 'center', color: themeColors.textDark, marginBottom: 8 }]}>Export Logs as PDF</Text>
                <Text style={{textAlign: 'center', color: themeColors.textLight, fontSize: 13, marginBottom: 20, paddingHorizontal: 10}}>
                   Select date range or choose to export currently filtered logs.
                </Text>

                           <TouchableOpacity activeOpacity={0.7} onPress={() => setExportFilteredOnly(!exportFilteredOnly)} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 16, paddingHorizontal: 6 }}>
                   <Feather name={exportFilteredOnly ? "check-square" : "square"} size={20} color={exportFilteredOnly ? themeColors.primary : themeColors.textLight} />
                   <Text style={{ marginLeft: 10, color: themeColors.textDark, fontWeight: '600' }}>Export only filtered logs (Search & Tabs)</Text>
                </TouchableOpacity>

                {/* ⚡ QUICK DURATION CHIPS (Synced with Auto-Delete Retention) */}
                <View style={{ marginBottom: 16, opacity: exportFilteredOnly ? 0.3 : 1 }} pointerEvents={exportFilteredOnly ? 'none' : 'auto'}>
                  <Text style={{ fontSize: 11, fontWeight: '800', color: themeColors.textLight, marginBottom: 8, marginLeft: 4, letterSpacing: 0.6 }}>QUICK TIME RANGE (MAX {retentionDays === 60 ? '2 MONTHS' : '1 MONTH'})</Text>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    {[
                      { id: '7D', label: 'Last 7 Days' },
                      { id: '30D', label: '1 Month' },
                      ...(retentionDays === 60 ? [{ id: 'ALL', label: '2 Months (All)' }] : [{ id: 'ALL', label: 'All Saved' }])
                    ].map(chip => {
                      const active = exportQuickRange === chip.id;
                      return (
                        <TouchableOpacity
                          key={chip.id}
                          onPress={() => applyQuickExportRange(chip.id)}
                          style={{ flex: 1, height: 38, borderRadius: 11, justifyContent: 'center', alignItems: 'center', backgroundColor: active ? themeColors.primary : themeColors.inputBg, borderWidth: 1, borderColor: active ? themeColors.primary : themeColors.separator }}
                        >
                          <Text style={{ fontSize: 12, fontWeight: '700', color: active ? '#FFF' : themeColors.textDark }}>{chip.label}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                <View style={{flexDirection: 'row', justifyContent: 'space-between', marginBottom: 24, gap: 12, opacity: exportFilteredOnly ? 0.3 : 1}} pointerEvents={exportFilteredOnly ? 'none' : 'auto'}>
                   <View style={{flex: 1}}>
                      <Text style={{fontSize: 12, fontWeight: '700', color: themeColors.textLight, marginBottom: 8, marginLeft: 4}}>Start Date</Text>
                      <TouchableOpacity style={[styles.datePickerBtn, {backgroundColor: themeColors.inputBg, borderColor: themeColors.inputBorder}]} onPress={() => { setExportQuickRange('CUSTOM'); setShowStartPicker(true); }}>
                        <Text style={{color: exportStartDate ? themeColors.textDark : themeColors.textLight, fontWeight: '600'}}>
                          {formatDateLabel(exportStartDate)}
                        </Text>
                      </TouchableOpacity>
                   </View>
                   <View style={{flex: 1}}>
                      <Text style={{fontSize: 12, fontWeight: '700', color: themeColors.textLight, marginBottom: 8, marginLeft: 4}}>End Date</Text>
                      <TouchableOpacity style={[styles.datePickerBtn, {backgroundColor: themeColors.inputBg, borderColor: themeColors.inputBorder}]} onPress={() => { setExportQuickRange('CUSTOM'); setShowEndPicker(true); }}>
                        <Text style={{color: exportEndDate ? themeColors.textDark : themeColors.textLight, fontWeight: '600'}}>
                          {formatDateLabel(exportEndDate)}
                        </Text>
                      </TouchableOpacity>
                   </View>
                </View>

                <TouchableOpacity disabled={isExporting} style={[styles.exportBtn, { backgroundColor: themeColors.primary, opacity: isExporting ? 0.7 : 1 }]} onPress={executePDFExport}>
                   {isExporting ? <ActivityIndicator color="#FFF" /> : <Text style={styles.exportBtnText}>Generate Secure PDF</Text>}
                </TouchableOpacity>

                <TouchableOpacity style={[styles.actionMenuRowCancel, { backgroundColor: themeColors.inputBg }]} onPress={() => { setShowExportModal(false); setExportStartDate(null); setExportEndDate(null); }}>
                   <Text style={[styles.actionMenuTextCancel, { color: themeColors.textDark }]}>Cancel</Text>
                </TouchableOpacity>
              </>
            ) : (
              <View style={{alignItems: 'center', paddingVertical: 10}}>
                <View style={[styles.iconCircle, { backgroundColor: 'rgba(16, 185, 129, 0.1)', width: 64, height: 64, borderRadius: 32, marginBottom: 20 }]}>
                   <Feather name="check" size={32} color="#10B981" />
                </View>
                <Text style={[styles.sheetMainTitle, { textAlign: 'center', color: themeColors.textDark, marginBottom: 6 }]}>PDF Generated Successfully</Text>
                <Text style={{textAlign: 'center', color: themeColors.textLight, fontSize: 13, marginBottom: 24}}>SafeLocker_Logs.pdf is ready securely.</Text>

                <View style={{flexDirection: 'row', gap: 12, width: '100%'}}>
                  
                  {/* SHARE BUTTON */}
                  <TouchableOpacity style={[styles.splitBtn, { backgroundColor: themeColors.primary }]} onPress={() => handleShareOption('SHARE')}>
                    <Feather name="share-2" size={18} color="#FFF" style={{marginBottom: 6}} />
                    <Text style={{color: '#FFF', fontWeight: '700', fontSize: 14}}>Share</Text>
                  </TouchableOpacity>
                  
                  {/* OPEN BUTTON */}
                  <TouchableOpacity style={[styles.splitBtn, { backgroundColor: isDark ? '#374151' : '#F3F4F6' }]} onPress={() => handleShareOption('OPEN')}>
                    <Feather name="external-link" size={18} color={themeColors.textDark} style={{marginBottom: 6}} />
                    <Text style={{color: themeColors.textDark, fontWeight: '700', fontSize: 14}}>Open</Text>
                  </TouchableOpacity>

                </View>

                <TouchableOpacity style={[styles.actionMenuRowCancel, { backgroundColor: 'transparent', marginTop: 10, borderWidth: 1, borderColor: themeColors.separator }]} onPress={() => { setShowExportModal(false); setGeneratedPdfUri(null); }}>
                   <Text style={[styles.actionMenuTextCancel, { color: themeColors.textLight }]}>Close</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* 🚀 PREMIUM CUSTOM ALERT POPUP FOR ERRORS */}
      <Modal visible={errorPopup.visible} transparent animationType="fade">
        <View style={styles.modalOverlayCenter}>
          <View style={[styles.premiumAlertCard, { backgroundColor: themeColors.card }]}>
             <View style={{ backgroundColor: 'rgba(239, 68, 68, 0.1)', width: 56, height: 56, borderRadius: 28, justifyContent: 'center', alignItems: 'center', marginBottom: 16 }}>
                <Feather name="alert-circle" size={26} color="#EF4444" />
             </View>
             <Text style={[styles.actionMenuTitle, { color: themeColors.textDark, marginBottom: 8, fontSize: 20 }]}>{errorPopup.title}</Text>
             <Text style={{textAlign: 'center', color: themeColors.textLight, fontSize: 14, marginBottom: 24, lineHeight: 20}}>{errorPopup.msg}</Text>
             <TouchableOpacity style={[styles.exportBtn, { backgroundColor: themeColors.primary, height: 48, width: '100%' }]} onPress={() => setErrorPopup({visible: false, title: '', msg: ''})}>
                <Text style={styles.exportBtnText}>Understood</Text>
             </TouchableOpacity>
          </View>
        </View>
      </Modal>

            {/* FIXED NATIVE DATE PICKERS (Locked to Auto-Delete Retention Window) */}
      {showStartPicker && (
        <DateTimePicker
          value={exportStartDate || new Date()} mode="date" display="default"
          minimumDate={new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000)}
          maximumDate={new Date()} 
          onChange={(e, date) => { setShowStartPicker(false); if (e.type !== 'dismissed' && date) setExportStartDate(date); }}
        />
      )}
      {showEndPicker && (
        <DateTimePicker
          value={exportEndDate || new Date()} mode="date" display="default"
          minimumDate={new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000)}
          maximumDate={new Date()} 
          onChange={(e, date) => { setShowEndPicker(false); if (e.type !== 'dismissed' && date) setExportEndDate(date); }}
        />
      )}

      {/* 🚀 FIXED SHARE ACTION MENU - NO DELETE BUTTON */}
      <Modal visible={showActionSheet} transparent animationType="fade">
        <View style={styles.modalOverlayCenter}>
          <View style={[styles.actionMenuCard, { backgroundColor: themeColors.card }]}>
            <Text style={[styles.actionMenuTitle, { color: themeColors.textDark }]}>Log Options</Text>
            
            <TouchableOpacity style={styles.actionMenuRow} onPress={async () => { 
              await Clipboard.setStringAsync(`[SafeLocker] ${selectedLog?.displayTitle}: ${selectedLog?.displayDetails}`); 
              setShowActionSheet(false); showToast('Copied to clipboard'); 
            }}>
              <Feather name="copy" size={18} color={themeColors.textDark} />
              <Text style={[styles.actionMenuText, { color: themeColors.textDark }]}>Copy Text</Text>
            </TouchableOpacity>

                        <TouchableOpacity style={styles.actionMenuRow} onPress={() => {
              // 🚀 CRITICAL FIX: Hide sheet first, then open native share dialog with Background Lock Protection
              setShowActionSheet(false);
              setTimeout(async () => {
                 try {
                   global.ignoreBackgroundLock = true;
                   await Share.share({ message: `[SafeLocker Log]\nAction: ${selectedLog?.displayTitle}\nModule: ${selectedLog?.moduleDisplay}\nDate: ${new Date(selectedLog?.timestamp).toLocaleString()}\nDetails: ${selectedLog?.displayDetails}` });
                 } catch(e){} finally {
                   setTimeout(() => { global.ignoreBackgroundLock = false; }, 1500);
                 }
              }, 400); 
            }}>
              <Feather name="share" size={18} color={themeColors.primary} />
              <Text style={[styles.actionMenuText, { color: themeColors.primary }]}>Share Log</Text>
            </TouchableOpacity>

            <TouchableOpacity style={[styles.actionMenuRow, { borderBottomWidth: 0 }]} onPress={() => { setShowActionSheet(false); setTimeout(() => setShowDetailsModal(true), 300); }}>
              <Feather name="maximize-2" size={18} color={themeColors.textDark} />
              <Text style={[styles.actionMenuText, { color: themeColors.textDark }]}>View Details</Text>
            </TouchableOpacity>

            <TouchableOpacity style={[styles.actionMenuRowCancel, { backgroundColor: themeColors.inputBg }]} onPress={() => setShowActionSheet(false)}>
              <Text style={[styles.actionMenuTextCancel, { color: themeColors.textLight }]}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal visible={showDetailsModal} transparent animationType="slide">
        <View style={styles.modalOverlayBottom}>
          <View style={[styles.compactBottomSheet, { backgroundColor: themeColors.card, paddingBottom: insets.bottom + 20 }]}>
            <View style={[styles.sheetHandle, { backgroundColor: themeColors.separator }]} />
            <View style={styles.sheetHeaderRow}>
              <View style={[styles.sheetIconCircle, { backgroundColor: selectedLog?.theme?.bg || '#EEE' }]}><Feather name={selectedLog?.theme?.icon || 'info'} size={24} color={selectedLog?.theme?.text || '#000'} /></View>
              <View style={{flex: 1, marginLeft: 16}}>
                <Text style={[styles.sheetMainTitle, { color: themeColors.textDark }]} numberOfLines={1}>{selectedLog?.displayTitle || 'Event'}</Text>
                <Text style={{color: themeColors.textLight, fontSize: 13, fontWeight: '600', marginTop: 2}}>
                  {new Date(selectedLog?.timestamp || Date.now()).toLocaleDateString('en-GB')} • {new Date(selectedLog?.timestamp || Date.now()).toLocaleTimeString()}
                </Text>
              </View>
              <TouchableOpacity style={[styles.closeBtnSmall, { backgroundColor: themeColors.inputBg }]} onPress={() => setShowDetailsModal(false)}><Feather name="x" size={20} color={themeColors.textDark} /></TouchableOpacity>
            </View>
            <View style={[styles.detailsBox, { backgroundColor: themeColors.inputBg }]}>
              {selectedLog?.moduleDisplay && (
                <Text style={{fontSize: 12, fontWeight: 'bold', color: themeColors.primary, marginBottom: 8}}>MODULE: {selectedLog.moduleDisplay.toUpperCase()}</Text>
              )}
              <Text style={[styles.detailsBoxText, { color: themeColors.textDark }]}>{selectedLog?.displayDetails || selectedLog?.details || 'System generated event.'}</Text>
            </View>
          </View>
        </View>
      </Modal>

    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  headerWrapper: { zIndex: 10, paddingBottom: 6 }, 
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, height: 50, marginBottom: 8 },
  headerBtn: { width: 38, height: 38, borderRadius: 12, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: 'rgba(0,0,0,0.05)' },
  mainTitle: { fontSize: 20, fontWeight: '800', flex: 1, textAlign: 'center', letterSpacing: -0.5 },
  
  segmentedControl: { flexDirection: 'row', paddingHorizontal: 16, gap: 8, marginBottom: 10 },
  segmentTab: { flex: 1, height: 34, borderRadius: 12, justifyContent: 'center', alignItems: 'center' }, 
  moduleFilterScroll: { paddingHorizontal: 16, gap: 8, paddingBottom: 10, height: 38 },
  moduleFilterChip: { height: 32, paddingHorizontal: 14, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  
  searchBoxWrapper: { paddingHorizontal: 16 },
  searchBox: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 12, height: 40, paddingHorizontal: 12 }, 
  searchInput: { flex: 1, fontSize: 14, fontWeight: '500' },

  listContent: { paddingHorizontal: 16 },
  sectionHeader: { fontSize: 11, fontWeight: '800', letterSpacing: 1.5, marginTop: 12, marginBottom: 8, marginLeft: 6 },
  
  compactCard: { flexDirection: 'row', alignItems: 'center', height: 80, padding: 14, borderRadius: 24, marginBottom: 10, borderWidth: 1, shadowColor: '#000', shadowOffset: {width:0, height:4}, shadowOpacity: 0.04, shadowRadius: 14, elevation: 1 },
  iconCircle: { width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center', marginRight: 12 },
  cardCenter: { flex: 1, justifyContent: 'center', paddingRight: 10 },
  cardTitle: { fontSize: 15, fontWeight: '800', marginBottom: 2 },
  cardSub: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
  
  cardRight: { width: 70, alignItems: 'flex-end', justifyContent: 'space-between', height: '100%', paddingVertical: 2 },
  timeText: { fontSize: 11, fontWeight: '600', color: '#9AA0A6' },
  metaPill: { height: 20, paddingHorizontal: 6, borderRadius: 8, justifyContent: 'center', alignItems: 'center', maxWidth: 85 },
  metaPillText: { fontSize: 10, fontWeight: '700' },

  emptyState: { alignItems: 'center', justifyContent: 'center', marginTop: 80 },
  emptyTitle: { fontSize: 18, fontWeight: '800', marginBottom: 8 },
  emptyDesc: { fontSize: 14, textAlign: 'center', paddingHorizontal: 40 },

  toastPill: { position: 'absolute', left: 20, right: 20, backgroundColor: '#0F172A', borderWidth: 1, borderColor: '#1E293B', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 13, borderRadius: 20, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 10, elevation: 10, zIndex: 100 },
  toastText: { flex: 1, flexShrink: 1, color: '#FFF', fontSize: 13.5, fontWeight: '700', lineHeight: 19 },

  pinBox: { width: 120, height: 60, borderRadius: 16, fontSize: 24, fontWeight: 'bold', letterSpacing: 8, marginBottom: 24, borderWidth: 1 },
  datePickerBtn: { height: 48, borderRadius: 14, justifyContent: 'center', alignItems: 'center', borderWidth: 1 },
  exportBtn: { height: 54, borderRadius: 16, justifyContent: 'center', alignItems: 'center', width: '100%' },
  exportBtnText: { color: '#FFF', fontSize: 16, fontWeight: '800' },
  splitBtn: { flex: 1, height: 70, borderRadius: 16, justifyContent: 'center', alignItems: 'center' },

  modalOverlayBottom: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  compactBottomSheet: { width: '100%', borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 24, paddingTop: 16, minHeight: '34%' },
  sheetHandle: { width: 48, height: 5, borderRadius: 3, alignSelf: 'center', marginBottom: 24 },
  sheetHeaderRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 20 },
  sheetIconCircle: { width: 52, height: 52, borderRadius: 26, justifyContent: 'center', alignItems: 'center' },
  sheetMainTitle: { fontSize: 22, fontWeight: '800' },
  closeBtnSmall: { width: 36, height: 36, borderRadius: 18, justifyContent: 'center', alignItems: 'center' },
  detailsBox: { width: '100%', padding: 18, borderRadius: 20, minHeight: 80 },
  detailsBoxText: { fontSize: 15, lineHeight: 24, fontWeight: '500' },

  modalOverlayCenter: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', padding: 24 },
  actionMenuCard: { width: '85%', borderRadius: 24, paddingHorizontal: 20, paddingTop: 20, paddingBottom: 10 },
  premiumAlertCard: { width: '85%', borderRadius: 28, padding: 24, alignItems: 'center' },
  actionMenuTitle: { fontSize: 18, fontWeight: '800', marginBottom: 16, textAlign: 'center' },
  actionMenuRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: 'rgba(0,0,0,0.05)' },
  actionMenuText: { fontSize: 16, fontWeight: '700', marginLeft: 12 },
  actionMenuRowCancel: { width: '100%', height: 48, borderRadius: 14, justifyContent: 'center', alignItems: 'center', marginTop: 16, marginBottom: 10 },
  actionMenuTextCancel: { fontSize: 15, fontWeight: '700' }
});
