// File: src/navigation/AppNavigator.js
import React, { useContext } from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

import { ThemeContext } from '../ThemeContext';

import LockScreen from '../screens/LockScreen';
import MainDashboard from '../screens/MainDashboard'; 
import VaultScreen from '../screens/VaultScreen';
import FilesScreen from '../screens/FilesScreen'; 
import ScanScreen from '../screens/ScanScreen'; 
import ToolsScreen from '../screens/ToolsScreen'; 
import SelectTypeScreen from '../screens/SelectTypeScreen';
import FormScreen from '../screens/FormScreen';
import EntryDetailScreen from '../screens/EntryDetailScreen';
import CreateTypeScreen from '../screens/CreateTypeScreen';
import SettingsScreen from '../screens/SettingsScreen';   
import DeveloperScreen from '../screens/DeveloperScreen'; 
import EmailSetupScreen from '../screens/EmailSetupScreen'; 
import RecoveryScreen from '../screens/RecoveryScreen'; 
import ActivityLogScreen from '../screens/ActivityLogScreen';
import PreferredActionsScreen from '../screens/PreferredActionsScreen';

const Stack = createNativeStackNavigator();

export default function AppNavigator() {
  const { isDark } = useContext(ThemeContext);

  // 🚀 ULTRA-SMOOTH, LAG-FREE CONFIGURATION
  const screenConfig = {
    headerShown: false,
    gestureEnabled: true, 
    animation: 'default',
    // 🔥 FIX: Prevents white flash during screen transitions
    contentStyle: { backgroundColor: isDark ? '#020617' : '#FFFFFF' } 
  };

  return (
    <Stack.Navigator initialRouteName="Lock" screenOptions={screenConfig}>
      {/* Auth & Main Screens (Smooth fade ensures no jerky movement) */}
      <Stack.Screen name="Lock" component={LockScreen} options={{ animation: 'fade' }} />
      <Stack.Screen name="MainDashboard" component={MainDashboard} options={{ animation: 'fade' }} />
      
      {/* Primary Features */}
      <Stack.Screen name="Vault" component={VaultScreen} />
      <Stack.Screen name="FilesScreen" component={FilesScreen} />
      <Stack.Screen name="ScanScreen" component={ScanScreen} />
      <Stack.Screen name="ToolsScreen" component={ToolsScreen} />
      
      {/* 🚀 Natural aur smooth tareeqe se open/close hone wali screens */}
      <Stack.Screen name="SelectType" component={SelectTypeScreen} />
      <Stack.Screen name="Form" component={FormScreen} />
      <Stack.Screen name="EntryDetail" component={EntryDetailScreen} />
      <Stack.Screen name="CreateType" component={CreateTypeScreen} />
      
      {/* Settings & Configs */}
      <Stack.Screen name="Settings" component={SettingsScreen} />
      <Stack.Screen name="Developer" component={DeveloperScreen} />
      <Stack.Screen name="EmailSetup" component={EmailSetupScreen} />
      <Stack.Screen name="Recovery" component={RecoveryScreen} />
      <Stack.Screen name="ActivityLog" component={ActivityLogScreen} />
      <Stack.Screen name="PreferredActions" component={PreferredActionsScreen} />
    </Stack.Navigator>
  );
}
