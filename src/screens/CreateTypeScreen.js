// File: src/screens/CreateTypeScreen.js
import React, { useState, useEffect, useContext } from 'react';
import { 
  View, Text, StyleSheet, TextInput, TouchableOpacity, 
  ScrollView, Platform, Alert, KeyboardAvoidingView, Pressable, ActivityIndicator, Keyboard
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';

import { saveCustomTypes, getCustomTypes, logActivity } from '../utils/storage';
import { ThemeContext } from '../ThemeContext';

const ICON_OPTIONS = [
  'layers', 'key', 'credit-card', 'briefcase', 'globe', 'shield', 
  'award', 'cpu', 'heart', 'book', 'lock', 'star'
];

const QUICK_FIELD_SUGGESTIONS = [
  'Username', 'Password', 'PIN', 'Account Number', 'ID Number', 
  'Phone Number', 'Email', 'Date of Birth', 'Expiry Date', 'Website URL'
];

const RESERVED_NAMES = [
  'login', 'card', 'bank', 'notes', 'wi-fi', 'mail', 'identity', 'identity documents',
  'utility', 'utility bills', 'vehicle', 'insurance', 'medical', 'medical information',
  'medicines', 'certificates', 'student', 'student information', 'passport', 'travel', 'travel documents'
];

export default function CreateTypeScreen({ route, navigation }) {
  const { themeColors, isDark } = useContext(ThemeContext);
  const primaryColor = themeColors?.primary || '#6C5CE7';
  const { editTypeData, initialName = '' } = route.params || {};

  const [typeName, setTypeName] = useState(initialName);
  const [selectedIcon, setSelectedIcon] = useState('layers');
  const [fields, setFields] = useState([{ id: `c_${Date.now()}`, label: '' }]);
  
  const [focusedField, setFocusedField] = useState(null);
  const [saveState, setSaveState] = useState('idle');

  useEffect(() => {
    if (editTypeData) {
      setTypeName(editTypeData.name || '');
      setSelectedIcon(editTypeData.icon || 'layers');
      if (editTypeData.fields && editTypeData.fields.length > 0) {
        setFields(editTypeData.fields.map((f, i) => ({ id: f.id || `c_${i}_${Date.now()}`, label: f.label })));
      }
    }
  }, [editTypeData]);

  // 🚀 VALIDATION FIX: Valid if template name + at least 1 non-empty field exists
  const validFieldCount = fields.filter(f => (f.label || '').trim().length > 0).length;
  const isFormValid = typeName.trim().length > 0 && validFieldCount > 0;

  const handleAddField = (presetLabel = '') => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (presetLabel) {
      // Agar pehla field khali hai toh usi me bhar do, warna naya jodo
      const emptyIdx = fields.findIndex(f => !f.label.trim());
      if (emptyIdx !== -1) {
        setFields(fields.map((f, idx) => idx === emptyIdx ? { ...f, label: presetLabel } : f));
        return;
      }
    }
    setFields([...fields, { id: `c_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`, label: presetLabel }]);
  };

  const handleRemoveField = (id) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setFields(fields.filter(f => f.id !== id));
  };

  const handleMoveField = (index, direction) => {
    const newFields = [...fields];
    const targetIdx = direction === 'up' ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= newFields.length) return;
    Haptics.selectionAsync();
    [newFields[index], newFields[targetIdx]] = [newFields[targetIdx], newFields[index]];
    setFields(newFields);
  };

  const updateField = (id, text) => {
    setFields(fields.map(f => f.id === id ? { ...f, label: text } : f));
  };

  const performSave = async () => {
    if (!isFormValid || saveState !== 'idle') return;

    const cleanTypeName = typeName.trim();
    if (RESERVED_NAMES.includes(cleanTypeName.toLowerCase())) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      Alert.alert("Reserved Name", `"${cleanTypeName}" is already a built-in template. Please choose a different name.`);
      return;
    }

    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    setSaveState('loading');
    Keyboard.dismiss(); 

    try {
      const existingTypes = await getCustomTypes() || [];
      const isDuplicate = existingTypes.some(
        t => t.name.toLowerCase() === cleanTypeName.toLowerCase() && t.id !== (editTypeData ? editTypeData.id : '')
      );
      
      if (isDuplicate) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        Alert.alert("Already Exists", `A custom template named "${cleanTypeName}" already exists.`);
        setSaveState('idle'); 
        return;
      }

      const validFields = fields
        .filter(f => f.label.trim() !== '')
        .map((f, index) => ({
          id: f.id || `c${index + 1}`,
          label: f.label.trim(),
          placeholder: `Enter ${f.label.trim().toLowerCase()}`
        }));

      const customTypeObj = {
        id: editTypeData ? editTypeData.id : Date.now().toString(), 
        name: cleanTypeName, 
        subtitle: `${validFields.length} Custom Field${validFields.length > 1 ? 's' : ''}`, 
        sub: `${validFields.length} Custom Field${validFields.length > 1 ? 's' : ''}`,
        icon: selectedIcon, 
        isCustom: true, 
        fields: validFields
      };

      if (editTypeData) {
        const updatedTypes = existingTypes.map(t => t.id === editTypeData.id ? customTypeObj : t);
        await saveCustomTypes(updatedTypes); 
        await logActivity('Vault', 'CUSTOM_TYPE_EDITED', `Custom template "${cleanTypeName}" was updated.`, 'WORKFLOW');
        
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        setSaveState('success'); 
        setTimeout(() => navigation.goBack(), 500); 
      } else {
        const updatedTypes = [...existingTypes, customTypeObj];
        await saveCustomTypes(updatedTypes); 
        await logActivity('Vault', 'CUSTOM_TYPE_CREATED', `Created new custom template "${cleanTypeName}" with ${validFields.length} fields.`, 'WORKFLOW');

        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        setSaveState('success');
        
        setTimeout(() => { 
          navigation.replace('Form', { type: customTypeObj.name, customFields: customTypeObj.fields }); 
        }, 500);
      }
    } catch (error) {
      setSaveState('idle'); 
      Alert.alert('Error', error.message || 'Failed to save custom template.');
    }
  };

  const gradientColors = saveState === 'success' 
    ? ['#10B981', '#059669'] 
    : (themeColors?.primaryGradient || [primaryColor, primaryColor]);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: isDark ? themeColors.background : '#FFFFFF' }]}>
      <View style={styles.header}>
        <Pressable onPress={() => navigation.goBack()} style={({pressed}) => [styles.backBtn, { backgroundColor: isDark ? themeColors.card : '#F3F4F8' }, pressed && {opacity: 0.7}]}>
          <Feather name="arrow-left" size={20} color={isDark ? themeColors.textDark : '#111827'} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: isDark ? themeColors.textDark : '#111827' }]}>
          {editTypeData ? 'Edit Template' : 'New Custom Template'}
        </Text>
        <View style={{ width: 40 }} />
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          
          <Text style={[styles.infoText, { color: themeColors.textLight }]}>
            Design your own secure template. Pick an icon, name your template, and add custom fields.
          </Text>
          
          <Text style={[styles.sectionTitle, { color: primaryColor }]}>Template Name</Text>
          <View style={[
            styles.inputWrapper, 
            { backgroundColor: isDark ? themeColors.inputBg : '#F9FAFB', borderColor: isDark ? themeColors.inputBorder : '#E5E7EB' }, 
            focusedField === 'type' && { borderColor: primaryColor, backgroundColor: isDark ? themeColors.card : '#FFFFFF' }
          ]}>
            <View style={[styles.inlineIconPreview, { backgroundColor: primaryColor + '18' }]}>
              <Feather name={selectedIcon} size={18} color={primaryColor} />
            </View>
            <TextInput 
              style={[styles.input, { color: isDark ? themeColors.textDark : '#111827', fontSize: 16 }]} 
              placeholder="e.g. Crypto Wallet, Gym Pass, Locker" 
              placeholderTextColor="#9CA3AF" 
              value={typeName} 
              onChangeText={setTypeName} 
              autoCapitalize="words" 
              onFocus={() => { Haptics.selectionAsync(); setFocusedField('type'); }} 
              onBlur={() => setFocusedField(null)} 
            />
          </View>

          <Text style={[styles.sectionTitle, { color: primaryColor, marginTop: 22 }]}>Choose Icon</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingBottom: 4 }}>
            {ICON_OPTIONS.map((iconName) => {
              const isSelected = selectedIcon === iconName;
              return (
                <TouchableOpacity
                  key={iconName}
                  onPress={() => { Haptics.selectionAsync(); setSelectedIcon(iconName); }}
                  style={[
                    styles.iconOptionBox,
                    { backgroundColor: isDark ? themeColors.inputBg : '#F3F4F6', borderColor: isSelected ? primaryColor : 'transparent' },
                    isSelected && { backgroundColor: primaryColor + '18' }
                  ]}
                >
                  <Feather name={iconName} size={20} color={isSelected ? primaryColor : (isDark ? '#94A3B8' : '#64748B')} />
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 24, marginBottom: 10 }}>
            <Text style={[styles.sectionTitle, { color: primaryColor, marginBottom: 0 }]}>Template Fields ({validFieldCount})</Text>
            <Text style={{ fontSize: 11, color: '#94A3B8', fontWeight: '600' }}>Tap chips below to quick-add</Text>
          </View>

          {/* ⚡ Quick Field Suggestion Chips */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, marginBottom: 16 }}>
            {QUICK_FIELD_SUGGESTIONS.map((chip) => (
              <TouchableOpacity
                key={chip}
                onPress={() => handleAddField(chip)}
                style={[styles.suggestionChip, { backgroundColor: isDark ? '#1E293B' : '#F1F5F9', borderColor: isDark ? '#334155' : '#E2E8F0' }]}
              >
                <Feather name="plus" size={12} color={primaryColor} style={{ marginRight: 4 }} />
                <Text style={{ fontSize: 12, fontWeight: '700', color: isDark ? '#E2E8F0' : '#334155' }}>{chip}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
          
          {fields.map((field, index) => (
            <View key={field.id} style={styles.dynamicFieldBox}>
              <View style={[
                styles.inputWrapper, 
                { flex: 1, backgroundColor: isDark ? themeColors.inputBg : '#F9FAFB', borderColor: isDark ? themeColors.inputBorder : '#E5E7EB' }, 
                focusedField === field.id && { borderColor: primaryColor, backgroundColor: isDark ? themeColors.card : '#FFFFFF' }
              ]}>
                <Text style={{ fontSize: 12, fontWeight: '800', color: '#94A3B8', marginRight: 10 }}>{index + 1}.</Text>
                <TextInput 
                  style={[styles.input, { color: isDark ? themeColors.textDark : '#111827' }]} 
                  placeholder="Field Name (e.g. Secret Key, PIN) *" 
                  placeholderTextColor="#9CA3AF" 
                  value={field.label} 
                  onChangeText={(text) => updateField(field.id, text)} 
                  autoCapitalize="words" 
                  onFocus={() => { Haptics.selectionAsync(); setFocusedField(field.id); }} 
                  onBlur={() => setFocusedField(null)} 
                />
                {fields.length > 1 && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <TouchableOpacity onPress={() => handleMoveField(index, 'up')} disabled={index === 0} style={{ padding: 4, opacity: index === 0 ? 0.25 : 1 }}>
                      <Feather name="arrow-up" size={16} color={isDark ? '#94A3B8' : '#64748B'} />
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => handleMoveField(index, 'down')} disabled={index === fields.length - 1} style={{ padding: 4, opacity: index === fields.length - 1 ? 0.25 : 1 }}>
                      <Feather name="arrow-down" size={16} color={isDark ? '#94A3B8' : '#64748B'} />
                    </TouchableOpacity>
                  </View>
                )}
              </View>
              {fields.length > 1 && (
                <TouchableOpacity onPress={() => handleRemoveField(field.id)} style={styles.deleteBtn}>
                  <View style={styles.deleteIconBg}>
                    <Feather name="trash-2" size={17} color="#EF4444" />
                  </View>
                </TouchableOpacity>
              )}
            </View>
          ))}

          <TouchableOpacity activeOpacity={0.7} onPress={() => handleAddField('')} style={styles.addFieldBtn}>
            <View style={[styles.iconBoxStatic, { backgroundColor: primaryColor + '18' }]}>
              <Feather name="plus" size={18} color={primaryColor} />
            </View>
            <Text style={[styles.addFieldText, { color: primaryColor }]}>Add Blank Field</Text>
          </TouchableOpacity>

          <Pressable 
            disabled={!isFormValid || saveState !== 'idle'} 
            activeOpacity={0.9} 
            onPress={performSave} 
            style={({ pressed }) => [styles.btnWrapper, pressed && { transform: [{ scale: 0.98 }] }]}
          >
            {isFormValid ? (
              <LinearGradient 
                colors={gradientColors} 
                start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                style={styles.primaryBtn}
              >
                {saveState === 'loading' ? <ActivityIndicator color="#FFF" /> : (
                  <Text style={styles.primaryBtnText}>
                    {saveState === 'success' ? '✔ Template Saved' : (editTypeData ? 'Update Template' : 'Save & Continue')}
                  </Text>
                )}
              </LinearGradient>
            ) : (
              <View style={[styles.primaryBtn, { backgroundColor: isDark ? themeColors.inputBg : '#E5E7EB', elevation: 0, shadowOpacity: 0 }]}>
                <Text style={[styles.primaryBtnText, { color: isDark ? themeColors.textLight : '#9CA3AF' }]}>
                  {editTypeData ? 'Update Template' : 'Save & Continue'}
                </Text>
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
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, height: 56 },
  backBtn: { width: 40, height: 40, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  headerTitle: { fontSize: 19, fontWeight: '800' },
  scrollContent: { paddingHorizontal: 20, paddingBottom: 160, paddingTop: 10 },
  infoText: { fontSize: 13.5, lineHeight: 20, marginBottom: 20, fontWeight: '500' },
  sectionTitle: { fontSize: 12, fontWeight: '800', letterSpacing: 1, marginBottom: 10, marginLeft: 2, textTransform: 'uppercase' },
  inputWrapper: { flexDirection: 'row', alignItems: 'center', height: 56, borderRadius: 16, paddingHorizontal: 14, borderWidth: 1.5 },
  inlineIconPreview: { width: 34, height: 34, borderRadius: 10, justifyContent: 'center', alignItems: 'center', marginRight: 10 },
  input: { flex: 1, fontSize: 15, fontWeight: '600', height: '100%' },
  
  iconOptionBox: { width: 46, height: 46, borderRadius: 14, borderWidth: 1.5, justifyContent: 'center', alignItems: 'center' },
  suggestionChip: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 100, borderWidth: 1 },

  dynamicFieldBox: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  deleteBtn: { width: 44, height: 56, justifyContent: 'center', alignItems: 'flex-end' },
  deleteIconBg: { width: 36, height: 36, borderRadius: 12, backgroundColor: 'rgba(239, 68, 68, 0.1)', justifyContent: 'center', alignItems: 'center' },
  
  addFieldBtn: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', paddingVertical: 10, marginTop: 4 },
  iconBoxStatic: { width: 34, height: 34, borderRadius: 10, justifyContent: 'center', alignItems: 'center', marginRight: 10 },
  addFieldText: { fontWeight: '800', fontSize: 14 },
  
  btnWrapper: { marginTop: 32 },
  primaryBtn: { height: 56, borderRadius: 18, justifyContent: 'center', alignItems: 'center', shadowColor: '#6C5CE7', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.3, shadowRadius: 12, elevation: 8 },
  primaryBtnText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800', letterSpacing: 0.4 }
});
