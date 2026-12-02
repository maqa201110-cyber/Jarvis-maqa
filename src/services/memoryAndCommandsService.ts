import * as IntentLauncher from 'expo-intent-launcher';
import { Linking, Platform } from 'react-native';
import { HardwareSelectionResult } from './hardwareModelSelector';
import { ParsedJarvisCommand } from './localLlmService';

export interface ChatMessageRecord {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt: number;
}

export interface NoteRecord {
  id: number;
  content: string;
  createdAt: number;
}

export interface ReminderRecord {
  id: number;
  title: string;
  createdAt: number;
}

export interface CommandExecutionResult {
  handled: boolean;
  outputText: string;
}

interface SqliteDbLike {
  execAsync?: (sql: string) => Promise<void>;
  runAsync?: (sql: string, params?: unknown[]) => Promise<{ lastInsertRowId?: number }>;
  getAllAsync?: <T>(sql: string, params?: unknown[]) => Promise<T[]>;
}

interface SqliteModuleLike {
  openDatabaseAsync?: (name: string) => Promise<SqliteDbLike>;
}

let dbInstance: SqliteDbLike | null = null;
let initialized = false;

const memoryFallback = {
  messages: [] as ChatMessageRecord[],
  notes: [] as NoteRecord[],
  reminders: [] as ReminderRecord[],
  nextNoteId: 1,
  nextReminderId: 1,
};

const SUPPORTED_APP_URIS: Record<string, { url?: string; androidAction?: string }> = {
  youtube: { url: 'vnd.youtube://' },
  whatsapp: { url: 'whatsapp://' },
  telegram: { url: 'tg://' },
  ayarlar: { androidAction: 'android.settings.SETTINGS' },
  settings: { androidAction: 'android.settings.SETTINGS' },
  wifi: { androidAction: 'android.settings.WIFI_SETTINGS' },
  bluetooth: { androidAction: 'android.settings.BLUETOOTH_SETTINGS' },
  pil: { androidAction: 'android.settings.BATTERY_SAVER_SETTINGS' },
  depolama: { androidAction: 'android.settings.INTERNAL_STORAGE_SETTINGS' },
};

function tryLoadSqlite(): SqliteModuleLike | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('expo-sqlite');
    return mod?.default ?? mod ?? null;
  } catch {
    return null;
  }
}

