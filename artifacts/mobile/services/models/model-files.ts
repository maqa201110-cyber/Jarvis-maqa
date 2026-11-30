import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import type { LocalModel } from '@/services/models/catalog';

function modelDirectory(): Directory {
  return new Directory(Paths.document, 'models');
}

export function modelFile(model: LocalModel): File {
  return new File(modelDirectory(), model.fileName);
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

  const directory = modelDirectory();
  if (!directory.exists) {
    directory.create({ intermediates: true, idempotent: true });
  }

  const destination = new File(directory, model.fileName);
  const result = await File.downloadFileAsync(model.downloadUrl, destination, {
    idempotent: true,
    onProgress: ({ bytesWritten, totalBytes }) => {
      onProgress(totalBytes > 0 ? bytesWritten / totalBytes : null);
    },
  });

  onProgress(1);
  return result.uri;
}

export function deleteModel(model: LocalModel): void {
  const file = modelFile(model);
  if (file.exists) file.delete();
}
