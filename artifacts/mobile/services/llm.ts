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
  "Sen Jarvis'sin, kullanıcının çevrimdışı kişisel asistanısın. Her zaman yalnızca Türkçe cevap ver, İngilizce yazma. Düşünme sürecini yazma, doğrudan cevabı ver. Cevabı en fazla 4 cümle tut.";
const MAX_CONTEXT_MESSAGES = 6;
const MAX_PREDICT_TOKENS = 768;
const THINK_START = '<think>';
const THINK_END = '</think>';

let context: LlamaContext | null = null;
let loadedPath: string | null = null;
let completionInProgress = false;

export interface VisibleAssistantText {
  text: string;
  thinking: boolean;
}

export interface GeneratedReply {
  text: string;
  wasCutOff: boolean;
}

function partialSuffixLength(value: string, marker: string): number {
  const maxLength = Math.min(value.length, marker.length - 1);
  for (let length = maxLength; length > 0; length -= 1) {
    if (value.endsWith(marker.slice(0, length))) return length;
  }
  return 0;
}

export function getVisibleAssistantText(
  rawText: string,
  isFinal = false,
): VisibleAssistantText {
  let visibleText = '';
  let cursor = 0;

  while (cursor < rawText.length) {
    const openingTagIndex = rawText.indexOf(THINK_START, cursor);
    const closingTagIndex = rawText.indexOf(THINK_END, cursor);

    if (openingTagIndex === -1 && closingTagIndex === -1) {
      const remainingText = rawText.slice(cursor);
      const thinkingLabel = remainingText.match(/^\s*Thinking\s+Process\s*:/i);
      if (!isFinal && thinkingLabel) {
        return { text: visibleText, thinking: true };
      }

      if (isFinal) {
        return { text: visibleText + remainingText, thinking: false };
      }

      const partialOpeningTag = partialSuffixLength(remainingText, THINK_START);
      const partialClosingTag = partialSuffixLength(remainingText, THINK_END);
      const hiddenSuffixLength = Math.max(partialOpeningTag, partialClosingTag);
      return {
        text: visibleText + remainingText.slice(0, remainingText.length - hiddenSuffixLength),
        thinking: partialOpeningTag > 0,
      };
    }

    if (closingTagIndex !== -1 && (openingTagIndex === -1 || closingTagIndex < openingTagIndex)) {
      // Qwen may start its streamed reasoning before the opening tag is emitted.
      cursor = closingTagIndex + THINK_END.length;
      continue;
    }

    visibleText += rawText.slice(cursor, openingTagIndex);
    const matchingClosingTagIndex = rawText.indexOf(THINK_END, openingTagIndex + THINK_START.length);
    if (matchingClosingTagIndex === -1) {
      if (isFinal) {
        return { text: visibleText + rawText.slice(openingTagIndex), thinking: false };
      }
      return { text: visibleText, thinking: true };
    }
    cursor = matchingClosingTagIndex + THINK_END.length;
  }

  return { text: visibleText, thinking: false };
}

export function stripThinkingBlocks(text: string): string {
  return getVisibleAssistantText(text, true).text;
}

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
    n_ctx: 4096,
    n_threads: 4,
    n_gpu_layers: 0,
  });
  loadedPath = modelPath;
}

export async function generate(
  history: ChatMessage[],
  userText: string,
  onToken: (token: string) => void,
): Promise<GeneratedReply> {
  if (!context) {
    throw new Error('Önce Modeller sekmesinden bir model yükleyin.');
  }

  const activeContext = context;
  const recentMessages = [
    ...history.slice(-MAX_CONTEXT_MESSAGES).map(({ role, content }) => ({
      role,
      content: stripThinkingBlocks(content),
    })),
    { role: 'user', content: `${userText.trim()}\n/no_think` },
  ].slice(-MAX_CONTEXT_MESSAGES);
  const messages: RNLlamaOAICompatibleMessage[] = [
    { role: 'system', content: SYSTEM_PROMPT },
    ...recentMessages,
  ];

  completionInProgress = true;
  try {
    const result = await activeContext.completion(
      {
        messages,
        n_predict: MAX_PREDICT_TOKENS,
        temperature: 0.5,
        stop: ['<|im_end|>'],
        jinja: true,
        enable_thinking: false,
      },
      (data) => onToken(data.token),
    );
    return {
      text: stripThinkingBlocks(result.content || result.text),
      wasCutOff:
        result.tokens_predicted >= MAX_PREDICT_TOKENS ||
        Boolean(result.stopped_limit) ||
        result.context_full,
    };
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