export async function initMemoryDatabase(): Promise<{ sqliteActive: boolean }> {
  if (initialized) {
    return { sqliteActive: Boolean(dbInstance) };
  }

  const sqliteMod = tryLoadSqlite();
  if (!sqliteMod?.openDatabaseAsync) {
    initialized = true;
    dbInstance = null;
    return { sqliteActive: false };
  }

  try {
    const db = await sqliteMod.openDatabaseAsync('jarvis_maqa.db');
    if (db.execAsync) {
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS messages (
          id TEXT PRIMARY KEY NOT NULL,
          role TEXT NOT NULL,
          content TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS notes (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          content TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS reminders (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          title TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );
      `);
    }
    dbInstance = db;
    initialized = true;
    return { sqliteActive: true };
  } catch {
    dbInstance = null;
    initialized = true;
    return { sqliteActive: false };
  }
}

export async function saveChatMessage(
  role: 'user' | 'assistant' | 'system',
  content: string
): Promise<ChatMessageRecord> {
  await initMemoryDatabase();
  const record: ChatMessageRecord = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    role,
    content,
    createdAt: Date.now(),
  };

  if (dbInstance?.runAsync) {
    try {
      await dbInstance.runAsync(
        'INSERT INTO messages (id, role, content, created_at) VALUES (?, ?, ?, ?)',
        [record.id, record.role, record.content, record.createdAt]
      );
      return record;
    } catch {
      // Yedek diziye yaz
    }
  }

  memoryFallback.messages.push(record);
  return record;
}

export async function loadRecentMessages(limit = 50): Promise<ChatMessageRecord[]> {
  await initMemoryDatabase();

  if (dbInstance?.getAllAsync) {
    try {
      const rows = await dbInstance.getAllAsync<{
        id: string;
        role: 'user' | 'assistant' | 'system';
        content: string;
        created_at: number;
      }>('SELECT id, role, content, created_at FROM messages ORDER BY created_at ASC LIMIT ?', [
        limit,
      ]);

      return rows.map((r) => ({
        id: r.id,
        role: r.role,
        content: r.content,
        createdAt: r.created_at,
      }));
    } catch {
      // Yedek diziden döndür
    }
  }

  return memoryFallback.messages.slice(-limit);
}

export async function addNote(content: string): Promise<NoteRecord> {
  await initMemoryDatabase();
  const clean = content.trim();
  const now = Date.now();

  if (dbInstance?.runAsync) {
    try {
      const res = await dbInstance.runAsync(
        'INSERT INTO notes (content, created_at) VALUES (?, ?)',
        [clean, now]
      );
      return {
        id: Number(res?.lastInsertRowId ?? now),
        content: clean,
        createdAt: now,
      };
    } catch {
      // Yedek listeye ekle
    }
  }

  const note: NoteRecord = {
    id: memoryFallback.nextNoteId++,
    content: clean,
    createdAt: now,
  };
  memoryFallback.notes.push(note);
  return note;
}

export async function listNotes(): Promise<NoteRecord[]> {
  await initMemoryDatabase();

  if (dbInstance?.getAllAsync) {
    try {
      const rows = await dbInstance.getAllAsync<{
        id: number;
        content: string;
        created_at: number;
      }>('SELECT id, content, created_at FROM notes ORDER BY id DESC');

      return rows.map((r) => ({
        id: r.id,
        content: r.content,
        createdAt: r.created_at,
      }));
    } catch {
      // Yedek listeden döndür
    }
  }

  return [...memoryFallback.notes].reverse();
}

export async function addReminder(title: string): Promise<ReminderRecord> {
  await initMemoryDatabase();
  const clean = title.trim();
  const now = Date.now();

  if (dbInstance?.runAsync) {
    try {
      const res = await dbInstance.runAsync(
        'INSERT INTO reminders (title, created_at) VALUES (?, ?)',
        [clean, now]
      );
      return {
        id: Number(res?.lastInsertRowId ?? now),
        title: clean,
        createdAt: now,
      };
    } catch {
      // Yedek listeye ekle
    }
  }

  const reminder: ReminderRecord = {
    id: memoryFallback.nextReminderId++,
    title: clean,
    createdAt: now,
  };
  memoryFallback.reminders.push(reminder);
  return reminder;
}

export function formatSystemStats(hardware: HardwareSelectionResult | null): string {
  if (!hardware) {
    return 'Donanım verisi henüz okunmadı.';
  }
  const ramText = hardware.ramGb !== null ? `${hardware.ramGb} GB` : 'Bilinmiyor';
  const storageText =
    hardware.freeStorageMb !== null ? `${hardware.freeStorageMb} MB boş` : 'Bilinmiyor';
  const archText =
    hardware.architectures.length > 0 ? hardware.architectures.join(', ') : 'ARM64 (varsayılan)';

  return `RAM: ${ramText} | İşlemci: ${archText} | Depolama: ${storageText} | Seçili Model: ${hardware.selectedModel.label}`;
}

export async function executeJarvisCommand(
  command: ParsedJarvisCommand,
  hardware: HardwareSelectionResult | null
): Promise<CommandExecutionResult> {
  switch (command.type) {
    case 'system_stats': {
      return {
        handled: true,
        outputText: formatSystemStats(hardware),
      };
    }

    case 'note_add': {
      const text = command.payload.content || command.rawText;
      const saved = await addNote(text);
      return {
        handled: true,
        outputText: `Not #${saved.id} kaydedildi: "${saved.content}"`,
      };
    }

    case 'note_list': {
      const notes = await listNotes();
      if (notes.length === 0) {
        return {
          handled: true,
          outputText: 'Kayıtlı not bulunmuyor.',
        };
      }
      const formatted = notes
        .slice(0, 10)
        .map((n) => `• #${n.id}: ${n.content}`)
        .join('\n');
      return {
        handled: true,
        outputText: `Kayıtlı Notlar:\n${formatted}`,
      };
    }

    case 'reminder': {
      const title = command.payload.title || command.rawText;
      const saved = await addReminder(title);
      return {
        handled: true,
        outputText: `Hatırlatıcı #${saved.id} eklendi: "${saved.title}"`,
      };
    }

    case 'alarm': {
      const time = command.payload.time || '07:00';
      const [hourStr, minuteStr] = time.split(':');
      const hour = Number(hourStr);
      const minute = Number(minuteStr);

      if (Platform.OS === 'android' && IntentLauncher?.startActivityAsync) {
        try {
          await IntentLauncher.startActivityAsync('android.intent.action.SET_ALARM', {
            extra: {
              'android.intent.extra.alarm.HOUR': Number.isFinite(hour) ? hour : 7,
              'android.intent.extra.alarm.MINUTES': Number.isFinite(minute) ? minute : 0,
              'android.intent.extra.alarm.MESSAGE': command.payload.label || 'JARVIS Alarm',
            },
          });
          return {
            handled: true,
            outputText: `${time} için Android alarm ekranı açıldı.`,
          };
        } catch {
          return {
            handled: true,
            outputText: `${time} alarmı için cihazda izin veya saat uygulaması erişimi gerekir.`,
          };
        }
      }

      return {
        handled: true,
        outputText: `${time} alarm komutu kaydedildi (Android APK üzerinde saat ekranını tetikler).`,
      };
    }

    case 'open_app': {
      const rawKey = (command.payload.appName || '').toLocaleLowerCase('tr-TR').trim();
      const target = SUPPORTED_APP_URIS[rawKey];

      if (!target) {
        return {
          handled: true,
          outputText: `"${command.payload.appName}" desteklenen uygulama listesinde değil (YouTube, WhatsApp, Telegram, Ayarlar, Wi-Fi, Bluetooth, Pil, Depolama desteklenir).`,
        };
      }

      try {
        if (Platform.OS === 'android' && target.androidAction && IntentLauncher?.startActivityAsync) {
          await IntentLauncher.startActivityAsync(target.androidAction);
          return {
            handled: true,
            outputText: `${command.payload.appName} ekranı açıldı.`,
          };
        }

        if (target.url) {
          const canOpen = await Linking.canOpenURL(target.url);
          if (canOpen) {
            await Linking.openURL(target.url);
            return {
              handled: true,
              outputText: `${command.payload.appName} açılıyor.`,
            };
          }
        }

        return {
          handled: true,
          outputText: `${command.payload.appName} bu cihazda açılamadı veya yüklü değil.`,
        };
      } catch {
        return {
          handled: true,
          outputText: `${command.payload.appName} açılırken cihaz izni/uygulama hatası oluştu.`,
        };
      }
    }

    case 'chat':
    default:
      return {
        handled: false,
        outputText: '',
      };
  }
}
