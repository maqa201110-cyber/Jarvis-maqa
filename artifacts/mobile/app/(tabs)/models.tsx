import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { useColors } from '@/hooks/useColors';
import { useModelRuntime } from '@/services/models/model-context';
import {
  canDownloadModel,
  MODEL_CATALOG,
  recommendedModel,
  type LocalModel,
} from '@/services/models/catalog';
import {
  deleteModel,
  deleteWhisperModel as deleteWhisperModelFile,
  downloadModel,
  downloadWhisperModel,
  getWhisperModelPath,
  getSavedModelPath,
  isModelDownloaded,
  isWhisperModelDownloaded,
  saveModelPath,
  saveWhisperModelPath,
  WHISPER_MODEL_OPTIONS,
  type WhisperModelAsset,
} from '@/services/models/model-files';
import { cpuSummary, formatBytes, readDeviceProfile, type DeviceProfile } from '@/services/device/system';
import { getSetting, setSetting } from '@/services/db';
import {
  isWhisperNativeAvailable,
  isWhisperReady,
  loadWhisper,
  releaseWhisper,
} from '../../src/services/whisper';

function ModelCard({
  model,
  selected,
  recommended,
  downloaded,
  canDownload,
  storageInsufficient,
  progress,
  downloading,
  onSelect,
  onDownload,
  onDelete,
}: {
  model: LocalModel;
  selected: boolean;
  recommended: boolean;
  downloaded: boolean;
  canDownload: boolean;
  storageInsufficient: boolean;
  progress: number | null;
  downloading: boolean;
  onSelect: () => void;
  onDownload: () => void;
  onDelete: () => void;
}) {
  const colors = useColors();
  return (
    <View style={[styles.modelCard, { backgroundColor: colors.card, borderColor: selected ? colors.cyanDim : colors.border }]}>
      <View style={styles.modelTopline}>
        <View style={styles.modelNameGroup}>
          <View style={[styles.radioMark, { borderColor: selected ? colors.cyan : colors.outline }]}>
            {selected ? <View style={[styles.radioDot, { backgroundColor: colors.cyan }]} /> : null}
          </View>
          <View style={styles.modelNameBody}>
            <Text style={[styles.modelName, { color: colors.foreground }]}>{model.label}</Text>
            <Text style={[styles.modelSub, { color: colors.mutedForeground }]}>
              {model.quantization} · yaklaşık {formatBytes(model.fileBytes, 0)}
            </Text>
          </View>
        </View>
        {recommended ? (
          <View style={[styles.recommendedBadge, { backgroundColor: colors.accent }]}>
            <Text style={[styles.recommendedText, { color: colors.cyan }]}>ÖNERİLEN</Text>
          </View>
        ) : null}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${model.label} modelini seç`}
        testID={`select-model-${model.id}`}
        onPress={onSelect}
        style={({ pressed }) => [styles.selectArea, pressed && styles.pressed]}
      >
        <Text style={[styles.modelRepo, { color: colors.mutedForeground }]}>{model.repository}</Text>
      </Pressable>
      {downloading ? (
        <View style={styles.downloadStatus}>
          <ActivityIndicator size="small" color={colors.cyan} />
          <Text style={[styles.downloadText, { color: colors.cyan }]}>
            {progress === null ? 'İndiriliyor…' : `İndiriliyor · ${Math.round(progress * 100)}%`}
          </Text>
          {progress !== null ? (
            <View style={[styles.progressTrack, { backgroundColor: colors.secondary }]}>
              <View style={[styles.progressFill, { width: `${Math.max(2, progress * 100)}%`, backgroundColor: colors.cyan }]} />
            </View>
          ) : null}
        </View>
      ) : downloaded ? (
        <View style={styles.modelActions}>
          <View style={styles.installedLabel}>
            <Ionicons name="checkmark-circle" size={15} color={colors.success} />
            <Text style={[styles.downloadText, { color: colors.success }]}>Cihaza indirildi</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Model dosyasını kaldır"
            testID={`delete-model-${model.id}`}
            onPress={onDelete}
            hitSlop={10}
          >
            <Ionicons name="trash-outline" size={17} color={colors.mutedForeground} />
          </Pressable>
        </View>
      ) : (
        <>
          <Pressable
            accessibilityRole="button"
            testID={`download-model-${model.id}`}
            onPress={onDownload}
            disabled={!canDownload}
            style={({ pressed }) => [
              styles.downloadButton,
              { borderColor: canDownload ? colors.cyanDim : colors.border },
              !canDownload && styles.disabled,
              pressed && canDownload && styles.pressed,
            ]}
          >
            <Ionicons name="download-outline" size={15} color={canDownload ? colors.cyan : colors.mutedForeground} />
            <Text style={[styles.downloadButtonText, { color: canDownload ? colors.cyan : colors.mutedForeground }]}>
              {Platform.OS === 'web' ? 'Telefon önizlemesinde indir' : canDownload ? 'Modeli indir' : 'Depolama yetersiz'}
            </Text>
          </Pressable>
          {storageInsufficient ? (
            <Text style={[styles.storageHint, { color: colors.warning }]}>
              Önce başka bir modeli sil
            </Text>
          ) : null}
        </>
      )}
    </View>
  );
}

function WhisperModelCard({
  model,
  storageFallback,
  downloaded,
  downloading,
  progress,
  canDownload,
  storageInsufficient,
  nativeAvailable,
  ready,
  onDownload,
  onDelete,
}: {
  model: WhisperModelAsset;
  storageFallback: boolean;
  downloaded: boolean;
  downloading: boolean;
  progress: number | null;
  canDownload: boolean;
  storageInsufficient: boolean;
  nativeAvailable: boolean | null;
  ready: boolean;
  onDownload: () => void;
  onDelete: () => void;
}) {
  const colors = useColors();
  return (
    <View style={[styles.modelCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.modelTopline}>
        <View style={styles.modelNameBody}>
          <Text style={[styles.modelName, { color: colors.foreground }]}>
            Ses tanıma (Whisper)
          </Text>
          <Text style={[styles.modelSub, { color: colors.mutedForeground }]}>
            {model.label} · Türkçe · {formatBytes(model.fileBytes, 0)}
          </Text>
        </View>
        {nativeAvailable === false ? (
          <View style={[styles.recommendedBadge, { backgroundColor: colors.accent }]}>
            <Text style={[styles.recommendedText, { color: colors.warning }]}>NATIVE GEREKİR</Text>
          </View>
        ) : ready ? (
          <View style={[styles.recommendedBadge, { backgroundColor: colors.accent }]}>
            <Text style={[styles.recommendedText, { color: colors.success }]}>WHISPER HAZIR</Text>
          </View>
        ) : null}
      </View>
      <Text style={[styles.modelRepo, { color: colors.mutedForeground }]}>
        ggerganov/whisper.cpp · Çevrimdışı Türkçe model
      </Text>
      <Text style={[styles.whisperFootnote, { color: colors.mutedForeground }]}>
        Konuşmanı çevrimdışı Türkçe yazıya çevirir. Asistan ekranındaki mikrofon düğmesi bu modeli kullanır.
      </Text>
      {storageFallback ? (
        <Text style={[styles.storageHint, { color: colors.warning }]}>
          Depolama az olduğu için Base modeli seçildi.
        </Text>
      ) : null}
      {downloading ? (
        <View style={styles.downloadStatus}>
          <ActivityIndicator size="small" color={colors.cyan} />
          <Text style={[styles.downloadText, { color: colors.cyan }]}>
            {progress === null ? 'İndiriliyor…' : `İndiriliyor · ${Math.round(progress * 100)}%`}
          </Text>
          {progress !== null ? (
            <View style={[styles.progressTrack, { backgroundColor: colors.secondary }]}>
              <View
                style={[
                  styles.progressFill,
                  { width: `${Math.max(2, progress * 100)}%`, backgroundColor: colors.cyan },
                ]}
              />
            </View>
          ) : null}
        </View>
      ) : downloaded ? (
        <View style={styles.modelActions}>
          <View style={styles.installedLabel}>
            <Ionicons name="checkmark-circle" size={15} color={colors.success} />
            <Text style={[styles.downloadText, { color: colors.success }]}>Cihaza indirildi</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Whisper modelini kaldır"
            testID="delete-whisper-model"
            onPress={onDelete}
            hitSlop={10}
          >
            <Ionicons name="trash-outline" size={17} color={colors.mutedForeground} />
          </Pressable>
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${model.label} Whisper modelini indir`}
          testID="download-whisper-model"
          onPress={onDownload}
          disabled={!canDownload}
          style={({ pressed }) => [
            styles.downloadButton,
            { borderColor: canDownload ? colors.cyanDim : colors.border },
            !canDownload && styles.disabled,
            pressed && canDownload && styles.pressed,
          ]}
        >
          <Ionicons
            name="download-outline"
            size={15}
            color={canDownload ? colors.cyan : colors.mutedForeground}
          />
          <Text
            style={[
              styles.downloadButtonText,
              { color: canDownload ? colors.cyan : colors.mutedForeground },
            ]}
          >
            {Platform.OS === 'web'
              ? 'Telefonda indir'
              : canDownload
                ? 'Whisper modelini indir'
                : 'Depolama yetersiz'}
          </Text>
        </Pressable>
      )}
      {storageInsufficient && !downloaded && !downloading ? (
        <Text style={[styles.storageHint, { color: colors.warning }]}>
          Bu model için daha fazla boş alan gerekiyor.
        </Text>
      ) : null}
    </View>
  );
}

