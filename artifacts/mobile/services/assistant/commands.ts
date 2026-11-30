import * as Notifications from 'expo-notifications';
import * as Linking from 'expo-linking';
import { Platform } from 'react-native';
import { readDeviceProfile } from '@/services/device/system';
import {
  createMemory,
  listMemories,
  listMessages,
  type MemoryType,
} from '@/services/storage/database';
import { generateWithLocalModel } from '@/services/models/runtime';

async function requestNotificationAccess(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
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
}

async function scheduleReminder(
  type: MemoryType,
  title: string,
  date: Date,
): Promise<string | null> {
  if (!(await requestNotificationAccess())) return null;
  return Notifications.scheduleNotificationAsync({
    content: {
      title: type === 'alarm' ? 'JARVIS alarmı' : 'JARVIS hatırlatıcısı',
      body: title,
      sound: true,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date,
      ...(Platform.OS === 'android'
        ? { channelId: 'jarvis-reminders', delivery: 'alarmClock' as const }
        : {}),
    },
  });
}

function parseTime(input: string): { date: Date; description: string } | null {
  const match = input.match(/\b(\d{1,2})[:.](\d{2})\b/);
  if (!match) return null;

  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;

  const date = new Date();
  const isTomorrow = /\b(yarın|yarin)\b/i.test(input);
  if (isTomorrow) date.setDate(date.getDate() + 1);
  date.setHours(hour, minute, 0, 0);
  if (!isTomorrow && date.getTime() <= Date.now()) {
    date.setDate(date.getDate() + 1);
  }

  const description = input
    .replace(/^(?:lütfen\s*)?(?:bana\s*)?(?:hatırlat(?:ıcı)?|hatirlat(?:ici)?|alarm(?:\s+kur)?)\s*/i, '')
    .replace(/\b(?:yarın|yarin|saat)\b/gi, '')
    .replace(/\b\d{1,2}[:.]\d{2}\b/, '')
    .replace(/\b(?:lütfen|lutfen|bana|hatırlatıcı|hatirlatıcı|hatırlat|hatirlat|alarm|kur)\b/gi, '')
    .replace(/[’'](?:da|de|ta|te)\b/gi, '')
    .replace(/^[\s:,-]+|[\s:,-]+$/g, '')
    .trim();

  return { date, description };
}

async function openRequestedApp(input: string): Promise<string> {
  const rawTarget = input
    .replace(/^(?:uygulamayı|uygulamayi|app)?\s*(?:aç|ac)\s*/i, '')
    .trim();
  const target = rawTarget.toLocaleLowerCase('tr-TR');

  if (/^(?:ayarlar|settings)$/.test(target)) {
    if (Platform.OS === 'web') {
      return 'Uygulama ayarlarını açmak için JARVIS’i bir telefonda kullanın.';
    }
    await Linking.openSettings();
    return 'Uygulama ayarlarını açtım.';
  }

  const appLinks: Record<string, string> = {
    youtube: 'https://m.youtube.com/',
    whatsapp: 'whatsapp://send',
    spotify: 'spotify://',
    haritalar: 'https://maps.google.com/',
    maps: 'https://maps.google.com/',
    tarayıcı: 'https://example.com/',
    tarayici: 'https://example.com/',
  };
  const url = appLinks[target];

  if (url) {
    await Linking.openURL(url);
    return `${target} açılıyor.`;
  }

  if (/^https:\/\//i.test(rawTarget)) {
    await Linking.openURL(rawTarget);
    return 'Bağlantıyı açtım.';
  }

  return 'Bu uygulamayı güvenli biçimde açamıyorum. YouTube, WhatsApp, Spotify, Haritalar, Ayarlar veya https bağlantısı deneyin.';
}

async function systemSummary(): Promise<string> {
  const profile = await readDeviceProfile();
  const memory =
    profile.totalMemoryBytes === null
      ? 'RAM bilgisi alınamadı'
      : `${(profile.totalMemoryBytes / 1_073_741_824).toFixed(1)} GB RAM`;
  const storage =
    profile.freeStorageBytes === null
      ? 'boş depolama bilgisi alınamadı'
      : `${(profile.freeStorageBytes / 1_000_000_000).toFixed(1)} GB boş alan`;
  const cpu =
    profile.cpuArchitectures.find((item) => /arm64|aarch64|x86_64|x86-64/i.test(item)) ??
    profile.cpuArchitectures[0] ??
    'işlemci mimarisi alınamadı';
  return `${profile.modelName} · ${memory} · ${storage} · ${cpu}.`;
}

export async function runAssistantCommand(rawInput: string): Promise<string> {
  const input = rawInput.trim();
  if (!input) return 'Bir komut yazın; not, alarm, hatırlatıcı veya sistem bilgisiyle başlayabilirsiniz.';

  const noteMatch = input.match(/^(?:not(?:\s+al)?|kaydet)\s*[:,-]?\s*(.+)$/i);
  if (noteMatch?.[1]) {
    const body = noteMatch[1].trim();
    await createMemory({
      type: 'note',
      title: body.length > 54 ? `${body.slice(0, 51)}…` : body,
      body,
      scheduledAt: null,
      notificationId: null,
    });
    return 'Notu bu cihazdaki yerel hafızaya kaydettim.';
  }

  if (/\b(alarm|hatırlat|hatirlat)\b/i.test(input)) {
    const parsed = parseTime(input);
    if (!parsed) {
      return 'Alarm veya hatırlatıcı için saat belirtin. Örnek: “Yarın 08:30’da toplantıyı hatırlat”.';
    }
    const type: MemoryType = /\balarm\b/i.test(input) ? 'alarm' : 'reminder';
    const title = parsed.description || (type === 'alarm' ? 'Alarm' : 'Hatırlatıcı');
    const notificationId = await scheduleReminder(type, title, parsed.date);
    await createMemory({
      type,
      title,
      body: title,
      scheduledAt: parsed.date.toISOString(),
      notificationId,
    });
    const localTime = parsed.date.toLocaleString('tr-TR', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
    return notificationId
      ? `${type === 'alarm' ? 'Alarm' : 'Hatırlatıcı'} ${localTime} için kuruldu.`
      : `${type === 'alarm' ? 'Alarm' : 'Hatırlatıcı'} ${localTime} için kaydedildi. Bildirim izni verilmediği için işletim sistemi uyarısı kurulmadı.`;
  }

  if (/\b(?:sistem|cihaz|ram|depolama)\b/i.test(input) && /\b(?:durum|bilgi|kontrol|ne kadar)\b/i.test(input)) {
    return systemSummary();
  }

  if (/\b(?:hafızamda|hafizamda|notlarım|notlarim|kayıtlarım|kayitlarim)\b/i.test(input)) {
    const memories = await listMemories();
    if (memories.length === 0) return 'Yerel hafızada henüz bir kayıt yok.';
    return memories
      .slice(0, 5)
      .map((item) => {
        const prefix = item.type === 'alarm' ? 'Alarm' : item.type === 'reminder' ? 'Hatırlatıcı' : 'Not';
        const when = item.scheduledAt
          ? ` · ${new Date(item.scheduledAt).toLocaleString('tr-TR', {
              day: 'numeric',
              month: 'short',
              hour: '2-digit',
              minute: '2-digit',
            })}`
          : '';
        return `${prefix}: ${item.title}${when}`;
      })
      .join('\n');
  }

  const openMatch = input.match(/^(?:uygulamayı|uygulamayi|app)?\s*(?:aç|ac)\s+(.+)$/i);
  if (openMatch?.[1]) return openRequestedApp(input);

  if (/^(?:yardım|yardim|help|komutlar)$/i.test(input)) {
    return 'Çevrimdışı komutlar: “Not al …”, “Yarın 08:30’da … hatırlat”, “Alarm kur 07:00”, “Sistem durumunu göster” ve “YouTube’u aç”.';
  }

  if (/^(?:merhaba|selam|günaydın|gunaydin|iyi akşamlar|iyi aksamlar)\b/i.test(input)) {
    return 'Buradayım. Not, alarm, hatırlatıcı ve cihaz durumu komutları internet olmadan çalışır.';
  }

  try {
    const recentMessages = await listMessages(12);
    const localTranscript = recentMessages
      .slice(-10)
      .map((message) => `${message.role === 'user' ? 'Kullanıcı' : 'JARVIS'}: ${message.content}`)
      .join('\n');
    return await generateWithLocalModel(
      `Aşağıdaki konuşmayı yalnızca cihazda yanıtla.\n${localTranscript}`,
    );
  } catch {
    return 'Bu cihazda çevrimdışı komutlar hazır. Serbest sohbet yanıtları için indirilen GGUF dosyasını çalıştıracak llama.rn native motoru gerekir; bu Expo Go önizlemesine dahil değildir.';
  }
}
