// File: src/screens/EntryDetailScreen.js
import React, { useState, useContext, useEffect, useRef, useMemo } from 'react';
import { 
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Animated, StatusBar,
  Linking, Modal, ActivityIndicator, FlatList, Dimensions, Image, Platform, Share, DeviceEventEmitter 
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import * as Sharing from 'expo-sharing';
import * as MediaLibrary from 'expo-media-library';
import * as FileSystem from 'expo-file-system/legacy';
import * as LocalAuthentication from 'expo-local-authentication';

import { ThemeContext } from '../ThemeContext';
import { getVaultData, saveVaultData, logActivity, getCustomTypes, loadSecureImage, ensureVaultKey } from '../utils/storage';
import { getDB } from '../utils/database';
import PremiumZoomViewer from '../components/PremiumZoomViewer';
import { showAppAlert } from '../components/AppAlertModal';

const { width, height } = Dimensions.get('window');

const TYPE_SCHEMAS = {
  'Login': { username: { label: 'Username / Email' }, password: { label: 'Password', isSecure: true }, twoFactor: { label: '2FA Backup Codes', isSecure: true }, url: { label: 'Website' }, notes: { label: 'Notes' } },
  'Card': { cardHolder: { label: 'Card Holder Name' }, cardNumber: { label: 'Card Number' }, 'Card PIN': { label: 'Card PIN', isSecure: true }, expiry: { label: 'Expiry Date' }, cvv: { label: 'CVV', isSecure: true }, bankName: { label: 'Issuing Bank' }, notes: { label: 'Notes' } },
  'Bank': { accHolder: { label: 'Account Holder Name' }, accNumber: { label: 'Account Number', isSecure: true }, ifsc: { label: 'IFSC Code' }, bankName: { label: 'Bank Name' }, branch: { label: 'Branch Name' }, upi: { label: 'UPI ID' }, notes: { label: 'Notes' } },
  'Wi-Fi': { ssid: { label: 'Network Name (SSID)' }, password: { label: 'Password', isSecure: true }, security: { label: 'Security Type' }, notes: { label: 'Notes' } },
  'Notes': { notes: { label: 'Secure Note' } },
  'Mail': { email: { label: 'Email Address' }, password: { label: 'Password', isSecure: true }, recoveryMail: { label: 'Recovery Email / Phone' }, recoveryEmail: { label: 'Recovery Email' }, backupCodes: { label: 'Backup Codes', isSecure: true }, notes: { label: 'Notes' } },
  'Identity': { fullName: { label: 'Full Name on ID' }, idNumber: { label: 'Document Number', isSecure: true }, dob: { label: 'Date of Birth' }, issueDate: { label: 'Issue Date' }, notes: { label: 'Notes' } },
  'Utility': { provider: { label: 'Service Provider' }, consumerNumber: { label: 'Consumer Number', isSecure: true }, billingCycle: { label: 'Billing Cycle' }, notes: { label: 'Notes' } },
  'Vehicle': { regNumber: { label: 'Registration Number' }, chassis: { label: 'Chassis Number', isSecure: true }, engine: { label: 'Engine Number' }, expiry: { label: 'Expiry Date' }, notes: { label: 'Notes' } },
  'Insurance': { provider: { label: 'Insurance Provider' }, policyNumber: { label: 'Policy Number', isSecure: true }, premium: { label: 'Premium Amount' }, renewalDate: { label: 'Renewal Date' }, notes: { label: 'Notes' } },
  'Medical': { bloodGroup: { label: 'Blood Group' }, allergies: { label: 'Allergies' }, doctorName: { label: 'Doctor Name' }, doctorContact: { label: 'Doctor Contact' }, notes: { label: 'Notes' } },
  'Medicines': { medName: { label: 'Medicine Name' }, dosage: { label: 'Dosage' }, purpose: { label: 'Purpose' }, notes: { label: 'Notes' } },
  'Certificates': { board: { label: 'Institution / Board' }, rollNumber: { label: 'Roll Number', isSecure: true }, year: { label: 'Year of Passing' }, notes: { label: 'Notes' } },
  'Student': { institute: { label: 'Institute Name' }, studentId: { label: 'Student ID', isSecure: true }, course: { label: 'Course / Class' }, notes: { label: 'Notes' } },
  'Passport': { fullName: { label: 'Full Name' }, passportNum: { label: 'Passport Number', isSecure: true }, nationality: { label: 'Nationality' }, expiry: { label: 'Expiry Date' }, notes: { label: 'Notes' } },
  'Travel': { docType: { label: 'Document Type' }, pnr: { label: 'PNR / Booking Ref' }, date: { label: 'Travel/Valid Date' }, notes: { label: 'Notes' } }
};

const getCategoryVisuals = (type, isDark, primaryColor) => {
  switch (type) {
    case 'Login': return { icon: 'log-in', color: '#3B82F6', bg: isDark ? 'rgba(59, 130, 246, 0.15)' : '#EFF6FF' };
    case 'Card': return { icon: 'credit-card', color: '#8B5CF6', bg: isDark ? 'rgba(139, 92, 246, 0.15)' : '#F5F3FF' };
    case 'Bank': return { icon: 'briefcase', color: '#10B981', bg: isDark ? 'rgba(16, 185, 129, 0.15)' : '#ECFDF5' };
    case 'Wi-Fi': return { icon: 'wifi', color: '#06B6D4', bg: isDark ? 'rgba(6, 182, 212, 0.15)' : '#ECFEFF' };
    case 'Mail': return { icon: 'mail', color: '#F43F5E', bg: isDark ? 'rgba(244, 63, 94, 0.15)' : '#FFF1F2' };
    case 'Notes': return { icon: 'file-text', color: '#F59E0B', bg: isDark ? 'rgba(245, 158, 11, 0.15)' : '#FFFBEB' };
    case 'Identity': return { icon: 'user', color: '#16A34A', bg: isDark ? 'rgba(22, 163, 74, 0.15)' : '#F0FDF4' };
    case 'Vehicle': return { icon: 'truck', color: '#64748B', bg: isDark ? 'rgba(100, 116, 139, 0.2)' : '#F1F5F9' };
    case 'Medical': case 'Medicines': return { icon: 'heart', color: '#EF4444', bg: isDark ? 'rgba(239, 68, 68, 0.15)' : '#FEF2F2' };
    case 'Certificates': case 'Student': return { icon: 'award', color: '#7C3AED', bg: isDark ? 'rgba(124, 58, 237, 0.15)' : '#F5F3FF' };
    case 'Passport': case 'Travel': return { icon: 'globe', color: '#0284C7', bg: isDark ? 'rgba(2, 132, 199, 0.15)' : '#F0F9FF' };
    default: return { icon: 'shield', color: primaryColor, bg: primaryColor + '18' };
  }
};

const isSensitiveFieldKeyOrLabel = (key = '', label = '') => {
  const k = String(key).toLowerCase();
  const l = String(label).toLowerCase();
  return (
    k.includes('password') || k.includes('pin') || k.includes('cvv') || k.includes('secret') ||
    k.includes('accnumber') || k.includes('idnumber') || k.includes('passportnum') ||
    k.includes('policynumber') || k.includes('consumernumber') || k.includes('backupcodes') ||
    l.includes('password') || l.includes('pin') || l.includes('cvv') || l.includes('secret') ||
    l.includes('passcode') || l.includes('backup code')
  );
};

const DetailField = React.memo(({ label, value, isSecure, forceRevealAll, isNotes, isFirst, isDark, themeColors, isLast, onCopySuccess }) => {
  const [revealed, setRevealed] = useState(!isSecure);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef(null);

  useEffect(() => {
    if (isSecure) {
      setRevealed(forceRevealAll);
    }
  }, [forceRevealAll, isSecure]);

  useEffect(() => {
    return () => { if (copyTimerRef.current) clearTimeout(copyTimerRef.current); };
  }, []);

  if (!value || String(value).trim() === '') return null;

  const lowerLabel = (label || '').toLowerCase();
  const strVal = String(value).trim();
  const isUrl = lowerLabel.includes('website') || lowerLabel.includes('url') || lowerLabel.includes('link') || strVal.startsWith('http://') || strVal.startsWith('https://');
  const isPhone = (lowerLabel.includes('phone') || lowerLabel.includes('mobile') || lowerLabel.includes('contact')) && /^[0-9+\-\s()]{7,16}$/.test(strVal);

  const copyToClip = async () => {
    await Clipboard.setStringAsync(strVal);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setCopied(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopied(false), 1500);
    onCopySuccess(label);
  };

  const openLink = async () => {
    let targetUrl = strVal;
    if (!targetUrl.startsWith('http://') && !targetUrl.startsWith('https://')) targetUrl = 'https://' + targetUrl;
    try {
      global.ignoreBackgroundLock = true;
      await Linking.openURL(targetUrl);
      setTimeout(() => { global.ignoreBackgroundLock = false; }, 1500);
    } catch (e) {
      global.ignoreBackgroundLock = false;
      onCopySuccess("Invalid URL format", true);
    }
  };

  const dialPhone = async () => {
    try {
      global.ignoreBackgroundLock = true;
      await Linking.openURL(`tel:${strVal}`);
      setTimeout(() => { global.ignoreBackgroundLock = false; }, 1500);
    } catch (e) {
      global.ignoreBackgroundLock = false;
    }
  };

  const btnSurface = isDark ? '#162032' : '#F8FAFC';
  const btnBorder = isDark ? '#273549' : '#E2E8F0';

  return (
    <View style={[
      styles.fieldContainer, 
      isNotes && [styles.notesFieldBox, { marginTop: isFirst ? 0 : 12, backgroundColor: isDark ? '#162032' : '#F8FAFC', borderColor: isDark ? '#1E293B' : '#E2E8F0' }],
      !isLast && !isNotes && { borderBottomColor: isDark ? 'rgba(30, 41, 59, 0.85)' : '#F1F5F9', borderBottomWidth: 1 }
    ]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 7 }}>
        {isNotes && <Feather name="align-left" size={12} color={themeColors.primary} style={{ marginRight: 6 }} />}
        <Text style={[styles.fieldLabel, { color: isNotes ? themeColors.primary : (isDark ? '#94A3B8' : '#64748B'), marginBottom: 0 }]}>
          {label}
        </Text>
      </View>

      <View style={[styles.fieldRow, isNotes && { alignItems: 'flex-start' }]}>
        <Text 
          selectable={false}
          style={[
            styles.fieldValue, 
            { color: isDark ? '#F8FAFC' : '#0F172A' },
            isNotes && { fontSize: 15, lineHeight: 22, fontWeight: '500' }
          ]}
        >
          {revealed ? strVal : '••••••••••••'}
        </Text>
        <View style={styles.actionRow}>
          {isUrl && (
            <TouchableOpacity activeOpacity={0.65} onPress={openLink} style={[styles.iconBtn, { backgroundColor: btnSurface, borderColor: btnBorder }]}>
              <Feather name="external-link" size={16} color={themeColors.primary} />
            </TouchableOpacity>
          )}
          {isPhone && (
            <TouchableOpacity activeOpacity={0.65} onPress={dialPhone} style={[styles.iconBtn, { backgroundColor: btnSurface, borderColor: btnBorder }]}>
              <Feather name="phone" size={16} color="#10B981" />
            </TouchableOpacity>
          )}
          {isSecure && (
            <TouchableOpacity 
              activeOpacity={0.65}
              onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); setRevealed(!revealed); }} 
              style={[styles.iconBtn, { backgroundColor: btnSurface, borderColor: btnBorder }]}
            >
              <Feather name={revealed ? "eye-off" : "eye"} size={16} color={themeColors.primary} />
            </TouchableOpacity>
          )}
          <TouchableOpacity
            activeOpacity={0.65}
            onPress={copyToClip}
            style={[
              styles.iconBtn,
              {
                backgroundColor: copied ? 'rgba(16, 185, 129, 0.14)' : btnSurface,
                borderColor: copied ? 'rgba(16, 185, 129, 0.45)' : btnBorder
              }
            ]}
          >
            <Feather name={copied ? "check" : "copy"} size={16} color={copied ? "#10B981" : themeColors.primary} />
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
});