export default function ModelManagerScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const modelRuntime = useModelRuntime();
  const [profile, setProfile] = useState<DeviceProfile | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [downloaded, setDownloaded] = useState<Record<string, boolean>>({});
  const [downloadState, setDownloadState] = useState<{
    modelId: string;
    progress: number | null;
  } | null>(null);
  const [whisperDownloadedModel, setWhisperDownloadedModel] =
    useState<WhisperModelAsset | null>(null);
  const [whisperDownloadState, setWhisperDownloadState] = useState<{
    modelId: WhisperModelAsset['id'];
    progress: number | null;
  } | null>(null);
  const [whisperNativeAvailable, setWhisperNativeAvailable] = useState<boolean | null>(null);
  const [whisperReady, setWhisperReady] = useState(false);
  const [whisperError, setWhisperError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => {
    const [device, savedSelection, whisperPath] = await Promise.all([
      readDeviceProfile(),
      getSetting('selectedModelId'),
      getWhisperModelPath(),
    ]);
    setProfile(device);
    setSelectedId(savedSelection ?? recommendedModel(device).id);
    setDownloaded(
      Object.fromEntries(MODEL_CATALOG.map((model) => [model.id, isModelDownloaded(model)])),
    );
    const downloadedWhisperModel =
      WHISPER_MODEL_OPTIONS.find(
        (model) =>
          isWhisperModelDownloaded(model) &&
          whisperPath?.endsWith(`/${model.fileName}`),
      ) ??
      WHISPER_MODEL_OPTIONS.find((model) => isWhisperModelDownloaded(model)) ??
      null;
    setWhisperDownloadedModel(downloadedWhisperModel);
    const nativeAvailable = isWhisperNativeAvailable();
    setWhisperNativeAvailable(nativeAvailable);
    if (whisperPath && nativeAvailable) {
      const loaded = await loadWhisper(whisperPath);
      setWhisperReady(loaded && isWhisperReady());
      if (!loaded) setWhisperError('Whisper bağlamı yüklenemedi. Modeli yeniden indirin.');
    } else {
      setWhisperReady(isWhisperReady());
    }
  };

  useEffect(() => {
    let active = true;
    void refresh().catch(() => {
      if (active) setError('Cihaz özellikleri okunamadı.');
    });
    const timer = setInterval(() => {
      void readDeviceProfile().then((device) => {
        if (active) setProfile(device);
      });
    }, 20_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  const selectModel = async (model: LocalModel) => {
    setSelectedId(model.id);
    setNotice(null);
    setError(null);
    try {
      await setSetting('selectedModelId', model.id);
      const savedPath =
        (await getSavedModelPath(model.id)) ?? (await getSetting(`modelPath:${model.id}`));
      if (savedPath) {
        await saveModelPath(model.id, savedPath);
        const loaded = await modelRuntime.loadModel(savedPath, model.id);
        if (loaded) {
          setNotice(`${model.label} çevrimdışı sohbet için yüklendi.`);
        } else if (!modelRuntime.nativeAvailable) {
          setNotice(`${model.label} indirildi; yüklemek için llama.rn içeren native uygulama gerekir.`);
        } else {
          setError('Model yüklenemedi. Dosyayı yeniden indirmeyi deneyin.');
        }
      }
      await Haptics.selectionAsync();
    } catch {
      setError('Model seçilemedi. Lütfen tekrar deneyin.');
    }
  };

  const installModel = async (model: LocalModel) => {
    if (!profile || !canDownloadModel(model, profile)) {
      setError('Bu model için yeterli boş depolama alanı yok.');
      return;
    }
    setError(null);
    setNotice(null);
    setDownloadState({ modelId: model.id, progress: 0 });
    try {
      const uri = await downloadModel(model, (progress) => {
        setDownloadState({ modelId: model.id, progress });
      });
      await saveModelPath(model.id, uri);
      setDownloaded((current) => ({ ...current, [model.id]: true }));
      setSelectedId(model.id);
      await setSetting('selectedModelId', model.id);
      const loaded = await modelRuntime.loadModel(uri, model.id);
      if (loaded) {
        setNotice(`${model.label} indirildi ve çevrimdışı sohbet için yüklendi.`);
      } else if (!modelRuntime.nativeAvailable) {
        setNotice(`${model.label} indirildi; yüklemek için llama.rn içeren native uygulama gerekir.`);
      } else {
        setError('Model indirildi ancak yüklenemedi. Modeller sekmesinden yeniden deneyin.');
      }
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch {
      setError('Model indirilemedi. İnternet bağlantısını ve boş alanı kontrol edin.');
    } finally {
      setDownloadState(null);
    }
  };

  const confirmInstallModel = (model: LocalModel) => {
    Alert.alert(
      'Model dosyasını indir?',
      `${model.label} yaklaşık ${formatBytes(model.fileBytes, 0)} alan kullanır. İndirme internet bağlantısı gerektirir; indirme bitince model yüklenmeyi dener.`,
      [
        { text: 'Vazgeç', style: 'cancel' },
        { text: 'İndir', onPress: () => void installModel(model) },
      ],
    );
  };

  const confirmDelete = (model: LocalModel) => {
    const remove = async () => {
      try {
        if (modelRuntime.modelId === model.id) {
          await modelRuntime.unloadModel();
        }
        await deleteModel(model);
        await setSetting(`modelPath:${model.id}`, '');
        setDownloaded((current) => ({ ...current, [model.id]: false }));
        setNotice(`${model.label} dosyası bu cihazdan kaldırıldı.`);
      } catch {
        setError('Model dosyası kaldırılamadı. Lütfen tekrar deneyin.');
      }
    };
    if (Platform.OS === 'web') {
      void remove();
      return;
    }
    Alert.alert('Model dosyasını kaldır?', 'Bu işlem indirilen dosyayı cihazdan siler.', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Kaldır', style: 'destructive', onPress: () => void remove() },
    ]);
  };

  const freeStorageBytes = profile?.freeStorageBytes ?? null;
  const smallWhisperModel = WHISPER_MODEL_OPTIONS[0]!;
  const baseWhisperModel = WHISPER_MODEL_OPTIONS[1]!;
  const whisperStorageFallback =
    freeStorageBytes !== null &&
    freeStorageBytes < smallWhisperModel.minimumFreeBytes &&
    !whisperDownloadedModel;
  const whisperModel =
    whisperDownloadedModel ??
    (whisperStorageFallback ? baseWhisperModel : smallWhisperModel);
  const whisperStorageInsufficient =
    freeStorageBytes === null ||
    freeStorageBytes < whisperModel.minimumFreeBytes;
  const canDownloadWhisper =
    Platform.OS !== 'web' && !whisperStorageInsufficient;

  const installWhisperModel = async () => {
    if (!canDownloadWhisper) {
      setWhisperError('Whisper modeli için yeterli boş depolama alanı yok.');
      return;
    }
    setWhisperError(null);
    setNotice(null);
    setWhisperDownloadState({ modelId: whisperModel.id, progress: 0 });
    try {
      const path = await downloadWhisperModel(whisperModel, (progress) => {
        setWhisperDownloadState({ modelId: whisperModel.id, progress });
      });
      await saveWhisperModelPath(path);
      setWhisperDownloadedModel(whisperModel);
      const nativeAvailable = isWhisperNativeAvailable();
      setWhisperNativeAvailable(nativeAvailable);
      const loaded = await loadWhisper(path);
      setWhisperReady(loaded && isWhisperReady());
      if (loaded) {
        setNotice('Whisper modeli hazır. Asistan ekranındaki mikrofon düğmesiyle konuşabilirsin.');
      } else if (!nativeAvailable) {
        setNotice('Whisper modeli indirildi; kullanmak için native uygulama gerekir.');
      } else {
        setWhisperError('Whisper bağlamı yüklenemedi. Modeli yeniden indirin.');
      }
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch {
      setWhisperError('Whisper modeli indirilemedi. İnternet bağlantısını ve boş alanı kontrol edin.');
    } finally {
      setWhisperDownloadState(null);
    }
  };

  const confirmWhisperDownload = () => {
    Alert.alert(
      'Whisper modelini indir?',
      `${whisperModel.fileName} yaklaşık ${formatBytes(whisperModel.fileBytes, 0)} alan kullanır.`,
      [
        { text: 'Vazgeç', style: 'cancel' },
        { text: 'İndir', onPress: () => void installWhisperModel() },
      ],
    );
  };

  const confirmWhisperDelete = () => {
    const remove = async () => {
      try {
        await releaseWhisper();
        await deleteWhisperModelFile(whisperModel);
        setWhisperDownloadedModel(null);
        setWhisperReady(false);
        setWhisperError(null);
        setNotice(`${whisperModel.label} Whisper modeli bu cihazdan kaldırıldı.`);
        const device = await readDeviceProfile();
        setProfile(device);
      } catch {
        setWhisperError('Whisper modeli kaldırılamadı. Lütfen tekrar deneyin.');
      }
    };
    if (Platform.OS === 'web') {
      void remove();
      return;
    }
    Alert.alert('Whisper modelini kaldır?', 'İndirilen model dosyası cihazdan silinir.', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Kaldır', style: 'destructive', onPress: () => void remove() },
    ]);
  };

  const bottomInset = Platform.OS === 'web' ? 42 : Math.max(insets.bottom, 16) + 18;

  return (
    <ScrollView
      style={[styles.screen, { backgroundColor: colors.background }]}
      contentContainerStyle={[
        styles.content,
        { paddingTop: Platform.OS === 'web' ? 67 : insets.top + 10, paddingBottom: bottomInset },
      ]}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.heading}>
        <View>
          <Text style={[styles.eyebrow, { color: colors.cyan }]}>YEREL MODEL YÖNETİMİ</Text>
          <Text style={[styles.title, { color: colors.foreground }]}>Cihaz profili</Text>
        </View>
        <Ionicons name="hardware-chip-outline" size={25} color={colors.cyan} />
      </View>

      <View style={[styles.hardwareCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.deviceHeadline}>
          <Text style={[styles.deviceName, { color: colors.foreground }]}>{profile?.modelName ?? 'Cihaz taranıyor'}</Text>
          <Text style={[styles.deviceOS, { color: colors.mutedForeground }]}>
            {profile ? `${profile.osName} ${profile.osVersion}` : '—'}
          </Text>
        </View>
        <View style={styles.statsRow}>
          <View style={styles.stat}>
            <Ionicons name="hardware-chip-outline" size={15} color={colors.cyan} />
            <Text style={[styles.statValue, { color: colors.foreground }]}>
              {formatBytes(profile?.totalMemoryBytes ?? null, 0)}
            </Text>
            <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>TOPLAM RAM</Text>
          </View>
          <View style={[styles.statDivider, { backgroundColor: colors.border }]} />
          <View style={styles.stat}>
            <Ionicons name="flash-outline" size={15} color={colors.cyan} />
            <Text style={[styles.statValue, { color: colors.foreground, fontSize: 11 }]}>
              {profile ? cpuSummary(profile.cpuArchitectures) : '—'}
            </Text>
            <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>İŞLEMCİ MİMARİSİ</Text>
          </View>
          <View style={[styles.statDivider, { backgroundColor: colors.border }]} />
          <View style={styles.stat}>
            <Ionicons name="server-outline" size={15} color={colors.cyan} />
            <Text style={[styles.statValue, { color: colors.foreground }]}>
              {formatBytes(profile?.freeStorageBytes ?? null, 1)}
            </Text>
            <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>BOŞ ALAN</Text>
          </View>
        </View>
        <Text style={[styles.hardwareFootnote, { color: colors.mutedForeground }]}>
          RAM toplam kapasitedir; işletim sistemi uygulamaya ayrılan anlık belleği paylaşmaz.
        </Text>
      </View>

      <View style={styles.sectionHeader}>
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Qwen 3.5 modelleri</Text>
        <Text style={[styles.sectionCaption, { color: colors.mutedForeground }]}>Cihaza özel öneri</Text>
      </View>
      <Text style={[styles.downloadNotice, { color: colors.mutedForeground }]}>
        GGUF dosyası indirildikten sonra llama.rn varsa yüklenir ve sohbet için kullanılabilir. Expo Go native motoru içermez; bu durumda model dosyası telefonda kalır ama yüklenemez.
      </Text>
      <View style={styles.modelList}>
        {MODEL_CATALOG.map((model) => (
          <ModelCard
            key={model.id}
            model={model}
            selected={selectedId === model.id}
            recommended={recommendedModel(profile).id === model.id}
            downloaded={Boolean(downloaded[model.id])}
            canDownload={Boolean(profile && canDownloadModel(model, profile))}
            storageInsufficient={Boolean(
              profile &&
                profile.freeStorageBytes !== null &&
                profile.freeStorageBytes < model.minimumFreeBytes,
            )}
            progress={downloadState?.modelId === model.id ? downloadState.progress : null}
            downloading={downloadState?.modelId === model.id}
            onSelect={() => void selectModel(model)}
            onDownload={() => confirmInstallModel(model)}
            onDelete={() => confirmDelete(model)}
          />
        ))}
      </View>

      <View style={styles.whisperSection}>
        <WhisperModelCard
          model={whisperModel}
          storageFallback={whisperStorageFallback}
          downloaded={Boolean(whisperDownloadedModel)}
          downloading={whisperDownloadState?.modelId === whisperModel.id}
          progress={
            whisperDownloadState?.modelId === whisperModel.id
              ? whisperDownloadState.progress
              : null
          }
          canDownload={canDownloadWhisper}
          storageInsufficient={whisperStorageInsufficient}
          nativeAvailable={whisperNativeAvailable}
          ready={whisperReady}
          onDownload={confirmWhisperDownload}
          onDelete={confirmWhisperDelete}
        />
        {whisperError ? (
          <View style={[styles.noticeBox, { borderColor: colors.destructive }]}>
            <Ionicons name="alert-circle-outline" size={16} color={colors.destructive} />
            <Text style={[styles.noticeText, { color: colors.destructive }]}>{whisperError}</Text>
          </View>
        ) : null}
      </View>

      {error || modelRuntime.loadError ? (
        <View style={[styles.noticeBox, { borderColor: colors.destructive }]}>
          <Ionicons name="alert-circle-outline" size={16} color={colors.destructive} />
          <Text style={[styles.noticeText, { color: colors.destructive }]}>
            {error ?? modelRuntime.loadError}
          </Text>
        </View>
      ) : null}
      {notice ? (
        <View style={[styles.noticeBox, { borderColor: colors.success }]}>
          <Ionicons name="checkmark-circle-outline" size={16} color={colors.success} />
          <Text style={[styles.noticeText, { color: colors.success }]}>{notice}</Text>
        </View>
      ) : null}

      <View style={[styles.runtimeCard, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
        <View style={styles.runtimeHeader}>
          <Ionicons name="construct-outline" size={16} color={colors.warning} />
          <Text style={[styles.runtimeTitle, { color: colors.foreground }]}>Yerel inference motoru</Text>
          <View style={[styles.runtimeState, { borderColor: modelRuntime.nativeAvailable ? colors.success : colors.warning }]}>
            <Text style={[styles.runtimeStateText, { color: modelRuntime.nativeAvailable ? colors.success : colors.warning }]}>
              {modelRuntime.state === 'loading'
                ? 'YÜKLENİYOR'
                : modelRuntime.nativeAvailable
                  ? 'BAĞLI'
                  : 'NATIVE GEREKİR'}
            </Text>
          </View>
        </View>
        <Text style={[styles.runtimeCopy, { color: colors.mutedForeground }]}>
          {modelRuntime.nativeAvailable
            ? 'llama.rn native motoru hazır. İndirilen seçili model çevrimdışı serbest sohbet için kullanılabilir.'
            : 'llama.rn C++ motoru standart Expo Go içinde bulunmaz. Yerel komutlar çalışır; serbest sohbet için native uygulama derlemesi gerekir.'}
        </Text>
      </View>

      <View style={[styles.voiceCard, { borderColor: colors.border }]}>
        <Text style={[styles.voiceTitle, { color: colors.foreground }]}>Ses modülleri için bağlantı noktaları</Text>
        <View style={styles.voiceRows}>
          <View style={styles.voiceRow}>
            <Ionicons name="mic-outline" size={15} color={colors.cyan} />
            <Text style={[styles.voiceLabel, { color: colors.secondaryForeground }]}>Whisper.cpp · konuşmayı yazıya çevirme</Text>
          </View>
          <View style={styles.voiceRow}>
            <Ionicons name="volume-medium-outline" size={15} color={colors.cyan} />
            <Text style={[styles.voiceLabel, { color: colors.secondaryForeground }]}>Piper · yerel sesli yanıt</Text>
          </View>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingHorizontal: 20 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  eyebrow: { fontSize: 9, fontWeight: '700', letterSpacing: 1.7 },
  title: { fontSize: 27, fontWeight: '600', marginTop: 5 },
  hardwareCard: { borderWidth: 1, padding: 15, marginTop: 16 },
  deviceHeadline: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  deviceName: { fontSize: 14, fontWeight: '600', flex: 1 },
  deviceOS: { fontSize: 10 },
  statsRow: { flexDirection: 'row', alignItems: 'center', marginTop: 18 },
  stat: { flex: 1, alignItems: 'center', gap: 6, minWidth: 0 },
  statValue: { fontSize: 13, fontWeight: '700', textAlign: 'center' },
  statLabel: { fontSize: 7, letterSpacing: 0.8, textAlign: 'center' },
  statDivider: { width: 1, height: 34 },
  hardwareFootnote: { fontSize: 9, lineHeight: 14, marginTop: 15 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 25 },
  sectionTitle: { fontSize: 16, fontWeight: '600' },
  sectionCaption: { fontSize: 9 },
  downloadNotice: { fontSize: 10, lineHeight: 15, marginTop: 6 },
  modelList: { gap: 9, marginTop: 12 },
  whisperSection: { marginTop: 20, gap: 8 },
  modelCard: { borderWidth: 1, padding: 13 },
  modelTopline: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  modelNameGroup: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  modelNameBody: { flex: 1 },
  radioMark: { width: 17, height: 17, borderWidth: 1, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 7, height: 7, borderRadius: 4 },
  modelName: { fontSize: 13, fontWeight: '600' },
  modelSub: { fontSize: 9, marginTop: 4 },
  whisperFootnote: { fontSize: 9, lineHeight: 14, marginTop: 9 },
  recommendedBadge: { paddingHorizontal: 7, paddingVertical: 4 },
  recommendedText: { fontSize: 7, letterSpacing: 0.8, fontWeight: '700' },
  selectArea: { paddingLeft: 27, paddingTop: 9, paddingBottom: 8 },
  modelRepo: { fontSize: 8 },
  downloadButton: {
    minHeight: 34,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    marginTop: 5,
  },
  downloadButtonText: { fontSize: 10, fontWeight: '600' },
  storageHint: { fontSize: 9, lineHeight: 13, marginTop: 6, paddingLeft: 27 },
  disabled: { opacity: 0.55 },
  pressed: { opacity: 0.72, transform: [{ scale: 0.99 }] },
  downloadStatus: { minHeight: 30, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 27 },
  downloadText: { fontSize: 10, fontWeight: '600' },
  progressTrack: { height: 3, flex: 1, overflow: 'hidden' },
  progressFill: { height: 3 },
  modelActions: { minHeight: 30, paddingLeft: 27, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  installedLabel: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  noticeBox: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, padding: 10, marginTop: 10 },
  noticeText: { flex: 1, fontSize: 10, lineHeight: 15 },
  runtimeCard: { borderWidth: 1, padding: 13, marginTop: 20 },
  runtimeHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  runtimeTitle: { fontSize: 12, fontWeight: '600', flex: 1 },
  runtimeState: { borderWidth: 1, paddingHorizontal: 6, paddingVertical: 4 },
  runtimeStateText: { fontSize: 7, fontWeight: '700', letterSpacing: 0.6 },
  runtimeCopy: { fontSize: 10, lineHeight: 16, marginTop: 10 },
  voiceCard: { borderWidth: 1, padding: 13, marginTop: 10 },
  voiceTitle: { fontSize: 11, fontWeight: '600' },
  voiceRows: { gap: 10, marginTop: 10 },
  voiceRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  voiceLabel: { fontSize: 10 },
});
