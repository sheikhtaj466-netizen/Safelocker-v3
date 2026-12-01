// File: src/utils/mailService.js
import { Platform } from 'react-native';

const API_BASE_URL = 'https://safelockers.sheikhtaj3010.workers.dev';
const APP_API_SECRET = process.env.EXPO_PUBLIC_API_SECRET || '';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const sendPremiumTestMail = async (targetEmail) => {
  const cleanEmail = String(targetEmail || '').trim().toLowerCase();
  if (!EMAIL_REGEX.test(cleanEmail)) {
    return { success: false, message: 'Invalid email address.' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  try {
    // Premium Smart Payload based on your Blueprint
    const payload = {
      email: targetEmail,
      templateData: {
        subject: "SafeLocker Recovery Email Test Successful",
        heading: "Recovery channel verified",
        body: "This is a test message from SafeLocker to confirm that your recovery email is active and able to receive security alerts, verification codes, and recovery instructions.\n\nIf you received this email, your recovery identity is working correctly.\n\nFuture critical actions such as Master PIN reset, emergency wipe authorization, passkey fallback OTP, and secure backup recovery will use this email.",
        statusBadge: "Status: Recovery mail operational",
        footer: "No action is required. This was a manual test initiated from your Settings screen.",
        context: `Triggered from Settings → Test Recovery Mail\nDevice: ${Platform.OS === 'ios' ? 'Apple iOS' : 'Android'} Trusted Device\nTime: ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
      }
    };

    payload.email = cleanEmail;

    const response = await fetch(`${API_BASE_URL}/send-test-mail`, {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/json',
        ...(APP_API_SECRET ? { 'X-SafeLocker-Key': APP_API_SECRET } : {})
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });

    clearTimeout(timer);
    const rawText = await response.text();
    let data = {};
    try { data = JSON.parse(rawText); }
    catch (e) { return { success: false, message: 'Server returned an invalid response.' }; }

    return { success: !!data.success, message: data.message };
    
  } catch (error) {
    clearTimeout(timer);
    return {
      success: false,
      message: error?.name === 'AbortError' ? 'Request timed out. Check your internet.' : 'Network error or backend unreachable.'
    };
  }
};
