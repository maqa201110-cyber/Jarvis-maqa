import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import * as LegacyFileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';
import type { LocalModel } from '@/services/models/catalog';

const MODEL_PATH_PREFIX = 'jarvis:model-path:v1:';
const ACTIVE_MODEL_PATH_KEY = 'jarvis:active-model-path:v1';
const WHISPER_MODEL_PATH_KEY = 'jarvis:whisper-model-path:v1';

export interface WhisperModelAsset {
  id: 'small-q5_1' | 'base-q5_1';
  label: string;
  fileName: string;
  downloadUrl: string;
  fileBytes: number;
  minimumFreeBytes: number;
}

export const WHISPER_MODEL_OPTIONS: WhisperModelAsset[] = [
  {
    id: 'small-q5_1',
    label: 'Small · Q5_1',
    fileName: 'ggml-small-q5_1.bin',
    downloadUrl:
      'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin?download=true',
    fileBytes: 190_085_487,
    minimumFreeBytes: 230_000_000,
  },
  {
    id: 'base-q5_1',
    label: 'Base · Q5_1',
    fileName: 'ggml-base-q5_1.bin',
    downloadUrl:
      'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base-q5_1.bin?download=true',
    fileBytes: 59_707_625,
    minimumFreeBytes: 75_000_000,
  },
];

export interface ActiveModelPath {
  modelId: string;
  path: string;
}

function modelDirectory(): Directory {
  return new Directory(Paths.document, 'models');
}

export function modelFile(model: LocalModel): File {
  return new File(modelDirectory(), model.fileName);
}

function whisperModelFile(model: WhisperModelAsset): File {
  return new File(modelDirectory(), model.fileName);
}

export function isWhisperModelDownloaded(model: WhisperModelAsset): boolean {
  if (Platform.OS === 'web') return false;
  try {
    return whisperModelFile(model).exists;
  } catch {
    return false;
  }
}

export async function getWhisperModelPath(): Promise<string | null> {
  const path = await AsyncStorage.getItem(WHISPER_MODEL_PATH_KEY);
  if (!path) return null;
  const info = await LegacyFileSystem.getInfoAsync(path);
  return info.exists ? path : null;
}

export async function saveWhisperModelPath(path: string): Promise<void> {
  await AsyncStorage.setItem(WHISPER_MODEL_PATH_KEY, path);
}

export async function downloadWhisperModel(
  model: WhisperModelAsset,
  onProgress: (fraction: number | null) => void,
): Promise<string> {
  if (Platform.OS === 'web') {
    throw new Error('Whisper modeli yalnızca iOS veya Android cihazına indirilebilir.');
  }

  const documentDirectory = LegacyFileSystem.documentDirectory;
  if (!documentDirectory) {
    throw new Error('Cihazın belge klasörüne erişilemiyor.');
  }

  const modelsDirectory = `${documentDirectory}models/`;
  const directoryInfo = await LegacyFileSystem.getInfoAsync(modelsDirectory);
  if (!directoryInfo.exists) {
    await LegacyFileSystem.makeDirectoryAsync(modelsDirectory, { intermediates: true });
  }

  const destinationUri = `${modelsDirectory}${model.fileName}`;
  const existingFile = await LegacyFileSystem.getInfoAsync(destinationUri);
  if (existingFile.exists) {
    await LegacyFileSystem.deleteAsync(destinationUri, { idempotent: true });
  }

  const task = LegacyFileSystem.createDownloadResumable(
    model.downloadUrl,
    destinationUri,
    {},
    ({ totalBytesWritten, totalBytesExpectedToWrite }) => {
      onProgress(
        totalBytesExpectedToWrite > 0
          ? totalBytesWritten / totalBytesExpectedToWrite
          : null,
      );
    },
  );

  try {
    const result = await task.downloadAsync();
    if (!result || result.status < 200 || result.status >= 300) {
      throw new Error('İndirme sunucusu geçerli bir Whisper modeli döndürmedi.');
    }
    onProgress(1);
    return result.uri;
  } catch {
    await LegacyFileSystem.deleteAsync(destinationUri, { idempotent: true }).catch(() => undefined);
    throw new Error('Whisper modeli indirilemedi. İnternet bağlantısını ve boş alanı kontrol edin.');
  }
}

