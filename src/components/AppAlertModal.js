import React, { useState, useEffect, useContext } from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { ThemeContext } from '../ThemeContext';

let alertHandler = null;

export const showAppAlert = (title, message = '', buttons = [{ text: 'OK' }]) => {
  if (alertHandler) {
    alertHandler({ visible: true, title, message, buttons });
  }
};

export default function AppAlertModal() {
  const { isDark, themeColors } = useContext(ThemeContext);
  const primary = themeColors?.primary || '#6C5CE7';
  const [state, setState] = useState({ visible: false, title: '', message: '', buttons: [] });

  useEffect(() => {
    alertHandler = setState;
    return () => { alertHandler = null; };
  }, []);

  if (!state.visible) return null;

  const btns = state.buttons && state.buttons.length > 0 ? state.buttons : [{ text: 'OK' }];
  const isError = /error|fail|conflict|invalid|wipe|delete|destroy/i.test(state.title || '');

  const handlePress = (btn) => {
    setState(prev => ({ ...prev, visible: false }));
    if (typeof btn?.onPress === 'function') {
      setTimeout(() => btn.onPress(), 120);
    }
  };

  return (
    <Modal visible={state.visible} transparent animationType="fade" statusBarTranslucent>
      <View style={styles.overlay}>
        <View style={[styles.card, {
          backgroundColor: isDark ? '#0F172A' : '#FFFFFF',
          borderColor: isDark ? '#1E293B' : '#E2E8F0',
        }]}>
          <View style={[styles.iconWrap, { backgroundColor: isError ? 'rgba(239,68,68,0.12)' : primary + '18' }]}>
            <Feather name={isError ? 'alert-triangle' : 'info'} size={26} color={isError ? '#EF4444' : primary} />
          </View>
          <Text style={[styles.title, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>{state.title}</Text>
          {!!state.message && (
            <Text style={[styles.msg, { color: isDark ? '#94A3B8' : '#64748B' }]}>{state.message}</Text>
          )}
          <View style={[styles.btnRow, btns.length > 2 && { flexDirection: 'column' }]}>
            {btns.map((btn, idx) => {
              const isCancel = btn.style === 'cancel';
              const isDestructive = btn.style === 'destructive';
              const bg = isDestructive
                ? '#EF4444'
                : isCancel
                  ? (isDark ? '#1E293B' : '#F1F5F9')
                  : primary;
              const txtColor = isCancel ? (isDark ? '#CBD5E1' : '#475569') : '#FFFFFF';
              return (
                <TouchableOpacity
                  key={idx}
                  activeOpacity={0.85}
                  onPress={() => handlePress(btn)}
                  style={[styles.btn, { backgroundColor: bg }]}
                >
                  <Text style={[styles.btnText, { color: txtColor }]}>{btn.text || 'OK'}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(2, 6, 23, 0.78)', justifyContent: 'center', alignItems: 'center', padding: 24 },
  card: { width: '100%', borderRadius: 28, padding: 24, alignItems: 'center', borderWidth: 1 },
  iconWrap: { width: 58, height: 58, borderRadius: 29, justifyContent: 'center', alignItems: 'center', marginBottom: 16 },
  title: { fontSize: 19, fontWeight: '800', textAlign: 'center', marginBottom: 8 },
  msg: { fontSize: 14, textAlign: 'center', lineHeight: 21, marginBottom: 24 },
  btnRow: { flexDirection: 'row', width: '100%', gap: 10 },
  btn: { flex: 1, height: 50, borderRadius: 16, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12 },
  btnText: { fontSize: 15, fontWeight: '700' },
});
