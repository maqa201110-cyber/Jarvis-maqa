import * as FileSystem from 'expo-file-system';
import { QwenModelId, getLocalModelPath } from './hardwareModelSelector';

export type ParsedCommandType =
  | 'alarm'
  | 'reminder'
  | 'note_add'
  | 'note_list'
  | 'open_app'
  | 'system_stats'
  | 'chat';

export interface ParsedJarvisCommand {
  type: ParsedCommandType;
  payload: Record<string, string>;
  rawText: string;
}

export interface LlmGenerationResult {
  text: string;
  command: ParsedJarvisCommand;
  isSimulatedFallback: boolean;
}

interface LlamaContextLike {
  completion: (params: {
    prompt: string;
    n_predict?: number;
    temperature?: number;
    stop?: string[];
  }) => Promise<{ text?: string }>;
  release?: () => Promise<void>;
}

interface LlamaRnModuleLike {
  initLlama?: (options: {
    model: string;
    n_ctx?: number;
    n_gpu_layers?: number;
  }) => Promise<LlamaContextLike>;
}

let activeContext: LlamaContextLike | null = null;
let loadedModelId: QwenModelId | null = null;

function tryLoadLlamaRn(): LlamaRnModuleLike | null {
  try {
    // Native dev client / APK içinde varsa yüklenir; Expo Go veya web önizlemede null döner
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('llama.rn');
    return mod?.default ?? mod ?? null;
  } catch {
    return null;
  }
}

export function parseJarvisCommand(input: string): ParsedJarvisCommand {
  const trimmed = input.trim();
  const lower = trimmed.toLocaleLowerCase('tr-TR');

  if (lower.includes('alarm')) {
    const timeMatch = lower.match(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/);
    return {
      type: 'alarm',
      payload: {
        time: timeMatch ? `${timeMatch[1].padStart(2, '0')}:${timeMatch[2]}` : '07:00',
        label: trimmed,
      },
      rawText: trimmed,
    };
  }

  if (lower.includes('hatırlat') || lower.includes('hatirlat')) {
    return {
      type: 'reminder',
      payload: {
        title: trimmed.replace(/bana\s*/i, '').trim() || trimmed,
      },
      rawText: trimmed,
    };
  }

  if (lower.includes('notları listele') || lower.includes('notlari listele') || lower === 'notlar') {
    return {
      type: 'note_list',
      payload: {},
      rawText: trimmed,
    };
  }

  if (lower.startsWith('not al') || lower.includes('not ekle')) {
    const content = trimmed
      .replace(/not al[:\s]*/i, '')
      .replace(/not ekle[:\s]*/i, '')
      .trim();
    return {
      type: 'note_add',
      payload: {
        content: content || trimmed,
      },
      rawText: trimmed,
    };
  }

  if (lower.endsWith('aç') || lower.endsWith('ac') || lower.startsWith('aç ')) {
    const appName = trimmed
      .replace(/\s*(uygulamasını|uygulamasini|uygulamayı|uygulamayi|aç|ac)\s*$/i, '')
      .replace(/^aç\s+/i, '')
      .trim();
    return {
      type: 'open_app',
      payload: {
        appName: appName || trimmed,
      },
      rawText: trimmed,
    };
  }

  if (
    lower.includes('ram') ||
    lower.includes('işlemci') ||
    lower.includes('islemci') ||
    lower.includes('depolama') ||
    lower.includes('sistem durumu')
  ) {
    return {
      type: 'system_stats',
      payload: {},
      rawText: trimmed,
    };
  }

  return {
    type: 'chat',
    payload: {},
    rawText: trimmed,
  };
}

export async function loadLocalQwenModel(
  modelId: QwenModelId,
  contextSize = 2048
): Promise<{ ok: boolean; message: string; nativeAvailable: boolean }> {
  const llamaMod = tryLoadLlamaRn();
  const modelPath = getLocalModelPath(modelId);

  if (!llamaMod?.initLlama) {
    loadedModelId = modelId;
    return {
      ok: false,
      nativeAvailable: false,
      message:
        'Native llama.rn modülü bu ortamda bulunamadı (Expo Go / önizleme). Gerçek yerel çıkarım için APK / custom dev build kullanın.',
    };
  }

  try {
    const fileInfo = await FileSystem.getInfoAsync(modelPath);
    if (!fileInfo.exists) {
      return {
        ok: false,
        nativeAvailable: true,
        message: `Yerel GGUF dosyası bulunamadı: ${modelPath}`,
      };
    }

    if (activeContext?.release) {
      await activeContext.release();
      activeContext = null;
    }

    activeContext = await llamaMod.initLlama({
      model: modelPath,
      n_ctx: contextSize,
      n_gpu_layers: 32,
    });
    loadedModelId = modelId;

    return {
      ok: true,
      nativeAvailable: true,
      message: `Yerel model yüklendi: ${modelId}`,
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Bilinmeyen yükleme hatası';
    return {
      ok: false,
      nativeAvailable: true,
      message: `Model yüklenemedi: ${detail}`,
    };
  }
}

export async function generateOfflineResponse(
  prompt: string,
  modelId: QwenModelId
): Promise<LlmGenerationResult> {
  const command = parseJarvisCommand(prompt);
  const llamaMod = tryLoadLlamaRn();

  if (activeContext?.completion && loadedModelId === modelId) {
    try {
      const systemPrompt =
        'Sen JARVIS adlı çevrimdışı kişisel asistansın. Kısa, net ve Türkçe yanıt ver.';
      const fullPrompt = `<|im_start|>system\n${systemPrompt}<|im_end|>\n<|im_start|>user\n${prompt}<|im_end|>\n<|im_start|>assistant\n`;
      const out = await activeContext.completion({
        prompt: fullPrompt,
        n_predict: 256,
        temperature: 0.5,
        stop: ['<|im_end|>', '<|im_start|>'],
      });

      const responseText = (out?.text ?? '').trim();
      if (responseText.length > 0) {
        return {
          text: responseText,
          command,
          isSimulatedFallback: false,
        };
      }
    } catch {
      // Yerel üretim hatasında güvenli yanıt akışına düş
    }
  }

  const nativeMissing = !llamaMod?.initLlama;
  let fallbackText = nativeMissing
    ? `Native llama.rn modülü aktif değil (Expo Go / önizleme). Komut algılandı: "${command.type}". APK / dev client derlemesinde yerel ${modelId} GGUF modeli doğrudan çalışacaktır.`
    : `Yerel ${modelId} modeli henüz belleğe yüklenmedi. Modeller sekmesinden GGUF dosyasını yükleyin veya komut verin.`;

  if (command.type === 'system_stats') {
    fallbackText = 'Sistem denetimi komutu işleniyor. Donanım ve depolama metrikleri getiriliyor.';
  } else if (command.type === 'note_list') {
    fallbackText = 'Kayıtlı notlarınız hafızadan listeleniyor.';
  } else if (command.type === 'note_add') {
    fallbackText = `Not kaydedilmek üzere hazırlandı: "${command.payload.content}"`;
  } else if (command.type === 'alarm') {
    fallbackText = `Alarm komutu hazırlandı (${command.payload.time}).`;
  } else if (command.type === 'reminder') {
    fallbackText = `Hatırlatıcı komutu hazırlandı: "${command.payload.title}"`;
  } else if (command.type === 'open_app') {
    fallbackText = `Uygulama açma komutu hazırlandı: "${command.payload.appName}"`;
  }

  return {
    text: fallbackText,
    command,
    isSimulatedFallback: true,
  };
}
