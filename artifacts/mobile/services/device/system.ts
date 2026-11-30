import * as Device from 'expo-device';
import { Paths } from 'expo-file-system';
import { Platform } from 'react-native';

export interface DeviceProfile {
  modelName: string;
  osName: string;
  osVersion: string;
  totalMemoryBytes: number | null;
  cpuArchitectures: string[];
  deviceYearClass: number | null;
  totalStorageBytes: number | null;
  freeStorageBytes: number | null;
  isPhysicalDevice: boolean;
}

export async function readDeviceProfile(): Promise<DeviceProfile> {
  const isWeb = Platform.OS === 'web';
  let totalStorageBytes: number | null = null;
  let freeStorageBytes: number | null = null;

  if (!isWeb) {
    try {
      totalStorageBytes = Paths.totalDiskSpace;
      freeStorageBytes = Paths.availableDiskSpace;
    } catch {
      // Some simulators do not expose storage capacity.
    }
  }

  return {
    modelName: isWeb ? 'Tarayıcı önizlemesi' : Device.modelName ?? Device.deviceName ?? 'Bilinmeyen cihaz',
    osName: Platform.OS === 'ios' ? 'iOS' : Platform.OS === 'android' ? 'Android' : 'Web',
    osVersion: isWeb ? '—' : Device.osVersion ?? '—',
    totalMemoryBytes: isWeb ? null : Device.totalMemory,
    cpuArchitectures: isWeb ? [] : Device.supportedCpuArchitectures ?? [],
    deviceYearClass: isWeb ? null : Device.deviceYearClass,
    totalStorageBytes,
    freeStorageBytes,
    isPhysicalDevice: !isWeb && Device.isDevice,
  };
}

export function formatBytes(bytes: number | null, decimals = 1): string {
  if (bytes === null || !Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1_000_000_000) return `${(bytes / 1_000_000).toFixed(0)} MB`;
  return `${(bytes / 1_000_000_000).toFixed(decimals)} GB`;
}

export function cpuSummary(architectures: string[]): string {
  if (architectures.length === 0) return 'Bilgi alınamadı';
  const arm64 = architectures.some((item) => /arm64|aarch64/i.test(item));
  const x64 = architectures.some((item) => /x86_64|x86-64/i.test(item));
  if (arm64) return 'ARM 64-bit';
  if (x64) return 'x86 64-bit';
  return architectures[0] ?? 'Bilgi alınamadı';
}
