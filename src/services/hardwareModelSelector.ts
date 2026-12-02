import * as Device from 'expo-device';
import * as FileSystem from 'expo-file-system';

export type QwenModelId = 'qwen3.5-0.8b-q4_k_m' | 'qwen3.5-2b-q4_k_m' | 'qwen3.5-4b-q4_k_m';

export interface ModelProfile {
  id: QwenModelId;
  label: string;
  approxSizeMb: number;
  minRamGb: number;
  minFreeStorageMb: number;
  contextSize: number;
}

export interface HardwareSelectionResult {
  ramGb: number | null;
  freeStorageMb: number | null;
  architectures: string[];
  isArm64: boolean;
  selectedModel: ModelProfile;
  availableModels: ModelProfile[];
  usedFallback: boolean;
  reason: string;
}

export const MODEL_PROFILES: Record<QwenModelId, ModelProfile> = {
  'qwen3.5-0.8b-q4_k_m': {
    id: 'qwen3.5-0.8b-q4_k_m',
    label: 'Qwen 3.5 0.8B (Hafif / Varsayılan)',
    approxSizeMb: 650,
    minRamGb: 2,
    minFreeStorageMb: 1200,
    contextSize: 2048,
  },
  'qwen3.5-2b-q4_k_m': {
    id: 'qwen3.5-2b-q4_k_m',
    label: 'Qwen 3.5 2B (Dengeli)',
    approxSizeMb: 1650,
    minRamGb: 6,
    minFreeStorageMb: 2800,
    contextSize: 2048,
  },
  'qwen3.5-4b-q4_k_m': {
    id: 'qwen3.5-4b-q4_k_m',
    label: 'Qwen 3.5 4B (Yüksek Performans)',
    approxSizeMb: 2900,
    minRamGb: 8,
    minFreeStorageMb: 4500,
    contextSize: 3072,
  },
};

const DEFAULT_FALLBACK_MODEL = MODEL_PROFILES['qwen3.5-0.8b-q4_k_m'];

function withTimeout<T>(promise: Promise<T>, ms: number, fallbackValue: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallbackValue), ms);
    promise
      .then((value) => {
        clearTimeout(timer);
        resolve(value);
      })
      .catch(() => {
        clearTimeout(timer);
        resolve(fallbackValue);
      });
  });
}

async function readHardwareStats(timeoutMs = 1500): Promise<{
  ramGb: number | null;
  freeStorageMb: number | null;
  architectures: string[];
  isArm64: boolean;
}> {
  const fallback = {
    ramGb: null,
    freeStorageMb: null,
    architectures: [] as string[],
    isArm64: true,
  };

  return withTimeout(
    (async () => {
      const totalMemoryBytes = Device.totalMemory ?? null;
      const ramGb =
        typeof totalMemoryBytes === 'number' && totalMemoryBytes > 0
          ? Number((totalMemoryBytes / (1024 ** 3)).toFixed(2))
          : null;

      const architectures = Array.isArray(Device.supportedCpuArchitectures)
        ? Device.supportedCpuArchitectures
        : [];
      const isArm64 =
        architectures.length === 0
          ? true
          : architectures.some((arch) => arch.toLowerCase().includes('64'));

      let freeStorageMb: number | null = null;
      if (typeof FileSystem.getFreeDiskStorageAsync === 'function') {
        const freeBytes = await FileSystem.getFreeDiskStorageAsync();
        if (typeof freeBytes === 'number' && freeBytes > 0) {
          freeStorageMb = Math.floor(freeBytes / (1024 ** 2));
        }
      }

      return { ramGb, freeStorageMb, architectures, isArm64 };
    })(),
    timeoutMs,
    fallback
  );
}

export async function selectOptimalQwenModel(
  preferredModelId?: QwenModelId
): Promise<HardwareSelectionResult> {
  try {
    const stats = await readHardwareStats(1500);
    const { ramGb, freeStorageMb, architectures, isArm64 } = stats;

    const availableModels: ModelProfile[] = [MODEL_PROFILES['qwen3.5-0.8b-q4_k_m']];

    if (ramGb !== null && freeStorageMb !== null && isArm64) {
      if (ramGb >= 6 && freeStorageMb >= MODEL_PROFILES['qwen3.5-2b-q4_k_m'].minFreeStorageMb) {
        availableModels.push(MODEL_PROFILES['qwen3.5-2b-q4_k_m']);
      }
      if (ramGb >= 8 && freeStorageMb >= MODEL_PROFILES['qwen3.5-4b-q4_k_m'].minFreeStorageMb) {
        availableModels.push(MODEL_PROFILES['qwen3.5-4b-q4_k_m']);
      }
    }

    if (preferredModelId) {
      const matched = availableModels.find((m) => m.id === preferredModelId);
      if (matched) {
        return {
          ramGb,
          freeStorageMb,
          architectures,
          isArm64,
          selectedModel: matched,
          availableModels,
          usedFallback: false,
          reason: `Kullanıcı seçimi uygulandı: ${matched.label}`,
        };
      }
    }

    if (ramGb === null || freeStorageMb === null) {
      return {
        ramGb,
        freeStorageMb,
        architectures,
        isArm64,
        selectedModel: DEFAULT_FALLBACK_MODEL,
        availableModels,
        usedFallback: true,
        reason: 'Donanım/depolama verisi eksik veya zaman aşımına uğradı; 0.8B varsayılan modele geçildi.',
      };
    }

    if (!isArm64 || ramGb < 6 || freeStorageMb < MODEL_PROFILES['qwen3.5-2b-q4_k_m'].minFreeStorageMb) {
      return {
        ramGb,
        freeStorageMb,
        architectures,
        isArm64,
        selectedModel: DEFAULT_FALLBACK_MODEL,
        availableModels,
        usedFallback: false,
        reason: 'Düşük/orta bellek veya sınırlı boş alan tespit edildi; 0.8B model seçildi.',
      };
    }

    if (ramGb >= 8 && freeStorageMb >= MODEL_PROFILES['qwen3.5-4b-q4_k_m'].minFreeStorageMb) {
      return {
        ramGb,
        freeStorageMb,
        architectures,
        isArm64,
        selectedModel: MODEL_PROFILES['qwen3.5-4b-q4_k_m'],
        availableModels,
        usedFallback: false,
        reason: 'Yüksek RAM ve yeterli boş alan tespit edildi; 4B model seçildi.',
      };
    }

    return {
      ramGb,
      freeStorageMb,
      architectures,
      isArm64,
      selectedModel: MODEL_PROFILES['qwen3.5-2b-q4_k_m'],
      availableModels,
      usedFallback: false,
      reason: 'Orta/yüksek RAM tespit edildi; 2B model seçildi.',
    };
  } catch {
    return {
      ramGb: null,
      freeStorageMb: null,
      architectures: [],
      isArm64: true,
      selectedModel: DEFAULT_FALLBACK_MODEL,
      availableModels: [DEFAULT_FALLBACK_MODEL],
      usedFallback: true,
      reason: 'Donanım kontrolü sırasında hata oluştu; güvenli modda 0.8B seçildi.',
    };
  }
}

export function getLocalModelPath(modelId: QwenModelId): string {
  const baseDir = FileSystem.documentDirectory ?? '';
  return `${baseDir}models/${modelId}.gguf`;
      }
