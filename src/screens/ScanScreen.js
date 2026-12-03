// File: src/screens/ScanScreen.js
import React, { useState, useCallback, useContext, useEffect, useRef, useMemo } from 'react';
import { 
  View, Text, StyleSheet, TextInput, TouchableOpacity, AppState, Keyboard, BackHandler,
  FlatList, Platform, Modal, Animated, Easing, ActivityIndicator, Dimensions, PanResponder, ScrollView, Image, KeyboardAvoidingView
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { BlurView } from 'expo-blur'; 
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import * as Sharing from 'expo-sharing'; 
import * as FileSystem from 'expo-file-system/legacy'; 
import * as ScreenCapture from 'expo-screen-capture';
import * as MediaLibrary from 'expo-media-library'; 
import * as ImageManipulator from 'expo-image-manipulator';

import { ThemeContext } from '../ThemeContext';
import SelectableCard from '../components/SelectableCard'; 
import { logActivity, getSessionMode } from '../utils/storage';

const { width, height } = Dimensions.get('window');
const GRID_PADDING = 20; 
const COLUMN_GAP = 12;
const PHOTO_ITEM_WIDTH = (width - (GRID_PADDING * 2) - (COLUMN_GAP * 2)) / 3;
const ROW_HEIGHT = PHOTO_ITEM_WIDTH * 1.2 + COLUMN_GAP; 

const GALLERY_PHOTOS_KEY = 'SAFEGALLERY_PHOTOS';
const COLLECTIONS_KEY = 'SAFEGALLERY_COLLECTIONS';

// 🚀 NEW: FlatList ko animated banane ke liye
const AnimatedFlatList = Animated.createAnimatedComponent(FlatList);

const formatBytes = (bytes, decimals = 2) => {
  if (!+bytes) return '0 Bytes';
  const k = 1024, dm = decimals < 0 ? 0 : decimals, sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
};

// 🚀 ULTRA-SMOOTH 120FPS ZOOM, 1-FINGER SWIPE & 360° PAN ENGINE
const SmoothGalleryZoomItem = React.memo(({ uri, isActive, onToggleUi, onDismiss, onZoomChange, externalZoomCmd }) => {
  const scaleAnim = useRef(new Animated.Value(1)).current;
  const transXAnim = useRef(new Animated.Value(0)).current;
  const transYAnim = useRef(new Animated.Value(0)).current;

  const scaleRef = useRef(1);
  const transXRef = useRef(0);
  const transYRef = useRef(0);

  const pinchStartDistRef = useRef(null);
  const pinchStartScaleRef = useRef(1);
  const pinchStartMidRef = useRef(null);
  const pinchStartPanRef = useRef({ x: 0, y: 0 });
  const lastSingleTouchRef = useRef(null);

  const tapTrackerRef = useRef({ time: 0, x: 0, y: 0, moved: false, multi: false });
  const lastTapTimeRef = useRef(0);
  const singleTapTimerRef = useRef(null);
  const lastAppliedCmdTsRef = useRef(0);

  const clampPan = (tx, ty, sc) => {
    if (sc <= 1.01) return { x: 0, y: 0 };
    const maxOffsetX = ((width * sc) - width) / 2;
    const maxOffsetY = ((height * sc) - height) / 2;
    return {
      x: Math.max(-maxOffsetX, Math.min(maxOffsetX, tx)),
      y: Math.max(-maxOffsetY, Math.min(maxOffsetY, ty)),
    };
  };

  const resetZoomInstant = useCallback(() => {
    scaleRef.current = 1;
    transXRef.current = 0;
    transYRef.current = 0;
    scaleAnim.setValue(1);
    transXAnim.setValue(0);
    transYAnim.setValue(0);
    if (onZoomChange) onZoomChange(false, 1);
  }, [onZoomChange]);

  const animateToTransform = useCallback((targetScale, targetX = 0, targetY = 0) => {
    const clamped = clampPan(targetX, targetY, targetScale);
    scaleRef.current = targetScale;
    transXRef.current = clamped.x;
    transYRef.current = clamped.y;
    if (onZoomChange) onZoomChange(targetScale > 1.02, targetScale);

    Animated.parallel([
      Animated.spring(scaleAnim, { toValue: targetScale, friction: 7, tension: 65, useNativeDriver: true }),
      Animated.spring(transXAnim, { toValue: clamped.x, friction: 7, tension: 65, useNativeDriver: true }),
      Animated.spring(transYAnim, { toValue: clamped.y, friction: 7, tension: 65, useNativeDriver: true }),
    ]).start();
  }, [onZoomChange]);

  // 🚀 FIX: Image change hone ya modal khulne par hamesha 1x normal par rakho
  useEffect(() => {
    if (!isActive) {
      resetZoomInstant();
    }
  }, [isActive, uri]);

  // 🚀 FIX: App close/background hone par sticky zoom reset + unmount timer cleanup
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active' && scaleRef.current > 1) {
        resetZoomInstant();
      }
    });
    return () => {
      sub.remove();
      if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
    };
  }, [resetZoomInstant]);

  // 🚀 FIX: Sirf naye button click par zoom hoga, purana sticky command ignore karega
  useEffect(() => {
    if (isActive && externalZoomCmd?.ts && externalZoomCmd.ts !== lastAppliedCmdTsRef.current) {
      lastAppliedCmdTsRef.current = externalZoomCmd.ts;
      animateToTransform(externalZoomCmd.targetScale, 0, 0);
    }
  }, [externalZoomCmd, isActive]);

  const getTouchDistance = (touches) => {
    if (!touches || touches.length < 2) return 0;
    return Math.hypot(touches[0].pageX - touches[1].pageX, touches[0].pageY - touches[1].pageY);
  };

  const getTouchMidpoint = (touches) => {
    if (!touches || touches.length < 2) return { x: width / 2, y: height / 2 };
    return {
      x: (touches[0].pageX + touches[1].pageX) / 2,
      y: (touches[0].pageY + touches[1].pageY) / 2,
    };
  };

  const panResponder = useRef(
    PanResponder.create({
      // 🚀 MAIN FIX: 1x par false rahega taaki 1-finger se left/right swipe ho sake, aur zoomed (>1x) par true rahega taaki image charo taraf move ho!
      onStartShouldSetPanResponder: (evt) => evt.nativeEvent.touches.length >= 2 || scaleRef.current > 1.02,
      onStartShouldSetPanResponderCapture: (evt) => evt.nativeEvent.touches.length >= 2,
      onMoveShouldSetPanResponder: (evt, gs) => {
        if (evt.nativeEvent.touches.length >= 2) return true;
        if (scaleRef.current > 1.02) return Math.abs(gs.dx) > 2 || Math.abs(gs.dy) > 2;
        // 1x par sirf seedha niche khinchne par viewer close hoga, left/right swipe FlatList karega
        return gs.dy > 24 && Math.abs(gs.dy) > Math.abs(gs.dx) * 1.8;
      },
      onMoveShouldSetPanResponderCapture: (evt, gs) => {
        if (evt.nativeEvent.touches.length >= 2) return true;
        if (scaleRef.current > 1.02) return Math.abs(gs.dx) > 2 || Math.abs(gs.dy) > 2;
        return false;
      },
      onPanResponderTerminationRequest: () => scaleRef.current <= 1.02,

      onPanResponderGrant: (evt) => {
        const touches = evt.nativeEvent.touches;
        if (touches.length >= 2) {
          pinchStartDistRef.current = getTouchDistance(touches);
          pinchStartScaleRef.current = scaleRef.current;
          pinchStartMidRef.current = getTouchMidpoint(touches);
          pinchStartPanRef.current = { x: transXRef.current, y: transYRef.current };
          lastSingleTouchRef.current = null;
          if (onZoomChange) onZoomChange(true, scaleRef.current);
        } else if (touches.length === 1) {
          lastSingleTouchRef.current = { x: touches[0].pageX, y: touches[0].pageY };
        }
      },

      onPanResponderMove: (evt) => {
        const touches = evt.nativeEvent.touches;

        // 2-Finger Pinch Zoom
        if (touches.length >= 2) {
          lastSingleTouchRef.current = null;
          const dist = getTouchDistance(touches);
          const mid = getTouchMidpoint(touches);

          if (!pinchStartDistRef.current || pinchStartDistRef.current < 10) {
            pinchStartDistRef.current = dist;
            pinchStartScaleRef.current = scaleRef.current;
            pinchStartMidRef.current = mid;
            pinchStartPanRef.current = { x: transXRef.current, y: transYRef.current };
            return;
          }

          const rawScale = pinchStartScaleRef.current * (dist / pinchStartDistRef.current);
          const nextScale = Math.max(0.85, Math.min(5.0, rawScale));
          scaleRef.current = nextScale;
          scaleAnim.setValue(nextScale);

          const midDeltaX = mid.x - (pinchStartMidRef.current?.x || mid.x);
          const midDeltaY = mid.y - (pinchStartMidRef.current?.y || mid.y);
          const clamped = clampPan(
            pinchStartPanRef.current.x + midDeltaX,
            pinchStartPanRef.current.y + midDeltaY,
            nextScale
          );
          transXRef.current = clamped.x;
          transYRef.current = clamped.y;
          transXAnim.setValue(clamped.x);
          transYAnim.setValue(clamped.y);
          return;
        }

        // 1-Finger Pan when Zoomed (>1x) OR Swipe-Down at 1x
        if (touches.length === 1) {
          const curX = touches[0].pageX;
          const curY = touches[0].pageY;
          if (!lastSingleTouchRef.current) {
            lastSingleTouchRef.current = { x: curX, y: curY };
            return;
          }

          const deltaX = curX - lastSingleTouchRef.current.x;
          const deltaY = curY - lastSingleTouchRef.current.y;
          lastSingleTouchRef.current = { x: curX, y: curY };

          if (scaleRef.current > 1.02) {
            const nextX = transXRef.current + deltaX * 1.25;
            const nextY = transYRef.current + deltaY * 1.25;
            const clamped = clampPan(nextX, nextY, scaleRef.current);
            transXRef.current = clamped.x;
            transYRef.current = clamped.y;
            transXAnim.setValue(clamped.x);
            transYAnim.setValue(clamped.y);
          } else {
            transYRef.current += deltaY;
            transYAnim.setValue(transYRef.current);
            const dragScale = Math.max(0.82, 1 - Math.abs(transYRef.current) / 900);
            scaleAnim.setValue(dragScale);
          }
        }
      },

      onPanResponderRelease: () => {
        pinchStartDistRef.current = null;
        lastSingleTouchRef.current = null;

        if (scaleRef.current <= 1.02 && transYRef.current > 110) {
          resetZoomInstant();
          if (onDismiss) onDismiss();
          return;
        }

        if (scaleRef.current < 1.05) {
          animateToTransform(1, 0, 0);
        } else if (scaleRef.current > 4.5) {
          animateToTransform(4.5, transXRef.current, transYRef.current);
        } else {
          const clamped = clampPan(transXRef.current, transYRef.current, scaleRef.current);
          transXRef.current = clamped.x;
          transYRef.current = clamped.y;
          if (onZoomChange) onZoomChange(true, scaleRef.current);
        }
      },

      onPanResponderTerminate: () => {
        pinchStartDistRef.current = null;
        lastSingleTouchRef.current = null;
        if (scaleRef.current < 1.05) animateToTransform(1, 0, 0);
      },
    })
  ).current;

  // Lightweight Tap & Double-Tap Detector (FlatList ke 1-finger swipe ko kabhi block nahi karta)
  const handleTouchStart = (e) => {
    const touches = e.nativeEvent.touches;
    if (touches.length === 1) {
      tapTrackerRef.current = {
        time: Date.now(),
        x: touches[0].pageX,
        y: touches[0].pageY,
        moved: false,
        multi: false,
      };
    } else {
      tapTrackerRef.current.multi = true;
    }
  };

  const handleTouchMove = (e) => {
    const touches = e.nativeEvent.touches;
    if (touches.length > 1) {
      tapTrackerRef.current.multi = true;
      return;
    }
    if (touches.length === 1) {
      const dx = Math.abs(touches[0].pageX - tapTrackerRef.current.x);
      const dy = Math.abs(touches[0].pageY - tapTrackerRef.current.y);
      if (dx > 10 || dy > 10) tapTrackerRef.current.moved = true;
    }
  };

  const handleTouchEnd = () => {
    const info = tapTrackerRef.current;
    if (info.multi || info.moved || (Date.now() - info.time) > 280) return;

    const now = Date.now();
    if (now - lastTapTimeRef.current < 280) {
      if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
      lastTapTimeRef.current = 0;
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

      if (scaleRef.current > 1.05) {
        animateToTransform(1, 0, 0);
      } else {
        const targetScale = 2.6;
        const focalX = (width / 2 - info.x) * (targetScale - 1);
        const focalY = (height / 2 - info.y) * (targetScale - 1);
        animateToTransform(targetScale, focalX, focalY);
      }
    } else {
      lastTapTimeRef.current = now;
      singleTapTimerRef.current = setTimeout(() => {
        if (onToggleUi) onToggleUi();
      }, 230);
    }
  };

  return (
    <View
      style={{ width, height: '100%', justifyContent: 'center', alignItems: 'center', overflow: 'hidden' }}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      {...panResponder.panHandlers}
    >
      <Animated.Image
        source={{ uri }}
        resizeMode="contain"
        style={{
          width: width,
          height: height,
          transform: [
            { translateX: transXAnim },
            { translateY: transYAnim },
            { scale: scaleAnim },
          ],
        }}
      />
    </View>
  );
});

