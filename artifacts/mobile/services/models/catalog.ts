import type { DeviceProfile } from '@/services/device/system';

export interface LocalModel {
  id: string;
  label: string;
  parameterCount: string;
  quantization: string;
  repository: string;
  fileName: string;
  downloadUrl: string;
  fileBytes: number;
  minimumRamBytes: number;
  minimumFreeBytes: number;
}

const GIB = 1_073_741_824;

export const MODEL_CATALOG: LocalModel[] = [
  {
    id: 'qwen35-08b-q4',
    label: 'Qwen 3.5 · 0.8B',
    parameterCount: '0.8B',
    quantization: 'Q4_0',
    repository: 'ggml-org/Qwen3.5-0.8B-GGUF',
    fileName: 'Qwen3.5-0.8B-Q4_0.gguf',
    downloadUrl:
      'https://huggingface.co/ggml-org/Qwen3.5-0.8B-GGUF/resolve/main/Qwen3.5-0.8B-Q4_0.gguf?download=true',
    fileBytes: 563_000_000,
    minimumRamBytes: 2 * GIB,
    minimumFreeBytes: 1_300_000_000,
  },
  {
    id: 'qwen35-2b-q4km',
    label: 'Qwen 3.5 · 2B',
    parameterCount: '2B',
    quantization: 'Q4_K_M',
    repository: 'unsloth/Qwen3.5-2B-GGUF',
    fileName: 'Qwen3.5-2B-Q4_K_M.gguf',
    downloadUrl:
      'https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/main/Qwen3.5-2B-Q4_K_M.gguf?download=true',
    fileBytes: 1_280_835_840,
    minimumRamBytes: 4 * GIB,
    minimumFreeBytes: 1_800_000_000,
  },
  {
    id: 'qwen35-4b-q4km',
    label: 'Qwen 3.5 · 4B',
    parameterCount: '4B',
    quantization: 'Q4_K_M',
    repository: 'ggml-org/Qwen3.5-4B-GGUF',
    fileName: 'Qwen3.5-4B-Q4_K_M.gguf',
    downloadUrl:
      'https://huggingface.co/ggml-org/Qwen3.5-4B-GGUF/resolve/main/Qwen3.5-4B-Q4_K_M.gguf?download=true',
    fileBytes: 3_030_000_000,
    minimumRamBytes: 8 * GIB,
    minimumFreeBytes: 4_500_000_000,
  },
];

export function recommendedModel(profile: DeviceProfile | null): LocalModel {
  const fallback = MODEL_CATALOG[0];
  if (!fallback || !profile) return fallback!;

  const has64BitCpu = profile.cpuArchitectures.some((item) =>
    /arm64|aarch64|x86_64|x86-64/i.test(item),
  );
  const totalMemoryBytes = profile.totalMemoryBytes;
  const freeStorageBytes = profile.freeStorageBytes;
  if (
    !has64BitCpu ||
    totalMemoryBytes === null ||
    freeStorageBytes === null
  ) {
    return fallback;
  }

  const eligibleModels = MODEL_CATALOG.filter(
    (model) =>
      totalMemoryBytes >= model.minimumRamBytes &&
      freeStorageBytes >= model.minimumFreeBytes,
  );
  return eligibleModels[eligibleModels.length - 1] ?? fallback;
}

export function canDownloadModel(
  model: LocalModel,
  profile: DeviceProfile | null,
): boolean {
  if (!profile || profile.freeStorageBytes === null) return false;
  return profile.freeStorageBytes >= model.minimumFreeBytes;
}
