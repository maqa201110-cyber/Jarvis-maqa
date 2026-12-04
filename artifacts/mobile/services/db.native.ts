import * as SQLite from 'expo-sqlite';
import {
  clearMessages as clearMemoryMessages,
  getSetting as getMemorySetting,
  listMessages as listMemoryMessages,
  listNotes as listMemoryNotes,
  listUpcomingReminders as listMemoryReminders,
  rememberMessage,
  rememberNote,
  rememberReminder,
  removeMessage as removeMemoryMessage,
  removeNote as removeMemoryNote,
  removeReminder as removeMemoryReminder,
  setSetting as setMemorySetting,
  type ChatMessage,
  type MessageRole,
  type NoteEntry,
  type ReminderEntry,
} from './db.shared';
import { createId } from './db.shared';

export type { ChatMessage, MessageRole, NoteEntry, ReminderEntry } from './db.shared';

let databasePromise: Promise<SQLite.SQLiteDatabase> | null = null;
let databaseUnavailable = false;

export async function getStorageMode(): Promise<'memory' | 'sqlite'> {
  return withDatabase(
    async () => 'sqlite' as const,
    async () => 'memory' as const,
  );
}

async function openDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (!databasePromise) {
    databasePromise = (async () => {
      const database = await SQLite.openDatabaseAsync('jarvis-memory.db');
      const messageColumns = await database.getAllAsync<{ name: string }>(
        'PRAGMA table_info(messages)',
      );
      const hasLegacyMessageSchema =
        messageColumns.length > 0 &&
        !messageColumns.some((column) => column.name === 'text') &&
        messageColumns.some((column) => column.name === 'content');

      if (hasLegacyMessageSchema) {
        await database.execAsync('ALTER TABLE messages RENAME TO messages_legacy_v1;');
      }

      await database.execAsync(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS messages (
          id TEXT PRIMARY KEY NOT NULL,
          role TEXT NOT NULL,
          text TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS notes (
          id TEXT PRIMARY KEY NOT NULL,
          text TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS reminders (
          id TEXT PRIMARY KEY NOT NULL,
          text TEXT NOT NULL,
          fire_at TEXT NOT NULL,
          notification_id TEXT,
          done INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS settings (
          key TEXT PRIMARY KEY NOT NULL,
          value TEXT NOT NULL
        );
      `);

      if (hasLegacyMessageSchema) {
        await database.execAsync(`
          INSERT OR IGNORE INTO messages (id, role, text, created_at)
          SELECT id, role, content, createdAt FROM messages_legacy_v1;
        `);
      }

      const legacyMemoryTable = await database.getFirstAsync<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'memories'",
      );
      if (legacyMemoryTable) {
        await database.execAsync(`
          INSERT OR IGNORE INTO notes (id, text, created_at)
          SELECT id, body, createdAt FROM memories WHERE type = 'note';
          INSERT OR IGNORE INTO reminders (id, text, fire_at, notification_id, done)
          SELECT id, body, scheduledAt, notificationId, 0
          FROM memories
          WHERE type IN ('reminder', 'alarm') AND scheduledAt IS NOT NULL;
        `);
      }

      return database;
    })();
  }
  return databasePromise;
}

async function withDatabase<T>(
  operation: (database: SQLite.SQLiteDatabase) => Promise<T>,
  fallback: () => Promise<T>,
): Promise<T> {
  if (databaseUnavailable) return fallback();
  try {
    return await operation(await openDatabase());
  } catch {
    databaseUnavailable = true;
    databasePromise = null;
    return fallback();
  }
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
  return withDatabase(
    async (database) => {
      await database.runAsync(
        'INSERT INTO messages (id, role, text, created_at) VALUES (?, ?, ?, ?)',
        message.id,
        message.role,
        message.content,
        message.createdAt,
      );
      return message;
    },
    async () => rememberMessage(message),
  );
}

export async function listMessages(limit = 50): Promise<ChatMessage[]> {
  return withDatabase(
    async (database) => {
      const rows = await database.getAllAsync<ChatMessage>(
        'SELECT id, role, text AS content, created_at AS createdAt FROM messages ORDER BY created_at DESC LIMIT ?',
        limit,
      );
      return rows.reverse();
    },
    () => listMemoryMessages(limit),
  );
}

export async function clearMessages(): Promise<void> {
  return withDatabase(
    async (database) => {
      await database.runAsync('DELETE FROM messages');
    },
    clearMemoryMessages,
  );
}

export async function removeMessage(id: string): Promise<boolean> {
  return withDatabase(
    async (database) => {
      const found = await database.getFirstAsync<{ id: string }>(
        'SELECT id FROM messages WHERE id = ?',
        id,
      );
      if (!found) return false;
      await database.runAsync('DELETE FROM messages WHERE id = ?', id);
      return true;
    },
    () => removeMemoryMessage(id),
  );
}

export async function createNote(text: string): Promise<NoteEntry> {
  const note: NoteEntry = { id: createId(), text, createdAt: new Date().toISOString() };
  return withDatabase(
    async (database) => {
      await database.runAsync(
        'INSERT INTO notes (id, text, created_at) VALUES (?, ?, ?)',
        note.id,
        note.text,
        note.createdAt,
      );
      return note;
    },
    async () => rememberNote(note),
  );
}

export async function listNotes(): Promise<NoteEntry[]> {
  return withDatabase(
    async (database) =>
      database.getAllAsync<NoteEntry>(
        'SELECT id, text, created_at AS createdAt FROM notes ORDER BY created_at DESC',
      ),
    listMemoryNotes,
  );
}

export async function removeNote(id: string): Promise<boolean> {
  return withDatabase(
    async (database) => {
      const found = await database.getFirstAsync<{ id: string }>(
        'SELECT id FROM notes WHERE id = ?',
        id,
      );
      if (!found) return false;
      await database.runAsync('DELETE FROM notes WHERE id = ?', id);
      return true;
    },
    () => removeMemoryNote(id),
  );
}

export async function createReminder(
  reminder: Omit<ReminderEntry, 'id' | 'done'>,
): Promise<ReminderEntry> {
  const entry: ReminderEntry = { ...reminder, id: createId(), done: false };
  return withDatabase(
    async (database) => {
      await database.runAsync(
        'INSERT INTO reminders (id, text, fire_at, notification_id, done) VALUES (?, ?, ?, ?, 0)',
        entry.id,
        entry.text,
        entry.fireAt,
        entry.notificationId,
      );
      return entry;
    },
    async () => rememberReminder(entry),
  );
}

export async function listUpcomingReminders(): Promise<ReminderEntry[]> {
  return withDatabase(
    async (database) => {
      const rows = await database.getAllAsync<
        Omit<ReminderEntry, 'done'> & { done: number }
      >(
        'SELECT id, text, fire_at AS fireAt, notification_id AS notificationId, done FROM reminders WHERE done = 0 AND fire_at >= ? ORDER BY fire_at ASC',
        new Date().toISOString(),
      );
      return rows.map((row) => ({ ...row, done: row.done !== 0 }));
    },
    listMemoryReminders,
  );
}

export async function removeReminder(id: string): Promise<void> {
  return withDatabase(
    async (database) => {
      await database.runAsync('DELETE FROM reminders WHERE id = ?', id);
    },
    () => removeMemoryReminder(id),
  );
}

export async function getSetting(key: string): Promise<string | null> {
  return withDatabase(
    async (database) => {
      const row = await database.getFirstAsync<{ value: string }>(
        'SELECT value FROM settings WHERE key = ?',
        key,
      );
      return row?.value ?? null;
    },
    () => getMemorySetting(key),
  );
}

export async function setSetting(key: string, value: string): Promise<void> {
  return withDatabase(
    async (database) => {
      await database.runAsync(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        key,
        value,
      );
    },
    () => setMemorySetting(key, value),
  );
}