export default function ScanScreen({ navigation, setSwipeEnabled }) {
  const { isDark, themeColors } = useContext(ThemeContext);
  const insets = useSafeAreaInsets();

  const sgAccent = themeColors?.primary || '#6C5CE7';
  const sgAccentLight = isDark ? (themeColors?.primary || '#6C5CE7') + '25' : (themeColors?.primary || '#6C5CE7') + '15';

  const [activeTab, setActiveTab] = useState('All');
  const [photos, setPhotos] = useState([]);
  const [collections, setCollections] = useState([]); 
  const [isDecoyMode, setIsDecoyMode] = useState(false); 
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchActive, setIsSearchActive] = useState(false);
  
  const [isFabMenuOpen, setIsFabMenuOpen] = useState(false);
  const [showSortSheet, setShowSortSheet] = useState(false);
  const [sortType, setSortType] = useState('newest'); 
  const [smartModal, setSmartModal] = useState({ visible: false, type: null, title: '', message: '', payload: null, isBulk: false });
  
  const [showCreateCollection, setShowCreateCollection] = useState(false);
  const [newColName, setNewColName] = useState('');
  const [showFolderActions, setShowFolderActions] = useState(false);
  const [showRenameFolder, setShowRenameFolder] = useState(false);
  const [selectedCollection, setSelectedCollection] = useState(null);
  const [renameColName, setRenameColName] = useState('');

  const [importModalVisible, setImportModalVisible] = useState(false);
  const [importStep, setImportStep] = useState('IDLE'); 
  const [importQueue, setImportQueue] = useState([]);
  const [reviewIndex, setReviewIndex] = useState(0);

  const [viewerVisible, setViewerVisible] = useState(false);
  const [viewerIndex, setViewerIndex] = useState(0); 
  const [currentPhoto, setCurrentPhoto] = useState(null);
  const [isUiVisible, setIsUiVisible] = useState(true);
  const [showActionSheet, setShowActionSheet] = useState(false);
  const [showViewerRename, setShowViewerRename] = useState(false);
  const [viewerRenameInput, setViewerRenameInput] = useState('');
  const [showProperties, setShowProperties] = useState(false);
  const [isViewerZoomed, setIsViewerZoomed] = useState(false);
  const [viewerZoomLevel, setViewerZoomLevel] = useState(1);
  const [externalZoomCmd, setExternalZoomCmd] = useState({ targetScale: 1, ts: 0 });
  const [isRotatingPhoto, setIsRotatingPhoto] = useState(false);
  const [reviewPreviewVisible, setReviewPreviewVisible] = useState(false);
  const [isReviewZoomed, setIsReviewZoomed] = useState(false);
  
  const uiOpacityAnim = useRef(new Animated.Value(1)).current;
  const viewerOpacityAnim = useRef(new Animated.Value(0)).current; 
  const isUiVisibleRef = useRef(true);

  const [selectedPhotos, setSelectedPhotos] = useState([]);
  const selectedPhotosRef = useRef([]); 
  const isSelectionMode = selectedPhotos.length > 0;
  
  // 🚀 Smart Direction-based Header Logic (Zero Frame-Spam)
  const scrollYNum = useRef(0);
  const lastScrollY = useRef(0);
  const isHeaderHiddenRef = useRef(false);
  const toastTimerRef = useRef(null);
  const hapticTickCounter = useRef(0);
  const fabMenuAnim = useRef(new Animated.Value(0)).current;
  const viewerFlatListRef = useRef(null);
  const reviewPreviewFlatListRef = useRef(null);
  const [toastData, setToastData] = useState({ visible: false, message: '', icon: 'check-circle', type: 'success' });
  const toastTranslateY = useRef(new Animated.Value(100)).current;
  const toastOpacity = useRef(new Animated.Value(0)).current;

  const HEADER_HEIGHT = 160 + (insets.top || 40); 
  const headerTranslateY = useRef(new Animated.Value(0)).current;

  const showHeaderSmooth = useCallback(() => {
    if (!isHeaderHiddenRef.current) return;
    isHeaderHiddenRef.current = false;
    Animated.timing(headerTranslateY, { toValue: 0, duration: 200, useNativeDriver: true }).start();
  }, [headerTranslateY]);

  const hideHeaderSmooth = useCallback(() => {
    if (isHeaderHiddenRef.current) return;
    isHeaderHiddenRef.current = true;
    Animated.timing(headerTranslateY, { toValue: -HEADER_HEIGHT, duration: 220, useNativeDriver: true }).start();
  }, [headerTranslateY, HEADER_HEIGHT]);

  // 🚀 FIX: Jab search par click hoga, toh header hamesha upar lock ho jayega aur gayab nahi hoga
  useEffect(() => {
    if (isSearchActive) {
      Animated.spring(headerTranslateY, { toValue: 0, useNativeDriver: true }).start();
    }
  }, [isSearchActive]);

  const filteredBySearchPhotos = useMemo(() => {
    if (searchQuery.trim() === '') return photos;
    const query = searchQuery.toLowerCase();
    return photos.filter(p => {
      const cName = p.currentName?.toLowerCase() || '';
      const oName = p.originalName?.toLowerCase() || '';
      const dateMatch = new Date(p.addedAt).toLocaleDateString().includes(query);
      let folderMatch = false;
      if (p.collectionId) {
        const col = collections.find(c => c.id === p.collectionId);
        if (col && col.title.toLowerCase().includes(query)) folderMatch = true;
      }
      return cName.includes(query) || oName.includes(query) || dateMatch || folderMatch;
    });
  }, [photos, searchQuery, collections]);

  const tabsData = useMemo(() => {
    if (searchQuery.trim() !== '') {
      const activeColIds = new Set(filteredBySearchPhotos.filter(p => p.collectionId).map(p => p.collectionId));
      const hasFavorites = filteredBySearchPhotos.some(p => p.isFavorite);

      const searchTabs = [
        { id: 'All', title: 'All Photos', icon: 'grid', count: filteredBySearchPhotos.length },
      ];
      if (hasFavorites) {
        searchTabs.push({ id: 'Favorites', title: 'Favorites', icon: 'star', count: filteredBySearchPhotos.filter(p=>p.isFavorite).length });
      }
      collections.forEach(c => {
         if (activeColIds.has(c.id)) {
           searchTabs.push({ id: c.title, title: c.title, icon: 'folder', count: filteredBySearchPhotos.filter(p => p.collectionId === c.id).length, colId: c.id });
         }
      });
      return searchTabs;
    }

    return [
      { id: 'All', title: 'All Photos', icon: 'grid', count: photos.length },
      { id: 'Favorites', title: 'Favorites', icon: 'star', count: photos.filter(p => p.isFavorite).length },
      ...collections.map(c => ({
        id: c.title, title: c.title, icon: 'folder', 
        count: photos.filter(p => p.collectionId === c.id).length, colId: c.id
      }))
    ];
  }, [filteredBySearchPhotos, collections, searchQuery, photos]);

  useEffect(() => {
    if (!tabsData.some(t => t.id === activeTab)) {
      setActiveTab('All');
    }
  }, [tabsData, activeTab]);

  const displayPhotos = useMemo(() => {
    let result = [...filteredBySearchPhotos];
    if (activeTab === 'Favorites') {
      result = result.filter(p => p.isFavorite);
    } else if (activeTab !== 'All') {
      const matchedCol = collections.find(c => c.title === activeTab);
      result = matchedCol ? result.filter(p => p.collectionId === matchedCol.id) : [];
    }
    return result.sort((a, b) => {
      if (sortType === 'favorites_first') {
        if (a.isFavorite && !b.isFavorite) return -1;
        if (!a.isFavorite && b.isFavorite) return 1;
      }
      if (sortType === 'oldest') return new Date(a.addedAt) - new Date(b.addedAt);
      if (sortType === 'large_files') return (b.size || 0) - (a.size || 0);
      if (sortType === 'a_z') return (a.currentName || '').localeCompare(b.currentName || '');
      return new Date(b.addedAt) - new Date(a.addedAt);
    });
  }, [filteredBySearchPhotos, activeTab, collections, sortType]);

  useEffect(() => { selectedPhotosRef.current = selectedPhotos; }, [selectedPhotos]);
  const displayPhotosRef = useRef([]); 
  useEffect(() => { displayPhotosRef.current = displayPhotos; }, [displayPhotos]);

  const showSmartToast = (message, icon = 'check-circle', type = 'success') => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTranslateY.setValue(100);
    toastOpacity.setValue(0);
    
    setToastData({ visible: true, message, icon, type });
    Haptics.notificationAsync(type === 'error' ? Haptics.NotificationFeedbackType.Error : Haptics.NotificationFeedbackType.Success);
    
    Animated.parallel([
      Animated.spring(toastTranslateY, { toValue: 0, friction: 8, tension: 40, useNativeDriver: true }),
      Animated.timing(toastOpacity, { toValue: 1, duration: 200, useNativeDriver: true })
    ]).start();
    
    toastTimerRef.current = setTimeout(() => {
      Animated.parallel([
        Animated.timing(toastTranslateY, { toValue: 100, duration: 280, useNativeDriver: true }),
        Animated.timing(toastOpacity, { toValue: 0, duration: 220, useNativeDriver: true })
      ]).start(() => setToastData(prev => ({ ...prev, visible: false })));
    }, 2200); 
  };

  useEffect(() => {
    return () => { if (toastTimerRef.current) clearTimeout(toastTimerRef.current); };
  }, []);

  const loadGalleryData = async () => { 
     const mode = await getSessionMode();
     const decoyStatus = mode === 'LIMITED' || global.isDecoyMode;
     setIsDecoyMode(decoyStatus);
     if (decoyStatus) {
       // 🛡️ SECURITY FIX: Decoy Mode me real photos/folders RAM se turant clear honge
       setPhotos([]);
       setCollections([]);
       setSelectedPhotos([]);
       setViewerVisible(false);
       return;
     }
     try { 
       const pData = await AsyncStorage.getItem(GALLERY_PHOTOS_KEY); 
       const cData = await AsyncStorage.getItem(COLLECTIONS_KEY); 
       setPhotos(pData ? JSON.parse(pData) : []); 
       setCollections(cData ? JSON.parse(cData) : []); 
     } catch(e) {} 
  };
  
  const saveGalleryData = async (newPhotos, newCollections) => { 
    try { 
      if (newPhotos) { await AsyncStorage.setItem(GALLERY_PHOTOS_KEY, JSON.stringify(newPhotos)); setPhotos(newPhotos); } 
      if (newCollections) { await AsyncStorage.setItem(COLLECTIONS_KEY, JSON.stringify(newCollections)); setCollections(newCollections); } 
    } catch(e) {} 
  };

  useFocusEffect(
    useCallback(() => {
      let isActive = true;
      setSearchQuery('');
      setActiveTab('All');
      setIsSearchActive(false);
      showHeaderSmooth();

      const enableProtection = async () => { if (isActive) await ScreenCapture.preventScreenCaptureAsync(); };
      enableProtection(); 
      loadGalleryData(); 
      return () => {
        isActive = false;
        setSelectedPhotos([]);
        setIsFabMenuOpen(false);
        fabMenuAnim.setValue(0);
        ScreenCapture.allowScreenCaptureAsync();
      };
    }, [showHeaderSmooth])
  );

  // 🛡️ Hardware Back closes FAB Menu / Selection Mode cleanly instead of exiting
  useEffect(() => {
    const onBackPress = () => {
      if (isFabMenuOpen) { toggleFabMenu(); return true; }
      if (isSelectionMode) { clearSelection(); return true; }
      if (searchQuery.trim() !== '') { setSearchQuery(''); setActiveTab('All'); setIsSearchActive(false); return true; }
      return false;
    };
    const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);
    return () => sub.remove();
  }, [isFabMenuOpen, isSelectionMode, searchQuery]);

  const toggleFabMenu = () => {
    if (isDecoyMode) return; 
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (isFabMenuOpen) {
      Animated.timing(fabMenuAnim, { toValue: 0, duration: 200, easing: Easing.out(Easing.ease), useNativeDriver: true }).start(() => setIsFabMenuOpen(false));
    } else {
      setIsFabMenuOpen(true);
      Animated.timing(fabMenuAnim, { toValue: 1, duration: 250, easing: Easing.out(Easing.back(1.5)), useNativeDriver: true }).start();
    }
  };

  const dragSelectResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (evt, gestureState) => selectedPhotosRef.current.length > 0 && Math.abs(gestureState.dy) > 10,
      onPanResponderMove: (evt, gestureState) => {
        const { pageX, pageY } = evt.nativeEvent;
        const headerOffset = insets.top + 190; 
        const yInsideGrid = pageY - headerOffset + scrollYNum.current;
        const xInsideGrid = pageX - GRID_PADDING;
        if (yInsideGrid < 0 || xInsideGrid < 0 || xInsideGrid > width - GRID_PADDING * 2) return;
        const col = Math.floor(xInsideGrid / (PHOTO_ITEM_WIDTH + COLUMN_GAP));
        const row = Math.floor(yInsideGrid / ROW_HEIGHT);
        if (col < 0 || col > 2) return;
        const index = row * 3 + col;
        if (index >= 0 && index < displayPhotosRef.current.length) {
          const targetPhoto = displayPhotosRef.current[index];
          if (!selectedPhotosRef.current.includes(targetPhoto.id)) {
            setSelectedPhotos(prev => [...prev, targetPhoto.id]);
            hapticTickCounter.current += 1;
            if (hapticTickCounter.current % 2 === 0) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          }
        }
      },
      onPanResponderRelease: () => { hapticTickCounter.current = 0; }
    })
  ).current;

  const handleCardPress = (item, index) => { 
    if (isSelectionMode) setSelectedPhotos(prev => prev.includes(item.id) ? prev.filter(pid => pid !== item.id) : [...prev, item.id]);
    else openViewer(item, index); 
  };
  const handleCardLongPress = (item) => { if (!isSelectionMode) { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); setSelectedPhotos([item.id]); } };
  const clearSelection = () => setSelectedPhotos([]);
  const handleSelectAll = () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); if (selectedPhotos.length === displayPhotos.length) clearSelection(); else setSelectedPhotos(displayPhotos.map(p => p.id)); };

  const isReservedOrDuplicateFolder = (rawTitle, excludeId = null) => {
    const clean = rawTitle.trim().toLowerCase();
    if (!clean) return 'Please enter a folder name';
    if (['all', 'all photos', 'favorites'].includes(clean)) return 'This folder name is reserved';
    if (collections.some(c => c.id !== excludeId && c.title.trim().toLowerCase() === clean)) {
      return 'A folder with this name already exists';
    }
    return null;
  };

  const handleCreateCollection = async () => {
    if (isDecoyMode) return;
    const validationErr = isReservedOrDuplicateFolder(newColName);
    if (validationErr) return showSmartToast(validationErr, 'alert-circle', 'error');

    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    const newCol = { id: `col_${Date.now()}`, title: newColName.trim(), color: sgAccent, createdAt: new Date().toISOString() };
    const updatedCollections = [...collections, newCol];
    await saveGalleryData(null, updatedCollections);
    setShowCreateCollection(false); setNewColName(''); 
    await logActivity('Gallery', 'FOLDER_CREATED', `Created new gallery folder "${newCol.title}".`, 'WORKFLOW');
    showSmartToast('Folder Created', 'folder-plus');
    if (importStep === 'REVIEW' && importQueue.length > 0) updateQueueItem(reviewIndex, 'collectionId', newCol.id);
    else setActiveTab(newCol.title);
  };

  const executeRenameFolder = async () => {
    if (!selectedCollection) return;
    const validationErr = isReservedOrDuplicateFolder(renameColName, selectedCollection.id);
    if (validationErr) return showSmartToast(validationErr, 'alert-circle', 'error');

    const newTitle = renameColName.trim();
    const updatedCollections = collections.map(c => c.id === selectedCollection.id ? { ...c, title: newTitle } : c);
    await saveGalleryData(null, updatedCollections);
    if (activeTab === selectedCollection.title) setActiveTab(newTitle);
    setShowRenameFolder(false); setSelectedCollection(null); setRenameColName('');
    showSmartToast('Folder renamed', 'edit-2');
  };

  const promptDeleteFolder = () => {
    setShowFolderActions(false);
    setSmartModal({
      visible: true, type: 'delete_folder', title: 'Delete Folder',
      message: `Are you sure you want to delete '${selectedCollection.title}'?\n\nPhotos will NOT be deleted.`,
      payload: null
    });
  };

  const closeSmartModal = () => setSmartModal({ visible: false, type: null, title: '', message: '', payload: null });
  
  const triggerSmartAction = async (type) => {
    if (isDecoyMode) return; 
    const isBulk = selectedPhotos.length > 0;
    const activePhoto = viewerVisible
      ? (displayPhotos[viewerIndex] || currentPhoto)
      : displayPhotos.find(p => p.id === selectedPhotos[0]);
    setShowActionSheet(false);

    if (!isBulk && !activePhoto) return;
    
    if (type === 'share' && isBulk && selectedPhotos.length > 1) {
       setSmartModal({
           visible: true, type: 'share_limit', isBulk: true,
           title: 'Single Share Only',
           message: 'For maximum security, you can directly share only 1 photo at a time.',
           payload: null
       });
       return;
    }
    
    if (type === 'favorite') {
      const updatedPhotos = photos.map(p => (isBulk ? selectedPhotos.includes(p.id) : p.id === activePhoto.id) ? { ...p, isFavorite: !p.isFavorite } : p);
      if (!isBulk && viewerVisible) setCurrentPhoto({ ...activePhoto, isFavorite: !activePhoto.isFavorite });
      saveGalleryData(updatedPhotos, null);
      if (isBulk) clearSelection();
      showSmartToast(isBulk ? 'Favorites Updated' : (activePhoto.isFavorite ? 'Removed from Favorites' : 'Added to Favorites'), 'star');
      return;
    }
    
    setSmartModal({
      visible: true, type: type, isBulk: isBulk,
      title: type === 'move' ? 'Move to Folder' : type === 'delete' ? (isBulk ? `Delete ${selectedPhotos.length} Photos` : 'Delete Photo') : type === 'share' ? 'Share Photo' : '',
      message: type === 'delete' ? `Permanently erase ${isBulk ? `${selectedPhotos.length} selected photos` : 'this photo'} from SafeGallery?` : type === 'share' ? 'Share a temporary unencrypted copy of this private photo?' : '',
      payload: isBulk ? selectedPhotos : [activePhoto.id]
    });
  };

  const executeSmartModalAction = async () => {
    const { type, payload, isBulk } = smartModal;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    if (type === 'delete_folder') {
      const folderTitle = selectedCollection?.title || 'Folder';
      const updatedCollections = collections.filter(c => c.id !== selectedCollection.id);
      const updatedPhotos = photos.map(p => p.collectionId === selectedCollection.id ? { ...p, collectionId: null } : p);
      await saveGalleryData(updatedPhotos, updatedCollections);
      if (activeTab === selectedCollection.title) setActiveTab('All');
      await logActivity('Gallery', 'FOLDER_DELETED', `Deleted gallery folder "${folderTitle}".`, 'IMPORTANT');
      showSmartToast('Folder deleted', 'trash-2');
      closeSmartModal(); setSelectedCollection(null); return;
    }
    if (type === 'delete') {
      const photosToDelete = photos.filter(p => payload.includes(p.id));
      for (const delItem of photosToDelete) {
        if (delItem?.uri) {
          try { await FileSystem.deleteAsync(delItem.uri, { idempotent: true }); } catch (e) {}
        }
      }
      const updatedPhotos = photos.filter(p => !payload.includes(p.id));
      await saveGalleryData(updatedPhotos, null);
      await logActivity('Gallery', 'PHOTOS_DELETED', `Permanently deleted ${payload.length} photo(s) from SafeGallery.`, 'IMPORTANT');
      if (!isBulk && viewerVisible) {
        const remainingInView = displayPhotos.filter(p => !payload.includes(p.id));
        if (remainingInView.length === 0) {
          closeViewer();
        } else {
          const nextIdx = Math.min(viewerIndex, remainingInView.length - 1);
          setViewerIndex(nextIdx);
          setCurrentPhoto(remainingInView[nextIdx]);
        }
      } else {
        clearSelection();
      }
      showSmartToast('Deleted Securely', 'trash-2');
    } 
    else if (type === 'share') {
      try {
        global.ignoreBackgroundLock = true;
        const photo = photos.find(p => p.id === payload[0]);
        
        if (photo && await Sharing.isAvailableAsync()) {
            const ext = photo.uri.split('.').pop().toLowerCase();
            const validExt = ['jpg', 'jpeg', 'png', 'webp'].includes(ext) ? ext : 'jpg';
const tempUri = FileSystem.cacheDirectory + 'share_temp_Photo_' + Date.now() + '.' + validExt;

await FileSystem.copyAsync({ from: photo.uri, to: tempUri });
await logActivity('Gallery', 'PHOTO_SHARED', `Shared photo "${photo.currentName || 'Image'}" externally.`, 'IMPORTANT');

await Sharing.shareAsync(tempUri, {
    mimeType: `image/${validExt}`,
    dialogTitle: 'Share Photo Securely'
});

setTimeout(async () => {
   await FileSystem.deleteAsync(tempUri, { idempotent: true }).catch(() => {});
   global.ignoreBackgroundLock = false;
}, 1500);
        }
        if (isBulk) clearSelection();
      } catch (err) {
          global.ignoreBackgroundLock = false;
      }
    }
    else if (type === 'share_limit') {
        closeSmartModal();
        return;
    }
    closeSmartModal();
  };

  const executeMoveAction = async (targetColId) => {
    const updatedPhotos = photos.map(p => smartModal.payload.includes(p.id) ? { ...p, collectionId: targetColId } : p);
    await saveGalleryData(updatedPhotos, null);
    await logActivity('Gallery', 'PHOTOS_MOVED', `Moved ${smartModal.payload.length} photo(s) to another folder.`, 'WORKFLOW');
    if (!smartModal.isBulk && viewerVisible) setCurrentPhoto({ ...currentPhoto, collectionId: targetColId });
    else clearSelection();
    closeSmartModal();
    showSmartToast(`Moved successfully ✅`, 'folder');
  };

  const prepareImportQueue = (assets) => {
    const selectedCol = collections.find(c => c.title === activeTab);
    const targetColId = selectedCol ? selectedCol.id : null;
    const nowTs = Date.now();
    const queue = assets.map((asset, i) => {
      const rawExt = (asset.uri || '').split('.').pop()?.toLowerCase() || 'jpg';
      const ext = ['jpg', 'jpeg', 'png', 'webp', 'heic'].includes(rawExt) ? rawExt : 'jpg';
      const origName = asset.fileName || `IMG_${nowTs}_${i}.${ext}`;
      return {
        uri: asset.uri,
        fileSize: asset.fileSize || 0,
        width: asset.width || 0,
        height: asset.height || 0,
        ext,
        originalName: origName,
        currentName: origName,
        collectionId: targetColId,
        isFavorite: false
      };
    });
    setReviewIndex(0);
    setReviewPreviewVisible(false);
    setImportQueue(queue);
    setImportStep('CHOOSE_MODE');
    setImportModalVisible(true);
  };

  const startImportFlow = async (fromFab = true) => {
    if (isDecoyMode) return;
    if (fromFab && isFabMenuOpen) toggleFabMenu();
    setTimeout(async () => {
      try {
        global.ignoreBackgroundLock = true;
        const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (status !== 'granted') {
          setTimeout(() => { global.ignoreBackgroundLock = false; }, 1200);
          return showSmartToast('Gallery permission required', 'alert-triangle', 'error');
        }
        
        const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, allowsMultipleSelection: true, quality: 1, base64: false });
        setTimeout(() => { global.ignoreBackgroundLock = false; }, 1500);

        if (!result.canceled && result.assets && result.assets.length > 0) {
          prepareImportQueue(result.assets);
        }
      } catch (err) { 
        global.ignoreBackgroundLock = false; 
        showSmartToast('Error opening gallery', 'alert-triangle', 'error'); 
      }
    }, fromFab ? 260 : 50);
  };

  // 📸 NEW: Direct Secure Camera Capture (Public phone gallery me save hue bina seedha SafeGallery me)
  const startCameraCapture = async (fromFab = true) => {
    if (isDecoyMode) return;
    if (fromFab && isFabMenuOpen) toggleFabMenu();
    setTimeout(async () => {
      try {
        global.ignoreBackgroundLock = true;
        const { status } = await ImagePicker.requestCameraPermissionsAsync();
        if (status !== 'granted') {
          setTimeout(() => { global.ignoreBackgroundLock = false; }, 1200);
          return showSmartToast('Camera permission required', 'alert-triangle', 'error');
        }

        const result = await ImagePicker.launchCameraAsync({ quality: 1, base64: false });
        setTimeout(() => { global.ignoreBackgroundLock = false; }, 1500);

        if (!result.canceled && result.assets && result.assets.length > 0) {
          prepareImportQueue(result.assets);
        }
      } catch (err) {
        global.ignoreBackgroundLock = false;
        showSmartToast('Could not open camera', 'alert-triangle', 'error');
      }
    }, fromFab ? 260 : 50);
  };

  const removeQueueItem = (idxToRemove) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const updated = importQueue.filter((_, idx) => idx !== idxToRemove);
    if (updated.length === 0) {
      setReviewPreviewVisible(false);
      setImportModalVisible(false);
      setImportStep('IDLE');
      setImportQueue([]);
      setReviewIndex(0);
      return;
    }
    setImportQueue(updated);
    setReviewIndex(prev => Math.min(prev, updated.length - 1));
  };

  const processImport = async () => {
    try {
      Keyboard.dismiss();
      setReviewPreviewVisible(false);
      setImportStep('ENCRYPTING');
      await new Promise(resolve => setTimeout(resolve, 120));

      const newSecureImages = [];
      const batchTs = Date.now();

      for (let i = 0; i < importQueue.length; i++) {
        const item = importQueue[i];
        if (!item || !item.uri) continue;

        const cleanInputName = (item.currentName || '').trim();
        let finalName = cleanInputName === '' ? item.originalName : cleanInputName;
        if (item.ext && !finalName.toLowerCase().endsWith(`.${item.ext}`)) {
          finalName = `${finalName}.${item.ext}`;
        }

        const newFileName = `safelocker_${batchTs}_${i}.${item.ext || 'jpg'}`;
        const newUri = FileSystem.documentDirectory + newFileName;

        try {
          await FileSystem.copyAsync({ from: item.uri, to: newUri });
        } catch (e) {
          const base64 = await FileSystem.readAsStringAsync(item.uri, { encoding: 'base64' });
          await FileSystem.writeAsStringAsync(newUri, base64, { encoding: 'base64' });
        }

        let actualSize = item.fileSize || 0;
        if (!actualSize) {
          try {
            const fInfo = await FileSystem.getInfoAsync(newUri);
            if (fInfo?.exists && fInfo?.size) actualSize = fInfo.size;
          } catch (e) {}
        }

        try {
          if (item.uri.includes('Cache') || item.uri.includes('cache')) {
            await FileSystem.deleteAsync(item.uri, { idempotent: true });
          }
        } catch (e) {}

        newSecureImages.push({ 
          id: `img_${batchTs}_${i}`,
          uri: newUri,
          collectionId: item.collectionId,
          isFavorite: !!item.isFavorite,
          locked: true, 
          addedAt: new Date().toISOString(),
          modifiedAt: new Date().toISOString(),
          originalName: item.originalName,
          currentName: finalName,
          size: actualSize,
          width: item.width || 0,
          height: item.height || 0,
          mimeType: `image/${item.ext || 'jpg'}`
        });
        
        if (i % 2 === 0) {
          await new Promise(resolve => setTimeout(resolve, 35));
        }
      }

      const existingPhotos = await AsyncStorage.getItem(GALLERY_PHOTOS_KEY);
      const parsedExisting = existingPhotos ? JSON.parse(existingPhotos) : [];
      await saveGalleryData([...newSecureImages, ...parsedExisting], null);
      await logActivity('Gallery', 'PHOTOS_IMPORTED', `Imported ${newSecureImages.length} photo(s) into SafeGallery.`, 'WORKFLOW');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setImportStep('SUCCESS');
    } catch (err) {
      setImportModalVisible(false);
      setImportStep('IDLE');
      setImportQueue([]);
      setReviewIndex(0);
      showSmartToast('Import interrupted, please try again', 'alert-triangle', 'error');
    }
  };

  const updateQueueItem = (index, field, value) => { const updated = [...importQueue]; updated[index][field] = value; setImportQueue(updated); };

  const openViewer = (photo, index) => {
    setViewerIndex(index);
    setCurrentPhoto(photo);
    // 🚀 FIX: Har baar viewer khulte hi zoom 1x normal par reset hoga
    setIsViewerZoomed(false);
    setViewerZoomLevel(1);
    setExternalZoomCmd({ targetScale: 1, ts: 0 });
    setIsUiVisible(true);
    isUiVisibleRef.current = true;
    uiOpacityAnim.setValue(1);
    setViewerVisible(true);
    Animated.timing(viewerOpacityAnim, { toValue: 1, duration: 220, useNativeDriver: true }).start();
  };

  const closeViewer = () => {
    // 🚀 FIX: Back karte hi sticky 2.2x zoom 1x par reset ho jayega
    setIsViewerZoomed(false);
    setViewerZoomLevel(1);
    setExternalZoomCmd({ targetScale: 1, ts: 0 });
    Animated.timing(viewerOpacityAnim, { toValue: 0, duration: 180, useNativeDriver: true }).start(() => {
      setViewerVisible(false);
      setShowActionSheet(false);
    });
  };

  const toggleImmersiveMode = useCallback(() => {
    const nextState = !isUiVisibleRef.current;
    isUiVisibleRef.current = nextState;
    setIsUiVisible(nextState);
    Animated.timing(uiOpacityAnim, { toValue: nextState ? 1 : 0, duration: 180, easing: Easing.out(Easing.ease), useNativeDriver: true }).start();
  }, []);

  const handleViewerZoomState = useCallback((zoomed, scaleVal) => {
    setIsViewerZoomed(zoomed);
    setViewerZoomLevel(Number((scaleVal || 1).toFixed(1)));
  }, []);

  const cycleQuickZoom = () => {
    Haptics.selectionAsync();
    const nextScale = viewerZoomLevel < 1.8 ? 2.2 : viewerZoomLevel < 3.2 ? 3.5 : 1;
    setExternalZoomCmd({ targetScale: nextScale, ts: Date.now() });
  };

  const handleRotateCurrentPhoto = async () => {
    const activePhoto = displayPhotos[viewerIndex] || currentPhoto;
    if (!activePhoto?.uri || isRotatingPhoto) return;
    try {
      setIsRotatingPhoto(true);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      const rotated = await ImageManipulator.manipulateAsync(
        activePhoto.uri,
        [{ rotate: 90 }],
        { compress: 0.96, format: ImageManipulator.SaveFormat.JPEG }
      );
      const newUri = `${FileSystem.documentDirectory}safelocker_rot_${Date.now()}.jpg`;
      await FileSystem.copyAsync({ from: rotated.uri, to: newUri });
      await FileSystem.deleteAsync(rotated.uri, { idempotent: true }).catch(() => {});
      await FileSystem.deleteAsync(activePhoto.uri, { idempotent: true }).catch(() => {});

      let newSize = activePhoto.size || 0;
      try {
        const info = await FileSystem.getInfoAsync(newUri);
        if (info?.exists && info?.size) newSize = info.size;
      } catch (e) {}

      const updatedPhoto = { ...activePhoto, uri: newUri, size: newSize, width: rotated.width, height: rotated.height, modifiedAt: new Date().toISOString() };
      const updatedList = photos.map(p => p.id === activePhoto.id ? updatedPhoto : p);
      await saveGalleryData(updatedList, null);
      setCurrentPhoto(updatedPhoto);
      showSmartToast('Photo Rotated 90°', 'rotate-cw');
    } catch (e) {
      showSmartToast('Could not rotate photo', 'alert-triangle', 'error');
    } finally {
      setIsRotatingPhoto(false);
    }
  };

  const executeViewerRename = async () => {
    const activePhoto = displayPhotos[viewerIndex] || currentPhoto;
    if (!viewerRenameInput.trim() || !activePhoto) return;
    const newName = viewerRenameInput.trim();
    const newPhotos = photos.map(p => p.id === activePhoto.id ? { ...p, currentName: newName, modifiedAt: new Date().toISOString() } : p);
    await saveGalleryData(newPhotos, null);
    setCurrentPhoto({ ...activePhoto, currentName: newName });
    setShowViewerRename(false);
    showSmartToast('Renamed successfully', 'edit-2');
  };

  const handleSaveToGallery = async () => {
    try {
      const targetPhoto = displayPhotos[viewerIndex] || currentPhoto;
      if (!targetPhoto || !targetPhoto.uri) return;
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
      
      global.ignoreBackgroundLock = true;
      const { status } = await MediaLibrary.requestPermissionsAsync(true);
      if (status !== 'granted') {
         setTimeout(() => { global.ignoreBackgroundLock = false; }, 1200);
         showSmartToast('Gallery permission required', 'alert-triangle', 'error');
         return;
      }
      
      const processedImage = await ImageManipulator.manipulateAsync(
          targetPhoto.uri,
          [], 
          { compress: 1, format: ImageManipulator.SaveFormat.JPEG }
      );
      
      await MediaLibrary.saveToLibraryAsync(processedImage.uri);
      await FileSystem.deleteAsync(processedImage.uri, { idempotent: true }).catch(() => {});
      await logActivity('Gallery', 'PHOTO_EXPORTED', `Exported "${targetPhoto.currentName || 'Photo'}" to device gallery.`, 'IMPORTANT');
      setTimeout(() => { global.ignoreBackgroundLock = false; }, 1500);
      showSmartToast('Saved to Device Gallery', 'download', 'success');
    } catch (err) {
      setTimeout(() => { global.ignoreBackgroundLock = false; }, 1500);
      showSmartToast('Failed to save', 'alert-triangle', 'error');
    }
  };

  const topTranslateY = uiOpacityAnim.interpolate({ inputRange: [0, 1], outputRange: [-100, 0] });
  const bottomTranslateY = uiOpacityAnim.interpolate({ inputRange: [0, 1], outputRange: [150, 0] });

  return (
    <View style={styles.containerMain}>
      
       {isSelectionMode && (
        <View style={[styles.selectionBar, { top: insets.top + 10, backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0' }]}>
           <View style={{flexDirection: 'row', alignItems: 'center'}}>
              <TouchableOpacity onPress={clearSelection} style={{marginRight: 12}}><Feather name="x" size={24} color={themeColors.textDark} /></TouchableOpacity>
              <Text style={{fontSize: 16, fontWeight: '700', color: themeColors.textDark}}>{selectedPhotos.length} Selected</Text>
           </View>
           <View style={{flexDirection: 'row', gap: 16}}>
              <TouchableOpacity onPress={handleSelectAll}><Feather name="check-square" size={22} color={themeColors.textDark} /></TouchableOpacity>
              <TouchableOpacity onPress={() => triggerSmartAction('favorite')}><Feather name="star" size={22} color={themeColors.textDark} /></TouchableOpacity>
              <TouchableOpacity onPress={() => triggerSmartAction('move')}><Feather name="folder" size={22} color={themeColors.textDark} /></TouchableOpacity>
              <TouchableOpacity onPress={() => triggerSmartAction('share')}><Feather name="share-2" size={22} color={themeColors.textDark} /></TouchableOpacity>
              <TouchableOpacity onPress={() => triggerSmartAction('delete')}><Feather name="trash-2" size={22} color="#EF4444" /></TouchableOpacity>
           </View>
        </View>
      )}

      {toastData.visible && (
        <Animated.View style={[styles.premiumToast, { transform: [{ translateY: toastTranslateY }], opacity: toastOpacity }]} pointerEvents="none">
           <Feather name={toastData.icon} size={18} color={toastData.type === 'error' ? '#EF4444' : sgAccent} style={{marginRight: 10}} />
           <Text style={{ flex: 1, flexShrink: 1, color: '#FFFFFF', fontSize: 13.5, fontWeight: '700', lineHeight: 19 }}>{toastData.message}</Text>
        </Animated.View>
      )}

      <LinearGradient colors={themeColors.background} style={styles.containerMain}>
        {isSelectionMode && <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.04)', zIndex: 1 }]} pointerEvents="none" />}
        
        {/* 🚀 Floating Animated Header (Matched to #020617 / #F8FAFC base) */}
        <Animated.View style={{
            paddingTop: insets.top + 10,
            paddingHorizontal: GRID_PADDING,
            transform: [{ translateY: headerTranslateY }],
            position: 'absolute',
            top: 0, left: 0, right: 0,
            zIndex: 10,
            backgroundColor: isDark ? '#020617' : '#F8FAFC'
        }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', height: 40, marginBottom: 10, opacity: isSelectionMode ? 0.3 : 1 }}>
              <Text style={{ fontSize: 22, fontWeight: '800', letterSpacing: -0.5, color: themeColors.textDark }}>SafeGallery</Text>
              <TouchableOpacity onPress={() => setShowSortSheet(true)} style={{ width: 38, height: 38, borderRadius: 14, justifyContent: 'center', alignItems: 'center', backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderWidth: 1, borderColor: isDark ? '#1E293B' : '#E2E8F0' }} disabled={isSelectionMode}>
                <Feather name="sliders" size={16} color={themeColors.textDark} />
              </TouchableOpacity>
            </View>

            <View style={{ marginBottom: 14, zIndex: 10, opacity: isSelectionMode ? 0.3 : 1 }} pointerEvents={isSelectionMode ? 'none' : 'auto'}>
              <View style={{ flexDirection: 'row', alignItems: 'center', height: 44, borderRadius: 16, paddingHorizontal: 14, borderWidth: 1, backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0' }}>
                <Feather name="search" size={17} color={isDark ? '#64748B' : '#94A3B8'} style={{ marginRight: 8 }} />
                <TextInput
                  style={{ flex: 1, fontSize: 14, fontWeight: '500', color: isDark ? '#F8FAFC' : '#0F172A' }}
                  placeholder="Search names, folders, dates..."
                  placeholderTextColor={isDark ? '#64748B' : '#94A3B8'}
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  onFocus={() => setIsSearchActive(true)}
                  onBlur={() => { if (!searchQuery.trim()) setIsSearchActive(false); }}
                  returnKeyType="search"
                />
                {searchQuery.length > 0 && (
                  <TouchableOpacity onPress={() => { setSearchQuery(''); setActiveTab('All'); setIsSearchActive(false); }} style={{ padding: 4 }}>
                    <Feather name="x-circle" size={17} color={isDark ? '#94A3B8' : '#64748B'} />
                  </TouchableOpacity>
                )}
              </View>
            </View>

            <View 
              style={{ opacity: isSelectionMode ? 0.3 : 1, marginBottom: 4 }} 
              pointerEvents={isSelectionMode ? 'none' : 'auto'}
              onTouchStart={() => { if(setSwipeEnabled) setSwipeEnabled(false); }}
              onTouchEnd={() => { if(setSwipeEnabled) setSwipeEnabled(true); }}
              onTouchCancel={() => { if(setSwipeEnabled) setSwipeEnabled(true); }}
            >
              <ScrollView horizontal={true} showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" nestedScrollEnabled={true} decelerationRate="fast" overScrollMode="never" contentContainerStyle={{ gap: 8, paddingBottom: 10 }}>
                {tabsData.map((tab) => {
                  const isActive = activeTab === tab.id;
                  return (
                    <TouchableOpacity 
                      key={tab.id} 
                      activeOpacity={1}
                      delayPressIn={0}
                      onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); setActiveTab(tab.id); }} 
                      onLongPress={() => {
                        if (tab.id !== 'All' && tab.id !== 'Favorites') {
                          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
                          const col = collections.find(c => c.id === tab.colId);
                          if (col) { setSelectedCollection(col); setRenameColName(col.title); setShowFolderActions(true); }
                        }
                      }}
                      style={[{ height: 34, borderRadius: 100, paddingLeft: 12, paddingRight: 6, flexDirection: 'row', alignItems: 'center' }, isActive ? { backgroundColor: sgAccent, shadowColor: sgAccent, elevation: 4, shadowOffset: {width: 0, height: 2}, shadowOpacity: 0.2, shadowRadius: 4 } : { backgroundColor: isDark ? themeColors.inputBg : '#F1F2F6', borderWidth: 1, borderColor: isDark ? '#334155' : '#E2E8F0' }]}
                    >
                      <Feather name={tab.icon} size={14} color={isActive ? '#FFFFFF' : (isDark ? '#94A3B8' : '#64748B')} style={{ marginRight: 6 }} />
                      <Text style={[{ fontSize: 12, fontWeight: '700' }, isActive ? { color: '#FFFFFF' } : { color: themeColors.textLight }]}>{tab.title}</Text>
                      <View style={[{ marginLeft: 6, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 100, justifyContent: 'center', alignItems: 'center' }, isActive ? { backgroundColor: 'rgba(255,255,255,0.2)' } : { backgroundColor: isDark ? '#334155' : '#E2E8F0' }]}>
                         <Text style={[{ fontSize: 10, fontWeight: '800' }, isActive ? { color: '#FFFFFF' } : { color: isDark ? '#F8FAFC' : '#475569' }]}>{tab.count}</Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
                {!isDecoyMode && (searchQuery.trim() === '') && (
                  <TouchableOpacity 
                     activeOpacity={1}
                     delayPressIn={0}
                     onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); setShowCreateCollection(true); }} 
                     style={{ height: 34, borderRadius: 100, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', backgroundColor: 'transparent', borderWidth: 1, borderColor: sgAccent, borderStyle: 'dashed' }}
                  >
                     <Feather name="plus" size={14} color={sgAccent} style={{ marginRight: 4 }} />
                     <Text style={{ fontSize: 12, fontWeight: '700', color: sgAccent }}>New Folder</Text>
                  </TouchableOpacity>
                )}
              </ScrollView>
            </View>
        </Animated.View>

        <View style={{flex: 1, zIndex: 2}} {...dragSelectResponder.panHandlers}>
          <AnimatedFlatList 
            data={displayPhotos} keyExtractor={(item) => item.id} 
            numColumns={3} columnWrapperStyle={styles.columnWrapper} 
            contentContainerStyle={[styles.gridContent, { paddingTop: HEADER_HEIGHT + 12, flexGrow: 1 }]} 
            showsVerticalScrollIndicator={false} 
            scrollEventThrottle={16}
            keyboardDismissMode="on-drag"
            onScroll={(e) => {
              const currentY = e.nativeEvent.contentOffset.y;
              scrollYNum.current = currentY;
              const diff = currentY - lastScrollY.current;
              
              if (!isSearchActive && displayPhotos.length > 0) {
                if (currentY <= 16 || diff < -10) {
                  showHeaderSmooth();
                } else if (currentY > 40 && diff > 6) {
                  hideHeaderSmooth();
                }
              }
              lastScrollY.current = currentY;
            }}
            maxToRenderPerBatch={9} windowSize={5} initialNumToRender={12} removeClippedSubviews={Platform.OS === 'android'}
            ListEmptyComponent={() => (
              <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingTop: 56, paddingHorizontal: 28 }}>
                <View style={{ width: 72, height: 72, borderRadius: 24, backgroundColor: sgAccentLight, justifyContent: 'center', alignItems: 'center', marginBottom: 18 }}>
                  <Feather
                    name={searchQuery.trim() ? 'search' : activeTab === 'Favorites' ? 'star' : activeTab !== 'All' ? 'folder' : 'image'}
                    size={30}
                    color={sgAccent}
                  />
                </View>
                <Text style={{ fontSize: 18, fontWeight: '800', color: themeColors.textDark, textAlign: 'center', marginBottom: 6 }}>
                  {searchQuery.trim()
                    ? 'No matching photos'
                    : activeTab === 'Favorites'
                      ? 'No favorites yet'
                      : activeTab !== 'All'
                        ? `"${activeTab}" is empty`
                        : 'SafeGallery is Empty'}
                </Text>
                <Text style={{ fontSize: 13.5, color: themeColors.textLight, textAlign: 'center', lineHeight: 20, marginBottom: 22 }}>
                  {searchQuery.trim()
                    ? 'Try another photo name, date, or folder title.'
                    : isDecoyMode
                      ? 'Photos locked in this space will appear here.'
                      : 'Import private photos or capture directly with camera—saved offline with zero cloud sync.'}
                </Text>
                {!isDecoyMode && !searchQuery.trim() && (
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <TouchableOpacity
                      onPress={() => startImportFlow(false)}
                      style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: sgAccent, paddingHorizontal: 18, height: 46, borderRadius: 16 }}
                    >
                      <Feather name="image" size={16} color="#FFF" style={{ marginRight: 8 }} />
                      <Text style={{ color: '#FFF', fontWeight: '800', fontSize: 13.5 }}>Import Photos</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => startCameraCapture(false)}
                      style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderWidth: 1, borderColor: isDark ? '#1E293B' : '#E2E8F0', paddingHorizontal: 16, height: 46, borderRadius: 16 }}
                    >
                      <Feather name="camera" size={16} color={themeColors.textDark} style={{ marginRight: 7 }} />
                      <Text style={{ color: themeColors.textDark, fontWeight: '700', fontSize: 13.5 }}>Camera</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            )}
            renderItem={({ item, index }) => (
              <SelectableCard 
                item={item} index={index} cardWidth={PHOTO_ITEM_WIDTH} isSelected={selectedPhotos.includes(item.id)} 
                isSelectionMode={isSelectionMode} onPress={handleCardPress} onLongPress={handleCardLongPress}
                collectionInfo={collections.find(c => c.id === item.collectionId)} isDark={isDark} activeTab={activeTab} sgAccent={sgAccent}
              />
            )}
          />
        </View>

        {!isSelectionMode && !isDecoyMode && (
          <>
            {isFabMenuOpen && (
              <View style={[StyleSheet.absoluteFill, { zIndex: 9999, elevation: 99 }]} pointerEvents="box-none">
                 <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: isDark ? 'rgba(2, 6, 23, 0.72)' : 'rgba(248, 250, 252, 0.78)', opacity: fabMenuAnim }]} />
                 <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={toggleFabMenu} />
                 
                 <Animated.View style={[styles.fabMenuOptions, { 
                    opacity: fabMenuAnim,
                    transform: [
                      { translateY: fabMenuAnim.interpolate({ inputRange: [0, 1], outputRange: [50, 0] }) },
                      { scale: fabMenuAnim.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) }
                    ] 
                 }]} pointerEvents="box-none">
                    <TouchableOpacity style={styles.fabOptionRow} onPress={() => { toggleFabMenu(); setTimeout(() => setShowCreateCollection(true), 200); }} activeOpacity={0.7}>
                       <Text style={[styles.fabOptionText, { color: themeColors.textDark, backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0' }]}>New Folder</Text>
                       <View style={[styles.fabOptionIcon, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0' }]}><Feather name="folder-plus" size={20} color={sgAccent} /></View>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.fabOptionRow} onPress={() => startCameraCapture(true)} activeOpacity={0.7}>
                       <Text style={[styles.fabOptionText, { color: themeColors.textDark, backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0' }]}>Take Photo</Text>
                       <View style={[styles.fabOptionIcon, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0' }]}><Feather name="camera" size={20} color={sgAccent} /></View>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.fabOptionRow} onPress={() => startImportFlow(true)} activeOpacity={0.7}>
                       <Text style={[styles.fabOptionText, { color: themeColors.textDark, backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0' }]}>Import Photos</Text>
                       <View style={[styles.fabOptionIcon, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0' }]}><Feather name="image" size={20} color={sgAccent} /></View>
                    </TouchableOpacity>
                 </Animated.View>
              </View>
            )}
            <View style={[styles.fabContainer, { shadowColor: sgAccent, zIndex: 9999, elevation: 100 }]}>
              <TouchableOpacity onPress={toggleFabMenu} activeOpacity={0.8}>
                <Animated.View style={[styles.fab, { backgroundColor: sgAccent, transform: [{ rotate: fabMenuAnim.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '45deg'] }) }] }]}>
                  <Feather name="plus" size={28} color="#FFFFFF" />
                </Animated.View>
              </TouchableOpacity>
            </View>
          </>
        )}
      </LinearGradient>

      {/* SMART SORT MODAL */}
      {showSortSheet && (
        <Modal visible={true} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setShowSortSheet(false)}>
          <View style={StyleSheet.absoluteFill}>
            <BlurView intensity={30} tint={isDark ? "dark" : "light"} style={StyleSheet.absoluteFill}>
              <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => setShowSortSheet(false)} />
              <View style={[styles.modalOverlayBottom, { pointerEvents: 'box-none' }]}>
                <View style={[styles.bottomSheet, { backgroundColor: isDark ? '#1E293B' : '#FFFFFF', paddingBottom: insets.bottom + 24 }]}>
                  <View style={[styles.sheetHandle, { backgroundColor: isDark ? '#334155' : '#E2E8F0' }]} />
                  
                  <View style={{flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24}}>
                     <Text style={[styles.sheetTitle, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>Smart Sort</Text>
                     <TouchableOpacity onPress={() => { setSortType('newest'); setShowSortSheet(false); Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); }}>
                        <Text style={{color: sgAccent, fontWeight: '700', fontSize: 15}}>Reset</Text>
                     </TouchableOpacity>
                  </View>

                  <Text style={{color: isDark ? '#94A3B8' : '#64748B', fontWeight: '700', marginBottom: 14, fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.8}}>Sort By Format</Text>
                  
                  <View style={{flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between'}}>
                    {[
                      { id: 'newest', icon: 'calendar', label: 'Newest First' },
                      { id: 'oldest', icon: 'clock', label: 'Oldest First' },
                      { id: 'a_z', icon: 'type', label: 'Name (A-Z)' },
                      { id: 'large_files', icon: 'hard-drive', label: 'Largest Size' },
                      { id: 'favorites_first', icon: 'star', label: 'Favorites Top' }
                    ].map((opt) => (
                      <TouchableOpacity 
                        key={opt.id} 
                        onPress={() => { 
                          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); 
                          setSortType(opt.id); 
                          setTimeout(() => setShowSortSheet(false), 200);
                        }} 
                        style={{ 
                          width: '48%', flexDirection: 'row', alignItems: 'center', padding: 14, 
                          borderRadius: 20, marginBottom: 12, borderWidth: 1, 
                          borderColor: sortType === opt.id ? sgAccent : (isDark ? '#334155' : '#EEF1F5'),
                          backgroundColor: sortType === opt.id ? sgAccentLight : (isDark ? '#0F172A' : '#F8F9FB')
                        }}
                      >
                         <Feather name={opt.icon} size={18} color={sortType === opt.id ? sgAccent : (isDark ? '#94A3B8' : '#64748B')} style={{marginRight: 10}} />
                         <Text style={{ color: sortType === opt.id ? sgAccent : (isDark ? '#F8FAFC' : '#0F172A'), fontWeight: '700', fontSize: 13 }}>{opt.label}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                </View>
              </View>
            </BlurView>
          </View>
        </Modal>
      )}

      {/* FOLDER ACTIONS MODAL */}
      {showFolderActions && selectedCollection && (
        <Modal visible={true} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setShowFolderActions(false)}>
          <View style={StyleSheet.absoluteFill}>
            <BlurView intensity={25} tint={isDark ? "dark" : "light"} style={StyleSheet.absoluteFill}>
              <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => setShowFolderActions(false)} />
              <View style={[styles.modalOverlayBottom, { pointerEvents: 'box-none' }]}>
                <View style={[styles.bottomSheet, { backgroundColor: isDark ? '#1E293B' : '#FFFFFF' }]}>
                  <View style={[styles.sheetHandle, { backgroundColor: isDark ? '#334155' : '#E2E8F0' }]} />
                  <Text style={[styles.sheetTitle, { color: isDark ? '#F8FAFC' : '#0F172A', marginBottom: 20 }]}>Folder: {selectedCollection.title}</Text>
                  <TouchableOpacity style={[styles.sortOptionRow, { borderBottomColor: isDark ? '#334155' : 'rgba(0,0,0,0.05)' }]} onPress={() => { setShowFolderActions(false); setTimeout(() => setShowRenameFolder(true), 200); }}>
                     <Text style={[styles.sortOptionText, { color: isDark ? '#E2E8F0' : '#475569' }]}>Rename Folder</Text>
                     <Feather name="edit-2" size={20} color={isDark ? '#F8FAFC' : '#0F172A'} />
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.sortOptionRow, { borderBottomWidth: 0 }]} onPress={promptDeleteFolder}>
                     <Text style={[styles.sortOptionText, { color: '#EF4444' }]}>Delete Folder</Text>
                     <Feather name="trash-2" size={20} color="#EF4444" />
                  </TouchableOpacity>
                </View>
              </View>
            </BlurView>
          </View>
        </Modal>
      )}

      {/* RENAME FOLDER MODAL */}
      {showRenameFolder && selectedCollection && (
        <Modal visible={true} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setShowRenameFolder(false)}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={StyleSheet.absoluteFill}>
            <BlurView intensity={20} tint={isDark ? "dark" : "light"} style={StyleSheet.absoluteFill}>
              <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => setShowRenameFolder(false)} />
              <View style={[styles.modalOverlayBottom, { pointerEvents: 'box-none' }]}>
                <View style={[styles.bottomSheet, { backgroundColor: isDark ? '#1E293B' : '#FFFFFF' }]}>
                  <View style={[styles.sheetHandle, { backgroundColor: isDark ? '#334155' : '#E2E8F0' }]} />
                  <Text style={[styles.sheetTitle, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>Rename Folder</Text>
                  <View style={{ marginBottom: 30, marginTop: 16 }}>
                    <TextInput style={[styles.inputBox, {backgroundColor: isDark ? '#0F172A' : '#F8F9FB', color: isDark ? '#F8FAFC' : '#0F172A', borderColor: isDark ? '#334155' : '#EEF1F5'}]} placeholder="New Folder Name" placeholderTextColor={isDark ? '#94A3B8' : '#94A3B8'} value={renameColName} onChangeText={setRenameColName} autoFocus />
                  </View>
                  <TouchableOpacity style={[styles.applyBtn, { backgroundColor: sgAccent }]} onPress={executeRenameFolder}><Text style={styles.applyBtnText}>Save Changes</Text></TouchableOpacity>
                </View>
              </View>
            </BlurView>
          </KeyboardAvoidingView>
        </Modal>
      )}

      {/* CREATE FOLDER MODAL */}
      {showCreateCollection && (
        <Modal visible={true} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setShowCreateCollection(false)}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={StyleSheet.absoluteFill}>
            <BlurView intensity={20} tint={isDark ? "dark" : "light"} style={StyleSheet.absoluteFill}>
              <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => setShowCreateCollection(false)} />
              <View style={[styles.modalOverlayBottom, { pointerEvents: 'box-none' }]}>
                <View style={[styles.bottomSheet, { backgroundColor: isDark ? '#1E293B' : '#FFFFFF' }]}>
                  <View style={[styles.sheetHandle, { backgroundColor: isDark ? '#334155' : '#E2E8F0' }]} />
                  <Text style={[styles.sheetTitle, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>Create Folder</Text>
                  <View style={{ marginBottom: 30, marginTop: 16 }}>
                    <TextInput style={[styles.inputBox, {backgroundColor: isDark ? '#0F172A' : '#F8F9FB', color: isDark ? '#F8FAFC' : '#0F172A', borderColor: isDark ? '#334155' : '#EEF1F5'}]} placeholder="Example: Private, IDs, Bills" placeholderTextColor={isDark ? '#94A3B8' : '#94A3B8'} value={newColName} onChangeText={setNewColName} autoFocus />
                  </View>
                  <TouchableOpacity style={[styles.applyBtn, { backgroundColor: sgAccent }]} onPress={handleCreateCollection}><Text style={styles.applyBtnText}>Create Folder</Text></TouchableOpacity>
                </View>
              </View>
            </BlurView>
          </KeyboardAvoidingView>
        </Modal>
      )}

      {/* SMART ACTIONS MODAL */}
      {smartModal.visible && (
        <Modal visible={true} transparent animationType="fade" statusBarTranslucent onRequestClose={closeSmartModal}>
          <View style={[StyleSheet.absoluteFill, { zIndex: 110000, elevation: 11 }]}>
             <BlurView intensity={30} tint="dark" style={[StyleSheet.absoluteFill, { justifyContent: 'center', alignItems: 'center' }]}>
               <View style={{ width: '85%', backgroundColor: isDark ? '#1E293B' : '#FFFFFF', borderRadius: 28, padding: 24, shadowColor: '#000', shadowOffset: {width: 0, height: 10}, shadowOpacity: 0.3, shadowRadius: 20 }}>
                  <TouchableOpacity onPress={closeSmartModal} style={{ position: 'absolute', top: 16, right: 16, width: 36, height: 36, justifyContent: 'center', alignItems: 'center', backgroundColor: isDark ? '#334155' : '#F1F5F9', borderRadius: 18 }}><Feather name="x" size={20} color={isDark ? '#F8FAFC' : '#0F172A'} /></TouchableOpacity>
                  <View style={{ alignItems: 'center', marginBottom: 20, paddingTop: 10 }}>
                     {smartModal.type === 'delete' && <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(239, 68, 68, 0.1)', justifyContent: 'center', alignItems: 'center', marginBottom: 16 }}><Feather name="trash-2" size={28} color="#EF4444" /></View>}
                     {smartModal.type === 'delete_folder' && <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(239, 68, 68, 0.1)', justifyContent: 'center', alignItems: 'center', marginBottom: 16 }}><Feather name="folder-minus" size={28} color="#EF4444" /></View>}
                     {smartModal.type === 'move' && <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: sgAccentLight, justifyContent: 'center', alignItems: 'center', marginBottom: 16 }}><Feather name="folder" size={28} color={sgAccent} /></View>}
{smartModal.type === 'share_limit' && <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(245, 158, 11, 0.1)', justifyContent: 'center', alignItems: 'center', marginBottom: 16 }}><Feather name="alert-triangle" size={28} color="#F59E0B" /></View>}
                     <Text style={[styles.sheetTitle, { color: isDark ? '#F8FAFC' : '#0F172A', marginBottom: 8, textAlign: 'center' }]}>{smartModal.title}</Text>
                     {smartModal.message !== '' && <Text style={{ color: isDark ? '#94A3B8' : '#64748B', textAlign: 'center', fontSize: 14, lineHeight: 22 }}>{smartModal.message}</Text>}
                  </View>
                  {smartModal.type === 'move' && (
                     <ScrollView style={{ maxHeight: 220, width: '100%', marginBottom: 10 }} showsVerticalScrollIndicator={false}>
                       {collections.map(c => (
                          <TouchableOpacity key={c.id} onPress={() => executeMoveAction(c.id)} style={{ flexDirection: 'row', alignItems: 'center', padding: 14, backgroundColor: isDark ? '#0F172A' : '#F8F9FB', borderRadius: 20, marginBottom: 8, borderWidth: 1, borderColor: isDark ? '#334155' : '#EEF1F5' }}>
                             <Feather name="folder" size={20} color={sgAccent} style={{ marginRight: 12 }}/>
                             <Text style={{ color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: '600', fontSize: 15 }}>{c.title}</Text>
                          </TouchableOpacity>
                       ))}
                       <TouchableOpacity onPress={() => executeMoveAction(null)} style={{ flexDirection: 'row', alignItems: 'center', padding: 14, backgroundColor: isDark ? '#0F172A' : '#F8F9FB', borderRadius: 20, marginTop: 8, borderWidth: 1, borderColor: isDark ? '#334155' : '#EEF1F5' }}>
                          <Feather name="grid" size={20} color={isDark ? '#94A3B8' : '#64748B'} style={{ marginRight: 12 }}/><Text style={{ color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: '600', fontSize: 15 }}>Remove from folder</Text>
                       </TouchableOpacity>
                     </ScrollView>
                  )}
                  {(smartModal.type === 'delete' || smartModal.type === 'delete_folder' || smartModal.type === 'share' || smartModal.type === 'share_limit') && (
                     <TouchableOpacity onPress={executeSmartModalAction} style={[styles.applyBtn, { backgroundColor: (smartModal.type === 'delete' || smartModal.type === 'delete_folder') ? '#EF4444' : (smartModal.type === 'share_limit' ? '#F59E0B' : sgAccent), width: '100%' }]}>
                        <Text style={[styles.applyBtnText, { fontSize: 16 }]}>{smartModal.type === 'share_limit' ? 'Understood' : smartModal.title}</Text>
                     </TouchableOpacity>
                  )}
               </View>
             </BlurView>
          </View>
        </Modal>
      )}

      {/* IMPORT FLOW MODAL */}
      {importModalVisible && (
        <Modal
          visible={true}
          transparent
          animationType="fade"
          onRequestClose={() => {
            if (importStep !== 'ENCRYPTING') {
              setReviewPreviewVisible(false);
              setImportModalVisible(false);
              setImportQueue([]);
              setReviewIndex(0);
            }
          }}
        >
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[StyleSheet.absoluteFill, { zIndex: 120000 }]}>
            <BlurView intensity={30} tint="dark" style={StyleSheet.absoluteFill}>
              <TouchableOpacity
                style={StyleSheet.absoluteFill}
                activeOpacity={1}
                onPress={() => {
                  if (importStep !== 'ENCRYPTING') {
                    setReviewPreviewVisible(false);
                    setImportModalVisible(false);
                    setImportQueue([]);
                    setReviewIndex(0);
                  }
                }}
              />
              
              <View style={[styles.modalOverlayBottom, { pointerEvents: 'box-none' }]}>
                <View style={[styles.bottomSheet, { backgroundColor: isDark ? '#1E293B' : '#FFFFFF', height: importStep === 'REVIEW' ? '92%' : 'auto' }]}>
                  
                  {importStep === 'CHOOSE_MODE' && (
                    <View>
                      <View style={[styles.sheetHandle, { backgroundColor: isDark ? '#334155' : '#E2E8F0' }]} />
                      <Text style={[styles.sheetTitle, { color: isDark ? '#F8FAFC' : '#0F172A', marginBottom: 24, textAlign: 'center' }]}>Import {importQueue.length} {importQueue.length === 1 ? 'Photo' : 'Photos'}</Text>
                      <TouchableOpacity style={[styles.importOptionBtn, { backgroundColor: sgAccent }]} onPress={processImport}>
                        <Feather name="zap" size={24} color="#FFF" style={{marginRight: 12}} />
                        <View><Text style={{color: '#FFF', fontSize: 16, fontWeight: '700'}}>Quick Secure</Text><Text style={{color: 'rgba(255,255,255,0.8)', fontSize: 12}}>Instant import with original names</Text></View>
                      </TouchableOpacity>
                      <TouchableOpacity style={[styles.importOptionBtn, { backgroundColor: isDark ? '#0F172A' : '#F1F5F9', borderWidth: 1, borderColor: isDark ? '#334155' : '#E2E8F0', marginTop: 12 }]} onPress={() => { setReviewIndex(0); setImportStep('REVIEW'); }}>
                        <Feather name="edit-3" size={24} color={isDark ? '#F8FAFC' : '#0F172A'} style={{marginRight: 12}} />
                        <View><Text style={{color: isDark ? '#F8FAFC' : '#0F172A', fontSize: 16, fontWeight: '700'}}>Review & Rename</Text><Text style={{color: isDark ? '#94A3B8' : '#64748B', fontSize: 12}}>Preview, edit names and select folders before import</Text></View>
                      </TouchableOpacity>
                    </View>
                  )}

                  {importStep === 'REVIEW' && importQueue[reviewIndex] && (
                    <View style={{flex: 1}}>
                      <View style={{flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14}}>
                        <Text style={[styles.sheetTitle, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>Review ({reviewIndex + 1}/{importQueue.length})</Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                          <TouchableOpacity
                            onPress={() => removeQueueItem(reviewIndex)}
                            style={{ width: 34, height: 34, borderRadius: 12, backgroundColor: 'rgba(239, 68, 68, 0.12)', justifyContent: 'center', alignItems: 'center' }}
                          >
                            <Feather name="trash-2" size={16} color="#EF4444" />
                          </TouchableOpacity>
                          <TouchableOpacity onPress={() => { setReviewPreviewVisible(false); setImportModalVisible(false); setImportQueue([]); setReviewIndex(0); }}>
                            <Feather name="x" size={24} color={isDark ? '#F8FAFC' : '#0F172A'} />
                          </TouchableOpacity>
                        </View>
                      </View>

                      {/* 🚀 SMART INTERACTIVE TOP IMAGE PREVIEW + MULTI-IMAGE STRIP */}
                      <View style={{alignItems: 'center', marginBottom: 16}}>
                        <TouchableOpacity
                          activeOpacity={0.85}
                          onPress={() => {
                            Haptics.selectionAsync();
                            setIsReviewZoomed(false);
                            setReviewPreviewVisible(true);
                          }}
                          style={{ position: 'relative', borderRadius: 22, overflow: 'hidden', borderWidth: 2, borderColor: sgAccent + '50' }}
                        >
                          <Image
                            source={{ uri: importQueue[reviewIndex]?.uri }}
                            style={{ width: 144, height: 144, borderRadius: 20, backgroundColor: isDark ? '#0F172A' : '#E2E8F0' }}
                            resizeMode="cover"
                          />
                          <View style={{ position: 'absolute', bottom: 8, right: 8, backgroundColor: 'rgba(15, 23, 42, 0.8)', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 100, flexDirection: 'row', alignItems: 'center' }}>
                            <Feather name="maximize-2" size={11} color="#FFF" style={{ marginRight: 5 }} />
                            <Text style={{ color: '#FFF', fontSize: 10, fontWeight: '800' }}>Preview</Text>
                          </View>
                        </TouchableOpacity>

                        {/* Multi-Image Thumbnail Strip (Jab 1 se zyada photos select hon) */}
                        {importQueue.length > 1 && (
                          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10, maxHeight: 48 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 6 }}>
                            {importQueue.map((qItem, qIdx) => {
                              const isCurr = qIdx === reviewIndex;
                              return (
                                <TouchableOpacity
                                  key={qIdx}
                                  onPress={() => { Haptics.selectionAsync(); setReviewIndex(qIdx); }}
                                  style={{
                                    width: 44,
                                    height: 44,
                                    borderRadius: 10,
                                    overflow: 'hidden',
                                    borderWidth: isCurr ? 2.5 : 1,
                                    borderColor: isCurr ? sgAccent : (isDark ? '#334155' : '#CBD5E1'),
                                    opacity: isCurr ? 1 : 0.55
                                  }}
                                >
                                  <Image source={{ uri: qItem.uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                                </TouchableOpacity>
                              );
                            })}
                          </ScrollView>
                        )}

                        <Text style={{color: isDark ? '#94A3B8' : '#64748B', fontSize: 12, marginTop: 8}} numberOfLines={1}>
                          Original: {importQueue[reviewIndex]?.originalName}
                        </Text>
                      </View>

                      {/* 🚀 SMART RENAME FILE BOX WITH 1-TAP "×" CLEAR & RESTORE */}
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                        <Text style={{color: isDark ? '#E2E8F0' : '#475569', fontWeight: '600'}}>Rename File</Text>
                        {importQueue[reviewIndex]?.currentName !== importQueue[reviewIndex]?.originalName && (
                          <TouchableOpacity
                            onPress={() => {
                              Haptics.selectionAsync();
                              updateQueueItem(reviewIndex, 'currentName', importQueue[reviewIndex]?.originalName || '');
                            }}
                          >
                            <Text style={{ color: sgAccent, fontSize: 12, fontWeight: '800' }}>Restore Original ↺</Text>
                          </TouchableOpacity>
                        )}
                      </View>

                      <View style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        height: 54,
                        borderRadius: 100,
                        paddingLeft: 20,
                        paddingRight: 10,
                        borderWidth: 1,
                        backgroundColor: isDark ? '#0F172A' : '#F8F9FB',
                        borderColor: isDark ? '#334155' : '#EEF1F5'
                      }}>
                        <TextInput 
                          style={{ flex: 1, fontSize: 16, fontWeight: '600', color: isDark ? '#F8FAFC' : '#0F172A', height: '100%' }}
                          value={importQueue[reviewIndex]?.currentName || ''}
                          onChangeText={(txt) => updateQueueItem(reviewIndex, 'currentName', txt)}
                          placeholder={`Enter new name (.${importQueue[reviewIndex]?.ext || 'jpg'} auto-added)...`}
                          placeholderTextColor={isDark ? '#64748B' : '#94A3B8'}
                          autoCorrect={false}
                        />
                        {Boolean(importQueue[reviewIndex]?.currentName) && (
                          <TouchableOpacity
                            activeOpacity={0.7}
                            onPress={() => {
                              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                              updateQueueItem(reviewIndex, 'currentName', '');
                            }}
                            style={{
                              width: 34,
                              height: 34,
                              borderRadius: 17,
                              backgroundColor: isDark ? '#1E293B' : '#E2E8F0',
                              justifyContent: 'center',
                              alignItems: 'center',
                              marginLeft: 8
                            }}
                          >
                            <Feather name="x" size={18} color={isDark ? '#F8FAFC' : '#334155'} />
                          </TouchableOpacity>
                        )}
                      </View>

                      <Text style={{color: isDark ? '#E2E8F0' : '#475569', fontWeight: '600', marginTop: 18, marginBottom: 8}}>Choose Folder</Text>
                      
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{flexGrow: 0, marginBottom: 16}}>
                         <TouchableOpacity onPress={() => updateQueueItem(reviewIndex, 'collectionId', null)} style={[styles.chip, importQueue[reviewIndex]?.collectionId === null ? {backgroundColor: sgAccent} : {backgroundColor: isDark ? '#0F172A' : '#F1F5F9'}]}>
                            <Text style={[styles.chipText, importQueue[reviewIndex]?.collectionId === null ? {color: '#FFF'} : {color: isDark ? '#F8FAFC' : '#64748B'}]}>All Photos (No Folder)</Text>
                         </TouchableOpacity>
                         {collections.map(c => (
                           <TouchableOpacity 
                             key={c.id} 
                             onPress={() => updateQueueItem(reviewIndex, 'collectionId', c.id)} 
                             onLongPress={() => {
                               Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
                               setSelectedCollection(c);
                               setRenameColName(c.title);
                               setShowFolderActions(true);
                             }}
                             style={[styles.chip, importQueue[reviewIndex]?.collectionId === c.id ? {backgroundColor: sgAccent} : {backgroundColor: isDark ? '#0F172A' : '#F1F5F9'}]}
                           >
                             <Text style={[styles.chipText, importQueue[reviewIndex]?.collectionId === c.id ? {color: '#FFF'} : {color: isDark ? '#F8FAFC' : '#64748B'}]}>{c.title}</Text>
                           </TouchableOpacity>
                         ))}
                         <TouchableOpacity onPress={() => setShowCreateCollection(true)} style={[styles.chip, {backgroundColor: 'transparent', borderWidth: 1, borderColor: sgAccent, borderStyle: 'dashed'}]}>
                           <Text style={[styles.chipText, {color: sgAccent}]}><Feather name="plus" size={12}/> Create Folder</Text>
                         </TouchableOpacity>
                      </ScrollView>

                      <View style={{flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 'auto', marginBottom: 16}}>
                        <TouchableOpacity onPress={() => setReviewIndex(Math.max(0, reviewIndex - 1))} disabled={reviewIndex === 0} style={{padding: 10, opacity: reviewIndex === 0 ? 0.3 : 1}}><Feather name="chevron-left" size={28} color={isDark ? '#F8FAFC' : '#0F172A'} /></TouchableOpacity>
                        <TouchableOpacity onPress={() => { updateQueueItem(reviewIndex, 'isFavorite', !importQueue[reviewIndex]?.isFavorite); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }} style={{width: 50, height: 50, borderRadius: 25, backgroundColor: importQueue[reviewIndex]?.isFavorite ? 'rgba(245, 158, 11, 0.1)' : (isDark ? '#0F172A' : '#F1F5F9'), justifyContent: 'center', alignItems: 'center'}}>
                          <Feather name="star" size={24} color={importQueue[reviewIndex]?.isFavorite ? '#F59E0B' : (isDark ? '#94A3B8' : '#64748B')} />
                        </TouchableOpacity>
                        <TouchableOpacity onPress={() => setReviewIndex(Math.min(importQueue.length - 1, reviewIndex + 1))} disabled={reviewIndex === importQueue.length - 1} style={{padding: 10, opacity: reviewIndex === importQueue.length - 1 ? 0.3 : 1}}><Feather name="chevron-right" size={28} color={isDark ? '#F8FAFC' : '#0F172A'} /></TouchableOpacity>
                      </View>
                      <TouchableOpacity style={[styles.applyBtn, { backgroundColor: sgAccent }]} onPress={processImport}><Text style={styles.applyBtnText}>Import Securely ({importQueue.length})</Text></TouchableOpacity>
                    </View>
                  )}

                  {importStep === 'ENCRYPTING' && (
                    <View style={{alignItems: 'center', paddingVertical: 40}}>
                      <ActivityIndicator size="large" color={sgAccent} style={{ transform: [{scale: 1.5}], marginBottom: 24 }} />
                      <Text style={{ color: isDark ? '#F8FAFC' : '#0F172A', fontSize: 18, fontWeight: '700', marginBottom: 8 }}>Securing Files</Text>
                      <Text style={{ color: isDark ? '#94A3B8' : '#64748B' }}>Encrypting {importQueue.length} photos... Please wait.</Text>
                    </View>
                  )}
                  {importStep === 'SUCCESS' && (
                    <View style={{alignItems: 'center', paddingVertical: 30}}>
                      <View style={{width: 80, height: 80, borderRadius: 40, backgroundColor: 'rgba(16, 185, 129, 0.1)', justifyContent: 'center', alignItems: 'center', marginBottom: 20}}><Feather name="check" size={40} color="#10B981" /></View>
                      <Text style={{ color: isDark ? '#F8FAFC' : '#0F172A', fontSize: 22, fontWeight: '800', marginBottom: 8 }}>Import Successful</Text>
                      <Text style={{ color: isDark ? '#94A3B8' : '#64748B', marginBottom: 30 }}>{importQueue.length} Images Secured Offline</Text>
                      <TouchableOpacity style={[styles.applyBtn, { backgroundColor: sgAccent, width: '100%' }]} onPress={() => { setImportModalVisible(false); setImportStep('IDLE'); setImportQueue([]); setReviewIndex(0); }}><Text style={styles.applyBtnText}>Done</Text></TouchableOpacity>
                    </View>
                  )}
                </View>
              </View>
            </BlurView>
          </KeyboardAvoidingView>

          {/* 🚀 FULL-SCREEN MULTI-IMAGE ZOOM PREVIEW INSIDE REVIEW & RENAME */}
          {reviewPreviewVisible && importQueue.length > 0 && (
            <Modal visible={true} transparent animationType="fade" statusBarTranslucent onRequestClose={() => { setIsReviewZoomed(false); setReviewPreviewVisible(false); }}>
              <View style={{ flex: 1, backgroundColor: '#000' }}>
                <FlatList
                  ref={reviewPreviewFlatListRef}
                  data={importQueue}
                  horizontal
                  pagingEnabled
                  scrollEnabled={!isReviewZoomed}
                  showsHorizontalScrollIndicator={false}
                  initialScrollIndex={reviewIndex}
                  getItemLayout={(data, index) => ({ length: width, offset: width * index, index })}
                  keyExtractor={(_, idx) => `rev_prev_${idx}`}
                  onMomentumScrollEnd={(e) => {
                    const nextIdx = Math.round(e.nativeEvent.contentOffset.x / width);
                    if (nextIdx >= 0 && nextIdx < importQueue.length) {
                      setReviewIndex(nextIdx);
                      setIsReviewZoomed(false);
                    }
                  }}
                  renderItem={({ item, index }) => (
                    <SmoothGalleryZoomItem
                      uri={item.uri}
                      isActive={index === reviewIndex}
                      onToggleUi={() => {}}
                      onDismiss={() => { setIsReviewZoomed(false); setReviewPreviewVisible(false); }}
                      onZoomChange={(zoomed) => setIsReviewZoomed(zoomed)}
                    />
                  )}
                />

                {/* Top Header in Review Preview */}
                <View style={{ position: 'absolute', top: insets.top + 10, left: 16, right: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <TouchableOpacity
                    onPress={() => { setIsReviewZoomed(false); setReviewPreviewVisible(false); }}
                    style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: 'rgba(15, 23, 42, 0.75)', justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)' }}
                  >
                    <Feather name="arrow-left" size={22} color="#FFF" />
                  </TouchableOpacity>

                  <View style={{ backgroundColor: 'rgba(15, 23, 42, 0.75)', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 100, borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)', maxWidth: '65%' }}>
                    <Text style={{ color: '#FFF', fontSize: 13, fontWeight: '800', textAlign: 'center' }} numberOfLines={1}>
                      {importQueue[reviewIndex]?.currentName || importQueue[reviewIndex]?.originalName} ({reviewIndex + 1}/{importQueue.length})
                    </Text>
                  </View>

                  <TouchableOpacity
                    onPress={() => { setIsReviewZoomed(false); setReviewPreviewVisible(false); }}
                    style={{ paddingHorizontal: 14, height: 42, borderRadius: 21, backgroundColor: sgAccent, justifyContent: 'center', alignItems: 'center' }}
                  >
                    <Text style={{ color: '#FFF', fontWeight: '800', fontSize: 13 }}>Done</Text>
                  </TouchableOpacity>
                </View>

                {/* Bottom Multi-Image Strip in Review Preview */}
                {importQueue.length > 1 && !isReviewZoomed && (
                  <View style={{ position: 'absolute', bottom: insets.bottom + 24, left: 0, right: 0 }}>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 10 }}>
                      {importQueue.map((qItem, idx) => {
                        const active = idx === reviewIndex;
                        return (
                          <TouchableOpacity
                            key={idx}
                            activeOpacity={0.85}
                            onPress={() => {
                              Haptics.selectionAsync();
                              setIsReviewZoomed(false);
                              setReviewIndex(idx);
                              reviewPreviewFlatListRef.current?.scrollToOffset({ offset: idx * width, animated: true });
                            }}
                            style={{ width: active ? 54 : 44, height: active ? 54 : 44, borderRadius: 12, overflow: 'hidden', borderWidth: active ? 2.5 : 1, borderColor: active ? sgAccent : 'rgba(255,255,255,0.3)', opacity: active ? 1 : 0.6 }}
                          >
                            <Image source={{ uri: qItem.uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                          </TouchableOpacity>
                        );
                      })}
                    </ScrollView>
                  </View>
                )}
              </View>
            </Modal>
          )}
        </Modal>
      )}
      {/* VIEWER MODAL (120FPS SMOOTH ZOOM + FILMSTRIP SCRUBBER) */}
      {viewerVisible && (
        <Modal visible={true} transparent={true} animationType="fade" statusBarTranslucent={true} onRequestClose={closeViewer}>
          <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#000', opacity: viewerOpacityAnim }]} />
          
          <View style={{ flex: 1 }}>
            <FlatList
              ref={viewerFlatListRef}
              data={displayPhotos}
              horizontal
              pagingEnabled
              scrollEnabled={!isViewerZoomed}
              showsHorizontalScrollIndicator={false}
              initialScrollIndex={viewerIndex}
              initialNumToRender={2}
              maxToRenderPerBatch={2}
              windowSize={3}
              removeClippedSubviews={false}
              decelerationRate="fast"
              onMomentumScrollEnd={(e) => {
                const newIdx = Math.round(e.nativeEvent.contentOffset.x / width);
                if (newIdx >= 0 && newIdx < displayPhotos.length && newIdx !== viewerIndex) {
                  setViewerIndex(newIdx);
                  setCurrentPhoto(displayPhotos[newIdx]);
                  setIsViewerZoomed(false);
                  setViewerZoomLevel(1);
                }
              }}
              getItemLayout={(data, index) => ({ length: width, offset: width * index, index })}
              keyExtractor={(item) => item.id}
              renderItem={({ item, index }) => (
                <SmoothGalleryZoomItem
                  uri={item.uri}
                  isActive={index === viewerIndex}
                  onToggleUi={toggleImmersiveMode}
                  onDismiss={closeViewer}
                  onZoomChange={handleViewerZoomState}
                  externalZoomCmd={index === viewerIndex ? externalZoomCmd : null}
                />
              )}
            />
          </View>
          
          {/* TOP BAR WITH COUNTER, QUICK STAR, ROTATE & ZOOM PILL */}
          <Animated.View style={[styles.topGradientContainer, { paddingTop: insets.top + 4, opacity: uiOpacityAnim, transform: [{ translateY: topTranslateY }] }]} pointerEvents={isUiVisible ? 'auto' : 'none'}>
             <LinearGradient colors={['rgba(0,0,0,0.82)', 'rgba(0,0,0,0.35)', 'transparent']} style={StyleSheet.absoluteFill} />
             <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 14, height: 58 }}>
                <TouchableOpacity onPress={closeViewer} style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.12)', justifyContent: 'center', alignItems: 'center' }}>
                   <Feather name="arrow-left" size={22} color="#FFF" />
                </TouchableOpacity>

                <View style={{ flex: 1, alignItems: 'center', paddingHorizontal: 10 }}>
                   <Text style={{ color: '#FFF', fontSize: 14, fontWeight: '800', letterSpacing: 0.3 }} numberOfLines={1}>
                      {displayPhotos[viewerIndex]?.currentName || 'Photo'}
                   </Text>
                   <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 11, fontWeight: '700', marginTop: 2 }}>
                      {viewerIndex + 1} of {displayPhotos.length} • {formatBytes(displayPhotos[viewerIndex]?.size || 0)}
                   </Text>
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                   {/* Quick Zoom Toggle Pill (1x / 2.2x / 3.5x) */}
                   <TouchableOpacity
                     onPress={cycleQuickZoom}
                     style={{ paddingHorizontal: 10, height: 34, borderRadius: 17, backgroundColor: isViewerZoomed ? sgAccent : 'rgba(255,255,255,0.15)', justifyContent: 'center', alignItems: 'center' }}
                   >
                     <Text style={{ color: '#FFF', fontSize: 11, fontWeight: '800' }}>{viewerZoomLevel}x</Text>
                   </TouchableOpacity>

                   {/* Quick 90° Rotate Button */}
                   <TouchableOpacity
                     onPress={handleRotateCurrentPhoto}
                     disabled={isRotatingPhoto}
                     style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.12)', justifyContent: 'center', alignItems: 'center' }}
                   >
                     {isRotatingPhoto ? <ActivityIndicator size="small" color="#FFF" /> : <Feather name="rotate-cw" size={17} color="#FFF" />}
                   </TouchableOpacity>

                   {/* Quick Favorite Button */}
                   <TouchableOpacity
                     onPress={() => triggerSmartAction('favorite')}
                     style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.12)', justifyContent: 'center', alignItems: 'center' }}
                   >
                     <Feather name="star" size={17} color={displayPhotos[viewerIndex]?.isFavorite ? '#F59E0B' : '#FFF'} />
                   </TouchableOpacity>

                   <TouchableOpacity onPress={() => setShowActionSheet(true)} style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.12)', justifyContent: 'center', alignItems: 'center' }}>
                      <Feather name="more-vertical" size={18} color="#FFF" />
                   </TouchableOpacity>
                </View>
             </View>
          </Animated.View>

          {/* BOTTOM FILMSTRIP THUMBNAIL SCRUBBER + ACTION DOCK */}
          <Animated.View style={[styles.bottomDockContainer, { bottom: insets.bottom + 16, opacity: uiOpacityAnim, transform: [{ translateY: bottomTranslateY }] }]} pointerEvents={isUiVisible ? 'auto' : 'none'}>
             {displayPhotos.length > 1 && !isViewerZoomed && (
               <View style={{ height: 54, marginBottom: 12, width: '100%' }}>
                 <ScrollView
                   horizontal
                   showsHorizontalScrollIndicator={false}
                   contentContainerStyle={{ paddingHorizontal: 20, gap: 8, alignItems: 'center' }}
                 >
                   {displayPhotos.slice(Math.max(0, viewerIndex - 12), Math.min(displayPhotos.length, viewerIndex + 13)).map((thumbItem) => {
                     const actualIdx = displayPhotos.findIndex(p => p.id === thumbItem.id);
                     const isCurrent = actualIdx === viewerIndex;
                     return (
                       <TouchableOpacity
                         key={thumbItem.id}
                         activeOpacity={0.85}
                                                  onPress={() => {
                           Haptics.selectionAsync();
                           setIsViewerZoomed(false);
                           setViewerZoomLevel(1);
                           setExternalZoomCmd({ targetScale: 1, ts: 0 });
                           setViewerIndex(actualIdx);
                           setCurrentPhoto(displayPhotos[actualIdx]);
                           viewerFlatListRef.current?.scrollToOffset({ offset: actualIdx * width, animated: true });
                         }}
                         style={{
                           width: isCurrent ? 48 : 38,
                           height: isCurrent ? 48 : 38,
                           borderRadius: 10,
                           overflow: 'hidden',
                           borderWidth: isCurrent ? 2.5 : 1,
                           borderColor: isCurrent ? sgAccent : 'rgba(255,255,255,0.25)',
                           opacity: isCurrent ? 1 : 0.6,
                         }}
                       >
                         <Image source={{ uri: thumbItem.uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                       </TouchableOpacity>
                     );
                   })}
                 </ScrollView>
               </View>
             )}

             <BlurView intensity={75} tint="dark" style={[styles.bottomDock, { width: '96%' }]}>
                <TouchableOpacity onPress={handleSaveToGallery} style={[styles.viewerActionBtn, { width: 58 }]}><Feather name="download" size={22} color="#FFF" /><Text style={styles.viewerActionText}>Save</Text></TouchableOpacity>
                <TouchableOpacity onPress={() => triggerSmartAction('share')} style={[styles.viewerActionBtn, { width: 58 }]}><Feather name="share-2" size={22} color="#FFF" /><Text style={styles.viewerActionText}>Share</Text></TouchableOpacity>
                <TouchableOpacity onPress={() => triggerSmartAction('move')} style={[styles.viewerActionBtn, { width: 58 }]}><Feather name="folder" size={22} color="#FFF" /><Text style={styles.viewerActionText}>Move</Text></TouchableOpacity>
                <TouchableOpacity onPress={() => { setViewerRenameInput(displayPhotos[viewerIndex]?.currentName || ''); setShowViewerRename(true); }} style={[styles.viewerActionBtn, { width: 58 }]}><Feather name="edit-3" size={22} color="#FFF" /><Text style={styles.viewerActionText}>Rename</Text></TouchableOpacity>
                <TouchableOpacity onPress={() => triggerSmartAction('delete')} style={[styles.viewerActionBtn, { width: 58 }]}><Feather name="trash-2" size={22} color="#EF4444" /><Text style={[styles.viewerActionText, {color: '#EF4444'}]}>Delete</Text></TouchableOpacity>
             </BlurView>
          </Animated.View>

          {showActionSheet && (
            <Modal visible={true} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setShowActionSheet(false)}>
              <View style={[StyleSheet.absoluteFill, { zIndex: 100000 }]}>
                <BlurView intensity={25} tint="dark" style={StyleSheet.absoluteFill}>
                  <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => setShowActionSheet(false)} />
                  <View style={[styles.modalOverlayBottom, { pointerEvents: 'box-none' }]}>
                    <View style={[styles.bottomSheet, { backgroundColor: isDark ? '#1E293B' : '#FFFFFF', paddingBottom: insets.bottom + 20 }]}>
                       <View style={[styles.sheetHandle, { backgroundColor: isDark ? '#334155' : '#E2E8F0' }]} />
                       <Text style={[styles.sheetTitle, { color: isDark ? '#F8FAFC' : '#0F172A', marginBottom: 24 }]}>Options</Text>
                       <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', paddingHorizontal: 10 }}>
                          {[
                            { icon: 'info', text: 'Properties', action: 'properties', color: isDark ? '#F8FAFC' : '#0F172A' },
                            { icon: 'star', text: displayPhotos[viewerIndex]?.isFavorite ? 'Unfavorite' : 'Favorite', action: 'favorite', color: displayPhotos[viewerIndex]?.isFavorite ? '#F59E0B' : (isDark ? '#F8FAFC' : '#0F172A') },
                            { icon: 'edit-3', text: 'Rename', action: 'rename', color: isDark ? '#F8FAFC' : '#0F172A' },
                            { icon: 'folder', text: 'Move', action: 'move', color: isDark ? '#F8FAFC' : '#0F172A' },
                          ].map((item, idx) => (
                             <TouchableOpacity key={idx} onPress={() => { 
                               setShowActionSheet(false); 
                               if(item.action === 'properties') setTimeout(() => setShowProperties(true), 200);
                               else if(item.action === 'rename') setTimeout(() => { setViewerRenameInput(displayPhotos[viewerIndex]?.currentName || ''); setShowViewerRename(true); }, 200);
                               else triggerSmartAction(item.action);
                             }} style={{ width: '48%', backgroundColor: isDark ? '#0F172A' : '#F8F9FB', padding: 16, borderRadius: 24, marginBottom: 12, alignItems: 'center', borderWidth: 1, borderColor: isDark ? '#334155' : '#EEF1F5' }}>
                                <Feather name={item.icon} size={24} color={item.color} style={{ marginBottom: 8 }} />
                                <Text style={{ color: item.color, fontWeight: '600', fontSize: 14 }}>{item.text}</Text>
                             </TouchableOpacity>
                          ))}
                       </View>
                    </View>
                  </View>
                </BlurView>
              </View>
            </Modal>
          )}

          {/* VIEWER RENAME MODAL */}
          {showViewerRename && (
            <Modal visible={true} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setShowViewerRename(false)}>
              <KeyboardAvoidingView behavior="padding" style={StyleSheet.absoluteFill}>
                <BlurView intensity={20} tint={isDark ? "dark" : "light"} style={StyleSheet.absoluteFill}>
                  <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => setShowViewerRename(false)} />
                  <View style={[styles.modalOverlayBottom, { pointerEvents: 'box-none' }]}>
                    <View style={[styles.bottomSheet, { backgroundColor: isDark ? '#1E293B' : '#FFFFFF' }]}>
                      <View style={[styles.sheetHandle, { backgroundColor: isDark ? '#334155' : '#E2E8F0' }]} />
                      <Text style={[styles.sheetTitle, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>Rename Image</Text>
                      <View style={{ marginBottom: 30, marginTop: 16 }}>
                        <TextInput style={[styles.inputBox, {backgroundColor: isDark ? '#0F172A' : '#F8F9FB', color: isDark ? '#F8FAFC' : '#0F172A', borderColor: isDark ? '#334155' : '#EEF1F5', borderRadius: 100}]} value={viewerRenameInput} onChangeText={setViewerRenameInput} autoFocus />
                      </View>
                      <TouchableOpacity style={[styles.applyBtn, { backgroundColor: sgAccent }]} onPress={executeViewerRename}><Text style={styles.applyBtnText}>Save Name</Text></TouchableOpacity>
                    </View>
                  </View>
                </BlurView>
              </KeyboardAvoidingView>
            </Modal>
          )}

          {showProperties && currentPhoto && (
            <Modal visible={true} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setShowProperties(false)}>
              <View style={StyleSheet.absoluteFill}>
                <BlurView intensity={25} tint="dark" style={StyleSheet.absoluteFill}>
                  <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => setShowProperties(false)} />
                  <View style={[styles.modalOverlayBottom, { pointerEvents: 'box-none' }]}>
                    <View style={[styles.bottomSheet, { backgroundColor: isDark ? '#1E293B' : '#FFFFFF', paddingBottom: insets.bottom + 30 }]}>
                       <View style={[styles.sheetHandle, { backgroundColor: isDark ? '#334155' : '#E2E8F0' }]} />
                       <Text style={[styles.sheetTitle, { color: isDark ? '#F8FAFC' : '#0F172A', marginBottom: 20 }]}>Image Properties</Text>
                       <ScrollView style={{maxHeight: height * 0.5}} showsVerticalScrollIndicator={false}>
                         {[
                           { label: 'Current Name', value: currentPhoto.currentName },
                           { label: 'Original Name', value: currentPhoto.originalName },
                           { label: 'Folder', value: collections.find(c => c.id === currentPhoto.collectionId)?.title || 'All Photos' },
                           { label: 'Imported On', value: new Date(currentPhoto.addedAt).toLocaleString() },
                           { label: 'File Size', value: formatBytes(currentPhoto.size) },
                           { label: 'Format', value: currentPhoto.mimeType?.toUpperCase().replace('IMAGE/', '') || 'JPG' },
                           { label: 'Encrypted Offline', value: 'Yes 🔒', isHighlight: true },
                           { label: 'Favorite', value: currentPhoto.isFavorite ? 'Yes ⭐' : 'No' },
                         ].map((prop, idx) => (
                            <View key={idx} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: isDark ? '#334155' : '#EEF1F5' }}>
                               <Text style={{ color: isDark ? '#94A3B8' : '#64748B', fontSize: 14, fontWeight: '500' }}>{prop.label}</Text>
                               <Text style={{ color: prop.isHighlight ? '#10B981' : (isDark ? '#F8FAFC' : '#0F172A'), fontSize: 14, fontWeight: '700', maxWidth: '60%', textAlign: 'right' }}>{prop.value}</Text>
                            </View>
                         ))}
                       </ScrollView>
                    </View>
                  </View>
                </BlurView>
              </View>
            </Modal>
          )}

          {toastData.visible && (
            <Animated.View style={[styles.premiumToast, { transform: [{ translateY: toastTranslateY }], opacity: toastOpacity }]} pointerEvents="none">
               <Feather name={toastData.icon} size={18} color={toastData.type === 'error' ? '#EF4444' : sgAccent} style={{marginRight: 10}} />
               <Text style={{ flex: 1, flexShrink: 1, color: '#FFFFFF', fontSize: 13.5, fontWeight: '700', lineHeight: 19 }}>{toastData.message}</Text>
            </Animated.View>
          )}
        </Modal>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  containerMain: { flex: 1 }, safeArea: { flex: 1 }, 
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: GRID_PADDING, height: 50, marginBottom: 4 },
  headerTitle: { fontSize: 24, fontWeight: '800', letterSpacing: -0.5 }, 
  iconBtn: { width: 36, height: 36, borderRadius: 18, justifyContent: 'center', alignItems: 'center' },
  searchContainer: { flexDirection: 'row', alignItems: 'center', height: 50, borderRadius: 100, paddingHorizontal: 18, borderWidth: 1 },
  searchInput: { flex: 1, fontSize: 16, fontWeight: '500' },
  chipContainer: { paddingBottom: 8 }, 
  
  smartChip: { height: 38, borderRadius: 100, paddingLeft: 14, paddingRight: 8, flexDirection: 'row', alignItems: 'center' },
  smartChipText: { fontSize: 13, fontWeight: '700' },
  chipBadge: { marginLeft: 8, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 100, justifyContent: 'center', alignItems: 'center' },
  chipBadgeText: { fontSize: 11, fontWeight: '800' },
  chip: { height: 32, borderRadius: 100, paddingHorizontal: 14, justifyContent: 'center', alignItems: 'center', marginRight: 8 }, 
  chipText: { fontSize: 12, fontWeight: '700' },
  
  gridContent: { paddingHorizontal: GRID_PADDING, paddingBottom: 180, paddingTop: 8 },
  columnWrapper: { justifyContent: 'flex-start', gap: COLUMN_GAP },
  
  fabContainer: { position: 'absolute', bottom: 115, right: 24, shadowOffset: {width: 0, height: 10}, shadowOpacity: 0.3, shadowRadius: 20, elevation: 10 }, 
  fab: { width: 64, height: 64, borderRadius: 32, justifyContent: 'center', alignItems: 'center' },
  
  fabMenuOptions: { position: 'absolute', bottom: 195, right: 24, alignItems: 'flex-end', gap: 14, zIndex: 10000 },
  fabOptionRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 },
  fabOptionText: { fontSize: 15, fontWeight: '700', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 16, borderWidth: 1, overflow: 'hidden', shadowColor: '#000', shadowOffset: {width: 0, height: 4}, shadowOpacity: 0.12, shadowRadius: 8, elevation: 4 }, 
  fabOptionIcon: { width: 48, height: 48, borderRadius: 24, borderWidth: 1, justifyContent: 'center', alignItems: 'center', shadowColor: '#000', shadowOffset: {width: 0, height: 4}, shadowOpacity: 0.12, shadowRadius: 8, elevation: 4 },
  
  selectionBar: { position: 'absolute', left: 16, right: 16, borderRadius: 20, borderWidth: 1, height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, zIndex: 999, elevation: 10, shadowColor: '#000', shadowOffset: {width: 0, height: 5}, shadowOpacity: 0.2, shadowRadius: 10 },
  
  modalOverlayBottom: { flex: 1, backgroundColor: 'transparent', justifyContent: 'flex-end' }, 
  bottomSheet: { width: '100%', borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 24, paddingBottom: 40, paddingTop: 12 }, 
  sheetHandle: { width: 40, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: 20 }, 
  sheetTitle: { fontSize: 18, fontWeight: '800' }, 
  inputBox: { height: 54, borderRadius: 16, paddingHorizontal: 18, fontSize: 15.5, fontWeight: '600', borderWidth: 1 }, 
  applyBtn: { height: 54, borderRadius: 16, justifyContent: 'center', alignItems: 'center' }, 
  applyBtnText: { color: '#FFF', fontSize: 16, fontWeight: '800' },
  sortOptionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 16, borderBottomWidth: 1 },
  sortOptionText: { fontSize: 16, fontWeight: '600' },
  importOptionBtn: { flexDirection: 'row', alignItems: 'center', padding: 18, borderRadius: 24 },
  premiumToast: { position: 'absolute', bottom: 110, left: 20, right: 20, zIndex: 9999999, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 14, borderRadius: 20, backgroundColor: '#0F172A', borderWidth: 1, borderColor: '#1E293B', elevation: 12 },

  topGradientContainer: { position: 'absolute', top: 0, left: 0, right: 0, height: 130, zIndex: 11000 },
  viewerHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20 },
  viewerIconBtn: { width: 48, height: 48, justifyContent: 'center', alignItems: 'center' },
  bottomDockContainer: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 11000 },
  bottomDock: { width: '92%', height: 78, borderRadius: 100, flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center', overflow: 'hidden', backgroundColor: 'rgba(20,20,20,0.6)' }, 
  viewerActionBtn: { alignItems: 'center', justifyContent: 'center', width: 62 },
  viewerActionText: { color: '#FFF', fontSize: 11, fontWeight: '600', marginTop: 6 },
});
