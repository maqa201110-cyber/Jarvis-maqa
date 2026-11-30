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
  const larger = MODEL_CATALOG[1];
  if (!fallback || !larger || !profile) return fallback!;

  const has64BitCpu = profile.cpuArchitectures.some((item) =>
    /arm64|aarch64|x86_64|x86-64/i.test(item),
  );
  const enoughMemory =
    profile.totalMemoryBytes !== null &&
    profile.totalMemoryBytes >= larger.minimumRamBytes;
  const enoughStorage =
    profile.freeStorageBytes !== null &&
    profile.freeStorageBytes >= larger.minimumFreeBytes;

  return has64BitCpu && enoughMemory && enoughStorage ? larger : fallback;
}

export function canDownloadModel(
  model: LocalModel,
  profile: DeviceProfile | null,
): boolean {
  if (!profile || profile.freeStorageBytes === null) return false;
  return profile.freeStorageBytes >= model.minimumFreeBytes;
}
