import { Buffer } from 'buffer';
import { Paths, File } from 'expo-file-system';
import { getWhisperModelPath } from '../../services/models/model-files';
import {
  cancelRecorder,
  finishRecorder,
  isRecorderAvailable,
  PCM_SAMPLE_RATE,
  requestMicrophonePermission,
  setRecorderLevelHandler,
  startRecorder,
} from './recorder';
import {
  isWhisperNativeAvailable,
  isWhisperReady,
  loadWhisper,
  transcribePcmBase64,
  transcribeWavFile,
} from './whisper';

export function setListeningLevelHandler(handler: ((level: number) => void) | null): void {
  setRecorderLevelHandler(handler);
}

export type StartResult = { ok: true } | { ok: false; message: string };
export type FinishResult = { ok: true; text: string } | { ok: false; message: string };

let whisperPreparation: Promise<boolean> | null = null;

async function prepareWhisper(): Promise<boolean> {
  if (isWhisperReady()) return true;
  const path = await getWhisperModelPath();
  if (!path) return false;
  return loadWhisper(path);
}

export function isVoiceInputAvailable(): boolean {
  return isRecorderAvailable() && isWhisperNativeAvailable();
}

/** Mikrofonu açar. Whisper modeli kayıt sürerken arka planda yüklenir. */
export async function startListening(): Promise<StartResult> {
  if (!isRecorderAvailable()) {
    return { ok: false, message: 'Mikrofon modülü bu sürümde yok. Güncel APK gerekir.' };
  }
  if (!isWhisperNativeAvailable()) {
    return { ok: false, message: 'Ses tanıma için native derleme gerekir.' };
  }

  let hasModel = isWhisperReady();
  if (!hasModel) {
    try {
      hasModel = (await getWhisperModelPath()) !== null;
    } catch {
      hasModel = false;
    }
  }
  if (!hasModel) {
    return { ok: false, message: 'Önce Modeller sekmesinden Whisper modelini indir.' };
  }

  const permitted = await requestMicrophonePermission();
  if (!permitted) {
    return {
      ok: false,
      message: 'Mikrofon izni verilmedi. Ayarlar → Uygulamalar → JARVIS → İzinler bölümünden aç.',
    };
  }

  try {
    startRecorder();
  } catch {
    return { ok: false, message: 'Mikrofon açılamadı. Başka bir uygulama kullanıyor olabilir.' };
  }

  whisperPreparation = prepareWhisper().catch(() => false);
  return { ok: true };
}

export async function cancelListening(): Promise<void> {
  whisperPreparation = null;
  await cancelRecorder();
}

function buildWav(pcm: Buffer): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16); // fmt bloğu uzunluğu
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(PCM_SAMPLE_RATE, 24);
  header.writeUInt32LE(PCM_SAMPLE_RATE * 2, 28); // byte rate
  header.writeUInt16LE(2, 32); // block align
  header.writeUInt16LE(16, 34); // bit
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

async function transcribeViaWavFile(pcm: Buffer): Promise<string> {
  const file = new File(Paths.cache, 'jarvis-voice.wav');
  if (file.exists) file.delete();
  file.create();
  file.write(new Uint8Array(buildWav(pcm)));
  return transcribeWavFile(file.uri);
}

function cleanTranscript(raw: string): string {
  return raw
    .replace(/\[[^\]]*\]/g, ' ') // [BLANK_AUDIO], [Müzik] gibi etiketler
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Kaydı bitirir, Whisper ile Türkçe metne çevirir. */
export async function finishListening(): Promise<FinishResult> {
  const recording = await finishRecorder();
  if (!recording.ok) {
    if (recording.reason === 'too-short') {
      return { ok: false, message: 'Kayıt çok kısa. Mikrofon düğmesine basıp biraz konuşup tekrar bas.' };
    }
    if (recording.reason === 'silent') {
      return { ok: false, message: 'Ses duyulmadı. Mikrofona biraz daha yakın konuşup tekrar dene.' };
    }
    return { ok: false, message: 'Aktif kayıt yok.' };
  }

  const ready = await (whisperPreparation ?? prepareWhisper().catch(() => false));
  whisperPreparation = null;
  if (!ready) {
    return { ok: false, message: 'Whisper modeli yüklenemedi. Modeller sekmesinden yeniden yükle.' };
  }

  let raw: string | null = null;
  try {
    raw = await transcribePcmBase64(recording.pcmBase64);
  } catch {
    try {
      raw = await transcribeViaWavFile(recording.pcm);
    } catch {
      raw = null;
    }
  }

  if (raw === null) {
    return { ok: false, message: 'Ses çözümlenemedi. Lütfen yeniden dene.' };
  }
  const text = cleanTranscript(raw);
  if (!text) {
    return { ok: false, message: 'Ne dediğini anlayamadım. Tekrar dene.' };
  }
  return { ok: true, text };
}
