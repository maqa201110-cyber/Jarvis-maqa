// Avoid importing expo-sqlite in browser bundles; the shared API uses memory.
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  getSetting as getMemorySetting,
  setSetting as setMemorySetting,
} from './db.shared';

export * from './db.shared';

const SETTINGS_KEY = 'jarvis:settings:v1';

export async function getSetting(key: string): Promise<string | null> {
  try {
    const raw = await AsyncStorage.getItem(SETTINGS_KEY);
    if (!raw) return getMemorySetting(key);
    const settings: unknown = JSON.parse(raw);
    if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) {
      return getMemorySetting(key);
    }
    const value = (settings as Record<string, unknown>)[key];
    return typeof value === 'string' ? value : getMemorySetting(key);
  } catch {
    return getMemorySetting(key);
  }
}

export async function setSetting(key: string, value: string): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(SETTINGS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    const settings =
      typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...settings, [key]: value }));
  } catch {
    await setMemorySetting(key, value);
  }
}
