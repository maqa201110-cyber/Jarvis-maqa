import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Speech from 'expo-speech';

const SPEECH_PREFERENCE_KEY = '@jarvis/speech-enabled';

export async function loadSpeechPreference(): Promise<boolean> {
  return (await AsyncStorage.getItem(SPEECH_PREFERENCE_KEY)) === 'true';
}

export async function saveSpeechPreference(enabled: boolean): Promise<void> {
  await AsyncStorage.setItem(SPEECH_PREFERENCE_KEY, enabled ? 'true' : 'false');
}

export async function hasTurkishSpeechVoice(): Promise<boolean> {
  const voices = await Speech.getAvailableVoicesAsync();
  return voices.some((voice) => /^tr(?:[-_]|$)/i.test(voice.language));
}

export function speakTurkishText(text: string): void {
  if (!text.trim()) return;
  Speech.speak(text, { language: 'tr-TR' });
}

export async function stopSpeaking(): Promise<void> {
  try {
    await Speech.stop();
  } catch {
    // Stop is best-effort when there is no active speech request.
  }
}
