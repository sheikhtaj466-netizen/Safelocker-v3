// File: src/screens/FormScreen.js
import React, { useState, useEffect, useContext, useRef, useCallback } from 'react';
import { 
  View, Text, StyleSheet, TextInput, TouchableOpacity, AppState,
  ScrollView, KeyboardAvoidingView, Platform, Pressable, ActivityIndicator, Keyboard, Image, DeviceEventEmitter
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import CryptoJS from 'crypto-js';
import * as ImagePicker from 'expo-image-picker';
import * as Clipboard from 'expo-clipboard';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Polyfill for random generation
if (!CryptoJS.lib.WordArray.random_polyfilled) {
  CryptoJS.lib.WordArray.random = function (nBytes) {
    const words = [];
    for (let i = 0; i < nBytes; i += 4) { words.push((Math.random() * 0x100000000) | 0); }
    return CryptoJS.lib.WordArray.create(words, nBytes);
  };
  CryptoJS.lib.WordArray.random_polyfilled = true;
}

import { 
  getVaultData, saveVaultData, logActivity, getCustomTypes, 
  processSecureAttachments, loadSecureImage, ensureVaultKey 
} from '../utils/storage';
import { ThemeContext } from '../ThemeContext';
import { showAppAlert } from '../components/AppAlertModal';

const FORM_DRAFT_KEY = 'SAFELOCKER_FORM_DRAFT_V3';

const buildFormSnapshot = (data = {}, cFields = [], atts = [], entryType = '') => {
  const ignoreKeys = new Set([
    'id', 'type', 'createdAt', 'updatedAt', 'customFields', 'attachments',
    'isFavorite', 'is_decoy', 'isDecoy', 'folderId', 'order',
    ...(entryType === 'Travel' ? [] : ['date'])
  ]);
  const fields = {};
  Object.keys(data || {}).sort().forEach((k) => {
    if (ignoreKeys.has(k)) return;
    const val = data[k] !== undefined && data[k] !== null ? String(data[k]).trim() : '';
    if (val !== '') fields[k] = val;
  });
  const cleanedCustom = (cFields || [])
    .filter((cf) => (cf?.label || '').trim() !== '' || (cf?.value || '').trim() !== '')
    .map((cf) => ({ l: (cf.label || '').trim(), v: (cf.value || '').trim() }));
  const cleanedAtts = (atts || []).map((a) => a?.id || a?.path || a?.uri || '');
  return JSON.stringify({ fields, customFields: cleanedCustom, attachments: cleanedAtts });
};

const TYPE_SCHEMAS = {
  'Login': [{ key: 'title', label: 'Title *', placeholder: 'e.g. Google, Instagram', autoCapitalize: 'words' }, { key: 'username', label: 'Username/Email', placeholder: 'Enter email or username' }, { key: 'password', label: 'Password', placeholder: 'Enter password', isSecure: true, autoCapitalize: 'none' }, { key: 'twoFactor', label: '2FA Backup Codes', placeholder: 'Enter numerical backup codes', autoCapitalize: 'none' }, { key: 'url', label: 'Website (Optional)', placeholder: 'https://...', autoCapitalize: 'none' }, { key: 'notes', label: 'Notes', placeholder: 'Add any extra details...', multiline: true, bigArea: true }],
  'Card': [{ key: 'title', label: 'Title *', placeholder: 'e.g. SBI Platinum Debit Card', autoCapitalize: 'words' }, { key: 'cardHolder', label: 'Card Holder Name', placeholder: 'Name on card', autoCapitalize: 'words' }, { key: 'cardNumber', label: 'Card Number', placeholder: '1234 5678 9012 3456', keyboardType: 'numeric', maxLength: 19 }, { key: 'Card PIN', label: 'Card PIN', placeholder: '****', isSecure: true, maxLength: 6 }, { key: 'expiry', label: 'Expiry Date (MM/YY)', placeholder: 'MM/YY', maxLength: 5 }, { key: 'cvv', label: 'CVV', placeholder: '***', isSecure: true, maxLength: 4 }, { key: 'bankName', label: 'Issuing Bank', placeholder: 'e.g. HDFC Bank', autoCapitalize: 'words' }, { key: 'notes', label: 'Notes', placeholder: 'PIN or other details...', multiline: true, bigArea: true }],
  'Bank': [{ key: 'title', label: 'Title *', placeholder: 'e.g. HDFC Savings Account', autoCapitalize: 'words' }, { key: 'accHolder', label: 'Account Holder Name', placeholder: 'Enter full name', autoCapitalize: 'words' }, { key: 'accNumber', label: 'Account Number', placeholder: 'Enter account number', isSecure: true, keyboardType: 'numeric' }, { key: 'ifsc', label: 'IFSC Code', placeholder: 'e.g. HDFC0001234', autoCapitalize: 'characters', maxLength: 11 }, { key: 'bankName', label: 'Bank Name', placeholder: 'Enter bank name', autoCapitalize: 'words' }, { key: 'branch', label: 'Branch Name (Optional)', placeholder: 'e.g. Ramagundam', autoCapitalize: 'words' }, { key: 'upi', label: 'UPI ID (Optional)', placeholder: 'name@bank', autoCapitalize: 'none' }, { key: 'notes', label: 'Notes', placeholder: 'Extra details...', multiline: true, bigArea: true }],
  'Wi-Fi': [{ key: 'title', label: 'Title *', placeholder: 'e.g. Home WiFi', autoCapitalize: 'words' }, { key: 'ssid', label: 'Network Name (SSID)', placeholder: 'Network name', autoCapitalize: 'none' }, { key: 'password', label: 'Password', placeholder: 'Enter WiFi password', isSecure: true, autoCapitalize: 'none' }, { key: 'security', label: 'Security Type', placeholder: 'e.g. WPA2', autoCapitalize: 'characters' }, { key: 'notes', label: 'Notes', placeholder: 'Router Admin panel details...', multiline: true, bigArea: true }],
  'Mail': [{ key: 'title', label: 'Title *', placeholder: 'e.g. Personal Gmail', autoCapitalize: 'words' }, { key: 'email', label: 'Email Address', placeholder: 'name@example.com', autoCapitalize: 'none' }, { key: 'password', label: 'Password', placeholder: 'Enter password', isSecure: true, autoCapitalize: 'none' }, { key: 'recoveryMail', label: 'Recovery Email/Phone', placeholder: 'Backup contact info', autoCapitalize: 'none' }, { key: 'backupCodes', label: 'Backup/Recovery Codes', placeholder: 'Enter 2FA backup codes here', isSecure: true, multiline: true }, { key: 'notes', label: 'Notes', placeholder: 'Security questions or extra details...', multiline: true, bigArea: true }],
  'Notes': [{ key: 'title', label: 'Title *', placeholder: 'e.g. Secret Diary, Ideas', autoCapitalize: 'words' }, { key: 'notes', label: 'Secure Note Content', placeholder: 'Write your private encrypted note here...', multiline: true, bigArea: true }],
  'Identity': [{ key: 'title', label: 'Title *', placeholder: 'e.g. PAN Card, Voter ID', autoCapitalize: 'words' }, { key: 'fullName', label: 'Full Name on ID', placeholder: 'Enter exact name', autoCapitalize: 'words' }, { key: 'idNumber', label: 'Document Number', placeholder: 'Enter ID number', isSecure: true, autoCapitalize: 'characters' }, { key: 'dob', label: 'Date of Birth', placeholder: 'DD/MM/YYYY' }, { key: 'issueDate', label: 'Issue Date', placeholder: 'DD/MM/YYYY' }, { key: 'notes', label: 'Notes', placeholder: 'Address or extra details...', multiline: true, bigArea: true }],
  'Utility': [{ key: 'title', label: 'Title *', placeholder: 'e.g. Home Electricity, Water Bill', autoCapitalize: 'words' }, { key: 'provider', label: 'Service Provider', placeholder: 'e.g. TSNPDCL', autoCapitalize: 'characters' }, { key: 'consumerNumber', label: 'Consumer/Account Number', placeholder: 'Enter number', isSecure: true }, { key: 'billingCycle', label: 'Billing Cycle', placeholder: 'e.g. Monthly' }, { key: 'notes', label: 'Notes', placeholder: 'Extra details...', multiline: true, bigArea: true }],
  'Vehicle': [{ key: 'title', label: 'Title *', placeholder: 'e.g. Bike RC, Driving License', autoCapitalize: 'words' }, { key: 'regNumber', label: 'Registration Number', placeholder: 'e.g. TS XX 1234', autoCapitalize: 'characters' }, { key: 'chassis', label: 'Chassis Number', placeholder: 'Enter chassis number', isSecure: true, autoCapitalize: 'characters' }, { key: 'engine', label: 'Engine Number', placeholder: 'Enter engine number', autoCapitalize: 'characters' }, { key: 'expiry', label: 'Expiry Date', placeholder: 'DD/MM/YYYY' }, { key: 'notes', label: 'Notes', placeholder: 'Extra details...', multiline: true, bigArea: true }],
  'Insurance': [{ key: 'title', label: 'Title *', placeholder: 'e.g. LIC Policy, Health Cover', autoCapitalize: 'words' }, { key: 'provider', label: 'Insurance Provider', placeholder: 'e.g. LIC, HDFC Ergo', autoCapitalize: 'words' }, { key: 'policyNumber', label: 'Policy Number', placeholder: 'Enter policy number', isSecure: true }, { key: 'premium', label: 'Premium Amount', placeholder: 'e.g. 5000', keyboardType: 'numeric' }, { key: 'renewalDate', label: 'Renewal Date', placeholder: 'DD/MM/YYYY' }, { key: 'notes', label: 'Notes', placeholder: 'Coverage details...', multiline: true, bigArea: true }],
  'Medical': [{ key: 'title', label: 'Title *', placeholder: 'e.g. Blood Group, Allergies', autoCapitalize: 'words' }, { key: 'bloodGroup', label: 'Blood Group', placeholder: 'e.g. O+', autoCapitalize: 'characters' }, { key: 'allergies', label: 'Allergies', placeholder: 'List any allergies', multiline: true }, { key: 'doctorName', label: 'Primary Doctor Name', placeholder: 'Dr. Name', autoCapitalize: 'words' }, { key: 'doctorContact', label: 'Doctor Contact', placeholder: 'Phone number', keyboardType: 'phone-pad' }, { key: 'notes', label: 'Notes', placeholder: 'Medical history...', multiline: true, bigArea: true }],
  'Medicines': [{ key: 'title', label: 'Title *', placeholder: 'e.g. Daily Vitamins, BP Meds', autoCapitalize: 'words' }, { key: 'medName', label: 'Medicine Name', placeholder: 'Enter medicine name', autoCapitalize: 'words' }, { key: 'dosage', label: 'Dosage', placeholder: 'e.g. 1 Tablet Morning' }, { key: 'purpose', label: 'Purpose', placeholder: 'e.g. Blood Pressure' }, { key: 'notes', label: 'Notes', placeholder: 'Side effects or instructions...', multiline: true, bigArea: true }],
  'Certificates': [{ key: 'title', label: 'Title *', placeholder: 'e.g. Inter Memo, SSC', autoCapitalize: 'words' }, { key: 'board', label: 'Board/University', placeholder: 'e.g. TOSS, Board of Int.', autoCapitalize: 'words' }, { key: 'rollNumber', label: 'Roll/Hall Ticket Number', placeholder: 'Enter number', isSecure: true, autoCapitalize: 'characters' }, { key: 'year', label: 'Year of Passing', placeholder: 'e.g. 2026', keyboardType: 'numeric' }, { key: 'notes', label: 'Notes', placeholder: 'Grade/Marks details...', multiline: true, bigArea: true }],
  'Student': [{ key: 'title', label: 'Title *', placeholder: 'e.g. College ID', autoCapitalize: 'words' }, { key: 'institute', label: 'Institute Name', placeholder: 'Enter college/school name', autoCapitalize: 'words' }, { key: 'studentId', label: 'Student ID', placeholder: 'Enter ID', isSecure: true }, { key: 'course', label: 'Course/Class', placeholder: 'e.g. B.Com Computer Applications', autoCapitalize: 'words' }, { key: 'notes', label: 'Notes', placeholder: 'Extra details...', multiline: true, bigArea: true }],
  'Passport': [{ key: 'title', label: 'Title *', placeholder: 'e.g. My Passport', autoCapitalize: 'words' }, { key: 'fullName', label: 'Full Name', placeholder: 'Exactly as on passport', autoCapitalize: 'words' }, { key: 'passportNum', label: 'Passport Number', placeholder: 'Enter number', isSecure: true, autoCapitalize: 'characters' }, { key: 'nationality', label: 'Nationality', placeholder: 'e.g. Indian', autoCapitalize: 'words' }, { key: 'expiry', label: 'Expiry Date', placeholder: 'DD/MM/YYYY' }, { key: 'notes', label: 'Notes', placeholder: 'Extra details...', multiline: true, bigArea: true }],
  'Travel': [{ key: 'title', label: 'Title *', placeholder: 'e.g. Flight to Mumbai, US Visa', autoCapitalize: 'words' }, { key: 'docType', label: 'Document Type', placeholder: 'e.g. Visa, Boarding Pass', autoCapitalize: 'words' }, { key: 'pnr', label: 'PNR / Booking Ref', placeholder: 'Enter reference code', autoCapitalize: 'characters' }, { key: 'date', label: 'Travel/Valid Date', placeholder: 'DD/MM/YYYY' }, { key: 'notes', label: 'Notes', placeholder: 'Flight details, hotel info...', multiline: true, bigArea: true }]
};

const getSmartKeyboardType = (label, key = '') => {
  const l = (label || '').toLowerCase();
  const k = (key || '').toLowerCase();
  if (l.includes('ifsc') || k.includes('ifsc')) return 'default';
  if (l.includes('name') || l.includes('holder') || l.includes('title') || l.includes('bank') || l.includes('branch') || l.includes('username')) return 'default';
  if (l.includes('email') || l.includes('mail') || k.includes('email') || k.includes('mail')) return 'email-address';
  if (l.includes('website') || l.includes('url') || l.includes('link') || k.includes('url')) return 'url';
  if (l.includes('card number') || k === 'cardnumber' || k === 'accnumber' || l.includes('pin') || l.includes('cvv') || l.includes('mobile') || l.includes('phone') || l.includes('date') || l.includes('dob') || l.includes('2fa') || l.includes('year') || l.includes('premium')) return 'numeric';
  return 'default';
};

const getSmartCapitalization = (label, key = '') => {
  const l = (label || '').toLowerCase();
  const k = (key || '').toLowerCase();
  if (l.includes('pan') || l.includes('ifsc') || l.includes('dl') || l.includes('code') || l.includes('document') || l.includes('id') || l.includes('security type') || k.includes('ifsc') || k.includes('pan')) return 'characters'; 
  if (l.includes('name') || l.includes('title') || l.includes('holder') || l.includes('bank') || l.includes('branch') || l.includes('institute') || l.includes('board')) return 'words'; 
  return 'sentences'; 
};

const checkIsDob = (label, key = '') => {
  const l = (label || '').toLowerCase();
  const k = (key || '').toLowerCase();
  return l.includes('date of birth') || l.includes('dob') || k === 'dob';
};

const checkIsExpiry = (label, key = '') => {
  const l = (label || '').toLowerCase();
  const k = (key || '').toLowerCase();
  return (l.includes('expiry') && l.includes('mm/yy')) || l.includes('valid thru') || (k === 'expiry' && l.includes('mm/yy'));
};

const checkIsDate = (label, key = '') => {
  const l = (label || '').toLowerCase();
  const k = (key || '').toLowerCase();
  return (l.includes('date') || (l.includes('expiry') && !l.includes('mm/yy'))) && !checkIsDob(label, key) && !checkIsExpiry(label, key);
};

const checkIsSecure = (label, key = '') => {
  const l = (label || '').toLowerCase();
  const k = (key || '').toLowerCase();
  return l.includes('password') || l.includes('pin') || l.includes('cvv') || l.includes('secret') || l.includes('passcode');
};

const formatSmartDOB = (text, oldText = '') => {
  if (!text) return '';
  if (text.length < oldText.length && oldText.endsWith('/') && text.length === oldText.length - 1) text = text.slice(0, -1);
  let cleaned = text.replace(/[^0-9]/g, ''); 
  let formatted = '';
  if (cleaned.length > 0) {
     let day = cleaned.substring(0, 2);
     if (day.length === 2 && parseInt(day, 10) > 31) day = '31';
     formatted += day;
  }
  if (cleaned.length > 2) {
     let month = cleaned.substring(2, 4);
     if (month.length === 2 && parseInt(month, 10) > 12) month = '12';
     formatted += '/' + month;
  }
  if (cleaned.length > 4) formatted += '/' + cleaned.substring(4, 8);
  return formatted;
};

const formatSmartExpiry = (text, oldText = '') => {
  if (!text) return '';
  if (text.length < oldText.length && oldText.endsWith('/') && text.length === oldText.length - 1) text = text.slice(0, -1);
  let cleaned = text.replace(/[^0-9]/g, '');
  let formatted = '';
  if (cleaned.length > 0) {
     let month = cleaned.substring(0, 2);
     if (month.length === 2 && parseInt(month, 10) > 12) month = '12';
     if (month.length === 2 && parseInt(month, 10) === 0) month = '01';
     formatted += month;
  }
  if (cleaned.length > 2) formatted += '/' + cleaned.substring(2, 4);
  return formatted;
};

const formatCardNumber = (text) => {
  if (!text) return '';
  const cleaned = text.replace(/[^0-9]/g, '').slice(0, 16);
  return cleaned.replace(/(.{4})/g, '$1 ').trim();
};

const getPasswordStrength = (pwd) => {
  if (!pwd) return null;
  let score = 0;
  if (pwd.length >= 8) score++;
  if (pwd.length >= 12) score++;
  if (/[A-Z]/.test(pwd) && /[a-z]/.test(pwd)) score++;
  if (/[0-9]/.test(pwd)) score++;
  if (/[^A-Za-z0-9]/.test(pwd)) score++;

  if (score <= 2) return { label: 'Weak', color: '#EF4444', width: '33%' };
  if (score <= 3) return { label: 'Good', color: '#F59E0B', width: '66%' };
  return { label: 'Strong', color: '#10B981', width: '100%' };
};

// 🚀 MEMOIZED SMART INPUT: Zero-lag typing + Built-in Password Generator & Paste
const SmartInput = React.memo(({ field, value, onChangeText, isFocused, onFocusField, onBlurField, isDark, themeColors }) => {
  const [showPassword, setShowPassword] = useState(false);
  
  const isDobField = checkIsDob(field.label, field.key);
  const isExpiryField = checkIsExpiry(field.label, field.key);
  const isDateField = checkIsDate(field.label, field.key);
  const isCardNumField = field.key === 'cardNumber';
  const isPasswordField = field.key === 'password';
  const kType = field.keyboardType || getSmartKeyboardType(field.label, field.key);
  const capType = field.autoCapitalize || getSmartCapitalization(field.label, field.key);

  const handleTextChange = (text) => {
    const oldText = value || '';
    if (isDobField || isDateField) onChangeText(field.key, formatSmartDOB(text, oldText));
    else if (isExpiryField) onChangeText(field.key, formatSmartExpiry(text, oldText));
    else if (isCardNumField) onChangeText(field.key, formatCardNumber(text));
    else if (field.key === 'ifsc' || capType === 'characters') onChangeText(field.key, text.toUpperCase());
    else onChangeText(field.key, text);
  };

  const handleQuickGeneratePwd = () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const lower = 'abcdefghijkmnopqrstuvwxyz';
    const nums = '23456789';
    const syms = '!@#$%&*';
    const all = upper + lower + nums + syms;
    const pick = (set) => set.charAt(Math.floor(Math.random() * set.length));
    const arr = [pick(upper), pick(lower), pick(nums), pick(syms)];
    for (let i = 0; i < 12; i++) arr.push(pick(all));
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    onChangeText(field.key, arr.join(''));
    setShowPassword(true);
  };

  const handleQuickPaste = async () => {
    const clip = await Clipboard.getStringAsync();
    if (clip) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      handleTextChange(clip.trim());
    }
  };

  const pwdStrength = isPasswordField ? getPasswordStrength(value) : null;

  return (
    <View style={styles.inputGroup}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <Text style={[styles.label, { color: isDark ? '#94A3B8' : '#64748B', marginBottom: 0 }]}>{field.label}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {field.multiline && value?.length > 0 && (
            <Text style={{ fontSize: 11, fontWeight: '700', color: isDark ? '#64748B' : '#94A3B8' }}>{value.length} chars</Text>
          )}
          {isPasswordField && (
            <TouchableOpacity onPress={handleQuickGeneratePwd} style={[styles.miniToolPill, { backgroundColor: themeColors.primary + '18' }]}>
              <Feather name="zap" size={11} color={themeColors.primary} style={{ marginRight: 4 }} />
              <Text style={{ fontSize: 11, fontWeight: '800', color: themeColors.primary }}>Generate Strong</Text>
            </TouchableOpacity>
          )}
          {isFocused && !field.multiline && !value && (
            <TouchableOpacity onPress={handleQuickPaste} style={[styles.miniToolPill, { backgroundColor: isDark ? '#1E293B' : '#E2E8F0' }]}>
              <Feather name="clipboard" size={11} color={isDark ? '#94A3B8' : '#475569'} style={{ marginRight: 4 }} />
              <Text style={{ fontSize: 11, fontWeight: '700', color: isDark ? '#94A3B8' : '#475569' }}>Paste</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      <View style={[
        styles.inputWrapper, 
        { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0' },
        isFocused && { borderColor: themeColors.primary, borderWidth: 1.5, backgroundColor: isDark ? '#1E293B' : '#FFFFFF' },
        field.multiline && { height: field.bigArea ? 140 : 100, alignItems: 'flex-start', paddingTop: 14 }
      ]}>
        <TextInput 
          style={[styles.input, { color: isDark ? '#F8FAFC' : '#0F172A' }, field.multiline && { textAlignVertical: 'top', marginTop: Platform.OS === 'ios' ? 0 : -4 }]} 
          placeholder={(isDobField || isDateField) ? "DD/MM/YYYY" : isExpiryField ? "MM/YY" : field.placeholder} 
          placeholderTextColor={isDark ? '#475569' : '#94A3B8'} 
          value={value} 
          onChangeText={handleTextChange} 
          secureTextEntry={field.isSecure && !showPassword}
          multiline={field.multiline}
          scrollEnabled={!!field.multiline}
          nestedScrollEnabled={!!field.multiline}
          maxLength={(isDobField || isDateField) ? 10 : isExpiryField ? 5 : field.maxLength} 
          keyboardType={kType}
          autoCapitalize={capType}
          onFocus={() => onFocusField(field.key)}
          onBlur={onBlurField}
        />
        {value?.length > 0 && !field.multiline && (
          <TouchableOpacity onPress={() => onChangeText(field.key, '')} style={styles.iconBtn}>
            <Feather name="x-circle" size={17} color={isDark ? '#475569' : '#CBD5E1'} />
          </TouchableOpacity>
        )}
        {field.isSecure && (
          <TouchableOpacity onPress={() => setShowPassword(!showPassword)} style={styles.iconBtn}>
            <Feather name={showPassword ? "eye-off" : "eye"} size={20} color={isDark ? '#94A3B8' : '#64748B'} />
          </TouchableOpacity>
        )}
      </View>

      {pwdStrength && (
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6, paddingHorizontal: 4 }}>
          <View style={{ flex: 1, height: 4, backgroundColor: isDark ? '#1E293B' : '#E2E8F0', borderRadius: 2, overflow: 'hidden', marginRight: 8 }}>
            <View style={{ width: pwdStrength.width, height: '100%', backgroundColor: pwdStrength.color }} />
          </View>
          <Text style={{ fontSize: 11, fontWeight: '800', color: pwdStrength.color }}>{pwdStrength.label}</Text>
        </View>
      )}
    </View>
  );
});