export async function deleteWhisperModel(model: WhisperModelAsset): Promise<void> {
  const file = whisperModelFile(model);
  if (file.exists) file.delete();

  const savedPath = await AsyncStorage.getItem(WHISPER_MODEL_PATH_KEY);
  if (
    savedPath &&
    (savedPath === file.uri || savedPath.endsWith(`/${model.fileName}`))
  ) {
    await AsyncStorage.removeItem(WHISPER_MODEL_PATH_KEY);
  }
}

export function isModelDownloaded(model: LocalModel): boolean {
  if (Platform.OS === 'web') return false;
  try {
    return modelFile(model).exists;
  } catch {
    return false;
  }
}

export async function downloadModel(
  model: LocalModel,
  onProgress: (fraction: number | null) => void,
): Promise<string> {
  if (Platform.OS === 'web') {
    throw new Error('Model dosyaları yalnızca iOS veya Android cihazına indirilebilir.');
  }

  const documentDirectory = LegacyFileSystem.documentDirectory;
  if (!documentDirectory) {
    throw new Error('Cihazın belge klasörüne erişilemiyor.');
  }

  const modelsDirectory = `${documentDirectory}models/`;
  const directoryInfo = await LegacyFileSystem.getInfoAsync(modelsDirectory);
  if (!directoryInfo.exists) {
    await LegacyFileSystem.makeDirectoryAsync(modelsDirectory, { intermediates: true });
  }

  const destinationUri = `${modelsDirectory}${model.fileName}`;
  const existingFile = await LegacyFileSystem.getInfoAsync(destinationUri);
  if (existingFile.exists) {
    await LegacyFileSystem.deleteAsync(destinationUri, { idempotent: true });
  }

  const task = LegacyFileSystem.createDownloadResumable(
    model.downloadUrl,
    destinationUri,
    {},
    ({ totalBytesWritten, totalBytesExpectedToWrite }) => {
      onProgress(
        totalBytesExpectedToWrite > 0
          ? totalBytesWritten / totalBytesExpectedToWrite
          : null,
      );
    },
  );

  try {
    const result = await task.downloadAsync();
    if (!result || result.status < 200 || result.status >= 300) {
      throw new Error('İndirme sunucusu geçerli bir model dosyası döndürmedi.');
    }
    onProgress(1);
    return result.uri;
  } catch {
    await LegacyFileSystem.deleteAsync(destinationUri, { idempotent: true }).catch(() => undefined);
    throw new Error('Model indirilemedi. İnternet bağlantısını ve boş alanı kontrol edin.');
  }
}

export async function deleteModel(model: LocalModel): Promise<void> {
  const file = modelFile(model);
  if (file.exists) file.delete();

  await AsyncStorage.removeItem(`${MODEL_PATH_PREFIX}${model.id}`);
  const activeModel = await getActiveModelPath();
  if (activeModel?.modelId === model.id) {
    await setActiveModelPath(null);
  }
}

export async function saveModelPath(modelId: string, path: string): Promise<void> {
  await AsyncStorage.setItem(`${MODEL_PATH_PREFIX}${modelId}`, path);
  await setActiveModelPath({ modelId, path });
}

export async function getSavedModelPath(modelId: string): Promise<string | null> {
  return AsyncStorage.getItem(`${MODEL_PATH_PREFIX}${modelId}`);
}

export async function setActiveModelPath(model: ActiveModelPath | null): Promise<void> {
  if (!model) {
    await AsyncStorage.removeItem(ACTIVE_MODEL_PATH_KEY);
    return;
  }
  await AsyncStorage.setItem(ACTIVE_MODEL_PATH_KEY, JSON.stringify(model));
}

export async function getActiveModelPath(): Promise<ActiveModelPath | null> {
  const raw = await AsyncStorage.getItem(ACTIVE_MODEL_PATH_KEY);
  if (!raw) return null;

  try {
    const value: unknown = JSON.parse(raw);
    if (
      typeof value === 'object' &&
      value !== null &&
      'modelId' in value &&
      typeof value.modelId === 'string' &&
      'path' in value &&
      typeof value.path === 'string'
    ) {
      return { modelId: value.modelId, path: value.path };
    }
  } catch {
    // Report invalid stored data as an actionable Turkish error below.
  }
  throw new Error('Kayıtlı model yolu okunamadı.');
}
