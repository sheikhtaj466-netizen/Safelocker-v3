// File: src/screens/SelectTypeScreen.js
import React, { useState, useCallback, useContext, useEffect, useMemo } from 'react';
import { 
  View, Text, StyleSheet, TextInput, Pressable, Dimensions, 
  Platform, Modal, TouchableOpacity, ScrollView, BackHandler, Keyboard
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';

import { getCustomTypes, saveCustomTypes, logActivity } from '../utils/storage';
import { ThemeContext } from '../ThemeContext';

const { width } = Dimensions.get('window');
const BOX_WIDTH = (width - 46) / 2; 

// ⭐ 6 Default Templates
const DEFAULT_TEMPLATES = [
  { id: 'd1', name: 'Login', sub: 'Web & App', icon: 'log-in', bg: '#F4F6FF', iconBg: '#E0E7FF', iconColor: '#4A90E2', isCustom: false },
  { id: 'd2', name: 'Card', sub: 'Debit/Credit', icon: 'credit-card', bg: '#F8F5FF', iconBg: '#EDE4FF', iconColor: '#8A7CFF', isCustom: false },
  { id: 'd3', name: 'Bank', sub: 'A/c Details', icon: 'briefcase', bg: '#F2FBF7', iconBg: '#D1F4E0', iconColor: '#2ECC71', isCustom: false },
  { id: 'd4', name: 'Notes', sub: 'Secure Text', icon: 'file-text', bg: '#FFF7F2', iconBg: '#FFEAE0', iconColor: '#F39C12', isCustom: false },
  { id: 'd5', name: 'Wi-Fi', sub: 'Passwords', icon: 'wifi', bg: '#F2F8FF', iconBg: '#E0F0FF', iconColor: '#3498DB', isCustom: false },
  { id: 'd6', name: 'Mail', sub: 'Backup Codes', icon: 'mail', bg: '#FFF2F2', iconBg: '#FFE5E5', iconColor: '#E74C3C', isCustom: false },
];

// 📂 Nested Category Folders
const CATEGORY_FOLDERS = [
  { 
    id: 'c1', name: 'Personal Records', sub: 'Identity • Bills • Vehicle', icon: 'folder', bg: '#F8FAFC', iconBg: '#E2E8F0', iconColor: '#475569', type: 'category',
    templates: [
      { id: 'd7', name: 'Identity Documents', sub: 'Govt ID / PAN', icon: 'user', bg: '#F0FDF4', iconBg: '#DCFCE7', iconColor: '#16A34A', isCustom: false },
      { id: 'd8', name: 'Utility Bills', sub: 'Electricity/Water', icon: 'zap', bg: '#FFFBEB', iconBg: '#FEF3C7', iconColor: '#D97706', isCustom: false },
      { id: 'd9', name: 'Vehicle', sub: 'RC/License', icon: 'truck', bg: '#F1F5F9', iconBg: '#E2E8F0', iconColor: '#475569', isCustom: false },
      { id: 'd10', name: 'Insurance', sub: 'Life/Health', icon: 'shield', bg: '#EEF2FF', iconBg: '#E0E7FF', iconColor: '#4F46E5', isCustom: false },
    ]
  },
  { 
    id: 'c2', name: 'Health', sub: 'Medical Info • Medicines', icon: 'heart', bg: '#FEF2F2', iconBg: '#FEE2E2', iconColor: '#DC2626', type: 'category',
    templates: [
      { id: 'd11', name: 'Medical Information', sub: 'Doctor Details', icon: 'activity', bg: '#FEF2F2', iconBg: '#FEE2E2', iconColor: '#DC2626', isCustom: false },
      { id: 'd12', name: 'Medicines', sub: 'Prescriptions', icon: 'plus-square', bg: '#ECFDF5', iconBg: '#D1FAE5', iconColor: '#059669', isCustom: false },
    ]
  },
  { 
    id: 'c3', name: 'Education', sub: 'Certificates • Student', icon: 'book-open', bg: '#F5F3FF', iconBg: '#EDE9FE', iconColor: '#7C3AED', type: 'category',
    templates: [
      { id: 'd13', name: 'Certificates', sub: 'Degree/Diploma', icon: 'award', bg: '#FFF1F2', iconBg: '#FFE4E6', iconColor: '#E11D48', isCustom: false },
      { id: 'd14', name: 'Student Information', sub: 'ID/Roll No', icon: 'users', bg: '#F5F3FF', iconBg: '#EDE9FE', iconColor: '#7C3AED', isCustom: false },
    ]
  },
  { 
    id: 'c4', name: 'Travel', sub: 'Passport • Visa • Tickets', icon: 'navigation', bg: '#F0F9FF', iconBg: '#E0F2FE', iconColor: '#0284C7', type: 'category',
    templates: [
      { id: 'd15', name: 'Passport', sub: 'Travel Doc', icon: 'globe', bg: '#F0F9FF', iconBg: '#E0F2FE', iconColor: '#0284C7', isCustom: false },
      { id: 'd16', name: 'Travel Documents', sub: 'Tickets/Visa', icon: 'paperclip', bg: '#FFF7ED', iconBg: '#FFEDD5', iconColor: '#EA580C', isCustom: false },
    ]
  }
];

const TYPE_SCHEMAS_KEY_MAP = {
  'Identity Documents': 'Identity',
  'Utility Bills': 'Utility',
  'Medical Information': 'Medical',
  'Student Information': 'Student',
  'Travel Documents': 'Travel'
};

export default function SelectTypeScreen({ navigation }) {
  const { isDark, themeColors } = useContext(ThemeContext);
  const insets = useSafeAreaInsets();
  const primaryColor = themeColors?.primary || '#6C5CE7';

  const [customTypes, setCustomTypes] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState(null);
  
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [showDeleteModal, setShowDeleteModal] = useState(false);

  useFocusEffect(useCallback(() => { 
    loadCustomTypes(); 
    clearSelection(); 
  }, []));

  // 🚀 ANDROID HARDWARE BACK FIX: Category folder khula ho ya Selection Mode on ho toh pehle usko band karega
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (isSelectionMode) {
        clearSelection();
        return true;
      }
      if (activeCategory) {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        setActiveCategory(null);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [activeCategory, isSelectionMode]);

  const loadCustomTypes = async () => {
    const types = await getCustomTypes();
    setCustomTypes(types || []);
  };

  const handlePress = (item) => {
    if (isSelectionMode) {
      if (!item.isCustom) return Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      toggleSelection(item.id);
      return;
    } 

    if (item.type === 'category') {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      Keyboard.dismiss();
      setActiveCategory(item);
    } else {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      navigation.navigate('Form', { 
        type: item.isCustom ? item.name : (TYPE_SCHEMAS_KEY_MAP[item.name] || item.name), 
        customFields: item.fields 
      });
    }
  };

  const handleLongPress = (item) => {
    if (!item.isCustom || item.type === 'category') return Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    if (!isSelectionMode) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
      setIsSelectionMode(true);
      setSelectedIds([item.id]);
    }
  };

  const toggleSelection = (id) => {
    Haptics.selectionAsync();
    if (selectedIds.includes(id)) {
      const newSelection = selectedIds.filter(selectedId => selectedId !== id);
      setSelectedIds(newSelection);
      if (newSelection.length === 0) setIsSelectionMode(false);
    } else { 
      setSelectedIds([...selectedIds, id]); 
    }
  };

  const clearSelection = () => { 
    setIsSelectionMode(false); 
    setSelectedIds([]); 
  };

  const confirmDelete = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    const deletedNames = customTypes.filter(t => selectedIds.includes(t.id)).map(t => t.name).join(', ');
    const remainingTypes = customTypes.filter(t => !selectedIds.includes(t.id));
    await saveCustomTypes(remainingTypes);
    await logActivity('Vault', 'CUSTOM_TYPE_DELETED', `Deleted custom template(s): ${deletedNames}.`, 'IMPORTANT');
    setCustomTypes(remainingTypes);
    setShowDeleteModal(false); 
    clearSelection();
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const handleEdit = () => {
    if (selectedIds.length !== 1) return;
    const typeToEdit = customTypes.find(t => t.id === selectedIds[0]);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    clearSelection();
    navigation.navigate('CreateType', { editTypeData: typeToEdit }); 
  };

  const handleBackPress = () => {
    if (activeCategory) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      setActiveCategory(null);
    } else {
      navigation.goBack();
    }
  };

  // 🚀 SMART DEEP SEARCH: Searches template name, subtitle, and category keywords
  const isSearching = searchQuery.trim() !== '';
  const searchResults = useMemo(() => {
    if (!isSearching) return [];
    const q = searchQuery.toLowerCase().trim();
    const allNestedTemplates = CATEGORY_FOLDERS.flatMap(c => 
      c.templates.map(t => ({ ...t, parentCategory: c.name }))
    );
    const everything = [...DEFAULT_TEMPLATES, ...allNestedTemplates, ...customTypes];
    return everything.filter(t => 
      (t.name || '').toLowerCase().includes(q) || 
      (t.sub || '').toLowerCase().includes(q) || 
      (t.subtitle || '').toLowerCase().includes(q) ||
      (t.parentCategory || '').toLowerCase().includes(q)
    );
  }, [isSearching, searchQuery, customTypes]);

  const renderSectionHeader = (iconName, title, count) => (
    <View style={styles.sectionHeaderRow}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={[styles.sectionIconBadge, { backgroundColor: primaryColor + '18' }]}>
          <Feather name={iconName} size={12} color={primaryColor} />
        </View>
        <Text style={[styles.sectionTitle, { color: isDark ? themeColors.textLight : '#64748B', marginBottom: 0 }]}>{title}</Text>
      </View>
      {count > 0 && (
        <Text style={{ fontSize: 11, fontWeight: '700', color: isDark ? '#64748B' : '#94A3B8' }}>{count}</Text>
      )}
    </View>
  );

  const renderCard = (item) => {
    const isSelected = selectedIds.includes(item.id);
    const isDimmed = isSelectionMode && !isSelected;
    const isCategory = item.type === 'category';
    const customSub = item.isCustom ? `${item.fields?.length || 1} Field${(item.fields?.length || 1) > 1 ? 's' : ''}` : '';

    return (
      <Pressable 
        key={item.id} 
        onPress={() => handlePress(item)} 
        onLongPress={() => handleLongPress(item)} 
        style={({ pressed }) => [
          styles.typeBox, 
          { backgroundColor: isSelected ? (primaryColor + '15') : (isDark ? themeColors.card : (item.bg || '#FFFFFF')) },
          isSelected && { borderColor: primaryColor, borderWidth: 2 },
          !isSelected && { borderColor: isDark ? '#334155' : '#E5E7EB', borderWidth: 1 },
          isDimmed && { opacity: 0.55 },
          pressed && { transform: [{ scale: 0.96 }] } 
        ]}
      >
        {isSelectionMode && item.isCustom && (
          <View style={[styles.checkbox, isSelected && { backgroundColor: primaryColor, borderColor: primaryColor }]}>
            {isSelected && <Feather name="check" size={13} color="#FFF" />}
          </View>
        )}
        
        <View style={styles.cardHeaderRow}>
          <View style={[styles.iconBox, { backgroundColor: isDark ? themeColors.inputBg : (item.iconBg || (primaryColor + '18')) }]}>
            <Feather name={item.icon || 'layers'} size={20} color={isDark ? primaryColor : (item.iconColor || primaryColor)} />
          </View>
          {isCategory && (
            <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6 }}>
              <View style={[styles.countPill, { backgroundColor: isDark ? '#334155' : 'rgba(0,0,0,0.05)' }]}>
                <Text style={{ fontSize: 10, fontWeight: '800', color: isDark ? '#CBD5E1' : '#64748B' }}>{item.templates?.length || 0}</Text>
              </View>
              <Feather name="chevron-right" size={18} color={isDark ? themeColors.textLight : '#9CA3AF'} />
            </View>
          )}
        </View>
        
        <View>
          <Text style={[styles.typeName, { color: isDark ? themeColors.textDark : '#111827' }]} numberOfLines={1}>{item.name}</Text>
          <Text style={[styles.typeSub, { color: isDark ? themeColors.textLight : '#64748B' }]} numberOfLines={1}>
            {item.sub || customSub || 'Custom Template'}
          </Text>
        </View>
      </Pressable>
    );
  };

  // 🚀 DARK MODE CRASH FIX: LinearGradient always receives a valid 2-color array
  const bgGradient = isDark 
    ? [themeColors?.background || '#0F172A', '#020617'] 
    : ['#F6F7FB', '#FFFFFF'];

  return (
    <LinearGradient colors={bgGradient} style={styles.container}>
      <View style={[styles.safeArea, { paddingTop: insets.top + 8 }]}>
        
        {/* ⭐ Dynamic Header */}
        {!isSelectionMode ? (
          <View style={styles.header}>
            <Pressable onPress={handleBackPress} style={({pressed}) => [styles.backBtn, { backgroundColor: isDark ? themeColors.card : '#F3F4F8', borderColor: isDark ? '#334155' : 'transparent', borderWidth: isDark ? 1 : 0 }, pressed && {opacity: 0.7}]}>
              <Feather name="arrow-left" size={20} color={isDark ? themeColors.textDark : '#1A1A1A'} />
            </Pressable>
            <View style={{ alignItems: 'center' }}>
              <Text style={[styles.headerTitle, { color: isDark ? themeColors.textDark : '#1A1A1A' }]}>
                 {activeCategory ? activeCategory.name : 'Choose Template'}
              </Text>
              {activeCategory && (
                <Text style={{ fontSize: 11, fontWeight: '600', color: isDark ? '#94A3B8' : '#64748B', marginTop: 1 }}>
                  {activeCategory.templates.length} Templates Available
                </Text>
              )}
            </View>
            <View style={{width: 40}} />
          </View>
        ) : (
          <View style={[styles.header, styles.selectionHeader, { backgroundColor: isDark ? themeColors.card : '#FFFFFF', borderBottomColor: isDark ? '#334155' : '#E5E7EB' }]}>
            <TouchableOpacity onPress={clearSelection} style={styles.backBtn}><Feather name="x" size={22} color={isDark ? '#FFF' : '#1A1A1A'} /></TouchableOpacity>
            <Text style={[styles.selectionTitle, { color: isDark ? '#FFF' : '#1A1A1A' }]}>{selectedIds.length} Selected</Text>
            <View style={styles.selectionActions}>
              {selectedIds.length === 1 && <TouchableOpacity onPress={handleEdit} style={styles.actionBtn}><Feather name="edit-2" size={20} color={primaryColor} /></TouchableOpacity>}
              <TouchableOpacity onPress={() => setShowDeleteModal(true)} style={styles.actionBtn}><Feather name="trash-2" size={20} color="#EF4444" /></TouchableOpacity>
            </View>
          </View>
        )}

        {/* 🔎 Search Bar */}
        {!activeCategory && (
          <View style={styles.searchContainer}>
            <View style={[styles.searchBox, { backgroundColor: isDark ? themeColors.inputBg : '#FFFFFF', borderColor: isDark ? themeColors.inputBorder : '#E5E7EB' }]}>
              <Feather name="search" size={18} color="#9CA3AF" style={{ marginRight: 10 }} />
              <TextInput 
                 style={[styles.searchInput, { color: isDark ? themeColors.textDark : '#1A1A1A' }]} 
                 placeholder="Search templates (e.g. Bank, Visa, RC)..." 
                 placeholderTextColor="#9CA3AF" 
                 value={searchQuery} 
                 onChangeText={setSearchQuery} 
                 autoCorrect={false} 
              />
              {searchQuery.length > 0 && (
                <TouchableOpacity onPress={() => setSearchQuery('')} style={{ padding: 4 }}>
                  <Feather name="x-circle" size={18} color="#9CA3AF" />
                </TouchableOpacity>
              )}
            </View>
          </View>
        )}

        {/* 🚀 Dynamic Scroll Area (paddingBottom: 150 fixes FAB overlap on Travel card) */}
        <ScrollView 
          contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 140 }]} 
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
            {isSearching ? (
               searchResults.length > 0 ? (
                 <View style={styles.gridWrap}>{searchResults.map(renderCard)}</View>
               ) : (
                 <View style={styles.emptySearchBox}>
                   <View style={[styles.emptyIconCircle, { backgroundColor: primaryColor + '15' }]}>
                     <Feather name="search" size={28} color={primaryColor} />
                   </View>
                   <Text style={{ fontSize: 16, fontWeight: '800', color: isDark ? '#F8FAFC' : '#1E293B', marginBottom: 4 }}>
                     No matching template
                   </Text>
                   <Text style={{ fontSize: 13, color: '#94A3B8', textAlign: 'center', marginBottom: 16 }}>
                     Create a custom template for "{searchQuery.trim()}" in seconds.
                   </Text>
                   <TouchableOpacity 
                     onPress={() => navigation.navigate('CreateType', { initialName: searchQuery.trim() })}
                     style={{ backgroundColor: primaryColor, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 100, flexDirection: 'row', alignItems: 'center' }}
                   >
                     <Feather name="plus" size={16} color="#FFF" style={{ marginRight: 6 }} />
                     <Text style={{ color: '#FFF', fontWeight: '800', fontSize: 14 }}>Create "{searchQuery.trim()}"</Text>
                   </TouchableOpacity>
                 </View>
               )
            ) : activeCategory ? (
               <View style={{ marginTop: 8 }}>
                 <View style={styles.gridWrap}>{activeCategory.templates.map(renderCard)}</View>
               </View>
            ) : (
               <>
                  {renderSectionHeader('grid', 'DEFAULT TEMPLATES', DEFAULT_TEMPLATES.length)}
                  <View style={styles.gridWrap}>{DEFAULT_TEMPLATES.map(renderCard)}</View>

                  <View style={{ marginTop: 26 }}>
                    {renderSectionHeader('folder', 'CATEGORIES', CATEGORY_FOLDERS.length)}
                    <View style={styles.gridWrap}>{CATEGORY_FOLDERS.map(renderCard)}</View>
                  </View>

                  {customTypes.length > 0 && (
                     <View style={{ marginTop: 26 }}>
                        {renderSectionHeader('layers', 'CUSTOM TEMPLATES (LONG PRESS TO EDIT)', customTypes.length)}
                        <View style={styles.gridWrap}>{customTypes.map(renderCard)}</View>
                     </View>
                  )}
               </>
            )}
        </ScrollView>

        {/* ➕ Professional Extended FAB */}
        {!isSelectionMode && !activeCategory && !isSearching && (
           <Pressable 
             onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); navigation.navigate('CreateType'); }} 
             style={({ pressed }) => [
               styles.extendedFab, 
               { backgroundColor: primaryColor, bottom: Math.max(insets.bottom, 16) + 14 }, 
               pressed && { transform: [{ scale: 0.96 }] }
             ]}
           >
             <Feather name="plus" size={20} color="#FFFFFF" style={{ marginRight: 8 }} />
             <Text style={styles.fabText}>Custom Template</Text>
           </Pressable>
        )}

        {/* Delete Warning Modal */}
        <Modal visible={showDeleteModal} transparent animationType="fade" onRequestClose={() => setShowDeleteModal(false)}>
          <View style={styles.modalOverlayCenter}>
            <View style={[styles.deleteModalBox, { backgroundColor: isDark ? themeColors.card : '#FFFFFF' }]}>
              <View style={styles.deleteWarningIcon}><Feather name="alert-triangle" size={28} color="#EF4444" /></View>
              <Text style={[styles.deleteTitle, { color: isDark ? '#FFF' : '#1A1A1A' }]}>Delete {selectedIds.length} {selectedIds.length > 1 ? 'Templates' : 'Template'}?</Text>
              <Text style={styles.deleteDesc}>Vault entries using this template will remain safe, but the template shortcut will be removed.</Text>
              <View style={styles.deleteModalActions}>
                <TouchableOpacity style={[styles.cancelModalBtn, { backgroundColor: isDark ? themeColors.inputBg : '#F3F4F6' }]} onPress={() => setShowDeleteModal(false)}><Text style={[styles.cancelModalText, { color: isDark ? '#FFF' : '#4B5563' }]}>Cancel</Text></TouchableOpacity>
                <TouchableOpacity style={styles.confirmDeleteBtn} onPress={confirmDelete}><Text style={styles.confirmDeleteText}>Delete</Text></TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>

      </View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  safeArea: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, height: 56 },
  backBtn: { width: 40, height: 40, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '800', letterSpacing: -0.3 },
  selectionHeader: { borderBottomWidth: 1 },
  selectionTitle: { fontSize: 18, fontWeight: '700' },
  selectionActions: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  actionBtn: { padding: 4 },
  searchContainer: { paddingHorizontal: 16, paddingVertical: 10 },
  searchBox: { flexDirection: 'row', alignItems: 'center', height: 48, borderRadius: 14, paddingHorizontal: 16, borderWidth: 1 },
  searchInput: { flex: 1, fontSize: 15, fontWeight: '500', height: '100%' },
  
  scrollContent: { paddingHorizontal: 16, paddingTop: 4 },
  sectionHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, paddingHorizontal: 2 },
  sectionIconBadge: { width: 22, height: 22, borderRadius: 7, justifyContent: 'center', alignItems: 'center', marginRight: 8 },
  sectionTitle: { fontSize: 11.5, fontWeight: '800', letterSpacing: 0.8 },
  gridWrap: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 14 },
  
  typeBox: { width: BOX_WIDTH, height: 104, borderRadius: 20, padding: 14, justifyContent: 'space-between' },
  cardHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  iconBox: { width: 38, height: 38, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  countPill: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8, marginRight: 4 },
  checkbox: { position: 'absolute', top: 12, right: 12, width: 20, height: 20, borderRadius: 6, borderWidth: 2, borderColor: '#D1D5DB', justifyContent: 'center', alignItems: 'center', zIndex: 10 },
  typeName: { fontSize: 15, fontWeight: '800', marginBottom: 2 },
  typeSub: { fontSize: 12, fontWeight: '500' },
  
  emptySearchBox: { alignItems: 'center', justifyContent: 'center', paddingVertical: 50, paddingHorizontal: 24 },
  emptyIconCircle: { width: 60, height: 60, borderRadius: 30, justifyContent: 'center', alignItems: 'center', marginBottom: 14 },

  extendedFab: { position: 'absolute', right: 20, height: 54, paddingHorizontal: 22, borderRadius: 27, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.25, shadowRadius: 12, elevation: 8 },
  fabText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },

  modalOverlayCenter: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', padding: 24 },
  deleteModalBox: { width: '100%', borderRadius: 24, padding: 24, alignItems: 'center' },
  deleteWarningIcon: { width: 56, height: 56, borderRadius: 28, backgroundColor: '#FEF2F2', justifyContent: 'center', alignItems: 'center', marginBottom: 16 },
  deleteTitle: { fontSize: 18, fontWeight: '800', marginBottom: 8, textAlign: 'center' },
  deleteDesc: { fontSize: 14, color: '#6B7280', textAlign: 'center', marginBottom: 24, lineHeight: 20 },
  deleteModalActions: { flexDirection: 'row', gap: 12, width: '100%' },
  cancelModalBtn: { flex: 1, height: 50, borderRadius: 14, justifyContent: 'center', alignItems: 'center' },
  cancelModalText: { fontSize: 16, fontWeight: '700' },
  confirmDeleteBtn: { flex: 1, height: 50, borderRadius: 14, backgroundColor: '#EF4444', justifyContent: 'center', alignItems: 'center' },
  confirmDeleteText: { fontSize: 16, fontWeight: '800', color: '#FFF' }
});