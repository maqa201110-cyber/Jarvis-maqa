import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  getActiveModelPath,
  saveModelPath,
  setActiveModelPath,
  type ActiveModelPath,
} from '@/services/models/model-files';
import { getSetting } from '@/services/storage/database';
import {
  isNativeLlmAvailable,
  loadModel as loadLocalModel,
  releaseModel as releaseLocalModel,
} from '@/services/llm';

export type ModelLoadState = 'unloaded' | 'loading' | 'loaded';

interface ModelRuntimeValue {
  state: ModelLoadState;
  modelId: string | null;
  modelPath: string | null;
  nativeAvailable: boolean;
  loadError: string | null;
  loadModel: (path: string, modelId: string) => Promise<boolean>;
  unloadModel: () => Promise<void>;
}

const ModelRuntimeContext = createContext<ModelRuntimeValue | null>(null);

export function ModelRuntimeProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ModelLoadState>('unloaded');
  const [modelId, setModelId] = useState<string | null>(null);
  const [modelPath, setModelPath] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const nativeAvailable = isNativeLlmAvailable();

  const loadModel = useCallback(async (path: string, nextModelId: string) => {
    setModelPath(path);
    setModelId(nextModelId);
    setLoadError(null);

    if (!isNativeLlmAvailable()) {
      setState('unloaded');
      return false;
    }

    setState('loading');
    try {
      await loadLocalModel(path);
      setState('loaded');
      return true;
    } catch {
      setState('unloaded');
      setLoadError('Model yüklenemedi. Dosyayı Modeller sekmesinden yeniden yükleyin.');
      return false;
    }
  }, []);

  const unloadModel = useCallback(async () => {
    try {
      await releaseLocalModel();
    } finally {
      setState('unloaded');
      setModelId(null);
      setModelPath(null);
      setLoadError(null);
      await setActiveModelPath(null);
    }
  }, []);

  useEffect(() => {
    let active = true;

    const restoreSavedModel = async () => {
      let savedModel: ActiveModelPath | null = await getActiveModelPath();

      // Migrate a model path written by the earlier SQLite-backed downloader.
      if (!savedModel) {
        const selectedModelId = await getSetting('selectedModelId');
        const legacyPath = selectedModelId
          ? await getSetting(`modelPath:${selectedModelId}`)
          : null;
        if (selectedModelId && legacyPath) {
          await saveModelPath(selectedModelId, legacyPath);
          savedModel = { modelId: selectedModelId, path: legacyPath };
        }
      }

      if (!active || !savedModel) return;
      if (nativeAvailable) {
        await loadModel(savedModel.path, savedModel.modelId);
      } else {
        setModelPath(savedModel.path);
        setModelId(savedModel.modelId);
      }
    };

    void restoreSavedModel().catch(() => {
      if (active) {
        setState('unloaded');
        setLoadError('Kayıtlı model açılamadı. Modeller sekmesini kontrol edin.');
      }
    });

    return () => {
      active = false;
    };
  }, [loadModel, nativeAvailable]);

  const value = useMemo(
    () => ({
      state,
      modelId,
      modelPath,
      nativeAvailable,
      loadError,
      loadModel,
      unloadModel,
    }),
    [state, modelId, modelPath, nativeAvailable, loadError, loadModel, unloadModel],
  );

  return <ModelRuntimeContext.Provider value={value}>{children}</ModelRuntimeContext.Provider>;
}

export function useModelRuntime(): ModelRuntimeValue {
  const value = useContext(ModelRuntimeContext);
  if (!value) {
    throw new Error('useModelRuntime, ModelRuntimeProvider içinde kullanılmalıdır.');
  }
  return value;
}
