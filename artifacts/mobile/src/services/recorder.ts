import { Buffer } from 'buffer';
import { PermissionsAndroid, Platform } from 'react-native';

export const PCM_SAMPLE_RATE = 16_000;

const MAX_RECORD_MS = 60_000;
const MIN_RECORD_BYTES = PCM_SAMPLE_RATE * 2 * 0.4; // en az 0,4 sn
const SILENCE_RMS = 120; // bunun altı sessizlik sayılır

interface PcmStreamModule {
  init: (options: {
    sampleRate: number;
    channels: number;
    bitsPerSample: number;
    audioSource?: number;
    bufferSize?: number;
  }) => void;
  on: (event: 'data', listener: (base64Chunk: string) => void) => unknown;
  start: () => void;
  stop: () => unknown;
}

export type RecordingOutcome =
  | { ok: true; pcm: Buffer; pcmBase64: string; durationMs: number }
  | { ok: false; reason: 'not-recording' | 'too-short' | 'silent' };

let streamModule: PcmStreamModule | null | undefined;
let listenerRegistered = false;
let sessionActive = false;
let capturing = false;
let chunks: Buffer[] = [];
let autoStopTimer: ReturnType<typeof setTimeout> | null = null;
let levelHandler: ((level: number) => void) | null = null;

/** Kayıt sırasında yaklaşık ses seviyesini (0-1) dinler; animasyon için kullanılır. */
export function setRecorderLevelHandler(handler: ((level: number) => void) | null): void {
  levelHandler = handler;
}

function chunkLevel(chunk: Buffer): number {
  const samples = Math.floor(chunk.length / 2);
  if (samples === 0) return 0;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < samples; i += 4) {
    const value = chunk.readInt16LE(i * 2);
    sum += value * value;
    count += 1;
  }
  return Math.min(1, Math.sqrt(sum / count) / 2500);
}

function getStream(): PcmStreamModule | null {
  if (streamModule !== undefined) return streamModule;
  try {
    const loaded = require('@fugood/react-native-audio-pcm-stream');
    const candidate = loaded?.default ?? loaded;
    streamModule =
      candidate && typeof candidate.init === 'function' && typeof candidate.start === 'function'
        ? (candidate as PcmStreamModule)
        : null;
  } catch {
    streamModule = null;
  }
  return streamModule;
}

export function isRecorderAvailable(): boolean {
  return Platform.OS !== 'web' && getStream() !== null;
}

export async function requestMicrophonePermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, {
    title: 'Mikrofon izni',
    message: 'JARVIS, konuşmanı internetsiz yazıya çevirmek için mikrofona ihtiyaç duyar.',
    buttonPositive: 'İzin ver',
    buttonNegative: 'Vazgeç',
  });
  return result === PermissionsAndroid.RESULTS.GRANTED;
}

function clearAutoStop(): void {
  if (autoStopTimer) {
    clearTimeout(autoStopTimer);
    autoStopTimer = null;
  }
}

async function stopStream(): Promise<void> {
  const stream = getStream();
  if (!stream) return;
  try {
    await Promise.resolve(stream.stop());
  } catch {
    // Durdurma en iyi çabayla yapılır.
  }
}

function rms(pcm: Buffer): number {
  const samples = Math.floor(pcm.length / 2);
  if (samples === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples; i += 1) {
    const value = pcm.readInt16LE(i * 2);
    sum += value * value;
  }
  return Math.sqrt(sum / samples);
}

export function startRecorder(): void {
  const stream = getStream();
  if (!stream) throw new Error('recorder-unavailable');
  if (sessionActive) return;

  chunks = [];
  stream.init({
    sampleRate: PCM_SAMPLE_RATE,
    channels: 1,
    bitsPerSample: 16,
    audioSource: 6,
    bufferSize: 8192,
  });

  // Dinleyici yalnızca bir kez eklenir, her kayıtta tekrar eklenmez.
  if (!listenerRegistered) {
    stream.on('data', (base64Chunk: string) => {
      if (!capturing) return;
      const chunk = Buffer.from(base64Chunk, 'base64');
      chunks.push(chunk);
      levelHandler?.(chunkLevel(chunk));
    });
    listenerRegistered = true;
  }

  sessionActive = true;
  capturing = true;
  stream.start();

  clearAutoStop();
  autoStopTimer = setTimeout(() => {
    // Unutulan kayıt mikrofonu açık bırakmasın. Toplananlar finishRecorder ile alınır.
    void stopStream().then(() => {
      capturing = false;
    });
  }, MAX_RECORD_MS);
}

export async function finishRecorder(): Promise<RecordingOutcome> {
  if (!sessionActive) return { ok: false, reason: 'not-recording' };
  clearAutoStop();
  if (capturing) {
    await stopStream();
    capturing = false;
  }
  sessionActive = false;
  levelHandler?.(0);

  const pcm = Buffer.concat(chunks);
  chunks = [];

  if (pcm.length < MIN_RECORD_BYTES) return { ok: false, reason: 'too-short' };
  if (rms(pcm) < SILENCE_RMS) return { ok: false, reason: 'silent' };

  return {
    ok: true,
    pcm,
    pcmBase64: pcm.toString('base64'),
    durationMs: Math.round((pcm.length / 2 / PCM_SAMPLE_RATE) * 1000),
  };
}

export async function cancelRecorder(): Promise<void> {
  clearAutoStop();
  levelHandler?.(0);
  if (capturing) {
    await stopStream();
    capturing = false;
  }
  sessionActive = false;
  chunks = [];
}
