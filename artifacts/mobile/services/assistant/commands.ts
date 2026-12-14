import * as Battery from 'expo-battery';
import * as Notifications from 'expo-notifications';
import * as IntentLauncher from 'expo-intent-launcher';
import * as Linking from 'expo-linking';
import { Platform } from 'react-native';
import { readDeviceProfile } from '@/services/device/system';
import {
  createNote,
  createReminder,
  listNotes,
  removeNote,
} from '@/services/db';

export function normalizeTurkishCommand(input: string): string {
  return input
    .trim()
    .toLocaleLowerCase('tr-TR')
    .replace(/[çğıöşü]/g, (character) => {
      const replacements: Record<string, string> = {
        ç: 'c',
        ğ: 'g',
        ı: 'i',
        ö: 'o',
        ş: 's',
        ü: 'u',
      };
      return replacements[character] ?? character;
    })
    .replace(/[’‘]/g, "'");
}

interface ParsedSchedule {
  fireAt: Date;
  text: string;
  hour: number;
  minute: number;
}

function addRemovalSpan(
  spans: Array<{ start: number; end: number }>,
  input: string,
  expression: RegExp,
): void {
  for (const match of input.matchAll(expression)) {
    if (match.index === undefined) continue;
    spans.push({ start: match.index, end: match.index + match[0].length });
  }
}

function removeSpans(input: string, spans: Array<{ start: number; end: number }>): string {
  const mergedSpans = spans
    .sort((a, b) => a.start - b.start)
    .reduce<Array<{ start: number; end: number }>>((merged, span) => {
      const previous = merged[merged.length - 1];
      if (previous && span.start <= previous.end) {
        previous.end = Math.max(previous.end, span.end);
      } else {
        merged.push({ ...span });
      }
      return merged;
    }, []);
  return mergedSpans
    .sort((a, b) => b.start - a.start)
    .reduce((text, span) => text.slice(0, span.start) + text.slice(span.end), input)
    .replace(/^[\s,:'-]+|[\s,:'-]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function descriptionFromSchedule(
  rawInput: string,
  normalized: string,
  scheduleSpan: { start: number; end: number },
): string {
  const spans = [scheduleSpan];
  addRemovalSpan(
    spans,
    normalized,
    /\b(?:yarin|sabah|aksam|ogleden\s+sonra|saat|lutfen|bana|hatirlat(?:ici)?|alarm|kur)\b/g,
  );
  return removeSpans(rawInput, spans);
}

function parseSchedule(rawInput: string, normalized: string): ParsedSchedule | null {
  const relativeMatch = /\b(\d+)\s*(dakika|dk|saat)\s+sonra\b/.exec(normalized);
  if (relativeMatch?.index !== undefined) {
    const amount = Number(relativeMatch[1]);
    const unit = relativeMatch[2];
    if (!Number.isSafeInteger(amount) || amount <= 0) return null;
    const minutes = unit === 'saat' ? amount * 60 : amount;
    if (minutes > 525_600) return null;
    const fireAt = new Date(Date.now() + minutes * 60_000);
    const text = descriptionFromSchedule(rawInput, normalized, {
      start: relativeMatch.index,
      end: relativeMatch.index + relativeMatch[0].length,
    });
    return { fireAt, text: text || 'Hatırlatıcı', hour: fireAt.getHours(), minute: fireAt.getMinutes() };
  }

  const timeExpression =
    /(?:^|\s)(?:saat\s*)?(\d{1,2})(?::(\d{2}))?(?:'?(?:da|de|ta|te|ye|ya))?(?=\s|$)/;
  const timeMatch = timeExpression.exec(normalized);
  if (!timeMatch || timeMatch.index === undefined) return null;

  let hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2] ?? 0);
  if (hour > 23 || minute > 59) return null;
  if (normalized.includes('ogleden sonra') && hour < 12) hour += 12;
  if (normalized.includes('aksam') && hour < 12) hour += 12;
  if (normalized.includes('sabah') && hour === 12) hour = 0;

  const fireAt = new Date();
  if (/\byarin\b/.test(normalized)) fireAt.setDate(fireAt.getDate() + 1);
  fireAt.setHours(hour, minute, 0, 0);
  if (!/\byarin\b/.test(normalized) && fireAt.getTime() <= Date.now()) {
    fireAt.setDate(fireAt.getDate() + 1);
  }

  const text = descriptionFromSchedule(rawInput, normalized, {
    start: timeMatch.index,
    end: timeMatch.index + timeMatch[0].length,
  });
  return { fireAt, text: text || 'Hatırlatıcı', hour, minute };
}

async function requestNotificationAccess(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('jarvis-reminders', {
        name: 'JARVIS hatırlatıcıları',
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 180, 120, 180],
      });
    }
    const current = await Notifications.getPermissionsAsync();
    const permission =
      current.granted || current.status === 'granted'
        ? current
        : await Notifications.requestPermissionsAsync();
    return permission.granted || permission.status === 'granted';
  } catch {
    return false;
  }
}

