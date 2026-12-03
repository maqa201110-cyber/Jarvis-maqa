import { TurboModuleRegistry } from 'react-native';
import type { RNLlamaOAICompatibleMessage } from 'llama.rn';
import type { ChatMessage } from '@/services/storage/database';

type LlamaRnModule = typeof import('llama.rn');

let llamaRn: LlamaRnModule | null = null;
try {
  llamaRn = require('llama.rn') as LlamaRnModule;
} catch {
  llamaRn = null;
}

type LlamaContext = Awaited<ReturnType<LlamaRnModule['initLlama']>>;

const SYSTEM_PROMPT =
  "Sen Jarvis'sin, kullanıcının çevrimdışı kişisel asistanısın. Kısa ve net Türkçe cevap ver.";

let context: LlamaContext | null = null;
let loadedPath: string | null = null;
let completionInProgress = false;

export function isNativeLlmAvailable(): boolean {
  if (!llamaRn) return false;
  try {
    return TurboModuleRegistry.get('RNLlama') !== null;
  } catch {
    return false;
  }
}

export async function loadModel(path: string): Promise<void> {
  if (!isNativeLlmAvailable() || !llamaRn) {
    throw new Error('Bu önizlemede llama.rn native motoru bulunmuyor.');
  }

  const modelPath = path.replace(/^file:\/\//, '');
  if (context && loadedPath === modelPath) return;

  await releaseModel();
  context = await llamaRn.initLlama({
    model: modelPath,
    n_ctx: 2048,
    n_threads: 4,
    n_gpu_layers: 0,
  });
  loadedPath = modelPath;
}

export async function generate(
  history: ChatMessage[],
  userText: string,
  onToken: (token: string) => void,
): Promise<string> {
  if (!context) {
    throw new Error('Önce Modeller sekmesinden bir model yükleyin.');
  }

  const activeContext = context;
  const messages: RNLlamaOAICompatibleMessage[] = [
    { role: 'system', content: SYSTEM_PROMPT },
    ...history.map(({ role, content }) => ({ role, content })),
    { role: 'user', content: userText },
  ];

  completionInProgress = true;
  try {
    const result = await activeContext.completion(
      {
        messages,
        n_predict: 256,
        temperature: 0.7,
        stop: ['<|im_end|>'],
      },
      (data) => onToken(data.token),
    );
    return result.text;
  } finally {
    completionInProgress = false;
  }
}

export async function stopGeneration(): Promise<void> {
  if (context && completionInProgress) {
    await context.stopCompletion();
  }
}

export async function releaseModel(): Promise<void> {
  const currentContext = context;
  context = null;
  loadedPath = null;

  if (!currentContext) return;
  if (completionInProgress) {
    await currentContext.stopCompletion();
  }
  await currentContext.release();
}
