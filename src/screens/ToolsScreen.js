// File: src/screens/ToolsScreen.js
import React, { useState, useEffect, useContext, useRef } from 'react';
import { 
  View, Text, StyleSheet, TextInput, TouchableOpacity, Image,
  Modal, ActivityIndicator, ScrollView, Switch, Platform, Animated, Keyboard, KeyboardAvoidingView, Linking, Dimensions
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import * as DocumentPicker from 'expo-document-picker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as IntentLauncher from 'expo-intent-launcher'; 
import CryptoJS from 'crypto-js';
import * as Clipboard from 'expo-clipboard';
import JSZip from 'jszip';
import * as Print from 'expo-print';
import * as XLSX from 'xlsx';
import * as ImageManipulator from 'expo-image-manipulator';
import { PDFDocument } from 'pdf-lib';
import QRCode from 'react-native-qrcode-svg';
import Svg, { Rect, Image as SvgImage } from 'react-native-svg';
import { Camera, CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import BarcodeScanning from '@react-native-ml-kit/barcode-scanning';
import * as MediaLibrary from 'expo-media-library';

// 🚀 FIX: Removed the deprecated expo-barcode-scanner that was causing the crash

import { ThemeContext } from '../ThemeContext';
import { logActivity, ensureVaultKey } from '../utils/storage'; 
import { processSingleFile } from '../utils/fileStorage'; 

const formatBytes = (bytes, decimals = 2) => {
  if (!+bytes) return '0 B';
  const k = 1024; const dm = decimals < 0 ? 0 : decimals; const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
};

const getPreciseMimeType = (ext) => {
  switch (ext?.toLowerCase()) {
    case 'pdf': return 'application/pdf';
    case 'jpg': case 'jpeg': return 'image/jpeg';
    case 'png': return 'image/png';
    case 'webp': return 'image/webp';
    case 'txt': return 'text/plain';
    case 'zip': return 'application/zip';
    case 'xlsx': return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    default: return '*/*';
  }
};

const getFileIconProps = (extension) => {
  const ext = extension?.toLowerCase();
  switch (ext) {
    case 'pdf': return { icon: 'file-text', color: '#EF4444', bg: 'rgba(239, 68, 68, 0.1)' };
    case 'jpg': case 'jpeg': case 'png': case 'webp': return { icon: 'image', color: '#8B5CF6', bg: 'rgba(139, 92, 246, 0.1)' };
    case 'zip': return { icon: 'package', color: '#10B981', bg: 'rgba(16, 185, 129, 0.1)' };
    case 'xlsx': case 'csv': return { icon: 'grid', color: '#3B82F6', bg: 'rgba(59, 130, 246, 0.1)' };
    default: return { icon: 'file', color: '#64748B', bg: 'rgba(100, 116, 139, 0.1)' };
  }
};

const TOOLS_DIR = FileSystem.documentDirectory + 'SafeLocker_Tools/';

export default function ToolsScreen({ setSwipeEnabled }) {
  const { isDark, themeColors } = useContext(ThemeContext);
  const insets = useSafeAreaInsets();
  const primaryColor = themeColors?.primary || '#6C5CE7';

  const [camPermission, requestCamPermission] = useCameraPermissions();

  // 🚀 BUILT-IN UNIVERSAL PREVIEW SYSTEM STATE
  const [previewModal, setPreviewModal] = useState({
    visible: false,
    uri: null,
    name: '',
    ext: '',
    size: 0,
    loading: false,
    type: 'other',
    textContent: '',
    zipEntries: [],
    sheetRows: [],
    pdfPages: null,
    zoomed: false
  });

  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState('All'); 
  const [history, setHistory] = useState([]);
  const [activeTool, setActiveTool] = useState(null);
  const [settings, setSettings] = useState({ keepHistory: true });

  const [pickedFile, setPickedFile] = useState(null);
  const [mergeFilesArray, setMergeFilesArray] = useState([]); 
  const [progress, setProgress] = useState(0);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processSuccess, setProcessSuccess] = useState(false);
  const [processedStats, setProcessedStats] = useState(null); 
  
  const [customName, setCustomName] = useState('');
  const [outputFileName, setOutputFileName] = useState('');
  const [outputFileUri, setOutputFileUri] = useState(null); 
  
  const [targetKB, setTargetKB] = useState('');
  const [minPossibleKB, setMinPossibleKB] = useState(0);
  const [isLimitWarningVisible, setIsLimitWarningVisible] = useState(false);
  
  const [base64Input, setBase64Input] = useState('');
  const [base64Output, setBase64Output] = useState('');
  const [checksumResult, setChecksumResult] = useState(null);
  
  const [qrGenType, setQrGenType] = useState('Text');
  const [qrInputs, setQrInputs] = useState({ text: '', url: '', phone: '', email: '', smsMsg: '', wifiSsid: '', wifiPass: '', wifiType: 'WPA', lat: '', lng: '', upiId: '', upiName: '', cName: '', cPhone: '', cEmail: '', cUrl: '' });
  
  const [qrScanResult, setQrScanResult] = useState(null);
  const [isFlashOn, setIsFlashOn] = useState(false);
  const [cameraFacing, setCameraFacing] = useState('back');
  
  const qrRef = useRef(null);

  const [pdfSplitMode, setPdfSplitMode] = useState('all'); 
  const [pdfSplitInput, setPdfSplitInput] = useState('');

  const [pwdLength, setPwdLength] = useState(16);
  const [generatedPwd, setGeneratedPwd] = useState('');
  const [pwdOpts, setPwdOpts] = useState({ upper: true, lower: true, num: true, sym: true, exclude: false });

  const [confirmModal, setConfirmModal] = useState({ visible: false, title: '', subtitle: '', onConfirm: null, isAlertOnly: false });    // 🚀 BUILT-IN UNIVERSAL PREVIEW SYSTEM STATE   const [previewModal, setPreviewModal] = useState({     visible: false,     uri: null,     name: '',     ext: '',     size: 0,     loading: false,     type: 'other', // 'image' | 'text' | 'zip' | 'xlsx' | 'pdf' | 'other'     textContent: '',     zipEntries: [],     sheetRows: [],     pdfPages: null,     zoomed: false   });

  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedHistoryIds, setSelectedHistoryIds] = useState([]);
  const selectionBarTranslateY = useRef(new Animated.Value(200)).current;

  const initialTools = [
    { id: 'compress_img', title: 'Image Compressor', icon: 'minimize', desc: 'Smart reduction to target KB limit', category: 'Image' },
    { id: 'strip_exif', title: 'Clean Metadata', icon: 'camera-off', desc: 'Remove GPS and hidden EXIF data', category: 'Security' },
    { id: 'img_pdf', title: 'Image ➔ PDF', icon: 'image', desc: 'Convert images into a clean PDF', category: 'PDF' },
    { id: 'txt_pdf', title: 'TXT ➔ PDF', icon: 'align-left', desc: 'Convert plain text files to PDF', category: 'PDF' },
    { id: 'pdf_merge', title: 'Merge PDFs', icon: 'layers', desc: 'Combine multiple PDFs into one', category: 'PDF' },
    { id: 'pdf_split', title: 'Split PDF', icon: 'scissors', desc: 'Extract pages or split by range', category: 'PDF' },
    { id: 'csv_xlsx', title: 'CSV ➔ XLSX', icon: 'grid', desc: 'Convert spreadsheets formats', category: 'Convert' },
    { id: 'zip_create', title: 'Create ZIP', icon: 'package', desc: 'Compress multiple files into ZIP', category: 'File' },
    { id: 'zip_extract', title: 'Extract ZIP', icon: 'folder', desc: 'Extract contents of a ZIP file', category: 'File' },
    { id: 'qr_gen', title: 'QR Generator', icon: 'cpu', desc: 'Create and share custom QR codes', category: 'Tools' },
    { id: 'qr_scan', title: 'QR Scanner', icon: 'maximize', desc: 'Scan any QR Code or Barcode', category: 'Tools' },
    { id: 'minify_code', title: 'Code Minifier', icon: 'code', desc: 'Minify JS, CSS, HTML, and TXT', category: 'Developer' },
    { id: 'pwd_gen', title: 'Password Gen', icon: 'key', desc: 'Build crypto-grade secure passwords', category: 'Security' },
    { id: 'base64_tool', title: 'Base64 Encode', icon: 'hash', desc: 'Convert text into Base64 format', category: 'Developer' },
    { id: 'checksum_tool', title: 'File Checksum', icon: 'check-square', desc: 'Generate MD5 & SHA hashes', category: 'Developer' },
  ];

  const [toastData, setToastData] = useState({ visible: false, message: '', icon: 'check-circle', isError: false });
  const toastOpacity = useRef(new Animated.Value(0)).current;
  const toastTranslateY = useRef(new Animated.Value(-20)).current;

  useEffect(() => { initToolsSystem(); loadHubData(); }, []);

  useEffect(() => {
    Animated.spring(selectionBarTranslateY, { toValue: isSelectionMode ? 0 : 200, useNativeDriver: true, friction: 8, tension: 50 }).start();
    if(setSwipeEnabled) setSwipeEnabled(!isSelectionMode); 
  }, [isSelectionMode]);

  const initToolsSystem = async () => {
    try {
      const dirInfo = await FileSystem.getInfoAsync(TOOLS_DIR);
      if (!dirInfo.exists) await FileSystem.makeDirectoryAsync(TOOLS_DIR, { intermediates: true });
    } catch (e) {}
  };

  const HISTORY_RETENTION_MS = 30 * 24 * 60 * 60 * 1000; // 30 Days

  const getHistoryItemTimestamp = (item) => {
    if (item?.timestamp && !isNaN(item.timestamp)) return Number(item.timestamp);
    // Purani history ke ID me shuruat me Date.now() hota hai (e.g. "1730829102_ab12")
    const idPrefix = String(item?.id || '').split('_')[0];
    const parsedIdTime = parseInt(idPrefix, 10);
    if (!isNaN(parsedIdTime) && parsedIdTime > 1600000000000) return parsedIdTime;
    return Date.now();
  };

  const loadHubData = async () => {
     try {
       const hist = await AsyncStorage.getItem('TOOLS_HISTORY');
       if (!hist) return;

       const parsed = JSON.parse(hist);
       const now = Date.now();
       const validHistory = [];
       const expiredItems = [];

       for (const item of parsed) {
         const itemTime = getHistoryItemTimestamp(item);
         if (now - itemTime <= HISTORY_RETENTION_MS) {
           validHistory.push({ ...item, timestamp: itemTime });
         } else {
           expiredItems.push(item);
         }
       }

       // 30 din se purani files ko phone storage (TOOLS_DIR) se bhi permanently delete karo
       if (expiredItems.length > 0) {
         for (const exp of expiredItems) {
           if (exp?.uri) {
             try { await FileSystem.deleteAsync(exp.uri, { idempotent: true }); } catch (e) {}
           }
         }
         await AsyncStorage.setItem('TOOLS_HISTORY', JSON.stringify(validHistory));
       }

       setHistory(validHistory);
     } catch (e) {}
  };

  const showToast = (msg, icon = 'check-circle', isError = false) => {
    setToastData({ visible: true, message: msg, icon, isError });
    Haptics.notificationAsync(isError ? Haptics.NotificationFeedbackType.Error : Haptics.NotificationFeedbackType.Success);
    Animated.parallel([
      Animated.timing(toastOpacity, { toValue: 1, duration: 200, useNativeDriver: true }),
      Animated.spring(toastTranslateY, { toValue: 0, friction: 8, tension: 40, useNativeDriver: true })
    ]).start();
    setTimeout(() => {
      Animated.parallel([
        Animated.timing(toastOpacity, { toValue: 0, duration: 250, useNativeDriver: true }),
        Animated.timing(toastTranslateY, { toValue: -20, duration: 250, useNativeDriver: true })
      ]).start(() => setToastData({ visible: false, message: '', icon: 'check-circle', isError: false }));
    }, 2500);
  };

  const renderPremiumToast = () => {
    if (!toastData.visible) return null;
    return (
      <Animated.View style={[styles.premiumToast, { top: insets.top + 16, opacity: toastOpacity, transform: [{ translateY: toastTranslateY }] }]} pointerEvents="none">
         <Feather name={toastData.icon} size={18} color={toastData.isError ? "#EF4444" : "#10B981"} style={{marginRight: 8}} />
         <Text style={{color: '#FFF', fontWeight: '600', fontSize: 13, flexShrink: 1}} numberOfLines={1}>{toastData.message}</Text>
      </Animated.View>
    );
  };

  const handlePickFile = async (tool) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    let mimeType = '*/*';
    if (tool.id === 'compress_img' || tool.id === 'strip_exif' || tool.id === 'img_pdf') mimeType = 'image/*';
    if (tool.id === 'txt_pdf') mimeType = 'text/plain';
    if (tool.id === 'csv_xlsx') mimeType = 'text/*';
    if (tool.id === 'zip_extract') mimeType = 'application/zip';
    if (tool.id === 'pdf_merge' || tool.id === 'pdf_split') mimeType = 'application/pdf';

    try {
      global.ignoreBackgroundLock = true; 
      const isMulti = tool.id === 'zip_create' || tool.id === 'img_pdf' || tool.id === 'pdf_merge';
      const result = await DocumentPicker.getDocumentAsync({ type: mimeType, multiple: isMulti, copyToCacheDirectory: true });
      setTimeout(() => { global.ignoreBackgroundLock = false; }, 1000);

      if (!result.canceled && result.assets) {
         if (tool.id === 'pdf_merge') {
             setMergeFilesArray(result.assets);
             setPickedFile(result.assets);
         } else {
             const selectedFile = isMulti ? result.assets : result.assets[0];
             setPickedFile(selectedFile);
         }
         setCustomName(`${tool.id}_${Date.now().toString().slice(-4)}`);
         setTargetKB(''); setChecksumResult(null);
         
         if (tool.id === 'compress_img' && result.assets.length === 1) {
             const floorKB = Math.max(10, Math.floor((result.assets[0].size / 1024) * 0.15));
             setMinPossibleKB(floorKB);
         }
      }
    } catch (e) { global.ignoreBackgroundLock = false; }
  };

    // 🚀 DUAL-ENGINE NATIVE SCANNER (Uses working expo-camera engine + ML-Kit fallback)
  const tryScanSingleUri = async (uri) => {
    if (!uri) return null;

    // 1. Primary Engine: Expo Camera Native URL Scanner (Same engine as working Live Camera!)
    try {
      if (Camera && typeof Camera.scanFromURLAsync === 'function') {
        const resQr = await Camera.scanFromURLAsync(uri, ['qr']);
        if (resQr && resQr.length > 0) {
          const val = resQr[0]?.data || resQr[0]?.value || resQr[0]?.raw;
          if (val) return String(val);
        }
        const resAll = await Camera.scanFromURLAsync(uri);
        if (resAll && resAll.length > 0) {
          const val = resAll[0]?.data || resAll[0]?.value || resAll[0]?.raw;
          if (val) return String(val);
        }
      }
    } catch (e) {}

    // 2. Secondary Engine: ML-Kit Barcode Scanning Fallback
    try {
      if (BarcodeScanning && typeof BarcodeScanning.scan === 'function') {
        const codes = await BarcodeScanning.scan(uri);
        if (codes && codes.length > 0) {
          const val = codes[0]?.value || codes[0]?.data || codes[0]?.rawValue;
          if (val) return String(val);
        }
      }
    } catch (e) {}

    return null;
  };

  // 🚀 100% OFFLINE MULTI-PASS GALLERY QR SCANNER (Full QR + Screenshots + Cropped)
  const scanQRFromGallery = async (cropFlag = false) => {
    const useManualCrop = cropFlag === true;

    try {
      global.ignoreBackgroundLock = true;
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsMultipleSelection: false,
        allowsEditing: useManualCrop,
        ...(useManualCrop ? { aspect: [1, 1] } : {}),
        quality: 1,
      });
      setTimeout(() => { global.ignoreBackgroundLock = false; }, 1200);

      if (result.canceled || !result.assets || result.assets.length === 0) return;

      const rawUri = result.assets[0].uri;

      // PASS 1: Direct scan on selected image
      let detectedValue = await tryScanSingleUri(rawUri);
      if (detectedValue) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        setQrScanResult(detectedValue);
        return;
      }

      // PASS 2: Multi-Scale Resize Scan (PNG & JPEG at 1200px, 800px, 500px, 320px)
      let base1000 = null;
      for (const targetWidth of [1200, 800, 500, 320]) {
        try {
          const resizedPng = await ImageManipulator.manipulateAsync(
            rawUri,
            [{ resize: { width: targetWidth } }],
            { compress: 1, format: ImageManipulator.SaveFormat.PNG }
          );
          if (targetWidth === 1200) base1000 = resizedPng;
          detectedValue = await tryScanSingleUri(resizedPng.uri);
          if (detectedValue) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            setQrScanResult(detectedValue);
            return;
          }

          const resizedJpg = await ImageManipulator.manipulateAsync(
            rawUri,
            [{ resize: { width: targetWidth } }],
            { compress: 0.92, format: ImageManipulator.SaveFormat.JPEG }
          );
          detectedValue = await tryScanSingleUri(resizedJpg.uri);
          if (detectedValue) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            setQrScanResult(detectedValue);
            return;
          }
        } catch (e) {}
      }

      // PASS 3: Smart Multi-Zone Crops (For Full Phone Screenshots like GPay/PhonePe/Paytm)
      if (base1000 && base1000.width > 100 && base1000.height > 100) {
        const bw = base1000.width;
        const bh = base1000.height;
        const minSide = Math.min(bw, bh);

        const cropZones = [
          { size: Math.floor(minSide * 0.80), x: Math.floor((bw - minSide * 0.80) / 2), y: Math.floor((bh - minSide * 0.80) / 2) },
          { size: Math.floor(minSide * 0.60), x: Math.floor((bw - minSide * 0.60) / 2), y: Math.floor((bh - minSide * 0.60) / 2) },
          { size: Math.floor(minSide * 0.42), x: Math.floor((bw - minSide * 0.42) / 2), y: Math.floor((bh - minSide * 0.42) / 2) },
          { size: Math.floor(minSide * 0.68), x: Math.floor((bw - minSide * 0.68) / 2), y: Math.floor(bh * 0.12) },
          { size: Math.floor(minSide * 0.68), x: Math.floor((bw - minSide * 0.68) / 2), y: Math.floor(bh - minSide * 0.68 - bh * 0.12) },
        ];

        for (const zone of cropZones) {
          try {
            if (zone.x >= 0 && zone.y >= 0 && zone.size > 50 && (zone.x + zone.size) <= bw && (zone.y + zone.size) <= bh) {
              const cropped = await ImageManipulator.manipulateAsync(
                base1000.uri,
                [
                  { crop: { originX: zone.x, originY: zone.y, width: zone.size, height: zone.size } },
                  { resize: { width: 700 } }
                ],
                { compress: 0.95, format: ImageManipulator.SaveFormat.PNG }
              );
              detectedValue = await tryScanSingleUri(cropped.uri);
              if (detectedValue) {
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                setQrScanResult(detectedValue);
                return;
              }
            }
          } catch (e) {}
        }

        // PASS 4: Rotation Pass (Fixes sideways QR images)
        try {
          const rotated = await ImageManipulator.manipulateAsync(
            base1000.uri,
            [{ rotate: 90 }, { resize: { width: 800 } }],
            { compress: 0.95, format: ImageManipulator.SaveFormat.PNG }
          );
          detectedValue = await tryScanSingleUri(rotated.uri);
          if (detectedValue) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            setQrScanResult(detectedValue);
            return;
          }
        } catch (e) {}
      }

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showToast("QR not detected. Tap Scissors (✂️) button to crop manually.", "alert-triangle", true);
    } catch (error) {
      global.ignoreBackgroundLock = false;
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showToast("Could not open image picker", "alert-triangle", true);
    }
  };

  const generatePassword = () => {
    let charset = '';
    if(pwdOpts.upper) charset += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    if(pwdOpts.lower) charset += 'abcdefghijklmnopqrstuvwxyz';
    if(pwdOpts.num) charset += '0123456789';
    if(pwdOpts.sym) charset += '!@#$%^&*()_+~|}{[]:;?><,./-=';
    if(pwdOpts.exclude) charset = charset.replace(/[O0lI]/g, '');
    if(!charset) charset = 'abcdefghijklmnopqrstuvwxyz'; 
    let res = '';
    for(let i = 0; i < pwdLength; i++) res += charset.charAt(Math.floor(Math.random() * charset.length));
    setGeneratedPwd(res);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };

  const copyToClipboard = async (text) => {
    await Clipboard.setStringAsync(text);
    showToast("Copied to clipboard", "copy");
  };

  const getOriginalTotalSize = () => {
      if (!pickedFile) return 0;
      if (Array.isArray(pickedFile)) return pickedFile.reduce((acc, curr) => acc + (curr.size || 0), 0);
      return pickedFile.size || 0;
  };

  const moveMergeItem = (index, direction) => {
      const newArray = [...mergeFilesArray];
      if (direction === 'up' && index > 0) {
          [newArray[index - 1], newArray[index]] = [newArray[index], newArray[index - 1]];
      } else if (direction === 'down' && index < newArray.length - 1) {
          [newArray[index + 1], newArray[index]] = [newArray[index], newArray[index + 1]];
      }
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      setMergeFilesArray(newArray);
  };

  const removeMergeItem = (index) => {
      const newArray = mergeFilesArray.filter((_, i) => i !== index);
      setMergeFilesArray(newArray);
      if (newArray.length === 0) setPickedFile(null);
  };

  const getQRString = () => {
      let str = '';
      switch(qrGenType) {
          case 'Text': str = qrInputs.text; break;
          case 'URL': str = qrInputs.url; break;
          case 'Phone': str = qrInputs.phone ? `tel:${qrInputs.phone}` : ''; break;
          case 'Email': str = qrInputs.email ? `mailto:${qrInputs.email}` : ''; break;
          case 'SMS': str = qrInputs.phone ? `smsto:${qrInputs.phone}:${qrInputs.smsMsg}` : ''; break;
          case 'WiFi': str = qrInputs.wifiSsid ? `WIFI:T:${qrInputs.wifiType};S:${qrInputs.wifiSsid};P:${qrInputs.wifiPass};;` : ''; break;
          case 'Location': str = (qrInputs.lat && qrInputs.lng) ? `geo:${qrInputs.lat},${qrInputs.lng}` : ''; break;
          case 'UPI': str = qrInputs.upiId ? `upi://pay?pa=${qrInputs.upiId}&pn=${qrInputs.upiName}` : ''; break;
          case 'Contact':
              str = `BEGIN:VCARD\nVERSION:3.0\nN:${qrInputs.cName}\nTEL:${qrInputs.cPhone}\nEMAIL:${qrInputs.cEmail}\nURL:${qrInputs.cUrl}\nEND:VCARD`;
              if(!qrInputs.cName) str = ''; 
              break;
      }
      return str || '';
  };

  const validateQRInput = () => {
      const data = getQRString();
      if (!data.trim() || data.trim() === 'https://' || data.trim() === 'BEGIN:VCARD\nVERSION:3.0\nN:\nTEL:\nEMAIL:\nURL:\nEND:VCARD') return { valid: false, err: `Please enter valid ${qrGenType} details.` };
      if (data.length > 2953) return { valid: false, err: "Text is too long for a QR Code." };
      if (qrGenType === 'URL' && !/^(http|https):\/\/[^ "]+$/.test(qrInputs.url)) return { valid: false, err: "Please enter a valid URL." };
      if (qrGenType === 'Email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(qrInputs.email)) return { valid: false, err: "Please enter a valid email." };
      if ((qrGenType === 'Phone' || qrGenType === 'SMS') && !/^[0-9+\-\s()]+$/.test(qrInputs.phone)) return { valid: false, err: "Phone must contain only numbers." };
      if (qrGenType === 'WiFi' && !qrInputs.wifiSsid.trim()) return { valid: false, err: "SSID is required for WiFi." };
      if (qrGenType === 'Contact' && !qrInputs.cName.trim()) return { valid: false, err: "Contact Name is required." };
      if (qrGenType === 'Location' && (!qrInputs.lat || !qrInputs.lng || isNaN(qrInputs.lat) || isNaN(qrInputs.lng))) return { valid: false, err: "Enter valid Latitude and Longitude." };
      if (qrGenType === 'UPI' && !qrInputs.upiId.includes('@')) return { valid: false, err: "Please enter a valid UPI ID (e.g. name@bank)." };

      return { valid: true };
  };

          const handleLiveQRShare = () => {
              if (!qrRef.current) {
                  showToast("QR is still rendering, try again", "alert-triangle", true);
                  return;
              }
              
              qrRef.current.toDataURL(async (data) => {
                 try {
                    const cleanBase64 = String(data || '').replace(/(\r\n|\n|\r|\s)/gm, '');
                    const finalName = `QR_${qrGenType}_${Date.now()}.png`;
                    const outUri = FileSystem.cacheDirectory + finalName;
                    
                    await FileSystem.writeAsStringAsync(outUri, cleanBase64, { encoding: FileSystem.EncodingType.Base64 });
                    
                    global.ignoreBackgroundLock = true;
                    await Sharing.shareAsync(outUri, { mimeType: 'image/png', dialogTitle: 'Share QR Code' });
                    setTimeout(() => { global.ignoreBackgroundLock = false; }, 1500);
                 } catch(e) { 
                     showToast("Share Cancelled or Failed", "alert-triangle", true);
                     setTimeout(() => { global.ignoreBackgroundLock = false; }, 1500); 
                 }
              });
          };

          // 🚀 CRASH-PROOF QR SAVE (Gallery + Tools History + Fallback Storage)
          const handleSaveQRToGallery = () => {
              if (!qrRef.current) {
                  showToast("QR is still rendering, try again", "alert-triangle", true);
                  return;
              }
              
              qrRef.current.toDataURL(async (data) => {
                 try {
                    await initToolsSystem();
                    const cleanBase64 = String(data || '').replace(/(\r\n|\n|\r|\s)/gm, '');
                    const finalName = `QR_${qrGenType}_${Date.now().toString().slice(-5)}.png`;
                    const persistentUri = TOOLS_DIR + finalName;
                    
                    await FileSystem.writeAsStringAsync(persistentUri, cleanBase64, { encoding: FileSystem.EncodingType.Base64 });

                    // ImageManipulator se clean PNG banayenge taaki Android Gallery 100% accept kare
                    const processedImg = await ImageManipulator.manipulateAsync(
                        persistentUri,
                        [],
                        { compress: 1, format: ImageManipulator.SaveFormat.PNG }
                    );
                    await FileSystem.copyAsync({ from: processedImg.uri, to: persistentUri });
                    const fileInfo = await FileSystem.getInfoAsync(persistentUri);

                                        // History me bhi save karo taaki baad me wahan se bhi open/share ho sake
                    if (settings.keepHistory) {
                        const nowMs = Date.now();
                        const newLog = {
                            id: nowMs.toString(),
                            timestamp: nowMs,
                            title: 'QR Generator',
                            name: finalName,
                            date: new Date().toLocaleDateString(),
                            uri: persistentUri,
                            ext: 'png',
                            size: fileInfo.size || 20480
                        };
                        setHistory(prev => {
                            const cutoff = Date.now() - HISTORY_RETENTION_MS;
                            const activePrev = prev.filter(item => getHistoryItemTimestamp(item) >= cutoff);
                            const updated = [newLog, ...activePrev].slice(0, 50);
                            AsyncStorage.setItem('TOOLS_HISTORY', JSON.stringify(updated)).catch(() => {});
                            return updated;
                        });
                    }

                    global.ignoreBackgroundLock = true;
                    const { status } = await MediaLibrary.requestPermissionsAsync(true);
                    
                    if (status === 'granted') {
                        await MediaLibrary.saveToLibraryAsync(processedImg.uri);
                        showToast("QR Saved to Gallery & History!", "check-circle");
                        await logActivity('Tools', 'QR_SAVED', `Saved QR code (${finalName}) to Gallery.`, 'WORKFLOW');
                    } else {
                        showToast("Gallery permission denied, saved in History", "alert-triangle", true);
                    }
                    
                    setTimeout(() => { global.ignoreBackgroundLock = false; }, 1500);
                 } catch(e) { 
                     console.log("QR Save error:", e);
                     showToast("Saved in Tools History! Use Share to save externally.", "info");
                     setTimeout(() => { global.ignoreBackgroundLock = false; }, 1500);
                 }
              });
          };


          const triggerProcessing = async () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    Keyboard.dismiss();

    if (activeTool.id === 'compress_img') {
        if (!targetKB || isNaN(targetKB)) { showToast("Please enter target size", "alert-triangle", true); return; }
        if (parseInt(targetKB) < minPossibleKB) { 
            setConfirmModal({ visible: true, isAlertOnly: true, title: 'Hardware Limit', subtitle: `Compressing below ${minPossibleKB} KB is impossible without destroying resolution. Please increase target size.` });
            return; 
        }
    }
    
    if (activeTool.id === 'pdf_merge' && mergeFilesArray.length < 2) { showToast("Select at least 2 PDFs", "alert-triangle", true); return; }
    if (activeTool.id === 'pdf_split' && pdfSplitMode !== 'all' && !pdfSplitInput) { showToast("Enter valid pages/range", "alert-triangle", true); return; }

    setIsProcessing(true);
    setProgress(15); 
    await new Promise(resolve => setTimeout(resolve, 150));

    try {
      const dirInfo = await FileSystem.getInfoAsync(TOOLS_DIR);
      if (!dirInfo.exists) await FileSystem.makeDirectoryAsync(TOOLS_DIR, { intermediates: true });

      let outputUri = '';
      let safeCustomName = customName.replace(/[^a-zA-Z0-9.\-_]/g, '_') || `Output_${Date.now()}`;
      let finalName = safeCustomName;
      let extractedFilesArray = []; 
      const originalTotalSize = getOriginalTotalSize();
      let resultStats = null; 

      // 🚀 CRITICAL OOM CRASH FIX: RAM Safety Lock
      // JSZip, PDF-lib, aur XLSX libraries poori file RAM me load karti hain.
      // 40MB se badi file par app RAM full karke crash ho sakta hai.
      const RAM_HEAVY_TOOLS = ['zip_create', 'zip_extract', 'pdf_merge', 'pdf_split', 'csv_xlsx', 'txt_pdf', 'img_pdf'];
      if (RAM_HEAVY_TOOLS.includes(activeTool.id) && originalTotalSize > 40 * 1024 * 1024) {
          setIsProcessing(false);
          setConfirmModal({ 
              visible: true, 
              isAlertOnly: true, 
              title: 'Hardware Limit', 
              subtitle: `The selected files (${formatBytes(originalTotalSize)}) are too large for offline mobile processing.\n\nPlease keep the total size under 40 MB to prevent the app from crashing.` 
          });
          return;
      }

      if (activeTool.id === 'compress_img') {
        const targetBytes = parseInt(targetKB) * 1024;
        let bestUri = pickedFile.uri; let bestSize = pickedFile.size;

        if (bestSize > targetBytes) {
            let minQ = 0.0, maxQ = 1.0, currentQ = 0.5;
            for (let i = 0; i < 6; i++) {
                let manip = await ImageManipulator.manipulateAsync(pickedFile.uri, [], { compress: currentQ, format: ImageManipulator.SaveFormat.JPEG });
                let info = await FileSystem.getInfoAsync(manip.uri);
                if (info.size <= targetBytes) { bestUri = manip.uri; bestSize = info.size; minQ = currentQ; } 
                else { maxQ = currentQ; }
                currentQ = (minQ + maxQ) / 2;
                setProgress(30 + (i * 10));
            }
            if (bestSize > targetBytes || bestUri === pickedFile.uri) {
                setProgress(90);
                let manip = await ImageManipulator.manipulateAsync(pickedFile.uri, [{ resize: { width: 720 } }], { compress: 0.4, format: ImageManipulator.SaveFormat.JPEG });
                let info = await FileSystem.getInfoAsync(manip.uri);
                bestUri = manip.uri; bestSize = info.size;
            }
        }
        outputUri = bestUri;
        finalName = finalName.replace(/\.[^/.]+$/, "") + '.jpg';
        resultStats = { type: 'compress_img', original: originalTotalSize, new: bestSize };
      }
      
      else if (activeTool.id === 'strip_exif') {
        setProgress(50);
        const manip = await ImageManipulator.manipulateAsync(pickedFile.uri, [], { compress: 1.0, format: ImageManipulator.SaveFormat.JPEG });
        outputUri = manip.uri;
        finalName = finalName.replace(/\.[^/.]+$/, "") + '.jpg';
        const newInfo = await FileSystem.getInfoAsync(manip.uri);
        resultStats = { type: 'metadata', size: newInfo.size };
      }
      
      else if (activeTool.id === 'img_pdf') {
        setProgress(40);
        let html = '';
        const assets = Array.isArray(pickedFile) ? pickedFile : [pickedFile];
        for (let i = 0; i < assets.length; i++) {
           const b64 = await FileSystem.readAsStringAsync(assets[i].uri, { encoding: FileSystem.EncodingType.Base64 });
           html += `<div style="display:flex; justify-content:center; align-items:center; height:95vh; page-break-after:always;"><img src="data:image/jpeg;base64,${b64}" style="max-width:100%; max-height:100%; object-fit:contain;" /></div>`;
        }
        const { uri } = await Print.printToFileAsync({ html });
        outputUri = uri;
        finalName = finalName.replace(/\.[^/.]+$/, "") + '.pdf';
        const newInfo = await FileSystem.getInfoAsync(uri);
        resultStats = { type: 'file_creation', size: newInfo.size };
      }
      
      else if (activeTool.id === 'txt_pdf') {
        setProgress(50);
        const text = await FileSystem.readAsStringAsync(pickedFile.uri, { encoding: FileSystem.EncodingType.UTF8 });
        const formattedText = text.replace(/\n/g, '<br>');
        const html = `<div style="padding: 20px; font-family: sans-serif; font-size: 16px; white-space: pre-wrap;">${formattedText}</div>`;
        const { uri } = await Print.printToFileAsync({ html });
        outputUri = uri;
        finalName = finalName.replace(/\.[^/.]+$/, "") + '.pdf';
        const newInfo = await FileSystem.getInfoAsync(uri);
        resultStats = { type: 'file_creation', size: newInfo.size };
      }

      else if (activeTool.id === 'pdf_merge') {
        setProgress(30);
        const mergedPdf = await PDFDocument.create();
        for (let i = 0; i < mergeFilesArray.length; i++) {
            setProgress(30 + (i * 10));
            const b64 = await FileSystem.readAsStringAsync(mergeFilesArray[i].uri, { encoding: FileSystem.EncodingType.Base64 });
            const pdfDoc = await PDFDocument.load(b64);
            const copiedPages = await mergedPdf.copyPages(pdfDoc, pdfDoc.getPageIndices());
            copiedPages.forEach((page) => mergedPdf.addPage(page));
            
            // 🚀 ANTI-FREEZE FIX
            await new Promise(res => setTimeout(res, 30));
        }
        setProgress(80);
        const pdfBytes = await mergedPdf.saveAsBase64();
        outputUri = FileSystem.cacheDirectory + finalName + '.pdf';
        await FileSystem.writeAsStringAsync(outputUri, pdfBytes, { encoding: FileSystem.EncodingType.Base64 });
        finalName = finalName.replace(/\.[^/.]+$/, "") + '.pdf';
        const newInfo = await FileSystem.getInfoAsync(outputUri);
        resultStats = { type: 'pdf_merge', count: mergeFilesArray.length, size: newInfo.size };
      }

      else if (activeTool.id === 'pdf_split') {
        setProgress(30);
        const b64 = await FileSystem.readAsStringAsync(pickedFile.uri, { encoding: FileSystem.EncodingType.Base64 });
        const pdfDoc = await PDFDocument.load(b64);
        const totalPages = pdfDoc.getPageCount();
        
        let pagesToExtract = [];
        if (pdfSplitMode === 'all') {
            for(let i=0; i<totalPages; i++) pagesToExtract.push(i);
        } else if (pdfSplitMode === 'range') {
            const parts = pdfSplitInput.split('-');
            let start = parseInt(parts[0]) - 1; let end = parseInt(parts[1]) - 1;
            if(isNaN(start) || isNaN(end) || start < 0 || end >= totalPages || start > end) throw new Error("Invalid page range");
            for(let i=start; i<=end; i++) pagesToExtract.push(i);
        } else if (pdfSplitMode === 'custom') {
            const parts = pdfSplitInput.split(',');
            for(let p of parts) {
                let pNum = parseInt(p.trim()) - 1;
                if(!isNaN(pNum) && pNum >= 0 && pNum < totalPages) pagesToExtract.push(pNum);
            }
            if(pagesToExtract.length === 0) throw new Error("Invalid pages entered");
        }

        setProgress(50);
        
        if (pdfSplitMode === 'all') {
            const zip = new JSZip();
            for (let i of pagesToExtract) {
                const newPdf = await PDFDocument.create();
                const [copiedPage] = await newPdf.copyPages(pdfDoc, [i]);
                newPdf.addPage(copiedPage);
                const newPdfBase64 = await newPdf.saveAsBase64();
                zip.file(`Page_${i + 1}.pdf`, newPdfBase64, { base64: true });
            }
            setProgress(80);
            const zipBase64 = await zip.generateAsync({ type: "base64" });
            outputUri = FileSystem.cacheDirectory + finalName + '_Split.zip';
            await FileSystem.writeAsStringAsync(outputUri, zipBase64, { encoding: FileSystem.EncodingType.Base64 });
            finalName = finalName.replace(/\.[^/.]+$/, "") + '_Split.zip';
            const newInfo = await FileSystem.getInfoAsync(outputUri);
            resultStats = { type: 'pdf_split_zip', count: pagesToExtract.length, size: newInfo.size };
        } else {
            const newPdf = await PDFDocument.create();
            const copiedPages = await newPdf.copyPages(pdfDoc, pagesToExtract);
            copiedPages.forEach((page) => newPdf.addPage(page));
            setProgress(80);
            const newPdfBase64 = await newPdf.saveAsBase64();
            outputUri = FileSystem.cacheDirectory + finalName + '.pdf';
            await FileSystem.writeAsStringAsync(outputUri, newPdfBase64, { encoding: FileSystem.EncodingType.Base64 });
            finalName = finalName.replace(/\.[^/.]+$/, "") + '.pdf';
            const newInfo = await FileSystem.getInfoAsync(outputUri);
            resultStats = { type: 'pdf_extract', count: pagesToExtract.length, size: newInfo.size };
        }
      }
      
      else if (activeTool.id === 'csv_xlsx') {
        setProgress(50);
        const csvText = await FileSystem.readAsStringAsync(pickedFile.uri, { encoding: FileSystem.EncodingType.UTF8 });
        const wb = XLSX.read(csvText, { type: 'string' });
        const base64Xlsx = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
        outputUri = FileSystem.cacheDirectory + finalName + '.xlsx'; 
        await FileSystem.writeAsStringAsync(outputUri, base64Xlsx, { encoding: FileSystem.EncodingType.Base64 });
        finalName = finalName.replace(/\.[^/.]+$/, "") + '.xlsx';
        const newInfo = await FileSystem.getInfoAsync(outputUri);
        resultStats = { type: 'file_creation', size: newInfo.size };
      }
      
      else if (activeTool.id === 'zip_create') {
        setProgress(40);
        const zip = new JSZip();
        const assets = Array.isArray(pickedFile) ? pickedFile : [pickedFile];
        for (let i = 0; i < assets.length; i++) {
           const b64 = await FileSystem.readAsStringAsync(assets[i].uri, { encoding: FileSystem.EncodingType.Base64 });
           zip.file(assets[i].name, b64, {base64: true});
           
           // 🚀 ANTI-FREEZE FIX: JS thread ko saans lene do taaki screen na atke
           if (i % 2 === 0) await new Promise(res => setTimeout(res, 25));
        }
        setProgress(70);
        const zipBase64 = await zip.generateAsync({type:"base64"});
        outputUri = FileSystem.cacheDirectory + finalName + '.zip';
        await FileSystem.writeAsStringAsync(outputUri, zipBase64, { encoding: FileSystem.EncodingType.Base64 });
        finalName = finalName.replace(/\.[^/.]+$/, "") + '.zip';
        const newInfo = await FileSystem.getInfoAsync(outputUri);
        resultStats = { type: 'zip_create', count: assets.length, size: newInfo.size };
      }
      
      else if (activeTool.id === 'zip_extract') {
        setProgress(40);
        const fileContent = await FileSystem.readAsStringAsync(pickedFile.uri, { encoding: FileSystem.EncodingType.Base64 });
        const zip = new JSZip();
        const loadedZip = await zip.loadAsync(fileContent, {base64: true});
        setProgress(70);
        
        for (const filename of Object.keys(loadedZip.files)) {
            if (!loadedZip.files[filename].dir) {
                const extractedBase64 = await loadedZip.files[filename].async("base64");
                const cleanName = filename.split('/').pop().replace(/[^a-zA-Z0-9.\-_]/g, '_'); 
                const tempUri = FileSystem.cacheDirectory + 'ext_' + Date.now() + '_' + cleanName;
                await FileSystem.writeAsStringAsync(tempUri, extractedBase64, { encoding: FileSystem.EncodingType.Base64 });
                
                const persistentUri = TOOLS_DIR + cleanName;
                await FileSystem.copyAsync({ from: tempUri, to: persistentUri });
                const info = await FileSystem.getInfoAsync(persistentUri);
                extractedFilesArray.push({ name: cleanName, uri: persistentUri, size: info.size });
            }
        }
        if(extractedFilesArray.length === 0) throw new Error("ZIP is empty");
      }
      
      else if (activeTool.id === 'minify_code') {
        setProgress(50);
        let content = await FileSystem.readAsStringAsync(pickedFile.uri, { encoding: FileSystem.EncodingType.UTF8 });
        content = content.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '').replace(/\s+/g, ' ').trim();
        const originalExt = pickedFile.name.split('.').pop();
        finalName = finalName.replace(/\.[^/.]+$/, "") + `.${originalExt}`;
        outputUri = FileSystem.cacheDirectory + finalName;
        await FileSystem.writeAsStringAsync(outputUri, content, { encoding: FileSystem.EncodingType.UTF8 });
        const newInfo = await FileSystem.getInfoAsync(outputUri);
        resultStats = { type: 'compress_img', original: originalTotalSize, new: newInfo.size }; 
      }
      
      else if (activeTool.id === 'base64_tool') {
        const encoded = CryptoJS.enc.Base64.stringify(CryptoJS.enc.Utf8.parse(base64Input));
        setBase64Output(encoded);
        setIsProcessing(false); setProgress(100); showToast("Encoded to Base64", "check-circle"); return;
      }
      
      else if (activeTool.id === 'checksum_tool') {
        setProgress(50);
        const fileContent = await FileSystem.readAsStringAsync(pickedFile.uri, { encoding: FileSystem.EncodingType.Base64 });
        setProgress(70);
        setChecksumResult({ md5: CryptoJS.MD5(fileContent).toString(), sha256: CryptoJS.SHA256(fileContent).toString() });
        setIsProcessing(false); setProgress(100); showToast("Checksum Generated", "check-circle"); return;
      }

      setProgress(90);

      if (activeTool.id !== 'zip_extract') {
          // Ensure unique file name in TOOLS_DIR so old history files are never overwritten
          let checkInfo = await FileSystem.getInfoAsync(TOOLS_DIR + finalName);
          if (checkInfo.exists) {
              const dotIdx = finalName.lastIndexOf('.');
              const base = dotIdx !== -1 ? finalName.slice(0, dotIdx) : finalName;
              const ext = dotIdx !== -1 ? finalName.slice(dotIdx) : '';
              finalName = `${base}_${Date.now().toString().slice(-4)}${ext}`;
          }

          const persistentUri = TOOLS_DIR + finalName;
          await FileSystem.copyAsync({ from: outputUri, to: persistentUri });
          const outInfo = await FileSystem.getInfoAsync(persistentUri);
          
          // 🚀 FIX: Save exact finalName WITH extension (.pdf, .jpg, .zip, .xlsx)
          setOutputFileName(finalName);
          setOutputFileUri(persistentUri);
          setProgress(100);
          
          if (!resultStats) resultStats = { type: 'file_creation', size: outInfo.size };
          setProcessedStats(resultStats);
          setTimeout(() => finalizeProcessing(finalName, persistentUri, outInfo.size), 300);
      } else {
          setOutputFileUri(extractedFilesArray); 
          setProgress(100);
          setProcessedStats({ type: 'zip_extract', count: extractedFilesArray.length });
          setTimeout(() => finalizeMultiProcessing(extractedFilesArray), 300);
      }

    } catch (e) {
      console.log("TOOL ERROR: ", e);
      setIsProcessing(false); setProcessSuccess(false); setProgress(0);
      showToast(e.message ? e.message.substring(0, 40) : "Failed to process.", "x-circle", true);
    }
  };

  // Helper: Ensures filename always has its extension
  const ensureFileNameWithExt = (uri, givenName) => {
      const uriExt = uri ? uri.split('.').pop()?.toLowerCase() : '';
      let cleanName = (givenName || outputFileName || `File_${Date.now()}`).trim();
      if (uriExt && uriExt.length <= 5 && !cleanName.toLowerCase().endsWith(`.${uriExt}`)) {
          cleanName = `${cleanName}.${uriExt}`;
      }
      return cleanName;
  };

  const finalizeProcessing = async (fileName, uri, size = 0) => {
     setIsProcessing(false); setProcessSuccess(true);
     Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
     
     if (settings.keepHistory) {
         const nowMs = Date.now();
         const newLog = { 
             id: `${nowMs}_${Math.random().toString(36).slice(2, 6)}`, 
             timestamp: nowMs,
             title: activeTool?.title || 'Tool Output', 
             name: fileName, 
             date: new Date().toLocaleDateString(), 
             uri: uri, 
             ext: fileName.split('.').pop()?.toLowerCase() || 'bin', 
             size: size || 0 
         };
         setHistory(prev => {
             const cutoff = Date.now() - HISTORY_RETENTION_MS;
             const activePrev = prev.filter(item => getHistoryItemTimestamp(item) >= cutoff);
             const updatedHistory = [newLog, ...activePrev].slice(0, 50);
             AsyncStorage.setItem('TOOLS_HISTORY', JSON.stringify(updatedHistory)).catch(() => {});
             return updatedHistory;
         });
     }
     await logActivity('Tools', 'FILE_PROCESSED', `Completed utility: ${activeTool?.title}`, 'WORKFLOW');
  };

  const finalizeMultiProcessing = async (filesArray) => {
     setIsProcessing(false); setProcessSuccess(true);
     Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
     
     if (settings.keepHistory) {
         const now = Date.now();
         const newLogs = filesArray.map((f, index) => ({ 
             id: `${now}_${index}`, 
             timestamp: now,
             title: activeTool?.title || 'Extracted File', 
             name: f.name, 
             date: new Date().toLocaleDateString(), 
             uri: f.uri, 
             ext: f.name.split('.').pop()?.toLowerCase() || 'bin', 
             size: f.size || 0 
         }));
         setHistory(prev => {
             const cutoff = Date.now() - HISTORY_RETENTION_MS;
             const activePrev = prev.filter(item => getHistoryItemTimestamp(item) >= cutoff);
             const updatedHistory = [...newLogs, ...activePrev].slice(0, 50);
             AsyncStorage.setItem('TOOLS_HISTORY', JSON.stringify(updatedHistory)).catch(() => {});
             return updatedHistory;
         });
     }
     await logActivity('Tools', 'FILE_PROCESSED', `Extracted ${filesArray.length} files`, 'WORKFLOW');
  };

  const executeShare = async (uri) => {
     try {
         if (!uri) return;
         const info = await FileSystem.getInfoAsync(uri);
         if (!info.exists) {
             showToast("File no longer exists", "alert-triangle", true);
             return;
         }
         if (await Sharing.isAvailableAsync()) {
            global.ignoreBackgroundLock = true;
            const ext = uri.split('.').pop()?.toLowerCase();
            await Sharing.shareAsync(uri, { mimeType: getPreciseMimeType(ext), dialogTitle: 'Share File' });
            setTimeout(() => { global.ignoreBackgroundLock = false; }, 1500);
         }
     } catch(e) { setTimeout(() => { global.ignoreBackgroundLock = false; }, 1500); }
  };

  // 🚀 SMART DEVICE SAVE: Images go straight to Gallery, Documents/PDFs/ZIPs save with full extension via SAF
  const executeDownloadToPhone = async (uri, givenName) => {
      try {
        if (!uri) return;
        const finalFileName = ensureFileNameWithExt(uri, givenName);
        const ext = finalFileName.split('.').pop()?.toLowerCase() || '';
        const isImage = ['jpg', 'jpeg', 'png', 'webp'].includes(ext);

        global.ignoreBackgroundLock = true;

        // Agar Image hai toh seedha Phone Gallery me save karo!
        if (isImage) {
            const { status } = await MediaLibrary.requestPermissionsAsync(true);
            if (status === 'granted') {
                await MediaLibrary.saveToLibraryAsync(uri);
                showToast("Saved to Phone Gallery!", "image");
                setTimeout(() => { global.ignoreBackgroundLock = false; }, 1500);
                return;
            }
        }

        // PDF, ZIP, XLSX, TXT ya folders ke liye Android SAF
        if (Platform.OS === 'android') {
            const permissions = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
            if (permissions.granted) {
                const mimeType = getPreciseMimeType(ext);
                const createdUri = await FileSystem.StorageAccessFramework.createFileAsync(permissions.directoryUri, finalFileName, mimeType);
                const b64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
                await FileSystem.writeAsStringAsync(createdUri, b64, { encoding: FileSystem.EncodingType.Base64 });
                showToast(`Saved as ${finalFileName}`, "check-circle");
            }
            setTimeout(() => { global.ignoreBackgroundLock = false; }, 1500);
        } else {
            await executeShare(uri);
        }
      } catch (e) { 
        showToast("Save Cancelled or Failed", "x-circle", true); 
        setTimeout(() => { global.ignoreBackgroundLock = false; }, 1500); 
      }
  };

  // 🚀 SMART VAULT SAVE: Images save to SafeGallery + Files, Documents/PDFs save to FilesScreen
  const executeSaveToVault = async (uri, givenName) => {
     try {
       if (!uri) return;
       await ensureVaultKey();

       const info = await FileSystem.getInfoAsync(uri);
       if (!info.exists) {
           showToast("Source file not found", "alert-triangle", true);
           return;
       }

       const finalFileName = ensureFileNameWithExt(uri, givenName);
       const ext = finalFileName.split('.').pop()?.toLowerCase() || 'bin';
       const isImage = ['jpg', 'jpeg', 'png', 'webp'].includes(ext);

       if (isImage) {
           // SafeGallery (ScanScreen) me add karo taaki Gallery tab me turant dikhe
           const galleryFileName = `safelocker_${Date.now()}.${ext}`;
           const galleryUri = FileSystem.documentDirectory + galleryFileName;
           await FileSystem.copyAsync({ from: uri, to: galleryUri });

           const existingRaw = await AsyncStorage.getItem('SAFEGALLERY_PHOTOS');
           const existingPhotos = existingRaw ? JSON.parse(existingRaw) : [];
           const newPhotoObj = {
               id: `img_${Date.now()}`,
               uri: galleryUri,
               collectionId: null,
               isFavorite: false,
               locked: true,
               addedAt: new Date().toISOString(),
               modifiedAt: new Date().toISOString(),
               originalName: finalFileName,
               currentName: finalFileName,
               size: info.size || 0,
               width: 0,
               height: 0,
               mimeType: getPreciseMimeType(ext)
           };
           await AsyncStorage.setItem('SAFEGALLERY_PHOTOS', JSON.stringify([newPhotoObj, ...existingPhotos]));
           showToast("Saved to SafeGallery!", "shield");
           await logActivity('Tools', 'SAVED_TO_GALLERY', `Saved ${finalFileName} to SafeGallery.`, 'WORKFLOW');
           return;
       }

       // PDF, ZIP, XLSX, TXT vagairah ko FilesScreen me save karo
       const asset = { 
           uri, 
           name: finalFileName, 
           size: info.size || 0, 
           mimeType: getPreciseMimeType(ext) 
       };
       const res = await processSingleFile(asset, null, { type: 'keep_both' });
       if (res && res.status === 'success') {
           showToast("Saved to Secure Files!", "shield");
           await logActivity('Tools', 'SAVED_TO_VAULT', `Saved ${finalFileName} to Secure Files.`, 'WORKFLOW');
       } else {
           showToast("Vault save failed", "x-circle", true);
       }
     } catch (e) { 
       console.log("Vault save error:", e);
       showToast("Vault Error", "x-circle", true); 
     }
  };

   // 🚀 UNIVERSAL IN-APP PREVIEW ENGINE (Images, Text/Code, ZIP, XLSX, PDF)
  const openSmartPreview = async (uri, givenName, givenSize = 0) => {
    try {
      if (!uri) return;
      Haptics.selectionAsync();
      const info = await FileSystem.getInfoAsync(uri);
      if (!info.exists) {
        showToast("File not found on storage", "alert-triangle", true);
        return;
      }

      const finalName = ensureFileNameWithExt(uri, givenName);
      const ext = (finalName.split('.').pop() || '').toLowerCase();
      const fileSize = givenSize || info.size || 0;

      const isImg = ['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext);
      const isTxt = ['txt', 'js', 'jsx', 'ts', 'tsx', 'css', 'html', 'json', 'csv', 'md', 'xml', 'log'].includes(ext);
      const isZip = ext === 'zip';
      const isXlsx = ext === 'xlsx';
      const isPdf = ext === 'pdf';

      const previewType = isImg ? 'image' : isTxt ? 'text' : isZip ? 'zip' : isXlsx ? 'xlsx' : isPdf ? 'pdf' : 'other';

      setPreviewModal({
        visible: true,
        uri,
        name: finalName,
        ext,
        size: fileSize,
        loading: !isImg && previewType !== 'other',
        type: previewType,
        textContent: '',
        zipEntries: [],
        sheetRows: [],
        pdfPages: null,
        zoomed: false
      });

      if (isImg || previewType === 'other') return;

      // 1. Text / Code / CSV Preview (Safe 20KB slice)
      if (isTxt) {
        const rawText = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.UTF8 });
        const clipped = rawText.length > 20000 ? rawText.slice(0, 20000) + '\n\n... [Preview truncated at 20 KB]' : rawText;
        setPreviewModal(prev => ({ ...prev, loading: false, textContent: clipped || 'Empty file' }));
        return;
      }

      // 2. ZIP Archive Inspector (Under 30MB OOM Guard)
      if (isZip) {
        if (fileSize > 30 * 1024 * 1024) {
          setPreviewModal(prev => ({ ...prev, loading: false, zipEntries: [{ name: 'Archive is over 30 MB. Open externally to view contents.', size: 0, isDir: false }] }));
          return;
        }
        const b64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
        const zip = new JSZip();
        const loaded = await zip.loadAsync(b64, { base64: true });
        const entries = Object.keys(loaded.files).slice(0, 80).map(k => ({
          name: k,
          isDir: loaded.files[k].dir,
          size: loaded.files[k]._data?.uncompressedSize || 0
        }));
        setPreviewModal(prev => ({ ...prev, loading: false, zipEntries: entries }));
        return;
      }

      // 3. Excel (.xlsx) Table Preview (First 25 Rows)
      if (isXlsx) {
        if (fileSize > 20 * 1024 * 1024) {
          setPreviewModal(prev => ({ ...prev, loading: false, sheetRows: [['File over 20 MB. Open externally to view spreadsheet.']] }));
          return;
        }
        const b64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
        const wb = XLSX.read(b64, { type: 'base64' });
        const firstSheet = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(firstSheet, { header: 1 }).slice(0, 25);
        setPreviewModal(prev => ({ ...prev, loading: false, sheetRows: rows }));
        return;
      }

      // 4. PDF Page Count & Metadata Preview
      if (isPdf) {
        let pages = null;
        if (fileSize <= 25 * 1024 * 1024) {
          try {
            const b64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
            const pdfDoc = await PDFDocument.load(b64, { ignoreEncryption: true });
            pages = pdfDoc.getPageCount();
          } catch (e) {}
        }
        setPreviewModal(prev => ({ ...prev, loading: false, pdfPages: pages }));
      }
    } catch (e) {
      setPreviewModal(prev => ({ ...prev, loading: false }));
    }
  };

  // 🚀 CRASH-PROOF OPEN: Temp cache copy ensures Android FileProvider opens PDFs/Images/Excel smoothly
  const executeOpenHistory = async (uri, ext) => {
      try {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        const info = await FileSystem.getInfoAsync(uri);
        if (!info.exists) {
            showToast("File was deleted from storage", "alert-triangle", true);
            setHistory(prev => {
                const cleaned = prev.filter(item => item.uri !== uri);
                AsyncStorage.setItem('TOOLS_HISTORY', JSON.stringify(cleaned)).catch(() => {});
                return cleaned;
            });
            return;
        }

        const cleanExt = (ext || uri.split('.').pop() || '').toLowerCase();
        const tempOpenUri = `${FileSystem.cacheDirectory}open_temp_${Date.now()}.${cleanExt}`;
        await FileSystem.copyAsync({ from: uri, to: tempOpenUri });

        global.ignoreBackgroundLock = true;
        if (Platform.OS === 'android') {
            const contentUri = await FileSystem.getContentUriAsync(tempOpenUri);
            await IntentLauncher.startActivityAsync('android.intent.action.VIEW', { 
                data: contentUri, 
                flags: 1, 
                type: getPreciseMimeType(cleanExt) 
            });
        } else {
            await Sharing.shareAsync(tempOpenUri);
        }
        setTimeout(() => { global.ignoreBackgroundLock = false; }, 1500);
      } catch (e) { 
        showToast("No app found to open this file", "alert-triangle", true); 
        setTimeout(() => { global.ignoreBackgroundLock = false; }, 1500); 
      }
  };

  const closeProcessingFlow = () => {
     setPickedFile(null); setMergeFilesArray([]); setIsProcessing(false); setProcessSuccess(false);
     setProgress(0); setOutputFileUri(null); setOutputFileName(''); setActiveTool(null);
     setProcessedStats(null); 
     setBase64Input(''); setBase64Output(''); setChecksumResult(null); setQrScanResult(null); setIsFlashOn(false);
     Keyboard.dismiss();
  };

  const handleHistoryLongPress = (id) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setIsSelectionMode(true);
    if (!selectedHistoryIds.includes(id)) setSelectedHistoryIds([...selectedHistoryIds, id]);
  };

  const handleHistoryPress = (id, uri, ext) => {
    if (isSelectionMode) {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        if (selectedHistoryIds.includes(id)) {
            const newSel = selectedHistoryIds.filter(item => item !== id);
            setSelectedHistoryIds(newSel);
            if (newSel.length === 0) setIsSelectionMode(false);
        } else {
            setSelectedHistoryIds([...selectedHistoryIds, id]);
        }
    } else {
        executeOpenHistory(uri, ext);
    }
  };

  const handleSelectAllHistory = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (selectedHistoryIds.length === history.length) {
        setSelectedHistoryIds([]);
        setIsSelectionMode(false);
    } else {
        setSelectedHistoryIds(history.map(h => h.id));
    }
  };

  const saveSelectedHistoryToVault = async () => {
    const itemsToSave = history.filter(h => selectedHistoryIds.includes(h.id));
    setIsSelectionMode(false);
    setSelectedHistoryIds([]);
    for (let item of itemsToSave) {
        await executeSaveToVault(item.uri, item.name);
    }
  };

  const deleteSelectedHistory = () => {
    setConfirmModal({
      visible: true, isAlertOnly: false, title: 'Delete Selected', subtitle: `Delete ${selectedHistoryIds.length} file(s) permanently from history?`,
      onConfirm: async () => {
         const itemsToDelete = history.filter(h => selectedHistoryIds.includes(h.id));
         const updated = history.filter(h => !selectedHistoryIds.includes(h.id));
         setHistory(updated);
         await AsyncStorage.setItem('TOOLS_HISTORY', JSON.stringify(updated));
         
         for (let item of itemsToDelete) {
             try { await FileSystem.deleteAsync(item.uri, { idempotent: true }); } catch(e) {}
         }
         
         setConfirmModal({ ...confirmModal, visible: false });
         setIsSelectionMode(false); setSelectedHistoryIds([]);
         showToast(`${itemsToDelete.length} file(s) deleted`);
      }
    });
  };

  const shareSelectedHistory = async () => {
     if (selectedHistoryIds.length === 1) {
         const item = history.find(h => h.id === selectedHistoryIds[0]);
         setIsSelectionMode(false); setSelectedHistoryIds([]);
         if (item) await executeShare(item.uri);
         return;
     }
     
     try {
         setIsSelectionMode(false); 
         showToast("Packing files to share...", "package");
         global.ignoreBackgroundLock = true;
         
         const zip = new JSZip();
         const itemsToShare = history.filter(h => selectedHistoryIds.includes(h.id));
         for (let item of itemsToShare) {
             const b64 = await FileSystem.readAsStringAsync(item.uri, { encoding: FileSystem.EncodingType.Base64 });
             zip.file(item.name, b64, { base64: true });
         }
         const zipBase64 = await zip.generateAsync({ type: "base64" });
         const outUri = FileSystem.cacheDirectory + `SharedFiles_${Date.now()}.zip`;
         await FileSystem.writeAsStringAsync(outUri, zipBase64, { encoding: FileSystem.EncodingType.Base64 });
         
         await Sharing.shareAsync(outUri, { mimeType: 'application/zip' });
         setTimeout(() => { global.ignoreBackgroundLock = false; }, 1500);
         setSelectedHistoryIds([]);
     } catch(e) {
         showToast("Action Failed", "x-circle", true);
         setTimeout(() => { global.ignoreBackgroundLock = false; }, 1500);
     }
  };

  const clearAllHistory = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setConfirmModal({
      visible: true, isAlertOnly: false, title: 'Clear History', subtitle: 'Wipe all generated tool files from history?',
      onConfirm: async () => {
         setHistory([]);
         await AsyncStorage.removeItem('TOOLS_HISTORY');
         try { 
           await FileSystem.deleteAsync(TOOLS_DIR, { idempotent: true }); 
           await FileSystem.makeDirectoryAsync(TOOLS_DIR, { intermediates: true }); 
         } catch(e) {}
         setConfirmModal({ ...confirmModal, visible: false });
         showToast("History cleared");
      }
    });
  };

  const TABS = ['All', 'PDF', 'Image', 'Security', 'File', 'Tools', 'Developer'];
  let displayTools = initialTools;
  if (activeCategory !== 'All') displayTools = displayTools.filter(t => t.category === activeCategory);
  const filteredTools = displayTools.filter(t => t.title.toLowerCase().includes(searchQuery.toLowerCase()));

  const renderToolInputs = () => {

    if (activeTool?.id === 'qr_scan') {
        if (!camPermission) return <View />;
        if (!camPermission.granted) {
            return (
                <View style={{ marginTop: 20, alignItems: 'center' }}>
                    <Feather name="camera-off" size={48} color={themeColors.textLight} />
                    <Text style={{ color: themeColors.textDark, marginTop: 10, textAlign: 'center' }}>Camera access is required to scan QR codes.</Text>
                    <TouchableOpacity style={[styles.actionBtn, { backgroundColor: primaryColor, marginTop: 20 }]} onPress={requestCamPermission}>
                        <Text style={{ color: '#FFF', fontWeight: '800' }}>Grant Permission</Text>
                    </TouchableOpacity>
                </View>
            );
        }
        
        if (qrScanResult) {
            const isUrl = /^https?:\/\//i.test(qrScanResult);
            const isTel = /^tel:/i.test(qrScanResult);
            const isMail = /^mailto:/i.test(qrScanResult);
            const isUpi = /^upi:\/\//i.test(qrScanResult);
            const isGeo = /^geo:/i.test(qrScanResult);
            const isWifi = /^WIFI:/i.test(qrScanResult);

            const qrTypeLabel = isUpi ? '💸 UPI Payment QR' : isUrl ? '🌐 Website Link' : isWifi ? '📶 Wi-Fi Network' : isTel ? '📞 Phone Number' : isMail ? '✉️ Email Address' : isGeo ? '📍 Map Location' : '📄 Text / Data QR';

            return (
                <View style={{ width: '100%', marginTop: 10 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                        <Text style={{ color: themeColors.textDark, fontWeight: '800', fontSize: 15 }}>Scan Result</Text>
                        <View style={{ backgroundColor: primaryColor + '20', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 100 }}>
                            <Text style={{ color: primaryColor, fontSize: 11, fontWeight: '800' }}>{qrTypeLabel}</Text>
                        </View>
                    </View>

                    <View style={{ backgroundColor: themeColors.inputBg, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: isDark ? '#334155' : '#E2E8F0' }}>
                        <Text style={{ color: themeColors.textDark, fontSize: 15, lineHeight: 22 }} selectable>
                           {isWifi ? qrScanResult.split(';').filter(Boolean).map(x => x.replace('WIFI:', '')).join('\n') : qrScanResult}
                        </Text>
                    </View>

                    <View style={{ flexDirection: 'row', gap: 10, marginTop: 18 }}>
                        <TouchableOpacity style={[styles.alertBtn, { backgroundColor: primaryColor }]} onPress={() => copyToClipboard(qrScanResult)}>
                            <Feather name="copy" size={16} color="#FFF" style={{ marginRight: 6 }}/>
                            <Text style={{ color: '#FFF', fontWeight: '800' }}>Copy</Text>
                        </TouchableOpacity>
                                           {(isUrl || isTel || isMail || isUpi || isGeo) && (
                            <TouchableOpacity style={[styles.alertBtn, { backgroundColor: '#10B981' }]} onPress={() => {
                                global.ignoreBackgroundLock = true;
                                Linking.openURL(qrScanResult)
                                  .catch(() => showToast("App not found", "alert-triangle", true))
                                  .finally(() => { setTimeout(() => { global.ignoreBackgroundLock = false; }, 1500); });
                            }}>
                                <Feather name="external-link" size={16} color="#FFF" style={{ marginRight: 6 }}/>
                                <Text style={{ color: '#FFF', fontWeight: '800' }}>{isUrl ? 'Open Link' : isTel ? 'Dial' : isMail ? 'Email' : isUpi ? 'Pay UPI' : 'Open Maps'}</Text>
                            </TouchableOpacity>
                        )}
                        {isWifi && (
                             <TouchableOpacity style={[styles.alertBtn, { backgroundColor: '#10B981' }]} onPress={() => {
                                 const passMatch = qrScanResult.match(/P:([^;]+);/);
                                 copyToClipboard(passMatch ? passMatch[1] : qrScanResult);
                             }}>
                                <Feather name="wifi" size={16} color="#FFF" style={{ marginRight: 6 }}/>
                                <Text style={{ color: '#FFF', fontWeight: '800' }}>Copy Wi-Fi Pass</Text>
                            </TouchableOpacity>
                        )}
                    </View>
                    <TouchableOpacity style={[styles.actionBtn, { backgroundColor: primaryColor+'20', marginTop: 10 }]} onPress={() => setQrScanResult(null)}>
                        <Feather name="maximize" size={16} color={primaryColor} style={{marginRight: 6}} />
                        <Text style={{ color: primaryColor, fontWeight: '800' }}>Scan Another QR</Text>
                    </TouchableOpacity>
                </View>
            );
        }

         const screenWidth = Dimensions.get('window').width;
        const scanBoxSize = screenWidth * 0.65;

        return (
            <View style={{ height: 460, borderRadius: 24, overflow: 'hidden', marginTop: 10 }}>
                <CameraView 
                   style={{ flex: 1 }} 
                   facing={cameraFacing}
                   enableTorch={isFlashOn}
                   barcodeScannerSettings={{ barcodeTypes: ['qr', 'ean13', 'ean8', 'code128', 'code39', 'pdf417', 'aztec', 'datamatrix'] }} 
                   onBarcodeScanned={({ data }) => { if (data) { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); setQrScanResult(data); } }} 
                >
                    <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', alignItems: 'center' }}>
                         <View style={{ width: scanBoxSize, height: scanBoxSize, backgroundColor: 'transparent', borderWidth: 2, borderColor: 'rgba(255,255,255,0.8)', borderRadius: 20 }}>
                             <View style={{ position: 'absolute', top: -2, left: -2, width: 32, height: 32, borderTopWidth: 4, borderLeftWidth: 4, borderColor: primaryColor, borderTopLeftRadius: 20 }} />
                             <View style={{ position: 'absolute', top: -2, right: -2, width: 32, height: 32, borderTopWidth: 4, borderRightWidth: 4, borderColor: primaryColor, borderTopRightRadius: 20 }} />
                             <View style={{ position: 'absolute', bottom: -2, left: -2, width: 32, height: 32, borderBottomWidth: 4, borderLeftWidth: 4, borderColor: primaryColor, borderBottomLeftRadius: 20 }} />
                             <View style={{ position: 'absolute', bottom: -2, right: -2, width: 32, height: 32, borderBottomWidth: 4, borderRightWidth: 4, borderColor: primaryColor, borderBottomRightRadius: 20 }} />
                         </View>
                         <Text style={{ color: '#FFF', fontWeight: '800', marginTop: 18, fontSize: 15 }}>Point at QR or Upload Image Below</Text>
                    </View>
                </CameraView>
                
                <View style={{ position: 'absolute', bottom: 18, width: '100%', flexDirection: 'row', justifyContent: 'space-evenly', alignItems: 'center', paddingHorizontal: 16 }}>
                    <TouchableOpacity style={{ width: 50, height: 50, borderRadius: 25, backgroundColor: isFlashOn ? primaryColor : 'rgba(0,0,0,0.65)', justifyContent: 'center', alignItems: 'center' }} onPress={() => setIsFlashOn(!isFlashOn)}>
                        <Feather name={isFlashOn ? "zap" : "zap-off"} size={20} color="#FFF" />
                    </TouchableOpacity>
                    
                    <TouchableOpacity style={{ height: 50, paddingHorizontal: 18, borderRadius: 25, backgroundColor: primaryColor, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, elevation: 6 }} onPress={() => scanQRFromGallery(false)}>
                        <Feather name="image" size={18} color="#FFF" />
                        <Text style={{ color: '#FFF', fontWeight: '800', fontSize: 13 }}>Upload QR</Text>
                    </TouchableOpacity>

                    <TouchableOpacity style={{ width: 50, height: 50, borderRadius: 25, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'center', alignItems: 'center' }} onPress={() => scanQRFromGallery(true)}>
                        <Feather name="scissors" size={20} color="#FFF" />
                    </TouchableOpacity>
                    
                    <TouchableOpacity style={{ width: 50, height: 50, borderRadius: 25, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'center', alignItems: 'center' }} onPress={() => setCameraFacing(prev => prev === 'back' ? 'front' : 'back')}>
                        <Feather name="refresh-ccw" size={20} color="#FFF" />
                    </TouchableOpacity>
                </View>
            </View>
        );
    }

    if (activeTool?.id === 'qr_gen') {
        const qrString = getQRString();
        const charCount = qrString.length;
        const isLimitExceeded = charCount > 2953;
        const validation = validateQRInput();
        const isValid = validation.valid && qrString.trim() !== '' && qrString !== 'https://' && qrString !== 'BEGIN:VCARD\nVERSION:3.0\nN:\nTEL:\nEMAIL:\nURL:\nEND:VCARD';

        return (
            <View style={{ width: '100%', alignItems: 'center' }}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ width: '100%', marginBottom: 16 }}>
                    {['Text', 'URL', 'Phone', 'Email', 'SMS', 'WiFi', 'UPI', 'Contact', 'Location'].map(t => (
                        <TouchableOpacity key={t} onPress={() => { Haptics.selectionAsync(); setQrGenType(t); }} style={{ paddingHorizontal: 16, paddingVertical: 8, borderRadius: 20, backgroundColor: qrGenType === t ? primaryColor : themeColors.inputBg, marginRight: 8 }}>
                           <Text style={{ color: qrGenType === t ? '#FFF' : themeColors.textDark, fontWeight: '700' }}>{t}</Text>
                        </TouchableOpacity>
                    ))}
                </ScrollView>

                <View style={{ width: '100%', marginBottom: 8 }}>
                    {qrGenType === 'Text' && <TextInput style={[styles.inputBox, { height: 100, textAlignVertical: 'top', paddingTop: 12, color: themeColors.textDark }]} multiline value={qrInputs.text} onChangeText={(v)=>setQrInputs({...qrInputs, text: v})} placeholder="Enter plain text..." placeholderTextColor="#94A3B8" />}
                    {qrGenType === 'URL' && <TextInput style={[styles.inputBox, { color: themeColors.textDark }]} value={qrInputs.url} keyboardType="url" autoCapitalize="none" onChangeText={(v)=>setQrInputs({...qrInputs, url: v})} placeholder="https://..." placeholderTextColor="#94A3B8" />}
                    {qrGenType === 'Phone' && <TextInput style={[styles.inputBox, { color: themeColors.textDark }]} value={qrInputs.phone} keyboardType="phone-pad" onChangeText={(v)=>setQrInputs({...qrInputs, phone: v})} placeholder="Phone Number" placeholderTextColor="#94A3B8" />}
                    {qrGenType === 'Email' && <TextInput style={[styles.inputBox, { color: themeColors.textDark }]} value={qrInputs.email} keyboardType="email-address" autoCapitalize="none" onChangeText={(v)=>setQrInputs({...qrInputs, email: v})} placeholder="Email Address" placeholderTextColor="#94A3B8" />}
                    {qrGenType === 'SMS' && (
                        <View style={{ gap: 10 }}>
                            <TextInput style={[styles.inputBox, { color: themeColors.textDark }]} value={qrInputs.phone} keyboardType="phone-pad" onChangeText={(v)=>setQrInputs({...qrInputs, phone: v})} placeholder="Recipient Phone Number" placeholderTextColor="#94A3B8" />
                            <TextInput style={[styles.inputBox, { height: 80, textAlignVertical: 'top', paddingTop: 12, color: themeColors.textDark }]} multiline value={qrInputs.smsMsg} onChangeText={(v)=>setQrInputs({...qrInputs, smsMsg: v})} placeholder="Message" placeholderTextColor="#94A3B8" />
                        </View>
                    )}
                    {qrGenType === 'Location' && (
                       <View style={{ flexDirection: 'row', gap: 10 }}>
                          <TextInput style={[styles.inputBox, { flex: 1, color: themeColors.textDark }]} value={qrInputs.lat} keyboardType="numeric" onChangeText={(v)=>setQrInputs({...qrInputs, lat: v})} placeholder="Latitude" placeholderTextColor="#94A3B8" />
                          <TextInput style={[styles.inputBox, { flex: 1, color: themeColors.textDark }]} value={qrInputs.lng} keyboardType="numeric" onChangeText={(v)=>setQrInputs({...qrInputs, lng: v})} placeholder="Longitude" placeholderTextColor="#94A3B8" />
                       </View>
                    )}
                    {qrGenType === 'UPI' && (
                       <View style={{ gap: 10 }}>
                          <TextInput style={[styles.inputBox, { color: themeColors.textDark }]} value={qrInputs.upiId} onChangeText={(v)=>setQrInputs({...qrInputs, upiId: v})} placeholder="UPI ID (name@bank)" placeholderTextColor="#94A3B8" />
                          <TextInput style={[styles.inputBox, { color: themeColors.textDark }]} value={qrInputs.upiName} onChangeText={(v)=>setQrInputs({...qrInputs, upiName: v})} placeholder="Payee Name (Optional)" placeholderTextColor="#94A3B8" />
                       </View>
                    )}
                    {qrGenType === 'WiFi' && (
                       <View style={{ gap: 10 }}>
                          <TextInput style={[styles.inputBox, { color: themeColors.textDark }]} value={qrInputs.wifiSsid} onChangeText={(v)=>setQrInputs({...qrInputs, wifiSsid: v})} placeholder="WiFi SSID (Network Name)" placeholderTextColor="#94A3B8" />
                          <TextInput style={[styles.inputBox, { color: themeColors.textDark }]} value={qrInputs.wifiPass} onChangeText={(v)=>setQrInputs({...qrInputs, wifiPass: v})} placeholder="Password (Optional)" placeholderTextColor="#94A3B8" />
                       </View>
                    )}
                    {qrGenType === 'Contact' && (
                       <View style={{ gap: 10 }}>
                          <TextInput style={[styles.inputBox, { color: themeColors.textDark }]} value={qrInputs.cName} onChangeText={(v)=>setQrInputs({...qrInputs, cName: v})} placeholder="Full Name" placeholderTextColor="#94A3B8" />
                          <TextInput style={[styles.inputBox, { color: themeColors.textDark }]} value={qrInputs.cPhone} keyboardType="phone-pad" onChangeText={(v)=>setQrInputs({...qrInputs, cPhone: v})} placeholder="Phone Number" placeholderTextColor="#94A3B8" />
                          <TextInput style={[styles.inputBox, { color: themeColors.textDark }]} value={qrInputs.cEmail} keyboardType="email-address" autoCapitalize="none" onChangeText={(v)=>setQrInputs({...qrInputs, cEmail: v})} placeholder="Email" placeholderTextColor="#94A3B8" />
                          <TextInput style={[styles.inputBox, { color: themeColors.textDark }]} value={qrInputs.cUrl} keyboardType="url" autoCapitalize="none" onChangeText={(v)=>setQrInputs({...qrInputs, cUrl: v})} placeholder="Website URL" placeholderTextColor="#94A3B8" />
                       </View>
                    )}
                </View>

                <View style={{ width: '100%', flexDirection: 'row', justifyContent: 'flex-end', marginBottom: 20 }}>
                    <Text style={{ color: isLimitExceeded ? '#EF4444' : themeColors.textLight, fontSize: 12, fontWeight: '700' }}>
                        Characters: {charCount} / 2953
                    </Text>
                </View>

                {isLimitExceeded ? (
                    <View style={{ backgroundColor: '#EF444415', padding: 16, borderRadius: 16, marginTop: 10, width: '100%' }}>
                        <Text style={{ color: '#EF4444', fontWeight: '800', fontSize: 16, marginBottom: 8 }}>QR Code generation failed</Text>
                        <Text style={{ color: themeColors.textDark, fontSize: 14 }}>The content is too large to fit into a QR Code.{"\n\n"}Try:{"\n"}• Shortening the text{"\n"}• Using a shorter URL{"\n"}• Removing unnecessary content</Text>
                    </View>
                ) : (
                    isValid ? (
                        <View style={{ alignItems: 'center', width: '100%', marginTop: 10 }}>
                            <View style={{ padding: 16, backgroundColor: '#FFFFFF', borderRadius: 16, elevation: 4, marginBottom: 20 }}>
                                <QRCode value={qrString} size={180} color="#000000" backgroundColor="#FFFFFF" ecl="M" />
                            </View>

                            <View style={{ position: 'absolute', left: -9999, opacity: 0 }}>
                                <QRCode 
                                    value={qrString} 
                                    size={1024} 
                                    color="#000000" 
                                    backgroundColor="#FFFFFF" 
                                    ecl="H" 
                                    quietZone={40}
                                    getRef={(c) => (qrRef.current = c)} 
                                />
                            </View>
                            
                            <View style={{ flexDirection: 'row', gap: 10, width: '100%', marginBottom: 10 }}>
                                <TouchableOpacity style={[styles.actionBtn, { flex: 1, backgroundColor: primaryColor }]} onPress={handleLiveQRShare}>
                                    <Feather name="share-2" size={16} color="#FFF" style={{marginRight: 6}} />
                                    <Text style={{ color: '#FFF', fontWeight: '800' }}>Share</Text>
                                </TouchableOpacity>

                                {/* 🚀 NAYA BUTTON: Gallery me save karne ke liye */}
                                <TouchableOpacity style={[styles.actionBtn, { flex: 1, backgroundColor: '#10B981' }]} onPress={handleSaveQRToGallery}>
                                    <Feather name="download" size={16} color="#FFF" style={{marginRight: 6}} />
                                    <Text style={{ color: '#FFF', fontWeight: '800' }}>Save QR</Text>
                                </TouchableOpacity>
                            </View>

                            <View style={{ flexDirection: 'row', gap: 10, width: '100%' }}>                            
                                <TouchableOpacity style={[styles.actionBtn, { flex: 1, backgroundColor: themeColors.inputBg }]} onPress={() => copyToClipboard(qrString)}>
                                    <Feather name="copy" size={16} color={themeColors.textDark} style={{marginRight: 6}} />
                                    <Text style={{ color: themeColors.textDark, fontWeight: '700' }}>Copy Data</Text>
                                </TouchableOpacity>
                                <TouchableOpacity style={[styles.actionBtn, { flex: 1, backgroundColor: '#EF444420' }]} onPress={() => { setQrInputs({ text: '', url: '', phone: '', email: '', smsMsg: '', wifiSsid: '', wifiPass: '', wifiType: 'WPA', lat: '', lng: '', upiId: '', upiName: '', cName: '', cPhone: '', cEmail: '', cUrl: '' }); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }}>
                                    <Feather name="trash-2" size={16} color="#EF4444" style={{marginRight: 6}} />
                                    <Text style={{ color: '#EF4444', fontWeight: '700' }}>Clear</Text>
                                </TouchableOpacity>
                            </View>
                        </View>
                    ) : null
                )}
            </View>
        );
    }

        if (activeTool?.id === 'pwd_gen') {
       const strengthLabel = pwdLength >= 20 ? 'Military-Grade (256-bit)' : pwdLength >= 14 ? 'Very Strong' : pwdLength >= 10 ? 'Good' : 'Weak';
       const strengthColor = pwdLength >= 14 ? '#10B981' : pwdLength >= 10 ? '#F59E0B' : '#EF4444';

       return (
         <View style={{ width: '100%' }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
               <Text style={{ color: themeColors.textDark, fontWeight: '700' }}>Password Length: {pwdLength}</Text>
               <View style={{ backgroundColor: strengthColor + '20', paddingHorizontal: 10, paddingVertical: 3, borderRadius: 100 }}>
                  <Text style={{ color: strengthColor, fontSize: 11, fontWeight: '800' }}>{strengthLabel}</Text>
               </View>
            </View>

            {/* Quick Length Selector Pills */}
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 16 }}>
               {[8, 12, 16, 24, 32].map(len => (
                  <TouchableOpacity 
                     key={len} 
                     onPress={() => { Haptics.selectionAsync(); setPwdLength(len); }}
                     style={{ flex: 1, height: 40, borderRadius: 12, justifyContent: 'center', alignItems: 'center', backgroundColor: pwdLength === len ? primaryColor : themeColors.inputBg }}
                  >
                     <Text style={{ color: pwdLength === len ? '#FFF' : themeColors.textDark, fontWeight: '800', fontSize: 13 }}>{len}</Text>
                  </TouchableOpacity>
               ))}
            </View>
            
            <View style={{ marginTop: 4, gap: 12 }}>
               {[ {id:'upper', label:'Uppercase (A-Z)'}, {id:'lower', label:'Lowercase (a-z)'}, {id:'num', label:'Numbers (0-9)'}, {id:'sym', label:'Symbols (!@#$)'}, {id:'exclude', label:'Exclude Similar (O, 0, l)'} ].map(opt => (
                  <View key={opt.id} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                     <Text style={{ color: themeColors.textDark, fontWeight: '500' }}>{opt.label}</Text>
                     <Switch value={pwdOpts[opt.id]} onValueChange={(val) => setPwdOpts({...pwdOpts, [opt.id]: val})} trackColor={{ true: primaryColor }} />
                  </View>
               ))}
            </View>

            {generatedPwd ? (
               <View style={{ marginTop: 20, flexDirection: 'row', alignItems: 'center', backgroundColor: themeColors.inputBg, borderRadius: 14, overflow: 'hidden' }}>
                  <Text style={{ flex: 1, color: primaryColor, fontSize: 17, fontWeight: '800', padding: 16 }} selectable>{generatedPwd}</Text>
                  <TouchableOpacity onPress={() => copyToClipboard(generatedPwd)} style={{ padding: 16, backgroundColor: primaryColor+'20' }}>
                     <Feather name="copy" size={20} color={primaryColor} />
                  </TouchableOpacity>
               </View>
            ) : null}
            <TouchableOpacity style={[styles.actionBtn, { backgroundColor: primaryColor, marginTop: 18 }]} onPress={generatePassword}>
               <Feather name="refresh-cw" size={16} color="#FFF" style={{ marginRight: 8 }} />
               <Text style={{ color: '#FFF', fontWeight: '800' }}>{generatedPwd ? 'Regenerate Password' : 'Generate Password'}</Text>
            </TouchableOpacity>
         </View>
       );
    }

    if (activeTool?.id === 'base64_tool') {
       const handleDecodeBase64 = () => {
          try {
             if (!base64Input.trim()) return;
             const decoded = CryptoJS.enc.Base64.parse(base64Input.trim()).toString(CryptoJS.enc.Utf8);
             if (!decoded) throw new Error('Invalid Base64');
             setBase64Output(decoded);
             showToast("Decoded from Base64", "check-circle");
          } catch (e) {
             showToast("Invalid Base64 string", "alert-triangle", true);
          }
       };

       return (
         <View style={{ width: '100%' }}>
            <TextInput style={[styles.inputBox, { height: 95, textAlignVertical: 'top', paddingTop: 12, color: themeColors.textDark, borderColor: isDark ? '#334155' : '#E2E8F0' }]} value={base64Input} onChangeText={setBase64Input} placeholder="Type text to encode OR paste Base64 to decode..." placeholderTextColor="#94A3B8" multiline />
            {base64Output ? (
               <View style={{ marginTop: 14, flexDirection: 'row', backgroundColor: themeColors.inputBg, borderRadius: 14, overflow: 'hidden' }}>
                  <Text style={{ flex: 1, padding: 14, color: themeColors.textDark, fontSize: 13 }} selectable>{base64Output}</Text>
                  <TouchableOpacity onPress={() => copyToClipboard(base64Output)} style={{ padding: 16, backgroundColor: primaryColor+'20', justifyContent: 'center' }}>
                     <Feather name="copy" size={20} color={primaryColor} />
                  </TouchableOpacity>
               </View>
            ) : null}
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
               <TouchableOpacity style={[styles.actionBtn, { flex: 1, backgroundColor: primaryColor }]} onPress={triggerProcessing}>
                  <Text style={{ color: '#FFF', fontWeight: '800' }}>Encode</Text>
               </TouchableOpacity>
               <TouchableOpacity style={[styles.actionBtn, { flex: 1, backgroundColor: isDark ? '#334155' : '#E2E8F0' }]} onPress={handleDecodeBase64}>
                  <Text style={{ color: themeColors.textDark, fontWeight: '800' }}>Decode</Text>
               </TouchableOpacity>
            </View>
         </View>
       );
    }

    if (!pickedFile && activeTool?.id !== 'qr_gen' && activeTool?.id !== 'qr_scan') {
      return (
        <TouchableOpacity style={[styles.pickerBtn, { borderColor: primaryColor }]} onPress={() => handlePickFile(activeTool)}>
          <Feather name="upload-cloud" size={32} color={primaryColor} />
          <Text style={{ color: primaryColor, fontWeight: '700', marginTop: 8 }}>
             {activeTool?.id === 'pdf_merge' ? "Select Multiple PDFs" : "Select File / Image"}
          </Text>
        </TouchableOpacity>
      );
    }

    return (
      <View style={{ width: '100%' }}>
        
        {activeTool?.id === 'pdf_merge' && pickedFile && !processSuccess && !isProcessing && (
            <View style={{ marginBottom: 16, maxHeight: 200 }}>
                <Text style={{ color: themeColors.textDark, fontWeight: '700', marginBottom: 8 }}>Merge Order ({mergeFilesArray.length} files)</Text>
                <ScrollView nestedScrollEnabled showsVerticalScrollIndicator={false}>
                    {mergeFilesArray.map((f, idx) => (
                        <View key={idx} style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: themeColors.inputBg, padding: 10, borderRadius: 12, marginBottom: 8 }}>
                            <View style={{ flex: 1 }}>
                                <Text style={{ color: themeColors.textDark, fontSize: 13, fontWeight: '600' }} numberOfLines={1}>{f.name}</Text>
                                <Text style={{ color: themeColors.textLight, fontSize: 11 }}>{formatBytes(f.size)}</Text>
                            </View>
                            <View style={{ flexDirection: 'row', gap: 6 }}>
                                <TouchableOpacity onPress={() => moveMergeItem(idx, 'up')} style={{ padding: 6, backgroundColor: 'rgba(0,0,0,0.05)', borderRadius: 6 }}>
                                    <Feather name="arrow-up" size={16} color={themeColors.textDark} />
                                </TouchableOpacity>
                                <TouchableOpacity onPress={() => moveMergeItem(idx, 'down')} style={{ padding: 6, backgroundColor: 'rgba(0,0,0,0.05)', borderRadius: 6 }}>
                                    <Feather name="arrow-down" size={16} color={themeColors.textDark} />
                                </TouchableOpacity>
                                <TouchableOpacity onPress={() => removeMergeItem(idx)} style={{ padding: 6, backgroundColor: '#EF444420', borderRadius: 6 }}>
                                    <Feather name="x" size={16} color="#EF4444" />
                                </TouchableOpacity>
                            </View>
                        </View>
                    ))}
                </ScrollView>
            </View>
        )}

                {pickedFile && activeTool?.id !== 'pdf_merge' && (
            <View style={{ marginTop: 10 }}>
              <View style={[styles.fileMetadataCard, { backgroundColor: themeColors.inputBg, marginTop: 0 }]}>
                {!Array.isArray(pickedFile) && ['compress_img', 'strip_exif', 'img_pdf'].includes(activeTool?.id) ? (
                  <Image source={{ uri: pickedFile.uri }} style={{ width: 46, height: 46, borderRadius: 10, marginRight: 12, backgroundColor: '#000' }} resizeMode="cover" />
                ) : (
                  <Feather name="file" size={24} color={primaryColor} style={{ marginRight: 12 }} />
                )}
                <View style={{ flex: 1, paddingRight: 8 }}>
                   <Text style={{ color: themeColors.textDark, fontWeight: '700' }} numberOfLines={1}>{Array.isArray(pickedFile) ? `${pickedFile.length} Files Selected` : pickedFile.name}</Text>
                   <Text style={{ color: '#94A3B8', fontSize: 12 }}>{Array.isArray(pickedFile) ? `Total: ${formatBytes(getOriginalTotalSize())}` : formatBytes(pickedFile.size)}</Text>
                </View>
                {!Array.isArray(pickedFile) && (
                  <TouchableOpacity
                    onPress={() => openSmartPreview(pickedFile.uri, pickedFile.name, pickedFile.size)}
                    style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: primaryColor + '20', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 }}
                  >
                    <Feather name="eye" size={14} color={primaryColor} style={{ marginRight: 5 }} />
                    <Text style={{ color: primaryColor, fontWeight: '800', fontSize: 12 }}>Preview</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  onPress={() => { setPickedFile(null); setMergeFilesArray([]); setChecksumResult(null); }}
                  style={{ marginLeft: 6, padding: 8, backgroundColor: '#EF444420', borderRadius: 10 }}
                >
                  <Feather name="x" size={15} color="#EF4444" />
                </TouchableOpacity>
              </View>

              {/* Multi-Image Horizontal Preview Strip for Image -> PDF or Create ZIP */}
              {Array.isArray(pickedFile) && pickedFile.length > 0 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10 }} contentContainerStyle={{ gap: 8 }}>
                  {pickedFile.map((asset, idx) => {
                    const ext = (asset.name || '').split('.').pop()?.toLowerCase();
                    const isImg = ['jpg', 'jpeg', 'png', 'webp'].includes(ext);
                    return (
                      <TouchableOpacity
                        key={idx}
                        activeOpacity={0.8}
                        onPress={() => openSmartPreview(asset.uri, asset.name, asset.size)}
                        style={{ width: 90, padding: 6, borderRadius: 12, backgroundColor: themeColors.inputBg, alignItems: 'center', borderWidth: 1, borderColor: isDark ? '#334155' : '#E2E8F0' }}
                      >
                        {isImg ? (
                          <Image source={{ uri: asset.uri }} style={{ width: 76, height: 56, borderRadius: 8 }} resizeMode="cover" />
                        ) : (
                          <View style={{ width: 76, height: 56, borderRadius: 8, backgroundColor: primaryColor + '15', justifyContent: 'center', alignItems: 'center' }}>
                            <Feather name="file-text" size={22} color={primaryColor} />
                          </View>
                        )}
                        <Text style={{ color: themeColors.textDark, fontSize: 10, fontWeight: '700', marginTop: 4 }} numberOfLines={1}>{asset.name}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              )}
            </View>
        )}

        {activeTool?.id === 'pdf_split' && !isProcessing && !processSuccess && (
           <View style={{ marginTop: 16 }}>
              <Text style={{ color: themeColors.textDark, fontWeight: '700', marginBottom: 8 }}>Split Mode</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                  {[ {id:'all', label:'All Pages to ZIP'}, {id:'range', label:'Range (e.g. 1-5)'}, {id:'custom', label:'Custom (e.g. 1,4,7)'} ].map(m => (
                      <TouchableOpacity key={m.id} onPress={() => setPdfSplitMode(m.id)} style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, backgroundColor: pdfSplitMode === m.id ? primaryColor : themeColors.inputBg, marginRight: 8 }}>
                         <Text style={{ color: pdfSplitMode === m.id ? '#FFF' : themeColors.textDark, fontWeight: '700', fontSize: 13 }}>{m.label}</Text>
                      </TouchableOpacity>
                  ))}
              </ScrollView>
              {pdfSplitMode !== 'all' && (
                  <TextInput style={[styles.inputBox, { color: themeColors.textDark }]} value={pdfSplitInput} onChangeText={setPdfSplitInput} placeholder={pdfSplitMode === 'range' ? "e.g. 1-5" : "e.g. 1,4,7"} placeholderTextColor="#94A3B8" />
              )}
           </View>
        )}

        {activeTool?.id === 'compress_img' && !isProcessing && !processSuccess && (
           <View style={{ marginTop: 20 }}>
             <Text style={{ color: themeColors.textDark, fontWeight: '700', marginBottom: 8 }}>Target Size (KB)</Text>
             <TextInput style={[styles.inputBox, { color: themeColors.textDark }]} value={targetKB} onChangeText={setTargetKB} placeholder={`Type size (Minimum possible: ~${minPossibleKB} KB)`} keyboardType="numeric" placeholderTextColor="#94A3B8" />
           </View>
        )}

        {checksumResult && (
           <View style={{ marginTop: 16, padding: 14, backgroundColor: themeColors.inputBg, borderRadius: 14, gap: 12 }}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
                 <Text style={{ color: themeColors.textDark, fontSize: 12, fontWeight: '700', width: 50 }}>MD5:</Text>
                 <Text style={{ color: themeColors.textDark, fontSize: 12, flex: 1 }} selectable>{checksumResult.md5}</Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
                 <Text style={{ color: themeColors.textDark, fontSize: 12, fontWeight: '700', width: 50 }}>SHA256:</Text>
                 <Text style={{ color: themeColors.textDark, fontSize: 12, flex: 1 }} selectable>{checksumResult.sha256}</Text>
              </View>
           </View>
        )}

        {!processSuccess && activeTool?.id !== 'checksum_tool' && activeTool?.id !== 'qr_scan' && activeTool?.id !== 'qr_gen' && (
          <View style={{ marginTop: 20 }}>
             <Text style={{ color: themeColors.textDark, fontWeight: '700', marginBottom: 8 }}>Rename Output (Optional)</Text>
             <TextInput style={[styles.inputBox, { color: themeColors.textDark }]} value={customName} onChangeText={setCustomName} placeholder="Output file name..." placeholderTextColor="#94A3B8" />
          </View>
        )}

        {isProcessing && activeTool?.id !== 'qr_scan' && (
          <View style={{ alignItems: 'center', marginTop: 24 }}>
             <ActivityIndicator size="large" color={primaryColor} />
             <Text style={{ color: themeColors.textDark, fontWeight: '800', marginTop: 12 }}>Processing... {progress}%</Text>
             <Text style={{ color: themeColors.textLight, fontSize: 12, marginTop: 4 }}>Running real offline algorithms.</Text>
          </View>
        )}

        {processSuccess && (
          <View style={{ alignItems: 'center', marginTop: 20 }}>
            <Feather name="check-circle" size={48} color="#10B981" />
            <Text style={{ color: '#10B981', fontWeight: '900', marginTop: 8, fontSize: 18 }}>Operation Success!</Text>

            {processedStats && (
                <View style={{ backgroundColor: isDark ? '#1E293B' : '#F1F5F9', padding: 16, borderRadius: 16, marginTop: 16, width: '100%', alignItems: 'center', borderWidth: 1, borderColor: isDark ? '#334155' : '#E2E8F0' }}>
                   
                   {processedStats.type === 'compress_img' && (
                       <>
                           <Text style={{ color: themeColors.textLight, fontSize: 13, fontWeight: '600' }}>Original Size: {formatBytes(processedStats.original)}</Text>
                           <Text style={{ color: primaryColor, fontWeight: '800', fontSize: 20, marginTop: 4 }}>Compressed: {formatBytes(processedStats.new)}</Text>
                           {processedStats.original > processedStats.new && (
                               <View style={{ backgroundColor: '#10B98120', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, marginTop: 8 }}>
                                  <Text style={{ color: '#10B981', fontSize: 13, fontWeight: '800' }}>
                                     Storage Saved: {((1 - (processedStats.new / processedStats.original)) * 100).toFixed(1)}%
                                  </Text>
                               </View>
                           )}
                       </>
                   )}

                   {processedStats.type === 'zip_extract' && (
                       <>
                           <Text style={{ color: themeColors.textDark, fontSize: 16, fontWeight: '700' }}>Extraction Complete</Text>
                           <Text style={{ color: primaryColor, fontWeight: '800', fontSize: 20, marginTop: 4 }}>{processedStats.count} Files Extracted</Text>
                       </>
                   )}

                   {processedStats.type === 'zip_create' && (
                       <>
                           <Text style={{ color: themeColors.textLight, fontSize: 13, fontWeight: '600' }}>Packed {processedStats.count} Files</Text>
                           <Text style={{ color: primaryColor, fontWeight: '800', fontSize: 20, marginTop: 4 }}>ZIP Size: {formatBytes(processedStats.size)}</Text>
                       </>
                   )}

                   {processedStats.type === 'pdf_merge' && (
                       <>
                           <Text style={{ color: themeColors.textLight, fontSize: 13, fontWeight: '600' }}>Combined {processedStats.count} PDFs</Text>
                           <Text style={{ color: primaryColor, fontWeight: '800', fontSize: 20, marginTop: 4 }}>Total Size: {formatBytes(processedStats.size)}</Text>
                       </>
                   )}

                   {processedStats.type === 'pdf_split_zip' && (
                       <>
                           <Text style={{ color: themeColors.textLight, fontSize: 13, fontWeight: '600' }}>Separated into {processedStats.count} Pages</Text>
                           <Text style={{ color: primaryColor, fontWeight: '800', fontSize: 18, marginTop: 4 }}>Packed into ZIP ({formatBytes(processedStats.size)})</Text>
                       </>
                   )}

                   {processedStats.type === 'pdf_extract' && (
                       <>
                           <Text style={{ color: themeColors.textLight, fontSize: 13, fontWeight: '600' }}>Extracted {processedStats.count} Pages</Text>
                           <Text style={{ color: primaryColor, fontWeight: '800', fontSize: 18, marginTop: 4 }}>New PDF Size: {formatBytes(processedStats.size)}</Text>
                       </>
                   )}

                   {processedStats.type === 'metadata' && (
                       <>
                           <Text style={{ color: themeColors.textDark, fontSize: 15, fontWeight: '700' }}>EXIF & GPS Data Cleaned</Text>
                           <Text style={{ color: themeColors.textLight, fontSize: 12, marginTop: 4 }}>Image is now safe to share.</Text>
                       </>
                   )}

                   {processedStats.type === 'file_creation' && (
                       <>
                           <Text style={{ color: themeColors.textLight, fontSize: 13, fontWeight: '600' }}>Generated File Size:</Text>
                           <Text style={{ color: primaryColor, fontWeight: '800', fontSize: 20, marginTop: 4 }}>{formatBytes(processedStats.size)}</Text>
                       </>
                   )}

                </View>
            )}
            
                    {activeTool?.id !== 'zip_extract' ? (
                <View style={{ width: '100%', marginTop: 16, gap: 10 }}>
                   {/* Live Image Preview Thumbnail on Success */}
                   {['compress_img', 'strip_exif'].includes(activeTool?.id) && typeof outputFileUri === 'string' && (
                     <TouchableOpacity
                       activeOpacity={0.85}
                       onPress={() => openSmartPreview(outputFileUri, outputFileName || customName, processedStats?.new || processedStats?.size)}
                       style={{ width: '100%', height: 150, borderRadius: 16, overflow: 'hidden', backgroundColor: '#000', marginBottom: 4, justifyContent: 'center', alignItems: 'center' }}
                     >
                       <Image source={{ uri: outputFileUri }} style={{ width: '100%', height: '100%' }} resizeMode="contain" />
                       <View style={{ position: 'absolute', bottom: 8, right: 8, backgroundColor: 'rgba(0,0,0,0.7)', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 100, flexDirection: 'row', alignItems: 'center' }}>
                         <Feather name="maximize-2" size={12} color="#FFF" style={{ marginRight: 5 }} />
                         <Text style={{ color: '#FFF', fontSize: 11, fontWeight: '800' }}>Tap to Zoom</Text>
                       </View>
                     </TouchableOpacity>
                   )}

                   {/* 🚀 BUILT-IN PREVIEW OUTPUT BUTTON */}
                   <TouchableOpacity
                     style={[styles.actionBtn, { backgroundColor: primaryColor + '20', borderWidth: 1, borderColor: primaryColor }]}
                     onPress={() => openSmartPreview(outputFileUri, outputFileName || customName, processedStats?.new || processedStats?.size)}
                   >
                      <Feather name="eye" size={16} color={primaryColor} style={{ marginRight: 8 }} />
                      <Text style={{ color: primaryColor, fontWeight: '800' }}>Preview Output File</Text>
                   </TouchableOpacity>

                   <TouchableOpacity style={[styles.actionBtn, { backgroundColor: primaryColor }]} onPress={() => executeDownloadToPhone(outputFileUri, outputFileName || customName)}>
                      <Feather name="download" size={16} color="#FFF" style={{marginRight: 6}} />
                      <Text style={{ color: '#FFF', fontWeight: '800' }}>Save to Device Storage</Text>
                   </TouchableOpacity>
                   <View style={{ flexDirection: 'row', gap: 10 }}>
                     <TouchableOpacity style={[styles.actionBtn, { flex: 1, backgroundColor: themeColors.inputBg }]} onPress={() => executeSaveToVault(outputFileUri, outputFileName || customName)}>
                        <Feather name="shield" size={16} color={themeColors.textDark} style={{marginRight: 6}} />
                        <Text style={{ color: themeColors.textDark, fontWeight: '700' }}>To Vault</Text>
                     </TouchableOpacity>
                     <TouchableOpacity style={[styles.actionBtn, { flex: 1, backgroundColor: themeColors.inputBg }]} onPress={() => executeShare(outputFileUri)}>
                        <Feather name="share-2" size={16} color={themeColors.textDark} style={{marginRight: 6}} />
                        <Text style={{ color: themeColors.textDark, fontWeight: '700' }}>Share</Text>
                     </TouchableOpacity>
                   </View>
                </View>
            ) : (
                <View style={{ width: '100%', marginTop: 16 }}>
                   <Text style={{ color: themeColors.textDark, fontWeight: '800', fontSize: 13, marginBottom: 8 }}>Extracted Files (Tap to Preview):</Text>
                   <ScrollView style={{ maxHeight: 170, marginBottom: 14 }} nestedScrollEnabled showsVerticalScrollIndicator={false}>
                     {Array.isArray(outputFileUri) && outputFileUri.map((ef, i) => (
                       <TouchableOpacity
                         key={i}
                         onPress={() => openSmartPreview(ef.uri, ef.name, ef.size)}
                         style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 10, borderRadius: 12, backgroundColor: themeColors.inputBg, marginBottom: 6 }}
                       >
                         <View style={{ flex: 1, paddingRight: 8 }}>
                           <Text style={{ color: themeColors.textDark, fontWeight: '700', fontSize: 13 }} numberOfLines={1}>{ef.name}</Text>
                           <Text style={{ color: '#94A3B8', fontSize: 11 }}>{formatBytes(ef.size)}</Text>
                         </View>
                         <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                           <View style={{ padding: 6, borderRadius: 8, backgroundColor: primaryColor + '20' }}>
                             <Feather name="eye" size={14} color={primaryColor} />
                           </View>
                           <TouchableOpacity onPress={() => executeSaveToVault(ef.uri, ef.name)} style={{ padding: 6, borderRadius: 8, backgroundColor: '#10B98120' }}>
                             <Feather name="shield" size={14} color="#10B981" />
                           </TouchableOpacity>
                         </View>
                       </TouchableOpacity>
                     ))}
                   </ScrollView>
                   <TouchableOpacity style={[styles.actionBtn, { backgroundColor: primaryColor }]} onPress={closeProcessingFlow}>
                      <Text style={{ color: '#FFF', fontWeight: '800' }}>Done</Text>
                   </TouchableOpacity>
                </View>
            )}
          </View>
        )}

        {!isProcessing && !processSuccess && activeTool?.id !== 'checksum_tool' && activeTool?.id !== 'qr_scan' && activeTool?.id !== 'qr_gen' && (
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 20 }}>
            <TouchableOpacity style={[styles.alertBtn, { backgroundColor: themeColors.inputBg }]} onPress={closeProcessingFlow}>
               <Text style={{ color: themeColors.textDark, fontWeight: '700' }}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.alertBtn, { backgroundColor: primaryColor }]} onPress={triggerProcessing}>
               <Text style={{ color: '#FFF', fontWeight: '800' }}>Execute</Text>
            </TouchableOpacity>
          </View>
        )}

        {!isProcessing && !processSuccess && activeTool?.id === 'checksum_tool' && !checksumResult && (
          <TouchableOpacity style={[styles.actionBtn, { backgroundColor: primaryColor, marginTop: 20 }]} onPress={triggerProcessing}>
             <Text style={{ color: '#FFF', fontWeight: '800' }}>Generate Hash</Text>
          </TouchableOpacity>
        )}

        {(activeTool?.id === 'qr_gen' || activeTool?.id === 'qr_scan') && (
          <View style={{ marginTop: 20 }}>
             <TouchableOpacity style={[styles.alertBtn, { width: '100%', backgroundColor: themeColors.inputBg }]} onPress={closeProcessingFlow}>
                <Text style={{ color: themeColors.textDark, fontWeight: '700' }}>Close Tool</Text>
             </TouchableOpacity>
          </View>
        )}
      </View>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: isDark ? '#0F172A' : '#F8F9FB' }]}>
      {renderPremiumToast()}
      <ScrollView contentContainerStyle={{ paddingBottom: 120, paddingTop: insets.top + 16 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        
        <View style={styles.header}>
          <Text style={[styles.title, { color: themeColors.textDark }]}>Tools Hub</Text>
          <Text style={[styles.subtitle, { color: themeColors.textLight }]}>Fast • Secure • Offline</Text>
        </View>

        <View style={styles.searchContainer}>
          <View style={[styles.searchBox, { backgroundColor: themeColors.inputBg, borderColor: isDark ? '#334155' : '#EEF1F5' }]}>
            <Feather name="search" size={18} color="#94A3B8" style={{ marginRight: 10 }} />
            <TextInput style={[styles.searchInput, { color: themeColors.textDark }]} placeholder="Search Tools..." placeholderTextColor="#94A3B8" value={searchQuery} onChangeText={setSearchQuery} />
          </View>
        </View>

        <View style={{ marginBottom: 20 }}>
          <ScrollView 
            horizontal={true} 
            showsHorizontalScrollIndicator={false} 
            keyboardShouldPersistTaps="handled" 
            nestedScrollEnabled={true}
            decelerationRate="fast"
            contentContainerStyle={{ paddingHorizontal: 16, gap: 10, paddingRight: 30 }}
          >
            {TABS.map(cat => (
               <TouchableOpacity key={cat} onPress={() => { Haptics.selectionAsync(); setActiveCategory(cat); }} style={[styles.tabBtn, activeCategory === cat && { backgroundColor: primaryColor }]}>
                 <Text style={[styles.tabText, { color: activeCategory === cat ? '#FFF' : themeColors.textLight }]}>{cat}</Text>
               </TouchableOpacity>
            ))}
          </ScrollView>
        </View>

        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: themeColors.textDark }]}>{activeCategory === 'All' ? 'All Utilities' : `${activeCategory} Tools`}</Text>
          <View style={styles.grid}>
            {filteredTools.map(tool => (
              <TouchableOpacity key={tool.id} activeOpacity={0.7} style={[styles.glassCard, { backgroundColor: isDark ? '#1E293B' : '#FFFFFF', borderColor: isDark ? '#334155' : '#EDF1F5' }]} onPress={() => setActiveTool(tool)}>
                <View style={[styles.iconBox, { backgroundColor: isDark ? '#334155' : '#F1F5F9' }]}>
                  <Feather name={tool.icon} size={22} color={primaryColor} />
                </View>
                <Text style={[styles.cardTitle, { color: themeColors.textDark }]} numberOfLines={1}>{tool.title}</Text>
                <Text style={styles.cardDesc} numberOfLines={2}>{tool.desc}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

                {history.length > 0 && (
          <View style={styles.section}>
                    <View style={{flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12}}>
              <View>
                <View style={{flexDirection: 'row', alignItems: 'center', gap: 8}}>
                  <Text style={[styles.sectionTitle, { color: themeColors.textDark, marginBottom: 0 }]}>Recent History</Text>
                  <View style={{backgroundColor: primaryColor + '20', paddingHorizontal: 9, paddingVertical: 3, borderRadius: 100}}>
                    <Text style={{color: primaryColor, fontSize: 11, fontWeight: '800'}}>
                      {history.length} • {formatBytes(history.reduce((acc, cur) => acc + (cur.size || 0), 0))}
                    </Text>
                  </View>
                </View>
                <Text style={{fontSize: 11, color: '#94A3B8', fontWeight: '600', marginTop: 2}}>Auto-deletes items older than 30 days</Text>
              </View>
              {!isSelectionMode && (
                  <TouchableOpacity onPress={clearAllHistory} style={{paddingHorizontal: 8, paddingVertical: 4}}>
                     <Text style={{color: '#EF4444', fontWeight: '700', fontSize: 13}}>Clear All</Text>
                  </TouchableOpacity>
              )}
            </View>
            
            {history
              .filter(h => !searchQuery || h.name?.toLowerCase().includes(searchQuery.toLowerCase()) || h.title?.toLowerCase().includes(searchQuery.toLowerCase()))
              .map(item => {
                            const iconProps = getFileIconProps(item.ext);
              const isSelected = selectedHistoryIds.includes(item.id);
              const isImgHist = ['jpg', 'jpeg', 'png', 'webp'].includes(item.ext?.toLowerCase());
              return (
                <TouchableOpacity 
                    key={item.id} 
                    activeOpacity={0.7}
                    onLongPress={() => handleHistoryLongPress(item.id)}
                    onPress={() => isSelectionMode ? handleHistoryPress(item.id, item.uri, item.ext) : openSmartPreview(item.uri, item.name, item.size)}
                    style={[styles.historyRow, { backgroundColor: isSelected ? primaryColor + '15' : (isDark ? '#1E293B' : '#FFFFFF'), borderColor: isSelected ? primaryColor : (isDark ? '#334155' : '#EDF1F5') }]}
                >
                  <View style={[styles.iconBox, {width: 44, height: 44, marginBottom: 0, marginRight: 12, backgroundColor: iconProps.bg, overflow: 'hidden'}]}>
                     {isImgHist ? (
                        <Image source={{ uri: item.uri }} style={{ width: 44, height: 44, borderRadius: 12 }} resizeMode="cover" />
                     ) : (
                        <Feather name={iconProps.icon} size={20} color={iconProps.color} />
                     )}
                     {isSelected && (
                        <View style={{position: 'absolute', top: 2, right: 2, backgroundColor: primaryColor, borderRadius: 10, padding: 2}}>
                           <Feather name="check" size={10} color="#FFF" />
                        </View>
                     )}
                  </View>
                  <View style={{ flex: 1, paddingRight: 4 }}>
                    <Text style={[styles.historyName, { color: themeColors.textDark }]} numberOfLines={1}>{item.name}</Text>
                    <Text style={{ fontSize: 11, color: '#94A3B8', marginTop: 2 }}>{item.title} • {formatBytes(item.size)} • {item.date}</Text>
                  </View>
                  
                  {!isSelectionMode && (
                      <View style={{ flexDirection: 'row', gap: 4, alignItems: 'center' }}>
                         <TouchableOpacity style={styles.histActionBtn} onPress={() => openSmartPreview(item.uri, item.name, item.size)}>
                            <Feather name="eye" size={15} color={primaryColor} />
                         </TouchableOpacity>
                         <TouchableOpacity style={styles.histActionBtn} onPress={() => executeSaveToVault(item.uri, item.name)}>
                            <Feather name="shield" size={15} color="#10B981" />
                         </TouchableOpacity>
                         <TouchableOpacity style={styles.histActionBtn} onPress={() => executeShare(item.uri)}>
                            <Feather name="share-2" size={15} color={primaryColor} />
                         </TouchableOpacity>
                         <TouchableOpacity style={styles.histActionBtn} onPress={() => executeDownloadToPhone(item.uri, item.name)}>
                            <Feather name="download" size={15} color={primaryColor} />
                         </TouchableOpacity>
                         <TouchableOpacity 
                            style={styles.histActionBtn} 
                            onPress={async () => {
                               Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                               const updated = history.filter(h => h.id !== item.id);
                               setHistory(updated);
                               await AsyncStorage.setItem('TOOLS_HISTORY', JSON.stringify(updated)).catch(() => {});
                               try { await FileSystem.deleteAsync(item.uri, { idempotent: true }); } catch (e) {}
                               showToast("Removed from History", "trash-2");
                            }}
                         >
                            <Feather name="trash-2" size={15} color="#EF4444" />
                         </TouchableOpacity>
                      </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>

      <Animated.View style={[styles.selectionBar, { backgroundColor: themeColors.card, bottom: (insets.bottom || 20) + 70, transform: [{ translateY: selectionBarTranslateY }] }]}>
          <Text style={{color: themeColors.textDark, fontWeight: '800', fontSize: 15}}>{selectedHistoryIds.length} Selected</Text>
          <View style={{flexDirection: 'row', gap: 10}}>
             <TouchableOpacity style={styles.selBtn} onPress={() => { setIsSelectionMode(false); setSelectedHistoryIds([]); }}>
                <Feather name="x" size={18} color={themeColors.textLight} />
             </TouchableOpacity>
             <TouchableOpacity style={styles.selBtn} onPress={handleSelectAllHistory}>
                <Feather name="check-square" size={18} color={themeColors.textDark} />
             </TouchableOpacity>
             <TouchableOpacity style={[styles.selBtn, {backgroundColor: '#10B98120'}]} onPress={saveSelectedHistoryToVault}>
                <Feather name="shield" size={18} color="#10B981" />
             </TouchableOpacity>
             <TouchableOpacity style={[styles.selBtn, {backgroundColor: primaryColor+'20'}]} onPress={shareSelectedHistory}>
                <Feather name="share-2" size={18} color={primaryColor} />
             </TouchableOpacity>
             <TouchableOpacity style={[styles.selBtn, {backgroundColor: '#EF444420'}]} onPress={deleteSelectedHistory}>
                <Feather name="trash-2" size={18} color="#EF4444" />
             </TouchableOpacity>
          </View>
      </Animated.View>

      <Modal visible={activeTool !== null} transparent animationType="slide" onRequestClose={closeProcessingFlow}>
        {/* 🚀 FIX: Forced padding on Android so keyboard pushes the modal up */}
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'padding'} keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20} style={{ flex: 1 }}>
          <View style={styles.modalOverlayBottom}>
            <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={closeProcessingFlow} />
            
            <View style={[styles.bottomSheet, { backgroundColor: themeColors.card }]}>
              <View style={[styles.sheetHandle, { backgroundColor: themeColors.separator }]} />
              {/* 🚀 FIX: Increased paddingBottom so user can scroll fully when keyboard is open */}
              <ScrollView contentContainerStyle={{ paddingBottom: 150 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                   <View style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, backgroundColor: primaryColor + '20', marginRight: 10 }}>
                      <Text style={{ fontSize: 10, fontWeight: '800', color: primaryColor, textTransform: 'uppercase' }}>{activeTool?.category}</Text>
                   </View>
                   <Text style={[styles.sheetTitle, { color: themeColors.textDark, marginBottom: 0 }]}>{activeTool?.title}</Text>
                </View>
                <Text style={{ color: '#94A3B8', fontSize: 13, marginBottom: 20 }}>{activeTool?.desc}</Text>

                {renderToolInputs()}

              </ScrollView>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal visible={isLimitWarningVisible} transparent animationType="fade" onRequestClose={() => setIsLimitWarningVisible(false)}>
        <View style={styles.modalOverlayCenter}>
          <View style={[styles.alertBox, { backgroundColor: themeColors.card, width: '85%' }]}>
            <View style={{alignItems: 'center', marginBottom: 16}}>
               <View style={{width: 56, height: 56, borderRadius: 28, backgroundColor: '#EF444415', justifyContent: 'center', alignItems: 'center'}}>
                 <Feather name="alert-triangle" size={28} color="#EF4444" />
               </View>
            </View>
            <Text style={[styles.alertTitle, { color: themeColors.textDark, textAlign: 'center', marginBottom: 8 }]}>Hardware Limit</Text>
            <Text style={{color: themeColors.textLight, textAlign: 'center', fontSize: 14, marginBottom: 24, paddingHorizontal: 10, lineHeight: 20}}>
               Compressing below <Text style={{fontWeight:'800', color: primaryColor}}>{minPossibleKB} KB</Text> is impossible without entirely destroying the image resolution. Please input a higher target size.
            </Text>
            <TouchableOpacity style={{ backgroundColor: primaryColor, width: '100%', height: 52, borderRadius: 14, justifyContent: 'center', alignItems: 'center' }} onPress={() => setIsLimitWarningVisible(false)}>
                 <Text style={{color: '#FFF', fontWeight: '800', fontSize: 16}}>Got it</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal visible={confirmModal.visible} transparent animationType="fade" onRequestClose={() => setConfirmModal({...confirmModal, visible: false})}>
        <View style={styles.modalOverlayCenter}>
          <View style={[styles.alertBox, { backgroundColor: themeColors.card, width: '85%' }]}>
            <View style={{alignItems: 'center', marginBottom: 16}}>
               <View style={{width: 56, height: 56, borderRadius: 28, backgroundColor: confirmModal.isAlertOnly ? '#F59E0B15' : '#EF444415', justifyContent: 'center', alignItems: 'center'}}>
                 <Feather name={confirmModal.isAlertOnly ? "alert-triangle" : "trash-2"} size={28} color={confirmModal.isAlertOnly ? "#F59E0B" : "#EF4444"} />
               </View>
            </View>
            <Text style={[styles.alertTitle, { color: themeColors.textDark, textAlign: 'center', marginBottom: 8 }]}>{confirmModal.title}</Text>
            <Text style={{color: themeColors.textLight, textAlign: 'center', fontSize: 14, marginBottom: 24, paddingHorizontal: 10, lineHeight: 20}}>{confirmModal.subtitle}</Text>
            
            {confirmModal.isAlertOnly ? (
               <TouchableOpacity style={{ backgroundColor: primaryColor, width: '100%', height: 52, borderRadius: 14, justifyContent: 'center', alignItems: 'center' }} onPress={() => setConfirmModal({...confirmModal, visible: false})}>
                   <Text style={{color: '#FFF', fontWeight: '800', fontSize: 16}}>Got it</Text>
               </TouchableOpacity>
            ) : (
               <View style={{flexDirection: 'row', gap: 12}}>
                 <TouchableOpacity style={[styles.alertBtn, {backgroundColor: themeColors.inputBg}]} onPress={() => setConfirmModal({...confirmModal, visible: false})}>
                    <Text style={{color: themeColors.textDark, fontWeight: '700'}}>Cancel</Text>
                 </TouchableOpacity>
                 <TouchableOpacity style={[styles.alertBtn, {backgroundColor: '#EF4444'}]} onPress={confirmModal.onConfirm}>
                    <Text style={{color: '#FFF', fontWeight: '700'}}>Confirm</Text>
                 </TouchableOpacity>
               </View>
            )}
          </View>
        </View>
      </Modal>

      {/* 🚀 UNIVERSAL BUILT-IN FILE PREVIEW MODAL */}
      <Modal
        visible={previewModal.visible}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewModal(prev => ({ ...prev, visible: false }))}
      >
        <View style={styles.modalOverlayBottom}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setPreviewModal(prev => ({ ...prev, visible: false }))}
          />
          <View style={[styles.bottomSheet, { backgroundColor: themeColors.card, maxHeight: '88%', paddingBottom: insets.bottom + 20 }]}>
            <View style={[styles.sheetHandle, { backgroundColor: themeColors.separator }]} />

            {/* Modal Header */}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
              <View style={{ flex: 1, paddingRight: 12 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                  <View style={{ backgroundColor: primaryColor + '20', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 }}>
                    <Text style={{ color: primaryColor, fontSize: 10, fontWeight: '800', textTransform: 'uppercase' }}>{previewModal.ext || 'FILE'} PREVIEW</Text>
                  </View>
                  <Text style={{ color: '#94A3B8', fontSize: 12, fontWeight: '700' }}>{formatBytes(previewModal.size)}</Text>
                </View>
                <Text style={{ color: themeColors.textDark, fontSize: 16, fontWeight: '800' }} numberOfLines={1}>{previewModal.name}</Text>
              </View>
              <TouchableOpacity
                onPress={() => setPreviewModal(prev => ({ ...prev, visible: false }))}
                style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: themeColors.inputBg, justifyContent: 'center', alignItems: 'center' }}
              >
                <Feather name="x" size={18} color={themeColors.textDark} />
              </TouchableOpacity>
            </View>

            {/* Preview Body */}
            <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ paddingBottom: 16 }} showsVerticalScrollIndicator={true}>
              {previewModal.loading ? (
                <View style={{ height: 220, justifyContent: 'center', alignItems: 'center' }}>
                  <ActivityIndicator size="large" color={primaryColor} />
                  <Text style={{ color: themeColors.textLight, marginTop: 10, fontWeight: '600' }}>Loading file preview...</Text>
                </View>
              ) : previewModal.type === 'image' ? (
                <View style={{ alignItems: 'center' }}>
                  <ScrollView horizontal={previewModal.zoomed} showsHorizontalScrollIndicator={false}>
                    <TouchableOpacity
                      activeOpacity={0.9}
                      onPress={() => setPreviewModal(prev => ({ ...prev, zoomed: !prev.zoomed }))}
                      style={{
                        width: previewModal.zoomed ? Dimensions.get('window').width * 1.6 : Dimensions.get('window').width - 48,
                        height: previewModal.zoomed ? 480 : 300,
                        backgroundColor: '#020617',
                        borderRadius: 18,
                        overflow: 'hidden',
                        justifyContent: 'center',
                        alignItems: 'center'
                      }}
                    >
                      <Image source={{ uri: previewModal.uri }} style={{ width: '100%', height: '100%' }} resizeMode="contain" />
                    </TouchableOpacity>
                  </ScrollView>
                  <Text style={{ color: '#94A3B8', fontSize: 11, fontWeight: '700', marginTop: 8 }}>
                    Tap image to toggle Zoom ({previewModal.zoomed ? '2x Zoom' : '1x Fit'})
                  </Text>
                </View>
              ) : previewModal.type === 'text' ? (
                <View style={{ backgroundColor: isDark ? '#020617' : '#F1F5F9', padding: 14, borderRadius: 16, borderWidth: 1, borderColor: isDark ? '#334155' : '#E2E8F0' }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <Text style={{ color: '#94A3B8', fontSize: 11, fontWeight: '800' }}>TEXT / CODE CONTENT</Text>
                    <TouchableOpacity onPress={() => copyToClipboard(previewModal.textContent)} style={{ flexDirection: 'row', alignItems: 'center' }}>
                      <Feather name="copy" size={13} color={primaryColor} style={{ marginRight: 4 }} />
                      <Text style={{ color: primaryColor, fontSize: 12, fontWeight: '800' }}>Copy All</Text>
                    </TouchableOpacity>
                  </View>
                  <Text style={{ color: themeColors.textDark, fontSize: 12.5, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', lineHeight: 19 }} selectable>
                    {previewModal.textContent}
                  </Text>
                </View>
              ) : previewModal.type === 'zip' ? (
                <View style={{ backgroundColor: themeColors.inputBg, padding: 14, borderRadius: 16 }}>
                  <Text style={{ color: themeColors.textDark, fontWeight: '800', fontSize: 13, marginBottom: 10 }}>
                    📦 Archive Contents ({previewModal.zipEntries.length} items)
                  </Text>
                  {previewModal.zipEntries.map((entry, idx) => (
                    <View key={idx} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8, borderBottomWidth: idx === previewModal.zipEntries.length - 1 ? 0 : 1, borderColor: isDark ? '#334155' : '#E2E8F0' }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, paddingRight: 8 }}>
                        <Feather name={entry.isDir ? 'folder' : 'file'} size={14} color={entry.isDir ? '#F59E0B' : primaryColor} style={{ marginRight: 8 }} />
                        <Text style={{ color: themeColors.textDark, fontSize: 12.5, fontWeight: '600' }} numberOfLines={1}>{entry.name}</Text>
                      </View>
                      {!entry.isDir && <Text style={{ color: '#94A3B8', fontSize: 11, fontWeight: '700' }}>{formatBytes(entry.size)}</Text>}
                    </View>
                  ))}
                </View>
              ) : previewModal.type === 'xlsx' ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={true}>
                  <View style={{ borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: isDark ? '#334155' : '#CBD5E1' }}>
                    {previewModal.sheetRows.map((row, rIdx) => (
                      <View key={rIdx} style={{ flexDirection: 'row', backgroundColor: rIdx === 0 ? primaryColor + '25' : (rIdx % 2 === 0 ? themeColors.inputBg : 'transparent') }}>
                        {(Array.isArray(row) ? row : [row]).slice(0, 10).map((cell, cIdx) => (
                          <View key={cIdx} style={{ width: 110, padding: 8, borderRightWidth: 1, borderBottomWidth: 1, borderColor: isDark ? '#334155' : '#E2E8F0' }}>
                            <Text style={{ color: themeColors.textDark, fontSize: 11.5, fontWeight: rIdx === 0 ? '800' : '500' }} numberOfLines={2}>
                              {cell !== null && cell !== undefined ? String(cell) : ''}
                            </Text>
                          </View>
                        ))}
                      </View>
                    ))}
                  </View>
                </ScrollView>
              ) : (
                <View style={{ alignItems: 'center', paddingVertical: 28, backgroundColor: themeColors.inputBg, borderRadius: 18 }}>
                  <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: primaryColor + '20', justifyContent: 'center', alignItems: 'center', marginBottom: 12 }}>
                    <Feather name={previewModal.type === 'pdf' ? 'file-text' : 'file'} size={30} color={primaryColor} />
                  </View>
                  <Text style={{ color: themeColors.textDark, fontSize: 16, fontWeight: '800' }}>{previewModal.name}</Text>
                  <Text style={{ color: '#94A3B8', fontSize: 13, marginTop: 4, fontWeight: '600' }}>
                    Size: {formatBytes(previewModal.size)} {previewModal.pdfPages ? `• ${previewModal.pdfPages} Pages` : ''}
                  </Text>
                  <TouchableOpacity
                    onPress={() => {
                      const targetUri = previewModal.uri;
                      const targetExt = previewModal.ext;
                      setPreviewModal(prev => ({ ...prev, visible: false }));
                      setTimeout(() => executeOpenHistory(targetUri, targetExt), 250);
                    }}
                    style={{ marginTop: 18, backgroundColor: primaryColor, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 12, flexDirection: 'row', alignItems: 'center' }}
                  >
                    <Feather name="external-link" size={16} color="#FFF" style={{ marginRight: 8 }} />
                    <Text style={{ color: '#FFF', fontWeight: '800', fontSize: 14 }}>
                      {previewModal.type === 'pdf' ? 'Open Full PDF Reader' : 'Open in External App'}
                    </Text>
                  </TouchableOpacity>
                </View>
              )}
            </ScrollView>

            {/* Quick Action Footer Bar */}
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
              <TouchableOpacity
                style={[styles.actionBtn, { flex: 1, backgroundColor: '#10B981' }]}
                onPress={() => {
                  const { uri, name } = previewModal;
                  setPreviewModal(prev => ({ ...prev, visible: false }));
                  executeSaveToVault(uri, name);
                }}
              >
                <Feather name="shield" size={15} color="#FFF" style={{ marginRight: 6 }} />
                <Text style={{ color: '#FFF', fontWeight: '800', fontSize: 13 }}>To Vault</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.actionBtn, { flex: 1, backgroundColor: primaryColor }]}
                onPress={() => {
                  const { uri, name } = previewModal;
                  setPreviewModal(prev => ({ ...prev, visible: false }));
                  executeDownloadToPhone(uri, name);
                }}
              >
                <Feather name="download" size={15} color="#FFF" style={{ marginRight: 6 }} />
                <Text style={{ color: '#FFF', fontWeight: '800', fontSize: 13 }}>Save</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.actionBtn, { flex: 1, backgroundColor: themeColors.inputBg }]}
                onPress={() => {
                  const { uri } = previewModal;
                  setPreviewModal(prev => ({ ...prev, visible: false }));
                  setTimeout(() => executeShare(uri), 250);
                }}
              >
                <Feather name="share-2" size={15} color={themeColors.textDark} style={{ marginRight: 6 }} />
                <Text style={{ color: themeColors.textDark, fontWeight: '800', fontSize: 13 }}>Share</Text>
              </TouchableOpacity>

              {previewModal.type !== 'pdf' && previewModal.type !== 'other' && (
                <TouchableOpacity
                  style={[styles.actionBtn, { width: 48, backgroundColor: themeColors.inputBg }]}
                  onPress={() => {
                    const { uri, ext } = previewModal;
                    setPreviewModal(prev => ({ ...prev, visible: false }));
                    setTimeout(() => executeOpenHistory(uri, ext), 250);
                  }}
                >
                  <Feather name="external-link" size={16} color={themeColors.textDark} />
                </TouchableOpacity>
              )}
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { paddingHorizontal: 16, marginBottom: 12 },
  title: { fontSize: 28, fontWeight: '800', letterSpacing: -0.5 },
  subtitle: { fontSize: 14, fontWeight: '600', marginTop: 2 },
  searchContainer: { paddingHorizontal: 16, marginBottom: 16 },
  searchBox: { flexDirection: 'row', alignItems: 'center', height: 46, borderRadius: 14, borderWidth: 1, paddingHorizontal: 14 },
  searchInput: { flex: 1, fontSize: 15, fontWeight: '500', height: '100%' },
  tabsContainer: { flexDirection: 'row', paddingHorizontal: 16, gap: 10, paddingRight: 30 },
  tabBtn: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 100, backgroundColor: 'transparent' },
  tabText: { fontSize: 14, fontWeight: '700' },
  section: { paddingHorizontal: 16, marginBottom: 20 },
  sectionTitle: { fontSize: 16, fontWeight: '800', marginBottom: 12, letterSpacing: -0.2 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between' },
  glassCard: { width: '48%', minHeight: 120, padding: 16, borderRadius: 20, borderWidth: 1, elevation: 1, marginBottom: 4 },
  iconBox: { width: 44, height: 44, borderRadius: 12, justifyContent: 'center', alignItems: 'center', marginBottom: 12 },
  cardTitle: { fontSize: 14, fontWeight: '700', marginBottom: 4 },
  cardDesc: { fontSize: 11, color: '#94A3B8', lineHeight: 15 },
  historyRow: { flexDirection: 'row', alignItems: 'center', padding: 10, borderRadius: 16, borderWidth: 1, marginBottom: 8 },
  historyName: { fontSize: 14, fontWeight: '700' },
  histActionBtn: { padding: 8, backgroundColor: 'rgba(0,0,0,0.03)', borderRadius: 10 },
  modalOverlayBottom: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalOverlayCenter: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  alertBox: { padding: 24, borderRadius: 28 },
  alertTitle: { fontSize: 20, fontWeight: '800' },
  bottomSheet: { borderTopLeftRadius: 36, borderTopRightRadius: 36, paddingHorizontal: 24, paddingTop: 14, maxHeight: '85%' },
  sheetHandle: { width: 40, height: 5, borderRadius: 3, alignSelf: 'center', marginBottom: 20 },
  sheetTitle: { fontSize: 20, fontWeight: '800', marginBottom: 4 },
  pickerBtn: { width: '100%', height: 130, borderRadius: 20, borderWidth: 2, borderStyle: 'dashed', justifyContent: 'center', alignItems: 'center', marginTop: 10 },
  fileMetadataCard: { flexDirection: 'row', alignItems: 'center', padding: 14, borderRadius: 14, marginTop: 10 },
  inputBox: { height: 48, borderWidth: 1, borderRadius: 12, paddingHorizontal: 16, fontSize: 15, fontWeight: '600', width: '100%', backgroundColor: 'transparent' },
  actionBtn: { height: 48, borderRadius: 14, justifyContent: 'center', alignItems: 'center', flexDirection: 'row' },
  alertBtn: { height: 48, borderRadius: 14, justifyContent: 'center', alignItems: 'center', flexDirection: 'row', flex: 1 },
  premiumToast: { position: 'absolute', alignSelf: 'center', backgroundColor: '#1E293B', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 14, borderRadius: 100, elevation: 12, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', zIndex: 999999 },
  selectionBar: { position: 'absolute', left: 24, right: 24, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 24, paddingVertical: 16, borderRadius: 24, elevation: 20, shadowColor: '#000', shadowOffset: {width: 0, height: 10}, shadowOpacity: 0.2, shadowRadius: 20, zIndex: 9999 },
  selBtn: { padding: 12, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.05)' }
});