async function scheduleReminder(text: string, fireAt: Date): Promise<string | null> {
  if (!(await requestNotificationAccess())) return null;
  return Notifications.scheduleNotificationAsync({
    content: { title: 'JARVIS hatırlatıcısı', body: text },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: fireAt,
      ...(Platform.OS === 'android' ? { channelId: 'jarvis-reminders' } : {}),
    },
  });
}

const ALARM_EXTRA_HOUR = 'android.intent.extra.alarm.HOUR';
const ALARM_EXTRA_MINUTES = 'android.intent.extra.alarm.MINUTES';
const ALARM_EXTRA_MESSAGE = 'android.intent.extra.alarm.MESSAGE';
const ALARM_EXTRA_SKIP_UI = 'android.intent.extra.alarm.SKIP_UI';

async function setSystemAlarm(schedule: ParsedSchedule): Promise<string> {
  if (Platform.OS !== 'android') {
    return 'Saat uygulamasına alarm kurma komutu yalnızca Android’de kullanılabilir.';
  }
  const message = schedule.text === 'Hatırlatıcı' ? 'JARVIS Alarmı' : schedule.text;
  try {
    await IntentLauncher.startActivityAsync('android.intent.action.SET_ALARM', {
      extra: {
        [ALARM_EXTRA_HOUR]: schedule.hour,
        [ALARM_EXTRA_MINUTES]: schedule.minute,
        [ALARM_EXTRA_MESSAGE]: message,
        [ALARM_EXTRA_SKIP_UI]: true,
      },
    });
    return `${schedule.hour.toString().padStart(2, '0')}:${schedule.minute
      .toString()
      .padStart(2, '0')} alarmı saat uygulamasına gönderildi.`;
  } catch {
    return 'Açılamadı: Saat uygulaması alarm kurma isteğini kabul etmedi.';
  }
}