export default function EntryDetailScreen({ route, navigation }) {
  const { themeColors, isDark } = useContext(ThemeContext);
  const primaryColor = themeColors?.primary || '#6C5CE7';
  const { entry: initialEntry } = route.params || {};
  const [entry, setEntry] = useState(initialEntry);
  const [forceRevealAll, setForceRevealAll] = useState(false);

  // 🚀 LIVE REFRESH ON EDIT RETURN + 30-SEC GRACE FLAG
  useEffect(() => {
    global.copyFillGraceScreen = 'EntryDetail';
    const unsubFocus = navigation.addListener('focus', async () => {
      global.copyFillGraceScreen = 'EntryDetail';
      await ensureVaultKey();
      const currentData = await getVaultData();
      if (Array.isArray(currentData) && initialEntry?.id) {
        const updatedItem = currentData.find(item => String(item.id) === String(initialEntry.id));
        if (updatedItem) setEntry(updatedItem);
      }
    });
    const unsubBlur = navigation.addListener('blur', () => {
      if (global.copyFillGraceScreen === 'EntryDetail') global.copyFillGraceScreen = null;
    });
    return () => {
      unsubFocus();
      unsubBlur();
      if (global.copyFillGraceScreen === 'EntryDetail') global.copyFillGraceScreen = null;
    };
  }, [navigation, initialEntry?.id]);

  const [dynamicSchema, setDynamicSchema] = useState(TYPE_SCHEMAS[entry?.type] || null);
  const scrollY = useRef(new Animated.Value(0)).current;
  const toastTranslateY = useRef(new Animated.Value(100)).current;
  const toastOpacity = useRef(new Animated.Value(0)).current;
  const toastTimerRef = useRef(null);
  const [toastMessage, setToastMessage] = useState('');

  // 🖼️ THUMBNAIL STRIP & FULL VIEWER STATES
  const [thumbnailsMap, setThumbnailsMap] = useState({});
  const [viewerVisible, setViewerVisible] = useState(false);
  const [decryptedImagesMap, setDecryptedImagesMap] = useState({}); 
  const [currentImageIndex, setCurrentImageIndex] = useState(0);
  const viewerFlatListRef = useRef(null);
  
  const [menuVisible, setMenuVisible] = useState(false);
  const [infoVisible, setInfoVisible] = useState(false);

  useEffect(() => {
    return () => { if (toastTimerRef.current) clearTimeout(toastTimerRef.current); };
  }, []);

  const triggerToast = (msg) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToastMessage(msg);
    Animated.parallel([
      Animated.spring(toastTranslateY, { toValue: 0, friction: 8, tension: 40, useNativeDriver: true }),
      Animated.timing(toastOpacity, { toValue: 1, duration: 200, useNativeDriver: true })
    ]).start();
    toastTimerRef.current = setTimeout(() => {
      Animated.parallel([
        Animated.timing(toastTranslateY, { toValue: 100, duration: 250, useNativeDriver: true }),
        Animated.timing(toastOpacity, { toValue: 0, duration: 200, useNativeDriver: true })
      ]).start();
    }, 2200);
  };

  useEffect(() => {
    let isMounted = true;
    const loadSchemaAndThumbs = async () => {
      await ensureVaultKey();
      if (!TYPE_SCHEMAS[entry?.type]) {
        const customTypes = await getCustomTypes();
        const foundType = customTypes?.find(t => t.name === entry?.type);
        if (foundType && isMounted) {
          const newSchema = {};
          foundType.fields.forEach(f => { 
            newSchema[f.id || f.label] = { label: f.label, isSecure: isSensitiveFieldKeyOrLabel(f.id, f.label) }; 
          });
          setDynamicSchema(newSchema);
        } else if (isMounted) {
          setDynamicSchema({});
        }
      } else if (isMounted) {
        setDynamicSchema(TYPE_SCHEMAS[entry.type]);
      }
      
      // Load all thumbnails for the interactive attachment strip
      if (entry?.attachments && entry.attachments.length > 0) {
        const loadedThumbs = {};
        for (let att of entry.attachments) {
          const thumbPathToLoad = att.thumbPath || att.path;
          if (thumbPathToLoad) {
            const thumb = await loadSecureImage(thumbPathToLoad);
            if (thumb && isMounted) {
              loadedThumbs[att.id] = thumb;
              setThumbnailsMap(prev => ({ ...prev, [att.id]: thumb }));
            }
          }
        }
      }
    };
    if (entry) loadSchemaAndThumbs();
    return () => { isMounted = false; };
  }, [entry]);

  // 🚀 SMART ORDERED FIELDS: 1. Main Schema Fields -> 2. Custom Fields -> 3. Notes ALWAYS LAST!
  const { orderedMainFields, validCustomFields, notesFieldValue, hasAnySecureField } = useMemo(() => {
    if (!entry) return { orderedMainFields: [], validCustomFields: [], notesFieldValue: '', hasAnySecureField: false };

    const schemaObj = dynamicSchema || TYPE_SCHEMAS[entry.type] || {};
    const ignoredKeys = ['id', 'type', 'title', 'date', 'createdAt', 'updatedAt', 'customFields', 'attachments', 'notes'];
    const resultFields = [];
    const addedKeys = new Set();

    // 1. Add fields in exact Schema order first (excluding 'notes')
    Object.keys(schemaObj).forEach(key => {
      if (key === 'notes') return;
      const val = entry[key];
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        const def = schemaObj[key];
        const secureFlag = def.isSecure || isSensitiveFieldKeyOrLabel(key, def.label);
        resultFields.push({ key, label: def.label, value: String(val), isSecure: secureFlag });
        addedKeys.add(key);
      }
    });

    // 2. Add any remaining non-empty fields on entry (filtering out legacy duplicate 'password' on Card records!)
    Object.keys(entry).forEach(key => {
      if (ignoredKeys.includes(key) || addedKeys.has(key)) return;
      const val = entry[key];
      if (val === undefined || val === null || String(val).trim() === '') return;

      // 🚀 BUG FIX: Filter out legacy duplicate 'password' / 'username' / 'url' on non-Login types
      if (!schemaObj[key] && ['password', 'username', 'url'].includes(key) && TYPE_SCHEMAS[entry.type]) {
        return;
      }

      const fallbackLabel = key.replace(/([A-Z])/g, ' $1').replace(/^./, str => str.toUpperCase());
      const secureFlag = isSensitiveFieldKeyOrLabel(key, fallbackLabel);
      resultFields.push({ key, label: fallbackLabel, value: String(val), isSecure: secureFlag });
    });

    // 3. Process Custom Fields
    const cFields = (entry.customFields || [])
      .filter(cf => cf && cf.value && String(cf.value).trim() !== '')
      .map((cf, idx) => {
        const lbl = cf.label || `Extra Field ${idx + 1}`;
        return {
          key: cf.id || `cf_${idx}`,
          label: lbl,
          value: String(cf.value),
          isSecure: isSensitiveFieldKeyOrLabel(cf.id, lbl)
        };
      });

    // 4. Extract Notes to place at the very bottom
    const notesVal = entry.notes && String(entry.notes).trim() !== '' ? String(entry.notes).trim() : '';

    const anySecure = resultFields.some(f => f.isSecure) || cFields.some(f => f.isSecure);

    return {
      orderedMainFields: resultFields,
      validCustomFields: cFields,
      notesFieldValue: notesVal,
      hasAnySecureField: anySecure
    };
  }, [entry, dynamicSchema]);

  if (!entry) return null;

  const handleCopySuccess = async (label, isError = false) => {
    if (isError) {
      triggerToast(label);
      return;
    }
    triggerToast(`${label} copied securely`);
    await logActivity('Vault', 'FIELD_COPIED', `Copied ${label} from "${entry.title || 'Record'}".`, 'WORKFLOW');
  };

  const handleShareRecord = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      const auth = await LocalAuthentication.authenticateAsync({ 
        promptMessage: 'Authenticate to share record details', 
        fallbackLabel: 'Use PIN' 
      });
      if (!auth.success) {
        triggerToast('Authentication failed');
        return;
      }
    } catch (e) {
      return;
    }

    let shareText = `🛡️ SAFELOCKER RECORD\n📌 ${entry.title} (${entry.type})\n-------------------------\n`;
    orderedMainFields.forEach(f => { shareText += `• ${f.label}: ${f.value}\n`; });
    validCustomFields.forEach(cf => { shareText += `• ${cf.label}: ${cf.value}\n`; });
    if (notesFieldValue) shareText += `• Notes: ${notesFieldValue}\n`;

    try {
      global.ignoreBackgroundLock = true;
      await Share.share({ message: shareText });
      await logActivity('Vault', 'ENTRY_SHARED', `Shared record "${entry.title}" externally.`, 'IMPORTANT');
      setTimeout(() => { global.ignoreBackgroundLock = false; }, 1500);
    } catch (e) {
      global.ignoreBackgroundLock = false;
    }
  };

  const handleDeleteRecord = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    showAppAlert("Delete Record?", `Are you sure you want to permanently delete "${entry.title}"?`, [
      { text: "Cancel", style: "cancel" }, 
      { text: "Delete", style: "destructive", onPress: async () => {
          try {
            // Delete attached encrypted .vault files from storage
            if (entry.attachments && entry.attachments.length > 0) {
              for (let att of entry.attachments) {
                if (att.path) await FileSystem.deleteAsync(att.path, { idempotent: true }).catch(() => {});
                if (att.thumbPath) await FileSystem.deleteAsync(att.thumbPath, { idempotent: true }).catch(() => {});
              }
            }

            const db = getDB();
            if (db) {
              try { db.runSync('DELETE FROM entries WHERE id = ?', [entry.id]); } catch (e) {}
            }

            const currentData = await getVaultData() || [];
            const newData = currentData.filter(item => String(item.id) !== String(entry.id));
            await saveVaultData(newData);
            await logActivity('Vault', 'ENTRY_DELETED', `Deleted ${entry.type} record "${entry.title}".`, 'CRITICAL');
            DeviceEventEmitter.emit('REFRESH_VAULT');
            navigation.goBack();
          } catch (e) {
            showAppAlert("Error", "Could not delete record.");
          }
      }}
    ]);
  };

  const manageMemoryWindow = async (targetIndex = 0) => {
    if (!entry.attachments || entry.attachments.length === 0) return;

        const currentAtt = entry.attachments[targetIndex];
    if (currentAtt && !decryptedImagesMap[currentAtt.id]) {
      const uri = await loadSecureImage(currentAtt.path);
      if (uri) setDecryptedImagesMap(prev => ({ ...prev, [currentAtt.id]: uri }));
    }

    for (let att of entry.attachments) {
      if (att.id !== currentAtt?.id && !decryptedImagesMap[att.id]) {
        await new Promise(resolve => setTimeout(resolve, 40));
        const uri = await loadSecureImage(att.path);
        if (uri) setDecryptedImagesMap(prev => ({ ...prev, [att.id]: uri }));
      }
    }
  };

  const handleOpenViewer = (startIndex = 0) => {
    if (!entry.attachments || entry.attachments.length === 0 || viewerVisible) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    setCurrentImageIndex(startIndex);
    setViewerVisible(true);

    setTimeout(() => {
      if (viewerFlatListRef.current && startIndex > 0) {
        viewerFlatListRef.current.scrollToOffset({ offset: startIndex * width, animated: false });
      }
      manageMemoryWindow(startIndex);
    }, 50);
  };

  const handleCloseViewer = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setViewerVisible(false); 
    setMenuVisible(false); 
    setInfoVisible(false);
    setTimeout(() => setDecryptedImagesMap({}), 150);
    setCurrentImageIndex(0);
  };

  const processExport = async (actionType) => {
    try {
      const currentAttId = entry.attachments[currentImageIndex]?.id;
      const currentImgUri = decryptedImagesMap[currentAttId];
      if (!currentImgUri) throw new Error("Image is still decrypting, please wait a moment.");

      const base64Code = currentImgUri.split(',')[1];
      if (!base64Code) throw new Error("Invalid image format.");

      const tempFile = FileSystem.cacheDirectory + `share_temp_Attachment_${Date.now()}.jpg`;
      await FileSystem.writeAsStringAsync(tempFile, base64Code, { encoding: FileSystem.EncodingType.Base64 });
      
      global.ignoreBackgroundLock = true;
      if (actionType === 'share') {
         await Sharing.shareAsync(tempFile, { mimeType: 'image/jpeg', dialogTitle: 'Share Attachment' });
         await logActivity('Vault', 'ATTACHMENT_SHARED', `Shared an image attachment from "${entry.title}".`, 'IMPORTANT');
      } else if (actionType === 'save') {
         const { status } = await MediaLibrary.requestPermissionsAsync(true);
         if (status !== 'granted') { 
           global.ignoreBackgroundLock = false;
           showAppAlert("Permission Denied", "Gallery access is required to save images."); 
           return; 
         }
         await MediaLibrary.saveToLibraryAsync(tempFile);
         await logActivity('Vault', 'ATTACHMENT_SAVED', `Saved an image attachment from "${entry.title}" to Gallery.`, 'WORKFLOW');
         showAppAlert("Saved to Gallery", "Image saved to your phone's gallery.");
      }
      setTimeout(() => { global.ignoreBackgroundLock = false; }, 1500);
      await FileSystem.deleteAsync(tempFile, { idempotent: true }).catch(() => {});
    } catch (e) { 
      global.ignoreBackgroundLock = false;
      showAppAlert("Export Error", e.message || "Failed to export image."); 
    }
  };

  const handleShare = () => {
    setMenuVisible(false); 
    setTimeout(() => {
      showAppAlert("Share Image", "Sharing creates a temporary decrypted copy of this image.", [
        { text: "Cancel", style: "cancel" }, 
        { text: "Share", onPress: () => processExport('share') }
      ]);
    }, 350);
  };

  const handleSaveToGallery = () => {
    setMenuVisible(false); 
    setTimeout(() => {
      showAppAlert("Save to Gallery", "Saving will place an unencrypted copy in your phone gallery.", [
        { text: "Cancel", style: "cancel" }, 
        { text: "Save", onPress: () => processExport('save') }
      ]);
    }, 350);
  };

  const handleDeleteImage = () => {
    setMenuVisible(false); 
    setTimeout(() => {
      showAppAlert("Delete this image?", "Only this attachment will be removed. Your record will remain safe.", [
        { text: "Cancel", style: "cancel" }, 
        { text: "Delete", style: "destructive", onPress: async () => {
            const targetAtt = entry.attachments[currentImageIndex];
            if (targetAtt?.path) await FileSystem.deleteAsync(targetAtt.path, { idempotent: true }).catch(() => {});
            if (targetAtt?.thumbPath) await FileSystem.deleteAsync(targetAtt.thumbPath, { idempotent: true }).catch(() => {});

            const newAttachments = entry.attachments.filter(a => a.id !== targetAtt?.id);
            
            const currentData = await getVaultData() || [];
            const updatedData = currentData.map(item => String(item.id) === String(entry.id) ? { ...item, attachments: newAttachments } : item);
            await saveVaultData(updatedData);
            await logActivity('Vault', 'ATTACHMENT_DELETED', `Deleted an image attachment from "${entry.title}".`, 'IMPORTANT');
            DeviceEventEmitter.emit('REFRESH_VAULT');
            
            setEntry(prev => ({ ...prev, attachments: newAttachments }));
            if (newAttachments.length === 0) {
              handleCloseViewer();
            } else {
              const nextIdx = currentImageIndex >= newAttachments.length ? newAttachments.length - 1 : currentImageIndex;
              setCurrentImageIndex(nextIdx);
              manageMemoryWindow(nextIdx);
            }
        }}
      ]);
    }, 350);
  };

  const formatDate = (dateString) => {
    if (!dateString) return '';
    return new Date(dateString).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  };

  const totalAttSize = entry.attachments ? entry.attachments.reduce((sum, file) => sum + (file.size || 0), 0).toFixed(1) : 0;
  const currentAttIdInfo = entry.attachments?.[currentImageIndex]?.id;
  const currentAttInfo = entry.attachments?.find(a => a.id === currentAttIdInfo) || {};
  let infoFileName = "secure_image.vault";
  if (currentAttInfo.path) {
    infoFileName = currentAttInfo.path.split('/').pop();
    if (infoFileName.length > 25) infoFileName = infoFileName.substring(0, 12) + '...' + infoFileName.slice(-6);
  }

  const catVisuals = getCategoryVisuals(entry.type, isDark, primaryColor);
  const headerBadgeLabel = entry.type
    ? (String(entry.type).toLowerCase().includes('vault') ? entry.type : `${entry.type} Vault`)
    : 'SafeLocker';

  const headerPillOpacity = scrollY.interpolate({ inputRange: [45, 95], outputRange: [1, 0], extrapolate: 'clamp' });
  const headerPillTranslateY = scrollY.interpolate({ inputRange: [45, 95], outputRange: [0, -8], extrapolate: 'clamp' });
  const headerTitleOpacity = scrollY.interpolate({ inputRange: [75, 120], outputRange: [0, 1], extrapolate: 'clamp' });
  const headerTitleTranslateY = scrollY.interpolate({ inputRange: [75, 120], outputRange: [8, 0], extrapolate: 'clamp' });
  const headerDividerOpacity = scrollY.interpolate({ inputRange: [20, 60], outputRange: [0, 1], extrapolate: 'clamp' });

  const totalRenderedFields = orderedMainFields.length + validCustomFields.length + (notesFieldValue ? 1 : 0);
  let renderedCounter = 0;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: isDark ? '#020617' : '#F8FAFC' }]}>
      
      {/* 🚀 FIXED DYNAMIC HEADER WITH CATEGORY PILL & SCROLL TITLE */}
      <View style={styles.header}>
        <TouchableOpacity 
          activeOpacity={0.75}
          onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); navigation.canGoBack() ? navigation.goBack() : navigation.navigate('MainDashboard'); }} 
          style={[styles.roundBtn, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1 }]}
        >
          <Feather name="arrow-left" size={20} color={isDark ? '#F8FAFC' : '#0F172A'} />
        </TouchableOpacity>

        <View style={styles.headerCenterBox}>
          <Animated.View
            pointerEvents="none"
            style={[
              styles.headerCategoryPill,
              {
                backgroundColor: catVisuals.bg,
                borderColor: catVisuals.color + '35',
                opacity: headerPillOpacity,
                transform: [{ translateY: headerPillTranslateY }]
              }
            ]}
          >
            <Feather name={catVisuals.icon} size={13} color={catVisuals.color} />
            <Text numberOfLines={1} style={[styles.headerCategoryText, { color: catVisuals.color }]}>
              {headerBadgeLabel}
            </Text>
          </Animated.View>

          <Animated.View
            pointerEvents="none"
            style={[
              styles.headerScrollBox,
              {
                opacity: headerTitleOpacity,
                transform: [{ translateY: headerTitleTranslateY }]
              }
            ]}
          >
            <Text numberOfLines={1} style={[styles.headerScrollTitle, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>
              {entry.title}
            </Text>
            <Text numberOfLines={1} style={[styles.headerScrollSub, { color: isDark ? '#94A3B8' : '#64748B' }]}>
              {entry.type || 'Custom'} • Encrypted
            </Text>
          </Animated.View>
        </View>

        <View style={{ flexDirection: 'row', gap: 10 }}>
          <TouchableOpacity 
            activeOpacity={0.75}
            onPress={handleShareRecord} 
            style={[styles.roundBtn, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1 }]}
          >
            <Feather name="share-2" size={17} color={isDark ? '#F8FAFC' : '#0F172A'} />
          </TouchableOpacity>
          <TouchableOpacity 
            activeOpacity={0.8}
            onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); navigation.navigate('Form', { type: entry.type, editEntry: entry }); }} 
            style={[styles.roundBtn, { backgroundColor: primaryColor, borderColor: primaryColor, borderWidth: 1 }]}
          >
            <Feather name="edit-2" size={17} color="#FFFFFF" />
          </TouchableOpacity>
        </View>

        <Animated.View
          pointerEvents="none"
          style={[
            styles.headerDivider,
            {
              backgroundColor: isDark ? '#1E293B' : '#E2E8F0',
              opacity: headerDividerOpacity
            }
          ]}
        />
      </View>

      <Animated.ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={Animated.event(
          [{ nativeEvent: { contentOffset: { y: scrollY } } }],
          { useNativeDriver: true }
        )}
      >
        
        {/* 👑 PREMIUM HERO TITLE SECTION */}
        <View style={styles.titleSection}>
          <View style={[styles.heroIconRing, { backgroundColor: catVisuals.bg, borderColor: catVisuals.color + '30' }]}>
            <Feather name={catVisuals.icon} size={28} color={catVisuals.color} />
          </View>
          <Text style={[styles.mainTitle, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>{entry.title}</Text>
          
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 }}>
            <View style={[styles.badgeContainer, { backgroundColor: primaryColor + '15' }]}>
              <Text style={[styles.typeBadge, { color: primaryColor }]}>{(entry.type || 'CUSTOM').toUpperCase()} RECORD</Text>
            </View>

            {hasAnySecureField && (
              <TouchableOpacity 
                onPress={() => { Haptics.selectionAsync(); setForceRevealAll(!forceRevealAll); }} 
                style={[styles.revealAllPill, { backgroundColor: isDark ? '#1E293B' : '#E2E8F0' }]}
              >
                <Feather name={forceRevealAll ? "eye-off" : "eye"} size={12} color={isDark ? '#F8FAFC' : '#0F172A'} style={{ marginRight: 5 }} />
                <Text style={{ fontSize: 11, fontWeight: '800', color: isDark ? '#F8FAFC' : '#0F172A' }}>
                  {forceRevealAll ? 'Hide All' : 'Reveal All'}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* 📋 MAIN FIELDS + CUSTOM FIELDS + NOTES (ALWAYS LAST) */}
        <View style={[styles.card, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1 }]}>
          
          {/* 1. Standard Schema Fields */}
          {orderedMainFields.map((item) => {
            renderedCounter++;
            const isLastItem = renderedCounter === totalRenderedFields && (!entry.attachments || entry.attachments.length === 0);
            return (
              <DetailField 
                key={item.key} 
                label={item.label} 
                value={item.value} 
                isSecure={item.isSecure} 
                forceRevealAll={forceRevealAll}
                isDark={isDark} 
                themeColors={themeColors} 
                isLast={isLastItem} 
                onCopySuccess={handleCopySuccess} 
              />
            );
          })}

          {/* 2. Extra Custom Fields */}
          {validCustomFields.map((cf) => {
            renderedCounter++;
            const isLastItem = renderedCounter === totalRenderedFields && (!entry.attachments || entry.attachments.length === 0);
            return (
              <DetailField 
                key={cf.key} 
                label={cf.label} 
                value={cf.value} 
                isSecure={cf.isSecure} 
                forceRevealAll={forceRevealAll}
                isDark={isDark} 
                themeColors={themeColors} 
                isLast={isLastItem} 
                onCopySuccess={handleCopySuccess} 
              />
            );
          })}

          {/* 3. 🚀 NOTES FIELD ALWAYS AT THE VERY BOTTOM */}
          {notesFieldValue !== '' && (
            <DetailField 
              key="notes_bottom_field" 
              label="Notes" 
              value={notesFieldValue} 
              isSecure={false} 
              isNotes={true}
              isFirst={orderedMainFields.length === 0 && validCustomFields.length === 0}
              forceRevealAll={forceRevealAll}
              isDark={isDark} 
              themeColors={themeColors} 
              isLast={(!entry.attachments || entry.attachments.length === 0)} 
              onCopySuccess={handleCopySuccess} 
            />
          )}
          
          {/* 4. 🖼️ UPGRADED INTERACTIVE ATTACHMENTS GALLERY */}
          {entry.attachments && entry.attachments.length > 0 && (
            <View style={[styles.attachmentSectionBox, { backgroundColor: isDark ? '#162032' : '#F8FAFC', borderColor: isDark ? '#1E293B' : '#E2E8F0' }]}>
              <TouchableOpacity onPress={() => handleOpenViewer(0)} activeOpacity={0.8} style={styles.attachmentHeaderRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <View style={[styles.attachmentMiniIcon, { backgroundColor: primaryColor + '20' }]}>
                    <Feather name="image" size={15} color={primaryColor} />
                  </View>
                  <View>
                    <Text style={{ fontSize: 12, fontWeight: '800', color: isDark ? '#F8FAFC' : '#0F172A', letterSpacing: 0.6 }}>
                      ENCRYPTED ATTACHMENTS
                    </Text>
                    <Text style={{ fontSize: 11, fontWeight: '600', color: isDark ? '#94A3B8' : '#64748B', marginTop: 1 }}>
                      {entry.attachments.length} {entry.attachments.length === 1 ? 'Photo' : 'Photos'} • {totalAttSize} MB • Tap to zoom
                    </Text>
                  </View>
                </View>
                <View style={[styles.viewAllPill, { backgroundColor: primaryColor + '15' }]}>
                  <Text style={{ fontSize: 11, fontWeight: '800', color: primaryColor }}>View</Text>
                  <Feather name="chevron-right" size={14} color={primaryColor} />
                </View>
              </TouchableOpacity>

              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingTop: 12 }}>
                {entry.attachments.map((att, idx) => {
                  const thumbUri = thumbnailsMap[att.id];
                  return (
                    <TouchableOpacity 
                      key={att.id || idx} 
                      activeOpacity={0.85} 
                      onPress={() => handleOpenViewer(idx)}
                      style={[styles.thumbStripItem, { borderColor: isDark ? '#334155' : '#E2E8F0', backgroundColor: isDark ? '#0F172A' : '#E2E8F0' }]}
                    >
                      {thumbUri ? (
                        <Image source={{ uri: thumbUri }} style={styles.thumbStripImg} />
                      ) : (
                        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
                          <ActivityIndicator size="small" color={primaryColor} />
                        </View>
                      )}
                      <View style={styles.thumbIndexBadge}>
                        <Text style={{ color: '#FFF', fontSize: 9, fontWeight: '800' }}>{idx + 1}</Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          )}
        </View>

        {(entry.updatedAt || entry.date) && (
          <View style={styles.metadataContainer}>
            <View style={[styles.securityPill, { backgroundColor: isDark ? 'rgba(16, 185, 129, 0.08)' : 'rgba(16, 185, 129, 0.07)', borderColor: 'rgba(16, 185, 129, 0.22)' }]}>
              <Feather name="shield" size={13} color="#10B981" style={{ marginRight: 6 }} />
              <Text style={[styles.metadataText, { color: isDark ? '#94A3B8' : '#64748B' }]}>
                AES-256 Encrypted • Updated {formatDate(entry.updatedAt || entry.date)}
              </Text>
            </View>
          </View>
        )}

        <TouchableOpacity onPress={handleDeleteRecord} activeOpacity={0.7} style={[styles.deleteBtn, { backgroundColor: isDark ? '#450A0A' : '#FEF2F2', borderColor: isDark ? '#7F1D1D' : '#FCA5A5', borderWidth: 1 }]}>
          <Feather name="trash-2" size={18} color="#EF4444" style={{ marginRight: 8 }} />
          <Text style={styles.deleteBtnText}>Delete Record</Text>
        </TouchableOpacity>
      </Animated.ScrollView>

      <Animated.View style={[styles.premiumToast, { transform: [{ translateY: toastTranslateY }], opacity: toastOpacity }]} pointerEvents="none">
        <Feather name="check-circle" size={18} color="#10B981" style={{ marginRight: 10 }} />
        <Text style={styles.toastText}>{toastMessage}</Text>
      </Animated.View>

      {/* 🖼️ FULL SCREEN SECURE ZOOM VIEWER */}
      <Modal visible={viewerVisible} transparent animationType="fade" statusBarTranslucent onRequestClose={handleCloseViewer}>
        <View style={styles.viewerContainer}>
          
          <View style={styles.viewerHeader}>
            <TouchableOpacity onPress={handleCloseViewer} style={styles.viewerIconBtn}><Feather name="arrow-left" size={24} color="#FFF" /></TouchableOpacity>
            <Text style={styles.viewerTitle}>Attachment {currentImageIndex + 1} of {entry.attachments?.length || 1}</Text>
            <TouchableOpacity onPress={() => setMenuVisible(true)} style={styles.viewerIconBtn}><Feather name="more-vertical" size={24} color="#FFF" /></TouchableOpacity>
          </View>

          <FlatList
            ref={viewerFlatListRef}
            data={entry.attachments || []}
            keyExtractor={(item, idx) => item.id || String(idx)}
            horizontal 
            pagingEnabled 
            showsHorizontalScrollIndicator={false}
            scrollEventThrottle={16}
            getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
            onMomentumScrollEnd={(event) => {
              const scrollPosition = event.nativeEvent.contentOffset.x;
              const newIndex = Math.round(scrollPosition / width);
              if (newIndex !== currentImageIndex && newIndex >= 0 && newIndex < (entry.attachments?.length || 1)) {
                setCurrentImageIndex(newIndex);
                Haptics.selectionAsync();
                manageMemoryWindow(newIndex);
              }
            }}
            renderItem={({ item }) => {
              const imageUri = decryptedImagesMap[item.id];
              const fallbackThumb = thumbnailsMap[item.id];
              return (
                <View style={{ width, height, justifyContent: 'center' }}>
                  {imageUri ? (
                    <View style={{ flex: 1, width }}>
                      <PremiumZoomViewer uri={imageUri} onDismiss={handleCloseViewer} />
                    </View>
                  ) : (
                    <View style={{ width, height, justifyContent: 'center', alignItems: 'center' }}>
                      {fallbackThumb ? (
                        <Image source={{ uri: fallbackThumb }} style={{ width, height, resizeMode: 'contain', opacity: 0.5 }} blurRadius={10} />
                      ) : null}
                      <ActivityIndicator size="large" color={primaryColor} style={{ position: 'absolute' }} />
                    </View>
                  )}
                </View>
              );
            }}
          />

          <View style={styles.viewerFooter}>
             <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6, justifyContent: 'center' }}>
               {(entry.attachments || []).map((_, idx) => (
                 <View key={idx} style={{ width: idx === currentImageIndex ? 16 : 6, height: 6, borderRadius: 3, backgroundColor: idx === currentImageIndex ? '#FFF' : 'rgba(255,255,255,0.35)' }} />
               ))}
             </View>
             <Text style={styles.viewerFooterText}>{currentImageIndex + 1} / {entry.attachments?.length || 1}</Text>
          </View>

          <Modal visible={menuVisible} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setMenuVisible(false)}>
             <TouchableOpacity activeOpacity={1} onPress={() => setMenuVisible(false)} style={styles.menuOverlay}>
                <View style={[styles.menuBox, { backgroundColor: isDark ? '#1E293B' : '#FFFFFF' }]}>
                   <TouchableOpacity onPress={() => { setMenuVisible(false); setTimeout(() => setInfoVisible(true), 350); }} style={styles.menuItem}><Feather name="info" size={20} color={isDark ? '#F8FAFC' : '#0F172A'} /><Text style={[styles.menuText, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>Image Information</Text></TouchableOpacity>
                   <TouchableOpacity onPress={handleSaveToGallery} style={styles.menuItem}><Feather name="download" size={20} color={isDark ? '#F8FAFC' : '#0F172A'} /><Text style={[styles.menuText, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>Save to Gallery</Text></TouchableOpacity>
                   <TouchableOpacity onPress={handleShare} style={styles.menuItem}><Feather name="share-2" size={20} color={isDark ? '#F8FAFC' : '#0F172A'} /><Text style={[styles.menuText, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>Share Image</Text></TouchableOpacity>
                   <View style={{ height: 1, backgroundColor: isDark ? '#334155' : '#E2E8F0', marginVertical: 4 }} />
                   <TouchableOpacity onPress={handleDeleteImage} style={styles.menuItem}><Feather name="trash-2" size={20} color="#EF4444" /><Text style={[styles.menuText, { color: '#EF4444' }]}>Delete Image</Text></TouchableOpacity>
                </View>
             </TouchableOpacity>
          </Modal>

          <Modal visible={infoVisible} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setInfoVisible(false)}>
             <View style={[styles.menuOverlay, { justifyContent: 'center', alignItems: 'center' }]}>
                <View style={[styles.menuBox, { width: '86%', borderRadius: 28, padding: 24, alignItems: 'center', marginTop: 0, marginRight: 0, backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderWidth: 1, borderColor: isDark ? '#1E293B' : '#E2E8F0' }]}>
                   <Feather name="shield" size={32} color={primaryColor} style={{ marginBottom: 16 }} />
                   <Text style={{ fontSize: 18, fontWeight: '800', marginBottom: 24, color: isDark ? '#F8FAFC' : '#0F172A' }}>Image Information</Text>
                   <View style={{ width: '100%', gap: 14 }}>
                     <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={{ color: '#94A3B8', fontWeight: '600' }}>Record Name</Text><Text style={{ fontWeight: '700', color: isDark ? '#F8FAFC' : '#0F172A' }}>{entry.title}</Text></View>
                     <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={{ color: '#94A3B8', fontWeight: '600' }}>Encrypted File</Text><Text style={{ fontWeight: '700', color: isDark ? '#F8FAFC' : '#0F172A' }}>{infoFileName}</Text></View>
                     <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={{ color: '#94A3B8', fontWeight: '600' }}>Size</Text><Text style={{ fontWeight: '700', color: isDark ? '#F8FAFC' : '#0F172A' }}>{currentAttInfo?.size || 0.2} MB</Text></View>
                     <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={{ color: '#94A3B8', fontWeight: '600' }}>Added Date</Text><Text style={{ fontWeight: '700', color: isDark ? '#F8FAFC' : '#0F172A' }}>{formatDate(entry.date).split(',')[0]}</Text></View>
                     <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={{ color: '#94A3B8', fontWeight: '600' }}>Encryption</Text><Text style={{ color: '#10B981', fontWeight: '800' }}>AES-256 Vault</Text></View>
                   </View>
                   <TouchableOpacity onPress={() => setInfoVisible(false)} style={{ marginTop: 28, backgroundColor: primaryColor, width: '100%', paddingVertical: 14, borderRadius: 14, alignItems: 'center' }}><Text style={{ fontWeight: '800', fontSize: 16, color: '#FFFFFF' }}>Close</Text></TouchableOpacity>
                </View>
             </View>
          </Modal>

        </View>
      </Modal>

    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 10, paddingBottom: 12, position: 'relative' },
  roundBtn: { width: 42, height: 42, borderRadius: 14, justifyContent: 'center', alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.05, shadowRadius: 8, elevation: 2 },
  headerCenterBox: { flex: 1, height: 42, marginHorizontal: 12, justifyContent: 'center', alignItems: 'flex-start' },
  headerCategoryPill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 12, borderWidth: 1, maxWidth: '100%' },
  headerCategoryText: { fontSize: 12.5, fontWeight: '800', letterSpacing: 0.3, flexShrink: 1 },
  headerScrollBox: { position: 'absolute', left: 0, right: 0, justifyContent: 'center' },
  headerScrollTitle: { fontSize: 16, fontWeight: '800', letterSpacing: -0.2 },
  headerScrollSub: { fontSize: 11, fontWeight: '600', marginTop: 1 },
  headerDivider: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 1 },
  scrollContent: { paddingHorizontal: 20, paddingBottom: 40 },
  
  titleSection: { alignItems: 'center', marginBottom: 22, marginTop: 8 },
  heroIconRing: { width: 64, height: 64, borderRadius: 22, borderWidth: 1, justifyContent: 'center', alignItems: 'center', marginBottom: 14 },
  mainTitle: { fontSize: 26, fontWeight: '900', textAlign: 'center', marginBottom: 8, letterSpacing: -0.4, paddingHorizontal: 16 },
  badgeContainer: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10 },
  typeBadge: { fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  revealAllPill: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10 },

  card: { borderRadius: 28, padding: 22, shadowColor: '#000', shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.05, shadowRadius: 18, elevation: 3, marginBottom: 18 },
  fieldContainer: { paddingVertical: 15 },
  notesFieldBox: { marginTop: 12, padding: 16, borderRadius: 18, borderWidth: 1 },
  fieldLabel: { fontSize: 11, fontWeight: '800', marginBottom: 7, letterSpacing: 1, textTransform: 'uppercase' },
  fieldRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  fieldValue: { flex: 1, fontSize: 16.5, fontWeight: '700', marginRight: 12, letterSpacing: 0.25, fontVariant: ['tabular-nums'] },
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  iconBtn: { width: 38, height: 38, borderRadius: 12, borderWidth: 1, justifyContent: 'center', alignItems: 'center' },

  attachmentSectionBox: { padding: 14, borderRadius: 20, borderWidth: 1, marginTop: 14 },
  attachmentHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  attachmentMiniIcon: { width: 34, height: 34, borderRadius: 10, justifyContent: 'center', alignItems: 'center', marginRight: 10 },
  viewAllPill: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 100, gap: 2 },
  thumbStripItem: { width: 72, height: 72, borderRadius: 14, borderWidth: 1, overflow: 'hidden' },
  thumbStripImg: { width: '100%', height: '100%', resizeMode: 'cover' },
  thumbIndexBadge: { position: 'absolute', bottom: 4, right: 4, backgroundColor: 'rgba(0,0,0,0.65)', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },

  metadataContainer: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginBottom: 20 },
  securityPill: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 7, borderRadius: 100, borderWidth: 1 },
  metadataText: { fontSize: 11.5, fontWeight: '700', letterSpacing: 0.2 },
  deleteBtn: { flexDirection: 'row', paddingVertical: 16, borderRadius: 20, justifyContent: 'center', alignItems: 'center', marginBottom: 20 },
  deleteBtnText: { color: '#EF4444', fontSize: 15.5, fontWeight: '800', letterSpacing: 0.3 },
  premiumToast: { position: 'absolute', bottom: 44, left: 20, right: 20, flexDirection: 'row', alignItems: 'center', backgroundColor: '#0F172A', paddingHorizontal: 18, paddingVertical: 14, borderRadius: 20, shadowColor: '#000', shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.3, shadowRadius: 20, elevation: 15, borderWidth: 1, borderColor: '#1E293B' },
  toastText: { flex: 1, flexShrink: 1, color: '#FFF', fontSize: 13.5, fontWeight: '800' },

  viewerContainer: { flex: 1, backgroundColor: '#000' },
  viewerHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: Platform.OS === 'ios' ? 54 : (StatusBar.currentHeight || 24) + 12, paddingBottom: 12, paddingHorizontal: 16, backgroundColor: 'rgba(0,0,0,0.5)', zIndex: 10, position: 'absolute', width: '100%', top: 0 },
  viewerIconBtn: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
  viewerTitle: { color: '#FFF', fontSize: 16, fontWeight: '800', letterSpacing: 0.5 },
  viewerFooter: { position: 'absolute', bottom: Platform.OS === 'ios' ? 60 : 40, alignSelf: 'center', backgroundColor: 'rgba(15, 23, 42, 0.85)', paddingHorizontal: 24, paddingVertical: 10, borderRadius: 100 },
  viewerFooterText: { color: '#FFF', fontSize: 13, fontWeight: '800', letterSpacing: 1, textAlign: 'center' },
  menuOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-start', alignItems: 'flex-end', padding: 20 },
  menuBox: { width: 240, borderRadius: 20, padding: 10, shadowColor: '#000', shadowOffset: {width: 0, height: 10}, shadowOpacity: 0.3, shadowRadius: 20, elevation: 15, marginTop: Platform.OS === 'ios' ? 80 : 60, marginRight: 6 },
  menuItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: 13, paddingHorizontal: 14, gap: 12 },
  menuText: { fontSize: 15, fontWeight: '700' }
});