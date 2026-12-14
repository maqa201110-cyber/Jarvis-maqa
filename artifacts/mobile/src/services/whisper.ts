import type { WhisperContext } from 'whisper.rn';

type WhisperModule = typeof import('whisper.rn');

let whisperModule: WhisperModule | null | undefined;
let whisperContext: WhisperContext | null = null;

function getWhisperModule(): WhisperModule | null {
  if (whisperModule !== undefined) return whisperModule;

  try {
    const loadedModule = require('whisper.rn') as WhisperModule;
    whisperModule =
      typeof loadedModule.initWhisper === 'function' ? loadedModule : null;
  } catch {
    whisperModule = null;
  }

  return whisperModule;
}

export function isWhisperNativeAvailable(): boolean {
  return getWhisperModule() !== null;
}

export function isWhisperReady(): boolean {
  return whisperContext !== null;
}

export async function loadWhisper(path: string): Promise<boolean> {
  try {
    await releaseWhisper();
  } catch {
    return false;
  }

  const whisper = getWhisperModule();
  if (!whisper) return false;

  try {
    whisperContext = await whisper.initWhisper({
      filePath: path,
      isBundleAsset: false,
    });
    return true;
  } catch {
    whisperContext = null;
    return false;
  }
}

export async function releaseWhisper(): Promise<void> {
  const context = whisperContext;
  whisperContext = null;
  if (context) await context.release();
}

const TRANSCRIBE_OPTIONS = { language: 'tr' } as const;

/** 16 kHz, mono, 16-bit ham PCM (base64) -> metin */
export async function transcribePcmBase64(pcmBase64: string): Promise<string> {
  const context = whisperContext;
  if (!context) throw new Error('whisper-not-ready');
  const { promise } = context.transcribeData(pcmBase64, TRANSCRIBE_OPTIONS);
  const { result } = await promise;
  return result;
}

/** WAV dosyası (file:// yolu) -> metin. Ham PCM yolu çalışmazsa yedek olarak kullanılır. */
export async function transcribeWavFile(fileUri: string): Promise<string> {
  const context = whisperContext;
  if (!context) throw new Error('whisper-not-ready');
  const { promise } = context.transcribe(fileUri, TRANSCRIBE_OPTIONS);
  const { result } = await promise;
  return result;
}
