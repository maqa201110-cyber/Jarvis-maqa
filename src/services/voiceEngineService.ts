import * as FileSystem from 'expo-file-system';

export type VoiceActivityState = 'idle' | 'listening' | 'processing' | 'speaking' | 'error';

export interface VoiceEngineStatus {
  state: VoiceActivityState;
  sttAvailable: boolean;
  ttsAvailable: boolean;
  sttModelPath: string;
  piperVoicePath: string;
  lastTranscript: string;
  statusMessage: string;
}

interface WhisperModuleLike {
  initWhisper?: (options: { filePath: string; language?: string }) => Promise<{
    transcribe?: (audioPath: string, options?: { language?: string }) => {
      promise?: Promise<{ result?: string }>;
    };
    release?: () => Promise<void>;
  }>;
}

interface PiperModuleLike {
  speak?: (options: { text: string; voicePath?: string; language?: string }) => Promise<void>;
  stop?: () => Promise<void>;
}

let activeWhisperContext: {
  transcribe?: (audioPath: string, options?: { language?: string }) => {
    promise?: Promise<{ result?: string }>;
  };
  release?: () => Promise<void>;
} | null = null;

let currentState: VoiceActivityState = 'idle';
let lastTranscript = '';

function tryLoadWhisper(): WhisperModuleLike | null {
  try {
    // Native build / dev client içinde varsa yüklenir; Expo Go veya önizlemede null döner
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('whisper.rn');
    return mod?.default ?? mod ?? null;
  } catch {
    return null;
  }
}

function tryLoadPiper(): PiperModuleLike | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('piper-tts-react-native');
    return mod?.default ?? mod ?? null;
  } catch {
    return null;
  }
}

export function getVoicePaths(): { sttModelPath: string; piperVoicePath: string } {
  const baseDir = FileSystem.documentDirectory ?? '';
  return {
    sttModelPath: `${baseDir}models/ggml-small-tr.bin`,
    piperVoicePath: `${baseDir}voices/tr_TR-dfki-medium.onnx`,
  };
}

export async function getVoiceEngineStatus(): Promise<VoiceEngineStatus> {
  const { sttModelPath, piperVoicePath } = getVoicePaths();
  const whisperMod = tryLoadWhisper();
  const piperMod = tryLoadPiper();

  const sttAvailable = Boolean(whisperMod?.initWhisper);
  const ttsAvailable = Boolean(piperMod?.speak);

  let statusMessage = 'Ses motoru hazır.';
  if (!sttAvailable && !ttsAvailable) {
    statusMessage =
      'Native whisper.cpp ve Piper modülleri önizleme ortamında yüklü değil; APK / dev build ile aktifleşir.';
  } else if (!sttAvailable) {
    statusMessage = 'Çevrimdışı Türkçe STT (whisper.cpp) native modülü bekleniyor.';
  } else if (!ttsAvailable) {
    statusMessage = 'Çevrimdışı Türkçe TTS (Piper) native modülü bekleniyor.';
  }

  return {
    state: currentState,
    sttAvailable,
    ttsAvailable,
    sttModelPath,
    piperVoicePath,
    lastTranscript,
    statusMessage,
  };
}

export async function startTurkishListening(
  audioFileUri?: string
): Promise<{ ok: boolean; transcript: string; message: string; state: VoiceActivityState }> {
  currentState = 'listening';
  const whisperMod = tryLoadWhisper();
  const { sttModelPath } = getVoicePaths();

  if (!whisperMod?.initWhisper) {
    currentState = 'idle';
    return {
      ok: false,
      transcript: '',
      message:
        'Yerel whisper.cpp modülü bu ortamda bulunamadı. Native APK / custom dev build içinde çalışır.',
      state: currentState,
    };
  }

  try {
    currentState = 'processing';
    const modelInfo = await FileSystem.getInfoAsync(sttModelPath);
    if (!modelInfo.exists) {
      currentState = 'error';
      return {
        ok: false,
        transcript: '',
        message: `Türkçe Whisper modeli bulunamadı: ${sttModelPath}`,
        state: currentState,
      };
    }

    if (!activeWhisperContext) {
      activeWhisperContext = await whisperMod.initWhisper({
        filePath: sttModelPath,
        language: 'tr',
      });
    }

    if (!audioFileUri || !activeWhisperContext?.transcribe) {
      currentState = 'idle';
      return {
        ok: false,
        transcript: '',
        message: 'Ses kaydı dosyası sağlanmadı.',
        state: currentState,
      };
    }

    const job = activeWhisperContext.transcribe(audioFileUri, { language: 'tr' });
    const result = job?.promise ? await job.promise : undefined;
    const text = (result?.result ?? '').trim();
    lastTranscript = text;
    currentState = 'idle';

    return {
      ok: text.length > 0,
      transcript: text,
      message: text.length > 0 ? 'Türkçe ses metne çevrildi.' : 'Ses algılanamadı.',
      state: currentState,
    };
  } catch (err) {
    currentState = 'error';
    const detail = err instanceof Error ? err.message : 'STT hatası';
    return {
      ok: false,
      transcript: '',
      message: `Ses tanıma hatası: ${detail}`,
      state: currentState,
    };
  }
}

export async function speakWithPiper(
  text: string
): Promise<{ ok: boolean; message: string; state: VoiceActivityState }> {
  const cleanText = text.trim();
  if (!cleanText) {
    return { ok: false, message: 'Seslendirilecek metin boş.', state: currentState };
  }

  const piperMod = tryLoadPiper();
  const { piperVoicePath } = getVoicePaths();

  if (!piperMod?.speak) {
    currentState = 'idle';
    return {
      ok: false,
      message:
        'Yerel Piper TTS modülü bu ortamda bulunamadı; metin yanıtı ekranda gösteriliyor.',
      state: currentState,
    };
  }

  try {
    currentState = 'speaking';
    await piperMod.speak({
      text: cleanText,
      voicePath: piperVoicePath,
      language: 'tr-TR',
    });
    currentState = 'idle';
    return { ok: true, message: 'Yanıt Piper ile seslendirildi.', state: currentState };
  } catch (err) {
    currentState = 'error';
    const detail = err instanceof Error ? err.message : 'TTS hatası';
    return { ok: false, message: `Seslendirme hatası: ${detail}`, state: currentState };
  }
}

export async function stopVoicePlayback(): Promise<void> {
  const piperMod = tryLoadPiper();
  if (piperMod?.stop) {
    try {
      await piperMod.stop();
    } catch {
      // Durdurma hatasını yut
    }
  }
  currentState = 'idle';
}