// 🚀 DECRYPTED ATTACHMENT THUMBNAIL COMPONENT (Fixes blank placeholder in Edit Mode)
const AttachmentThumbnail = React.memo(({ img, idx, isDark, onRemove }) => {
  const [previewUri, setPreviewUri] = useState(img.uri || null);

  useEffect(() => {
    let isMounted = true;
    if (!img.uri && (img.thumbPath || img.path)) {
      loadSecureImage(img.thumbPath || img.path).then(decUri => {
        if (isMounted && decUri) setPreviewUri(decUri);
      });
    }
    return () => { isMounted = false; };
  }, [img]);

  return (
    <View style={{ width: 75, height: 75, borderRadius: 12, backgroundColor: isDark ? '#1E293B' : '#E2E8F0', justifyContent: 'center', alignItems: 'center' }}>
      {previewUri ? (
        <Image source={{ uri: previewUri }} style={{ width: '100%', height: '100%', borderRadius: 12 }} />
      ) : (
        <View style={{ alignItems: 'center', justifyContent: 'center' }}>
          <Feather name="lock" size={20} color="#10B981" />
          <Text style={{ fontSize: 9, fontWeight: '800', color: '#10B981', marginTop: 2 }}>ENCRYPTED</Text>
        </View>
      )}
      <TouchableOpacity onPress={() => onRemove(idx)} style={{ position: 'absolute', top: -6, right: -6, backgroundColor: '#EF4444', width: 22, height: 22, borderRadius: 11, justifyContent: 'center', alignItems: 'center', borderWidth: 2, borderColor: isDark ? '#0F172A' : '#FFFFFF' }}>
        <Feather name="x" size={12} color="#FFF" />
      </TouchableOpacity>
    </View>
  );
});