async function openRequestedApp(target: string): Promise<string | null> {
  const apps: Array<{ names: string[]; label: string; url: string; fallbacks?: string[] }> = [
    { names: ['whatsapp'], label: 'WhatsApp', url: 'whatsapp://send' },
    { names: ['youtube'], label: 'YouTube', url: 'youtube://' },
    { names: ['instagram'], label: 'Instagram', url: 'instagram://app' },
    { names: ['telegram'], label: 'Telegram', url: 'tg://' },
    { names: ['haritalar', 'maps'], label: 'Haritalar', url: 'geo:0,0?q=' },
    {
      names: ['tiktok', 'tik tok'],
      label: 'TikTok',
      url: 'snssdk1233://',
      fallbacks: ['tiktok://', 'snssdk1180://'],
    },
    { names: ['spotify'], label: 'Spotify', url: 'spotify://' },
    { names: ['snapchat'], label: 'Snapchat', url: 'snapchat://' },
    { names: ['facebook'], label: 'Facebook', url: 'fb://' },
    { names: ['twitter'], label: 'X (Twitter)', url: 'twitter://' },
    { names: ['netflix'], label: 'Netflix', url: 'nflx://' },
  ];
  const app = apps.find(({ names }) => names.some((name) => target.includes(name)));
  if (app) {
    for (const candidate of [app.url, ...(app.fallbacks ?? [])]) {
      try {
        await Linking.openURL(candidate);
        return `${app.label} açılıyor.`;
      } catch {
        // Sıradaki adresi dene.
      }
    }
    return `Açılamadı: ${app.label} yüklü olmayabilir.`;
  }

  if (target.includes('ayarlar') || target.includes('settings')) {
    try {
      if (Platform.OS === 'android') {
        await IntentLauncher.startActivityAsync(IntentLauncher.ActivityAction.SETTINGS);
      } else {
        await Linking.openSettings();
      }
      return 'Ayarlar açıldı.';
    } catch {
      return 'Açılamadı: Ayarlar ekranı kullanılamıyor.';
    }
  }

  if (target.includes('telefon') || target.includes('phone')) {
    try {
      if (Platform.OS === 'android') {
        await IntentLauncher.startActivityAsync('android.intent.action.DIAL');
      } else {
        await Linking.openURL('tel:');
      }
      return 'Telefon uygulaması açıldı.';
    } catch {
      return 'Açılamadı: Telefon uygulaması kullanılamıyor.';
    }
  }

  if (target.includes('kamera') || target.includes('camera')) {
    try {
      if (Platform.OS === 'android') {
        await IntentLauncher.startActivityAsync('android.media.action.IMAGE_CAPTURE');
      } else {
        await Linking.openURL('camera://');
      }
      return 'Kamera açıldı.';
    } catch {
      return 'Açılamadı: Kamera uygulaması kullanılamıyor.';
    }
  }
  return null;
}

async function systemSummary(): Promise<string> {
  const profile = await readDeviceProfile();
  const memory =
    profile.totalMemoryBytes === null
      ? 'RAM bilgisi alınamadı'
      : `${(profile.totalMemoryBytes / 1_073_741_824).toFixed(1)} GB RAM`;
  const storage =
    profile.freeStorageBytes === null
      ? 'Boş depolama bilgisi alınamadı'
      : `${(profile.freeStorageBytes / 1_000_000_000).toFixed(1)} GB boş alan`;
  const cpu =
    profile.cpuArchitectures.find((item) => /arm64|aarch64|x86_64|x86-64/i.test(item)) ??
    profile.cpuArchitectures[0] ??
    'İşlemci bilgisi alınamadı';
  let battery = 'Pil bilgisi alınamadı';
  try {
    const level = await Battery.getBatteryLevelAsync();
    if (level >= 0) battery = `Pil %${Math.round(level * 100)}`;
  } catch {
    // Keep the battery result explicit when the platform cannot report it.
  }
  return `${profile.modelName} · ${memory} · ${storage} · ${cpu} · ${battery}.`;
}

async function batterySummary(): Promise<string> {
  try {
    const level = await Battery.getBatteryLevelAsync();
    if (level < 0) return 'Pil bilgisi alınamadı.';
    return `Pil %${Math.round(level * 100)}.`;
  } catch {
    return 'Pil bilgisi alınamadı.';
  }
}

function currentTimeSummary(): string {
  const time = new Date().toLocaleTimeString('tr-TR', {
    hour: '2-digit',
    minute: '2-digit',
  });
  return `Şu an saat ${time}.`;
}

function isHelpCommand(input: string): boolean {
  return /^(?:yardim|help|komutlar)$/.test(input);
}

function helpText(): string {
  return [
    'Yerel komut örnekleri:',
    '• “Not al: süt al”, “Notlarım”, “Notu sil 2”',
    '• “10 dakika sonra su iç hatırlat”',
    '• “Yarın 9’da toplantı hatırlat”, “18:30’da hatırlat toplantı”',
    '• “Sabah 7’ye alarm kur”, “07:30 alarm”',
    '• “Pil / Şarj / Batarya”, “Notlarım”, “Sistem”, “Saat”',
    '• “WhatsApp / YouTube / Instagram / TikTok / Spotify / Telegram / Haritalar’ı aç”',
    '• “Ayarlar / Telefon / Kamera’yı aç”',
    '• “Sistem durumunu göster” (RAM, işlemci, depolama, pil)',
  ].join('\n');
}

