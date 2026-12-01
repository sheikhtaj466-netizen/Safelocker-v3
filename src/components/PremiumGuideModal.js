// File: src/components/PremiumGuideModal.js
import React, { useEffect, useRef, useState } from 'react';
import { 
    View, Text, StyleSheet, Modal, TouchableOpacity, 
    Animated, ScrollView, Dimensions, Platform 
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

// 🚀 NAYA: Har guide ke hisaab se alag button text aur clean copy
const GUIDE_CONTENT = {
    // 🚀 PREMIUM MINIMALIST GUIDE (For Single File Backup)
    export: {
        title: "Backup Guide",
        subtitle: "Please read these instructions before creating your backup.",
        buttonText: "Start Export",
        sections: [
            {
                title: "Shareable Backup File",
                icon: "file-text",
                bullets: [
                    "SafeLocker will securely pack all your data into a single .slbackup file.",
                    "You can save this file directly to your phone or share it to Google Drive."
                ]
            },
            {
                title: "Keep Your Key Safe",
                icon: "key",
                bullets: [
                    "You MUST remember your Secret Key to restore this backup later.",
                    "SafeLocker cannot recover your data without it."
                ]
            }
        ]
    },
    restore: {
        title: "Restore Guide",
        subtitle: "Please read before restoring your vault.",
        buttonText: "Select Backup Folder",
        sections: [
            {
                title: "Select the Folder",
                icon: "folder",
                bullets: [
                    "Choose your original SafeLocker backup folder.",
                    "Please do not attempt to select individual files inside it."
                ]
            },
            {
                title: "Data Safety",
                icon: "cloud",
                bullets: [
                    "We strongly recommend keeping a secure copy of your backup in Google Drive before you begin."
                ]
            },
            {
                title: "Important",
                icon: "alert-circle",
                bullets: [
                    "SafeLocker will automatically verify your backup.",
                    "Ensure you have enough free storage.",
                    "Do not close the app during the process."
                ]
            }
        ]
    },
    share: {
        title: "Share Backup",
        subtitle: "Follow these steps before sharing your backup.",
        buttonText: "Share Folder",
        sections: [
            {
                title: "Locating Files",
                icon: "search",
                bullets: [
                    "Open your device's native File Manager.",
                    "Locate your SafeLocker backup folder."
                ]
            },
            {
                title: "Sharing Guidelines",
                icon: "share-2",
                bullets: [
                    "Share the complete backup folder entirely.",
                    "Do not share individual encrypted files separately."
                ]
            }
        ]
    }
};

export default function PremiumGuideModal({ 
    visible, 
    onClose, 
    onContinue, 
    type = 'export', 
    isDark, 
    themeColors 
}) {
    const content = GUIDE_CONTENT[type];
    // 🚀 FIX: Default false hi rakha hai taaki user galti se hide na kar de
    
    const opacityAnim = useRef(new Animated.Value(0)).current;
    const scaleAnim = useRef(new Animated.Value(0.95)).current;
    const translateYAnim = useRef(new Animated.Value(20)).current;

    const primaryColor = themeColors?.primary || '#6366F1';
    
    const bgColor = isDark ? 'rgba(15, 23, 42, 0.75)' : 'rgba(255, 255, 255, 0.85)';
    const overlayColor = isDark ? 'rgba(2, 6, 23, 0.6)' : 'rgba(15, 23, 42, 0.4)';
    const borderColor = isDark ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.08)';
    const textColor = isDark ? '#F8FAFC' : '#0F172A';
    const subTextColor = isDark ? '#94A3B8' : '#475569';
    const cardBgColor = isDark ? 'rgba(30, 41, 59, 0.5)' : 'rgba(241, 245, 249, 0.6)';

    useEffect(() => {
        if (visible) {
            Animated.parallel([
                Animated.timing(opacityAnim, { toValue: 1, duration: 250, useNativeDriver: true }),
                Animated.spring(scaleAnim, { toValue: 1, friction: 8, tension: 40, useNativeDriver: true }),
                Animated.spring(translateYAnim, { toValue: 0, friction: 8, tension: 40, useNativeDriver: true })
            ]).start();
        } else {
            Animated.parallel([
                Animated.timing(opacityAnim, { toValue: 0, duration: 200, useNativeDriver: true }),
                Animated.timing(scaleAnim, { toValue: 0.95, duration: 200, useNativeDriver: true }),
                Animated.timing(translateYAnim, { toValue: 20, duration: 200, useNativeDriver: true })
            ]).start();
        }
    }, [visible]);

    if (!visible && opacityAnim._value === 0) return null;

    return (
        <Modal transparent visible={visible} animationType="none" statusBarTranslucent hardwareAccelerated>
            <View style={styles.absoluteContainer}>
                
                <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: overlayColor, opacity: opacityAnim }]}>
                    <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onClose} />
                </Animated.View>

                <Animated.View style={[
                    styles.modalContainer, 
                    { 
                        opacity: opacityAnim,
                        transform: [{ scale: scaleAnim }, { translateY: translateYAnim }],
                        borderColor: borderColor
                    }
                ]}>
                    <BlurView intensity={isDark ? 40 : 60} tint={isDark ? 'dark' : 'light'} style={StyleSheet.absoluteFill} />
                    <View style={[StyleSheet.absoluteFill, { backgroundColor: bgColor }]} />

                    <View style={styles.header}>
                        <Text style={[styles.title, { color: textColor }]}>{content.title}</Text>
                        <Text style={[styles.subtitle, { color: subTextColor }]}>{content.subtitle}</Text>
                    </View>

                    <ScrollView 
                        style={styles.scrollView} 
                        showsVerticalScrollIndicator={false}
                        bounces={false}
                        contentContainerStyle={styles.scrollContent}
                    >
                        {content.sections.map((section, index) => (
                            <View key={index} style={[styles.sectionCard, { backgroundColor: cardBgColor, borderColor: borderColor }]}>
                                <View style={styles.sectionHeader}>
                                    <Feather name={section.icon} size={18} color={primaryColor} style={styles.sectionIcon} />
                                    <Text style={[styles.sectionTitle, { color: textColor }]}>{section.title}</Text>
                                </View>
                                <View style={styles.bulletContainer}>
                                    {section.bullets.map((bullet, bIndex) => (
                                        <View key={bIndex} style={styles.bulletRow}>
                                            <View style={[styles.bulletDot, { backgroundColor: subTextColor }]} />
                                            {/* 🚀 FIX: Force simple readable system font for body text */}
                                            <Text style={[styles.bulletText, { color: subTextColor }]}>{bullet}</Text>
                                        </View>
                                    ))}
                                </View>
                            </View>
                        ))}

                        {/* 🚀 PREMIUM TIP CARD (Only for Export) */}
                        {type === 'export' && (
                            <View style={[styles.tipCard, { backgroundColor: primaryColor + '15', borderColor: primaryColor + '30' }]}>
                                <View style={[styles.tipIconBox, { backgroundColor: primaryColor + '20' }]}>
                                    <Feather name="zap" size={16} color={primaryColor} />
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Text style={[styles.tipTitle, { color: primaryColor }]}>Pro Tip</Text>
                                    <Text style={[styles.tipText, { color: isDark ? '#E2E8F0' : '#334155' }]}>
                                        For future backups, select this exact same folder. SafeLocker will only copy new or modified files, making the process incredibly fast!
                                    </Text>
                                </View>
                            </View>
                        )}
                    </ScrollView>

                    <View style={[styles.footer, { borderTopColor: borderColor }]}>
                        <View style={styles.buttonRow}>
                            <TouchableOpacity style={[styles.button, styles.cancelButton, { backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)' }]} onPress={onClose} activeOpacity={0.7}>
                                <Text style={[styles.buttonText, { color: textColor }]}>Cancel</Text>
                            </TouchableOpacity>
                            <TouchableOpacity style={[styles.button, styles.continueButton, { backgroundColor: primaryColor }]} onPress={() => onContinue()} activeOpacity={0.8}>
                                <Text style={[styles.buttonText, { color: '#FFFFFF' }]} numberOfLines={1} adjustsFontSizeToFit>{content.buttonText}</Text>
                            </TouchableOpacity>
                        </View>
                    </View>

                </Animated.View>
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    absoluteContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 20 },
    modalContainer: { width: '100%', maxHeight: SCREEN_HEIGHT * 0.85, borderRadius: 32, borderWidth: 1, overflow: 'hidden', elevation: 10, shadowColor: '#000', shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.25, shadowRadius: 20 },
    header: { paddingTop: 32, paddingHorizontal: 28, paddingBottom: 20 },
    title: { fontSize: 24, fontWeight: '900', letterSpacing: -0.5, marginBottom: 8 },
    subtitle: { fontSize: 15, lineHeight: 22, fontWeight: '500' },
    scrollView: { maxHeight: SCREEN_HEIGHT * 0.5 },
    scrollContent: { paddingHorizontal: 28, paddingBottom: 16, gap: 14 },
    sectionCard: { borderRadius: 20, padding: 18, borderWidth: 1 },
    sectionHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
    sectionIcon: { marginRight: 10 },
    sectionTitle: { fontSize: 16, fontWeight: '800', letterSpacing: -0.2 },
    bulletContainer: { gap: 10 },
    bulletRow: { flexDirection: 'row', alignItems: 'flex-start' },
    bulletDot: { width: 5, height: 5, borderRadius: 3, marginTop: 7, marginRight: 10, opacity: 0.8 },
    bulletText: { flex: 1, fontSize: 14, lineHeight: 20, fontFamily: Platform.OS === 'ios' ? 'System' : 'sans-serif', fontWeight: '500' }, // Forces clean system font
    tipCard: { flexDirection: 'row', padding: 16, borderRadius: 20, borderWidth: 1, marginTop: 4, alignItems: 'flex-start' },
    tipIconBox: { width: 32, height: 32, borderRadius: 16, justifyContent: 'center', alignItems: 'center', marginRight: 12 },
    tipTitle: { fontSize: 15, fontWeight: '800', marginBottom: 4 },
    tipText: { fontSize: 13, lineHeight: 18, fontFamily: Platform.OS === 'ios' ? 'System' : 'sans-serif', fontWeight: '500' },
    footer: { padding: 24, paddingHorizontal: 28, borderTopWidth: StyleSheet.hairlineWidth },
    checkboxRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 24, alignSelf: 'flex-start' },
    checkbox: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, justifyContent: 'center', alignItems: 'center', marginRight: 12 },
    checkboxText: { fontSize: 14, fontWeight: '600' },
    buttonRow: { flexDirection: 'row', gap: 12 },
    button: { flex: 1, height: 54, borderRadius: 100, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 10 },
    buttonText: { fontSize: 14, fontWeight: '800', letterSpacing: 0.2, textAlign: 'center' }
});
