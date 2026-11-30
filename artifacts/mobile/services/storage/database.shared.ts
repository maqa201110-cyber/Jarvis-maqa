import AsyncStorage from '@react-native-async-storage/async-storage';

export type MessageRole = 'user' | 'assistant';
export type MemoryType = 'note' | 'reminder' | 'alarm';

export interface ChatMessage {
  id: string;
  role: MessageRole;
  content: string;
  createdAt: string;
}

export interface MemoryEntry {
  id: string;
  type: MemoryType;
  title: string;
  body: string;
  scheduledAt: string | null;
  notificationId: string | null;
  createdAt: string;
}

export const WEB_KEYS = {
  messages: 'jarvis:messages:v1',
  memories: 'jarvis:memories:v1',
  settings: 'jarvis:settings:v1',
} as const;

export function createId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 11)}`;
}

export async function readWebList<T>(key: string): Promise<T[]> {
  const raw = await AsyncStorage.getItem(key);
  if (raw === null) return [];
  const value: unknown = JSON.parse(raw);
  if (!Array.isArray(value)) {
    throw new Error(`Kaydedilmiş JARVIS verisi okunamadı: ${key}`);
  }
  return value as T[];
}

export async function createMessage(
  role: MessageRole,
  content: string,
): Promise<ChatMessage> {
  const message: ChatMessage = {
    id: createId(),
    role,
    content,
    createdAt: new Date().toISOString(),
  };
  const messages = await readWebList<ChatMessage>(WEB_KEYS.messages);
  await AsyncStorage.setItem(
    WEB_KEYS.messages,
    JSON.stringify([...messages, message].slice(-120)),
  );
  return message;
}

export async function listMessages(limit = 100): Promise<ChatMessage[]> {
  return (await readWebList<ChatMessage>(WEB_KEYS.messages)).slice(-limit);
}

export async function createMemory(
  entry: Omit<MemoryEntry, 'id' | 'createdAt'>,
): Promise<MemoryEntry> {
  const memory: MemoryEntry = {
    ...entry,
    id: createId(),
    createdAt: new Date().toISOString(),
  };
  const memories = await readWebList<MemoryEntry>(WEB_KEYS.memories);
  await AsyncStorage.setItem(
    WEB_KEYS.memories,
    JSON.stringify([memory, ...memories]),
  );
  return memory;
}

export async function listMemories(): Promise<MemoryEntry[]> {
  return readWebList<MemoryEntry>(WEB_KEYS.memories);
}

export async function removeMemory(id: string): Promise<void> {
  const memories = await readWebList<MemoryEntry>(WEB_KEYS.memories);
  await AsyncStorage.setItem(
    WEB_KEYS.memories,
    JSON.stringify(memories.filter((item) => item.id !== id)),
  );
}

export async function getSetting(key: string): Promise<string | null> {
  const raw = await AsyncStorage.getItem(WEB_KEYS.settings);
  if (raw === null) return null;
  const settings: unknown = JSON.parse(raw);
  if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) {
    throw new Error('JARVIS ayarları okunamadı.');
  }
  const value = (settings as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : null;
}

export async function setSetting(key: string, value: string): Promise<void> {
  const raw = await AsyncStorage.getItem(WEB_KEYS.settings);
  const current: unknown = raw === null ? {} : JSON.parse(raw);
  if (typeof current !== 'object' || current === null || Array.isArray(current)) {
    throw new Error('JARVIS ayarları yazılamadı.');
  }
  await AsyncStorage.setItem(
    WEB_KEYS.settings,
    JSON.stringify({ ...(current as Record<string, unknown>), [key]: value }),
  );
}