export default function FormScreen({ route, navigation }) {
  const { themeColors, isDark } = useContext(ThemeContext);
  const { type = 'Login', editEntry = null, customFields: routeCustomFields = null } = route.params || {};

  const [schema, setSchema] = useState(TYPE_SCHEMAS[type] || []);
  const [formData, setFormData] = useState(editEntry || {});
  const [focusedField, setFocusedField] = useState(null);
  const [saveState, setSaveState] = useState('idle'); 
  const [customFields, setCustomFields] = useState(editEntry?.customFields || []);
  const [attachments, setAttachments] = useState(editEntry?.attachments || []);
  const [secureVisibleMap, setSecureVisibleMap] = useState({});

  const isSavedRef = useRef(false);
  const allowLeaveRef = useRef(false);
  const isAlertOpenRef = useRef(false);
  const leftWithUnsavedRef = useRef(false);
  const initialSnapshotRef = useRef(
    buildFormSnapshot(editEntry || {}, editEntry?.customFields || [], editEntry?.attachments || [], type)
  );

  const isDirty = buildFormSnapshot(formData, customFields, attachments, type) !== initialSnapshotRef.current;

  const latestStateRef = useRef({ formData, customFields, attachments, saveState, isDirty });
  latestStateRef.current = { formData, customFields, attachments, saveState, isDirty };

  const clearEncryptedDraft = useCallback(async () => {
    try { await AsyncStorage.removeItem(FORM_DRAFT_KEY); } catch (e) {}
  }, []);

  const saveEncryptedDraft = useCallback(async () => {
    try {
      const { formData: fd, customFields: cf, attachments: atts, isDirty: dirty } = latestStateRef.current;
      if (!dirty || isSavedRef.current || allowLeaveRef.current) return;
      const activeKey = await ensureVaultKey();
      if (!activeKey) return;
      const payload = JSON.stringify({
        type: String(type),
        editEntryId: editEntry ? String(editEntry.id) : null,
        formData: fd,
        customFields: cf,
        attachments: atts,
        savedAt: Date.now()
      });
      const encrypted = CryptoJS.AES.encrypt(payload, activeKey).toString();
      await AsyncStorage.setItem(FORM_DRAFT_KEY, encrypted);
    } catch (e) {}
  }, [type, editEntry]);

  // 🛡️ 1. ACCIDENTAL BACK GUARD (Header Arrow + Android Hardware Back + Swipe Gesture)
  useEffect(() => {
    const unsubscribe = navigation.addListener('beforeRemove', (e) => {
      if (isSavedRef.current || allowLeaveRef.current || global.isSystemAutoLock) return;

      const { saveState: curSave, isDirty: dirty } = latestStateRef.current;
      if (curSave === 'loading' || curSave === 'success') {
        e.preventDefault();
        return;
      }

      if (!dirty) {
        clearEncryptedDraft();
        return;
      }

      e.preventDefault();
      if (isAlertOpenRef.current) return;
      isAlertOpenRef.current = true;
      Keyboard.dismiss();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);

      showAppAlert(
        'Discard Unsaved Changes?',
        `You have unsaved details in this ${type} entry. Going back now will permanently discard them.`,
        [
          {
            text: 'Keep Editing',
            style: 'cancel',
            onPress: () => { isAlertOpenRef.current = false; }
          },
          {
            text: 'Discard',
            style: 'destructive',
            onPress: async () => {
              isAlertOpenRef.current = false;
              allowLeaveRef.current = true;
              await clearEncryptedDraft();
              navigation.dispatch(e.data.action);
            }
          }
        ]
      );
    });
    return unsubscribe;
  }, [navigation, type, clearEncryptedDraft]);

  // 🛡️ 2. APP MINIMIZE / CLOSE & REOPEN GUARD (Sirf Entry Likhte Waqt)
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState.match(/inactive|background/)) {
        if (!global.ignoreBackgroundLock && !isSavedRef.current && !allowLeaveRef.current && latestStateRef.current.isDirty) {
          leftWithUnsavedRef.current = true;
          saveEncryptedDraft();
        }
      } else if (nextState === 'active') {
        if (leftWithUnsavedRef.current && !isSavedRef.current && !allowLeaveRef.current && !global.isSystemAutoLock) {
          leftWithUnsavedRef.current = false;
          setTimeout(() => {
            if (!isMountedRef.current || isSavedRef.current || allowLeaveRef.current || global.isSystemAutoLock) return;
            if (!latestStateRef.current.isDirty || isAlertOpenRef.current) return;
            isAlertOpenRef.current = true;
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            showAppAlert(
              'Unsaved Entry In Progress',
              `You left the app while editing this ${type} entry. Would you like to keep editing or discard your changes?`,
              [
                {
                  text: 'Keep Editing',
                  style: 'cancel',
                  onPress: () => { isAlertOpenRef.current = false; }
                },
                {
                  text: 'Discard',
                  style: 'destructive',
                  onPress: async () => {
                    isAlertOpenRef.current = false;
                    allowLeaveRef.current = true;
                    await clearEncryptedDraft();
                    navigation.goBack();
                  }
                }
              ]
            );
          }, 350);
        }
      }
    });
    return () => sub.remove();
  }, [navigation, type, saveEncryptedDraft, clearEncryptedDraft]);

  // 🛡️ 3. ENCRYPTED DRAFT RECOVERY (Agar App Close/Kill Ho Gayi Thi Entry Likhte Waqt)
  useEffect(() => {
    const checkSavedDraft = async () => {
      try {
        const encrypted = await AsyncStorage.getItem(FORM_DRAFT_KEY);
        if (!encrypted) return;
        const activeKey = await ensureVaultKey();
        if (!activeKey) return;
        const bytes = CryptoJS.AES.decrypt(encrypted, activeKey);
        const raw = bytes.toString(CryptoJS.enc.Utf8);
        if (!raw) return;
        const draft = JSON.parse(raw);

        const isExpired = !draft?.savedAt || (Date.now() - draft.savedAt > 24 * 60 * 60 * 1000);
        if (isExpired) {
          await clearEncryptedDraft();
          return;
        }

        const currentEditId = editEntry ? String(editEntry.id) : null;
        if (draft.type === String(type) && (draft.editEntryId || null) === currentEditId && !isAlertOpenRef.current) {
          isAlertOpenRef.current = true;
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
          showAppAlert(
            'Unsaved Draft Found',
            `You closed the app before saving your last ${type} entry. Would you like to restore your unsaved changes?`,
            [
              {
                text: 'Discard',
                style: 'destructive',
                onPress: async () => {
                  isAlertOpenRef.current = false;
                  await clearEncryptedDraft();
                }
              },
              {
                text: 'Restore Draft',
                onPress: () => {
                  isAlertOpenRef.current = false;
                  if (draft.formData) setFormData(draft.formData);
                  if (Array.isArray(draft.customFields)) setCustomFields(draft.customFields);
                  if (Array.isArray(draft.attachments)) setAttachments(draft.attachments);
                }
              }
            ]
          );
        }
      } catch (e) {}
    };
    checkSavedDraft();
  }, [type, editEntry, clearEncryptedDraft]);

  // 🚀 CUSTOM & BUILT-IN TEMPLATE SCHEMA LOADER (Smart Secure Masking + Notes Support)
  useEffect(() => {
    const fetchCustomSchema = async () => {
      if (!TYPE_SCHEMAS[type]) {
        let dynamicFields = [];
        if (routeCustomFields && routeCustomFields.length > 0) dynamicFields = routeCustomFields;
        else {
           const customTypes = await getCustomTypes();
           const foundType = customTypes?.find(t => t.name === type);
           if (foundType) dynamicFields = foundType.fields;
        }
        
        if (dynamicFields && dynamicFields.length > 0) {
          const hasNotesField = dynamicFields.some(f => String(f.id || f.label || '').toLowerCase() === 'notes');
          const generatedSchema = [
            { key: 'title', label: 'Title *', placeholder: `e.g. ${type} Data`, autoCapitalize: 'words' },
            ...dynamicFields.map(f => {
              const fKey = f.id || f.label;
              return {
                key: fKey,
                label: f.label,
                placeholder: f.placeholder || 'Enter details',
                isSecure: f.isSecure ?? checkIsSecure(f.label, fKey),
                multiline: f.multiline || false
              };
            }),
            ...(!hasNotesField ? [{ key: 'notes', label: 'Notes', placeholder: 'Add any extra details...', multiline: true, bigArea: true }] : [])
          ];
          setSchema(generatedSchema);
        }
      }
    };
    fetchCustomSchema();
    if (editEntry) setFormData(editEntry); 
  }, [editEntry, type, routeCustomFields]);

  const isFormValid = formData['title']?.trim().length > 0;

  // 🚀 CRASH & BACKGROUND LOCK SAFE IMAGE PICKER
  const pickImages = async () => {
    if (attachments.length >= 5) {
      showAppAlert('Limit Reached', 'Maximum 5 images are allowed per entry.');
      return;
    }

    try {
      global.ignoreBackgroundLock = true;
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsMultipleSelection: true,
        selectionLimit: 5 - attachments.length,
        quality: 0.9, 
      });
      setTimeout(() => { global.ignoreBackgroundLock = false; }, 1000);

      if (!result.canceled && result.assets?.length > 0) {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        const newImages = result.assets.map(asset => ({ uri: asset.uri, isExisting: false }));
        setAttachments(prev => [...prev, ...newImages].slice(0, 5));
      }
    } catch (e) {
      global.ignoreBackgroundLock = false;
    }
  };

  const removeAttachment = useCallback((index) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setAttachments(prev => prev.filter((_, i) => i !== index));
  }, []);

  const addCustomField = () => {
    setCustomFields(prev => {
      if (prev.length >= 5) return prev;
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      return [...prev, { id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, label: '', value: '' }];
    });
  };

  const removeCustomField = (id) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setCustomFields(prev => prev.filter(cf => cf.id !== id));
  };

  const updateCustomField = (id, key, text) => {
    setCustomFields(prev => prev.map(cf => cf.id === id ? { ...cf, [key]: text } : cf));
  };

  const toggleSecureCf = (id) => setSecureVisibleMap(prev => ({ ...prev, [id]: !prev[id] }));

  const handleChange = useCallback((key, text) => {
    setFormData(prev => ({ ...prev, [key]: text }));
  }, []);

  const handleFocusField = useCallback((key) => {
    Haptics.selectionAsync();
    setFocusedField(key);
  }, []);

  const handleBlurField = useCallback(() => {
    setFocusedField(null);
  }, []);

  const isMountedRef = useRef(true);
  const successTimerRef = useRef(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (successTimerRef.current) clearTimeout(successTimerRef.current);
    };
  }, []);

  const showPremiumSuccess = () => {
    isSavedRef.current = true;
    allowLeaveRef.current = true;
    clearEncryptedDraft();
    setSaveState('success');
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    
    successTimerRef.current = setTimeout(() => {
       if (!isMountedRef.current) return;
       setSaveState('idle');
       navigation.goBack();
    }, 850);
  };

  const handleSave = async () => {
    if (!isFormValid || saveState !== 'idle') return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    Keyboard.dismiss(); 
    setSaveState('loading');

    await new Promise(resolve => setTimeout(resolve, 40));

    try {
      const activeKey = await ensureVaultKey();
      if (!activeKey) {
        setSaveState('idle');
        showAppAlert('Security Alert', 'Encryption key unavailable. Please unlock the app again.');
        return;
      }

      const existingData = await getVaultData();
      if (existingData === null) { 
        setSaveState('idle'); 
        showAppAlert('Security Alert', 'Unable to load vault data securely. Please unlock again.'); 
        return; 
      }

      const safeFormData = {};
      schema.forEach(field => {
        safeFormData[field.key] = formData[field.key] !== undefined && formData[field.key] !== null
          ? String(formData[field.key]).trim()
          : "";
      });

      const title = safeFormData.title || (formData.title ? String(formData.title).trim() : "Untitled");
      const username = safeFormData.username || "";
      const password = safeFormData.password || "";
      const url = safeFormData.url || "";
      
      let finalNotes = safeFormData.notes || formData.notes || "";
      if (finalNotes.includes("--- Additional Details ---")) {
        finalNotes = finalNotes.split("--- Additional Details ---")[0].trim();
      }

      const nowIso = new Date().toISOString();
      const entryId = editEntry ? String(editEntry.id) : (Date.now().toString() + Math.random().toString(36).substring(2, 7));
      const validCustomFields = customFields.filter(cf => (cf.label || '').trim() !== '' || (cf.value || '').trim() !== '');

      let finalAttachments = attachments;
      const hasNewAttachments = attachments.some(a => !a.isExisting);
      if (attachments.length > 0) {
         try { 
             finalAttachments = await processSecureAttachments(attachments); 
         } 
         catch (e) { 
             showAppAlert("Encryption Error", e?.message || "Failed to encrypt images.");
             setSaveState('idle');
             return; 
         }
      }

      // 🚀 SAFE MERGE ORDER: User fields pehle, protected system fields baad me (kabhi overwrite nahi honge)
      const newEntryData = { 
        ...(editEntry || {}), 
        ...formData,
        ...safeFormData,
        id: entryId, 
        type: String(type), 
        title, 
        username, 
        password, 
        url, 
        notes: finalNotes, 
        date: type === 'Travel' ? (safeFormData.date || nowIso) : nowIso,
        createdAt: editEntry?.createdAt || nowIso,
        updatedAt: nowIso,
        customFields: validCustomFields, 
        attachments: finalAttachments
      };

      let updatedData = [];
      if (editEntry && existingData.some(item => String(item.id) === String(editEntry.id))) {
        updatedData = existingData.map(item => String(item.id) === String(editEntry.id) ? newEntryData : item);
      } else {
        updatedData = [newEntryData, ...existingData];
      }
      
      const success = await saveVaultData(updatedData);
      
      if (success) {
        // Non-blocking activity logs taaki save instant feel ho
        logActivity(
          'Vault', 
          editEntry ? 'ENTRY_EDITED' : 'ENTRY_CREATED', 
          `${type} entry "${title}" was securely ${editEntry ? 'updated' : 'created'}${finalAttachments.length > 0 ? ` with ${finalAttachments.length} attachment(s)` : ''}.`, 
          'WORKFLOW'
        ).catch(() => {});

        if (hasNewAttachments) {
          logActivity('Vault', 'ATTACHMENT_ENCRYPTED', `Encrypted ${finalAttachments.length} photo attachment(s) for "${title}".`, 'WORKFLOW').catch(() => {});
        }

        DeviceEventEmitter.emit('REFRESH_VAULT'); 
        showPremiumSuccess(); 
      } else { 
        setSaveState('idle'); 
        showAppAlert('Save Failed', 'Could not write entry to local database. Please try again.'); 
      }
    } catch (error) { 
      setSaveState('idle'); 
      showAppAlert('System Error', error?.message || 'Something went wrong while saving.'); 
    }
  };

  const isValidColor = (c) =>     typeof c === 'string' &&     c.trim().length >= 4 &&     !c.includes('NaN') &&     !c.includes('undefined') &&     !c.includes('null');    const rawGradient = Array.isArray(themeColors?.primaryGradient)     ? themeColors.primaryGradient.filter(isValidColor)     : [];   const fallbackPrimary = isValidColor(themeColors?.primary) ? themeColors.primary : '#6C5CE7';   const gradientColors = rawGradient.length >= 2 ? rawGradient : [fallbackPrimary, fallbackPrimary];

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: isDark ? '#020617' : '#F8FAFC' }]}>
      
      {saveState === 'success' && (
        <View style={[StyleSheet.absoluteFill, { zIndex: 999999, elevation: 99999, backgroundColor: 'rgba(2, 6, 23, 0.78)', justifyContent: 'center', alignItems: 'center' }]}>
            <View style={[styles.successCard, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1 }]}>
              <View style={styles.successIconBox}><Feather name="check" size={38} color="#10B981" /></View>
              <Text style={[styles.successTitle, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>Secured & Saved</Text>
              <Text style={[styles.successSub, { color: isDark ? '#94A3B8' : '#64748B' }]}>Your {type} entry is encrypted.</Text>
            </View>
        </View>
      )}

      <View style={styles.header}>
        <Pressable onPress={() => navigation.goBack()} style={({pressed}) => [styles.backBtn, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0', borderWidth: 1 }, pressed && {opacity: 0.7}]}>
          <Feather name="arrow-left" size={20} color={isDark ? '#F8FAFC' : '#0F172A'} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: isDark ? '#F8FAFC' : '#0F172A' }]} numberOfLines={1}>{editEntry ? 'Edit' : 'Add'} {type}</Text>
        <View style={{ minWidth: 44, alignItems: 'flex-end' }}>
          {isDirty && isFormValid ? (
            <TouchableOpacity
              onPress={handleSave}
              disabled={saveState !== 'idle'}
              style={[styles.headerActionPill, { backgroundColor: fallbackPrimary }]}
            >
              {saveState === 'loading' ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '800' }}>Save</Text>
              )}
            </TouchableOpacity>
          ) : isDirty ? (
            <View style={[styles.headerStatusPill, { backgroundColor: isDark ? 'rgba(245, 158, 11, 0.14)' : '#FEF3C7', borderColor: isDark ? 'rgba(245, 158, 11, 0.3)' : '#FDE68A' }]}>
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: '#F59E0B', marginRight: 5 }} />
              <Text style={{ color: isDark ? '#FBBF24' : '#B45309', fontSize: 11, fontWeight: '800' }}>Draft</Text>
            </View>
          ) : (
            <View style={{ width: 44 }} />
          )}
        </View>
      </View>

       <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'} keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 12}>
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          
          {/* 1. Main Fields (Notes ko chhod kar) */}
          <View style={{ marginTop: 20 }}>
            {schema.filter(f => f.key !== 'notes').map(field => (
              <SmartInput 
                key={field.key} 
                field={field} 
                value={formData[field.key] || ''} 
                onChangeText={handleChange} 
                isFocused={focusedField === field.key} 
                onFocusField={handleFocusField} 
                onBlurField={handleBlurField} 
                isDark={isDark} 
                themeColors={themeColors} 
              />
            ))}
          </View>

          {/* 2. Extra Custom Fields */}
          {customFields.map((cf, index) => {
            const isCfDob = checkIsDob(cf.label);
            const isCfExpiry = checkIsExpiry(cf.label);
            const isCfDate = checkIsDate(cf.label);
            const isCfSecure = checkIsSecure(cf.label);
            const isVisible = secureVisibleMap[cf.id];
            const cfCapType = getSmartCapitalization(cf.label);

            return (
              <View key={cf.id} style={{ marginBottom: 16, backgroundColor: isDark ? '#0F172A' : '#FFFFFF', padding: 16, borderRadius: 24, borderWidth: 1, borderColor: isDark ? '#1E293B' : '#E2E8F0' }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 }}>
                  <Text style={{ fontSize: 12, fontWeight: '800', color: themeColors.primary, letterSpacing: 1 }}>EXTRA FIELD {index + 1}</Text>
                  <TouchableOpacity onPress={() => removeCustomField(cf.id)} style={{ padding: 4, marginRight: -4, marginTop: -4 }}>
                    <Feather name="minus-circle" size={20} color="#EF4444" />
                  </TouchableOpacity>
                </View>
                <TextInput
                  style={[styles.inputWrapper, styles.input, { backgroundColor: isDark ? '#1E293B' : '#FFFFFF', marginBottom: 10, height: 48, borderColor: isDark ? '#334155' : '#E2E8F0', borderWidth: 1, color: isDark ? '#F8FAFC' : '#0F172A' }]}
                  placeholder="Field Name (e.g. Mobile, DOB, PIN)" 
                  placeholderTextColor={isDark ? '#475569' : '#94A3B8'} 
                  value={cf.label} 
                  onChangeText={(text) => updateCustomField(cf.id, 'label', text)}
                />
                
                <View style={[styles.inputWrapper, { backgroundColor: isDark ? '#1E293B' : '#FFFFFF', height: 48, borderColor: isDark ? '#334155' : '#E2E8F0', borderWidth: 1, paddingRight: isCfSecure ? 40 : 16 }]}>
                  <TextInput
                    style={[styles.input, { color: isDark ? '#F8FAFC' : '#0F172A' }]}
                    placeholder={(isCfDob || isCfDate) ? "DD/MM/YYYY" : isCfExpiry ? "MM/YY" : "Field Value"} 
                    placeholderTextColor={isDark ? '#475569' : '#94A3B8'} 
                    value={cf.value} 
                    maxLength={(isCfDob || isCfDate) ? 10 : isCfExpiry ? 5 : undefined} 
                    keyboardType={getSmartKeyboardType(cf.label)} 
                    secureTextEntry={isCfSecure && !isVisible}
                    autoCapitalize={cfCapType} 
                    onChangeText={(text) => {
                       let newVal = text;
                       if (isCfDob || isCfDate) newVal = formatSmartDOB(text, cf.value);
                       else if (isCfExpiry) newVal = formatSmartExpiry(text, cf.value);
                       else if (cfCapType === 'characters') newVal = text.toUpperCase();
                       updateCustomField(cf.id, 'value', newVal);
                    }}
                  />
                  {isCfSecure && (
                    <TouchableOpacity onPress={() => toggleSecureCf(cf.id)} style={{ position: 'absolute', right: 12 }}>
                      <Feather name={isVisible ? "eye-off" : "eye"} size={20} color={isDark ? '#94A3B8' : '#64748B'} />
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            );
          })}

          {customFields.length < 5 && (
            <TouchableOpacity onPress={addCustomField} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 18, paddingVertical: 6 }}>
              <Feather name="plus-circle" size={18} color={themeColors.primary} style={{ marginRight: 8 }} />
              <Text style={{ color: themeColors.primary, fontWeight: '700', fontSize: 15 }}>Add Extra Custom Field</Text>
            </TouchableOpacity>
          )}

          {/* 3. Notes Field (Hamesha Sabse Last Me) */}
          {schema.filter(f => f.key === 'notes').map(field => (
            <SmartInput 
              key={field.key} 
              field={field} 
              value={formData[field.key] || ''} 
              onChangeText={handleChange} 
              isFocused={focusedField === field.key} 
              onFocusField={handleFocusField} 
              onBlurField={handleBlurField} 
              isDark={isDark} 
              themeColors={themeColors} 
            />
          ))}

          {/* 4. Attachments Section */}
          <View style={{ marginBottom: 20, marginTop: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
              <View style={{ height: 1, flex: 1, backgroundColor: isDark ? '#1E293B' : '#E2E8F0' }} />
              <View style={{ flexDirection: 'row', alignItems: 'center', marginHorizontal: 12 }}>
                <Feather name="paperclip" size={12} color={isDark ? '#64748B' : '#94A3B8'} style={{ marginRight: 6 }} />
                <Text style={{ fontSize: 11.5, fontWeight: '800', color: isDark ? '#64748B' : '#94A3B8', letterSpacing: 1 }}>
                  {attachments.length > 0 ? `ATTACHMENTS (${attachments.length}/5)` : 'ATTACHMENTS (OPTIONAL)'}
                </Text>
              </View>
              <View style={{ height: 1, flex: 1, backgroundColor: isDark ? '#1E293B' : '#E2E8F0' }} />
            </View>

            {attachments.length > 0 ? (
              <View style={{ backgroundColor: isDark ? '#0F172A' : '#FFFFFF', padding: 16, borderRadius: 24, borderWidth: 1, borderColor: isDark ? '#1E293B' : '#E2E8F0' }}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
                  {attachments.map((img, idx) => (
                    <AttachmentThumbnail key={img.id || idx} img={img} idx={idx} isDark={isDark} onRemove={removeAttachment} />
                  ))}
                  
                  {attachments.length < 5 && (
                    <TouchableOpacity onPress={pickImages} style={{ width: 75, height: 75, borderRadius: 14, borderWidth: 1.5, borderColor: isDark ? '#334155' : '#CBD5E1', borderStyle: 'dashed', justifyContent: 'center', alignItems: 'center' }}>
                      <Feather name="plus" size={24} color={isDark ? '#64748B' : '#94A3B8'} />
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            ) : (
              <TouchableOpacity onPress={pickImages} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: 56, borderRadius: 20, backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderWidth: 1.5, borderColor: isDark ? '#1E293B' : '#E2E8F0', borderStyle: 'dashed' }}>
                <Feather name="image" size={18} color={themeColors.primary} style={{ marginRight: 8 }} />
                <Text style={{ color: themeColors.primary, fontWeight: '700', fontSize: 15 }}>Add Encrypted Images (Max 5)</Text>
              </TouchableOpacity>
            )}
          </View>

          {isDirty && !isFormValid && (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 6, marginBottom: -12 }}>
              <Feather name="info" size={13} color="#F59E0B" style={{ marginRight: 6 }} />
              <Text style={{ fontSize: 12, fontWeight: '700', color: isDark ? '#FBBF24' : '#B45309' }}>Enter a Title above to enable Encrypt & Save</Text>
            </View>
          )}

          {/* 5. Encrypt & Save Button */}
          <Pressable disabled={!isFormValid || saveState !== 'idle'} activeOpacity={0.9} onPress={handleSave} style={({ pressed }) => [styles.btnWrapper, pressed && { transform: [{ scale: 0.98 }] }]}>
            {isFormValid ? (
              <LinearGradient colors={gradientColors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.primaryBtn}>
                {saveState === 'loading' ? <ActivityIndicator color="#FFF" /> : (
                  <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: 'transparent' }}>
                    <Feather name="lock" size={18} color="#FFFFFF" style={{ marginRight: 8 }} />
                    <Text style={styles.primaryBtnText}>Encrypt & Save</Text>
                  </View>
                )}
              </LinearGradient>
            ) : (
              <View style={[styles.primaryBtn, { backgroundColor: isDark ? '#1E293B' : '#E2E8F0', elevation: 0 }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: 'transparent' }}>
                  <Feather name="lock" size={18} color={isDark ? '#64748B' : '#94A3B8'} style={{ marginRight: 8 }} />
                  <Text style={[styles.primaryBtnText, { color: isDark ? '#64748B' : '#94A3B8' }]}>Encrypt & Save</Text>
                </View>
              </View>
            )}
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, height: 56, marginTop: 6 },
  backBtn: { width: 44, height: 44, borderRadius: 14, justifyContent: 'center', alignItems: 'center' },
  headerTitle: { flex: 1, fontSize: 19, fontWeight: '800', textAlign: 'center', marginHorizontal: 10, letterSpacing: -0.3 },
  headerActionPill: { height: 34, paddingHorizontal: 14, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  headerStatusPill: { flexDirection: 'row', alignItems: 'center', height: 30, paddingHorizontal: 10, borderRadius: 10, borderWidth: 1 },
  scrollContent: { paddingHorizontal: 16, paddingBottom: 100 }, 
  inputGroup: { marginBottom: 16 }, 
  label: { fontSize: 13, fontWeight: '700', marginBottom: 8, marginLeft: 4 },
  miniToolPill: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 100 },
  inputWrapper: { flexDirection: 'row', alignItems: 'center', height: 56, borderRadius: 16, paddingHorizontal: 16, borderWidth: 1 },
  input: { flex: 1, fontSize: 15.5, fontWeight: '600', height: '100%' },
  iconBtn: { padding: 4, marginLeft: 6 },
  
  btnWrapper: { marginTop: 24, marginBottom: 20 }, 
  primaryBtn: { height: 56, borderRadius: 16, justifyContent: 'center', alignItems: 'center', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.25, shadowRadius: 12, elevation: 6 },
  primaryBtnText: { color: '#FFFFFF', fontSize: 17, fontWeight: '800', letterSpacing: 0.5 },

  successCard: { width: 230, padding: 24, borderRadius: 28, alignItems: 'center', shadowColor: '#000', shadowOffset: {width: 0, height: 10}, shadowOpacity: 0.2, shadowRadius: 20, elevation: 10 },
  successIconBox: { width: 56, height: 56, borderRadius: 28, backgroundColor: 'rgba(16, 185, 129, 0.15)', justifyContent: 'center', alignItems: 'center', marginBottom: 16 },
  successTitle: { fontSize: 18, fontWeight: '800', marginBottom: 6 },
  successSub: { fontSize: 13, textAlign: 'center', fontWeight: '500' }
});
