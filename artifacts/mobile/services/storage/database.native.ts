import * as SQLite from 'expo-sqlite';
import type {
  ChatMessage,
  MemoryEntry,
  MemoryType,
  MessageRole,
} from './database.shared';
import { createId } from './database.shared';

export type { ChatMessage, MemoryEntry, MemoryType, MessageRole } from './database.shared';

let databasePromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (!databasePromise) {
    databasePromise = (async () => {
      const database = await SQLite.openDatabaseAsync('jarvis-memory.db');
      await database.execAsync(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS messages (
          id TEXT PRIMARY KEY NOT NULL,
          role TEXT NOT NULL,
          content TEXT NOT NULL,
          createdAt TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS memories (
          id TEXT PRIMARY KEY NOT NULL,
          type TEXT NOT NULL,
          title TEXT NOT NULL,
          body TEXT NOT NULL,
          scheduledAt TEXT,
          notificationId TEXT,
          createdAt TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS settings (
          key TEXT PRIMARY KEY NOT NULL,
          value TEXT NOT NULL
        );
      `);
      return database;
    })();
  }
  return databasePromise;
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
  const database = await getDatabase();
  await database.runAsync(
    'INSERT INTO messages (id, role, content, createdAt) VALUES (?, ?, ?, ?)',
    message.id,
    message.role,
    message.content,
    message.createdAt,
  );
  return message;
}

export async function listMessages(limit = 100): Promise<ChatMessage[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<ChatMessage>(
    'SELECT id, role, content, createdAt FROM messages ORDER BY createdAt DESC LIMIT ?',
    limit,
  );
  return rows.reverse();
}

export async function createMemory(
  entry: Omit<MemoryEntry, 'id' | 'createdAt'>,
): Promise<MemoryEntry> {
  const memory: MemoryEntry = {
    ...entry,
    id: createId(),
    createdAt: new Date().toISOString(),
  };
  const database = await getDatabase();
  await database.runAsync(
    `INSERT INTO memories
      (id, type, title, body, scheduledAt, notificationId, createdAt)
      VALUES (?, ?, ?, ?, ?, ?, ?)`,
    memory.id,
    memory.type,
    memory.title,
    memory.body,
    memory.scheduledAt,
    memory.notificationId,
    memory.createdAt,
  );
  return memory;
}

export async function listMemories(): Promise<MemoryEntry[]> {
  const database = await getDatabase();
  return database.getAllAsync<MemoryEntry>(
    'SELECT id, type, title, body, scheduledAt, notificationId, createdAt FROM memories ORDER BY createdAt DESC',
  );
}

export async function removeMemory(id: string): Promise<void> {
  const database = await getDatabase();
  await database.runAsync('DELETE FROM memories WHERE id = ?', id);
}

export async function getSetting(key: string): Promise<string | null> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<{ value: string }>(
    'SELECT value FROM settings WHERE key = ?',
    key,
  );
  return row?.value ?? null;
}

export async function setSetting(key: string, value: string): Promise<void> {
  const database = await getDatabase();
  await database.runAsync(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key,
    value,
  );
}
