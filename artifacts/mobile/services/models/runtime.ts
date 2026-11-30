export interface LlamaRnRuntime {
  loadModel(modelPath: string): Promise<void>;
  generate(prompt: string, onToken?: (token: string) => void): Promise<string>;
  unloadModel(): Promise<void>;
}

let installedRuntime: LlamaRnRuntime | null = null;

/**
 * Native builds can attach a llama.rn-backed adapter here without coupling
 * screens or the command router to a particular native package API.
 */
export function attachLlamaRuntime(runtime: LlamaRnRuntime): void {
  installedRuntime = runtime;
}

export function hasLlamaRuntime(): boolean {
  return installedRuntime !== null;
}

export async function generateWithLocalModel(prompt: string): Promise<string> {
  if (!installedRuntime) {
    throw new Error(
      'Bu Expo Go önizlemesinde llama.rn yerel motoru bulunmuyor. Model dosyası telefonda kalır; metin üretimi için native motor gerekir.',
    );
  }
  return installedRuntime.generate(prompt);
}