export async function runAssistantCommand(rawInput: string): Promise<string | null> {
  const input = rawInput.trim();
  const normalized = normalizeTurkishCommand(input);
  if (!input) return 'Bir komut yazın veya çevrimdışı asistana sorun.';

  try {
    if (isHelpCommand(normalized)) return helpText();

    const deleteNoteMatch = /^notu\s+sil\s+(\d+)$/.exec(normalized);
    if (deleteNoteMatch) {
      const index = Number(deleteNoteMatch[1]) - 1;
      const notes = await listNotes();
      const note = notes[index];
      if (!note) return 'Bu sırada silinecek bir not yok.';
      return (await removeNote(note.id)) ? 'Notu sildim.' : 'Not silinemedi.';
    }

    if (/^(?:notlarim|notlar|hafizamda|kayitlarim)$/.test(normalized)) {
      const notes = await listNotes();
      if (notes.length === 0) return 'Henüz kaydedilmiş bir not yok.';
      return `Notlarım:\n${notes
        .slice(0, 5)
        .map((note, index) => `${index + 1}. ${note.text}`)
        .join('\n')}`;
    }

    const noteMatch = /^(?:not(?:\s+al)?|kaydet)\b\s*[:,-]?\s*(.+)$/iu.exec(input);
    if (noteMatch?.[1]) {
      await createNote(noteMatch[1].trim());
      return 'Notu kaydettim.';
    }

    if (/^(?:pil|sarj|batarya)$/.test(normalized)) {
      return await batterySummary();
    }

    if (normalized === 'saat') return currentTimeSummary();

    if (/\b(?:alarm|hatirlat(?:ici)?)\b/.test(normalized)) {
      const schedule = parseSchedule(input, normalized);
      if (!schedule) {
        return 'Saat belirtin. Örnek: “10 dakika sonra su iç hatırlat” veya “Yarın 9’da alarm kur”.';
      }
      if (/\balarm\b/.test(normalized)) {
        if (/\byarin\b/.test(normalized)) {
          return 'Saat uygulaması belirli bir güne alarm kuramıyor; yalnızca saati ayarlayabilir.';
        }
        return setSystemAlarm(schedule);
      }

      if (Platform.OS === 'web') {
        return 'Hatırlatıcı bildirimleri yalnızca telefonda kurulabilir.';
      }
      const notificationId = await scheduleReminder(schedule.text, schedule.fireAt);
      if (!notificationId) {
        return 'Bildirim izni verilmedi; hatırlatıcı kurulmadı.';
      }
      await createReminder({
        text: schedule.text,
        fireAt: schedule.fireAt.toISOString(),
        notificationId,
      });
      const time = schedule.fireAt.toLocaleString('tr-TR', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      });
      return `Hatırlatıcı ${time} için kuruldu.`;
    }

    if (
      normalized === 'sistem' ||
      (/\b(?:sistem|cihaz|ram|depolama|pil)\b/.test(normalized) &&
        /\b(?:durum|durumunu|bilgi|kontrol|goster|ne kadar)\b/.test(normalized))
    ) {
      return await systemSummary();
    }

    if (/\b(?:ac|uygulamayi)\b/.test(normalized)) {
      const result = await openRequestedApp(normalized);
      if (result) return result;
      return 'Açılamadı: Desteklenen uygulama bulunamadı.';
    }

    if (/^(?:merhaba|selam|gunaydin|iyi aksamlar)$/.test(normalized)) {
      return 'Buradayım. Yerel komutlarınızı çevrimdışı çalıştırabilirim.';
    }

    return null;
  } catch {
    return 'Komut tamamlanamadı. İzinleri ve cihaz desteğini kontrol edin.';
  }
}
