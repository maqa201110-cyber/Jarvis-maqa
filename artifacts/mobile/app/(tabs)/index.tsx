import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Circle, Line } from 'react-native-svg';
import { router, useFocusEffect } from 'expo-router';
import { useColors } from '@/hooks/useColors';
import { cpuSummary, formatBytes, readDeviceProfile, type DeviceProfile } from '@/services/device/system';
import { MODEL_CATALOG, recommendedModel } from '@/services/models/catalog';
import { useModelRuntime } from '@/services/models/model-context';
import {
  createMessage,
  listMessages,
  type ChatMessage,
} from '@/services/db';
import { runAssistantCommand } from '@/services/assistant/commands';
import {
  generate,
  getVisibleAssistantText,
  stopGeneration,
  stripThinkingBlocks,
} from '@/services/llm';
import {
  hasTurkishSpeechVoice,
  loadSpeechPreference,
  saveSpeechPreference,
  speakTurkishText,
  stopSpeaking,
} from '@/services/speech';
import * as Haptics from 'expo-haptics';

const QUICK_COMMANDS = ['Sistem durumu', 'Yardım', 'Not al'];

function CoreVisual({ color }: { color: string }) {
  return (
    <View style={styles.coreWrap} accessibilityLabel="JARVIS çevrimdışı çekirdeği">
      <Svg width={178} height={178} viewBox="0 0 178 178">
        <Circle cx="89" cy="89" r="77" fill="none" stroke={color} strokeOpacity="0.16" strokeWidth="1" />
        <Circle cx="89" cy="89" r="62" fill="none" stroke={color} strokeOpacity="0.34" strokeWidth="1" strokeDasharray="3 7" />
        <Circle cx="89" cy="89" r="45" fill="none" stroke={color} strokeOpacity="0.66" strokeWidth="1.5" />
        <Circle cx="89" cy="89" r="29" fill={color} fillOpacity="0.07" stroke={color} strokeOpacity="0.6" strokeWidth="1" />
        <Line x1="89" y1="11" x2="89" y2="34" stroke={color} strokeOpacity="0.58" strokeWidth="1" />
        <Line x1="89" y1="144" x2="89" y2="167" stroke={color} strokeOpacity="0.58" strokeWidth="1" />
        <Line x1="11" y1="89" x2="34" y2="89" stroke={color} strokeOpacity="0.58" strokeWidth="1" />
        <Line x1="144" y1="89" x2="167" y2="89" stroke={color} strokeOpacity="0.58" strokeWidth="1" />
        <Circle cx="89" cy="89" r="7" fill={color} />
        <Circle cx="89" cy="27" r="2.5" fill={color} />
        <Circle cx="151" cy="89" r="2.5" fill={color} />
      </Svg>
      <View style={styles.coreCaption}>
        <View style={[styles.liveDot, { backgroundColor: color }]} />
        <Text style={[styles.coreCaptionText, { color }]}>YEREL KOMUTLAR HAZIR</Text>
      </View>
    </View>
  );
}

function MessageBubble({
  message,
  canContinue,
  onContinue,
}: {
  message: ChatMessage;
  canContinue: boolean;
  onContinue: () => void;
}) {
  const colors = useColors();
  const isUser = message.role === 'user';
  return (
    <View style={[styles.messageRow, isUser && styles.userMessageRow]}>
      {!isUser && (
        <View style={[styles.messageMark, { borderColor: colors.cyanDim }]}>
          <Ionicons name="sparkles" size={13} color={colors.cyan} />
        </View>
      )}
      <View style={styles.messageContent}>
        <View
          style={[
            styles.messageBubble,
            {
              backgroundColor: isUser ? colors.accent : colors.card,
              borderColor: isUser ? colors.cyanDim : colors.border,
            },
            isUser && styles.userBubble,
          ]}
        >
          <Text style={[styles.messageText, { color: colors.foreground }]}>{message.content}</Text>
          <Text style={[styles.messageTime, { color: colors.mutedForeground }]}>
            {new Date(message.createdAt).toLocaleTimeString('tr-TR', {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </Text>
        </View>
        {canContinue ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Yanıtı devam ettir"
            testID="continue-generation"
            onPress={onContinue}
            style={({ pressed }) => [
              styles.continueButton,
              { borderColor: colors.outline },
              pressed && styles.pressed,
            ]}
          >
            <Text style={[styles.continueText, { color: colors.cyan }]}>Devam et</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

export default function AssistantScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const modelRuntime = useModelRuntime();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [profile, setProfile] = useState<DeviceProfile | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [continueMessageId, setContinueMessageId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [speechEnabled, setSpeechEnabled] = useState(false);
  const [speechPreferenceReady, setSpeechPreferenceReady] = useState(false);
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const stopRequestedRef = useRef(false);
  const speechEnabledRef = useRef(false);
  const speechTogglePendingRef = useRef(false);
  const speechRequestVersionRef = useRef(0);
  const missingTurkishVoiceWarnedRef = useRef(false);

  const stopCurrentSpeech = useCallback(() => {
    speechRequestVersionRef.current += 1;
    void stopSpeaking();
  }, []);

  const showMissingTurkishVoiceWarning = useCallback(() => {
    if (missingTurkishVoiceWarnedRef.current) return;
    missingTurkishVoiceWarnedRef.current = true;
    Alert.alert(
      'Türkçe ses gerekli',
      'Telefonda Türkçe ses paketi yok. Ayarlar → Google metin okuma → ses verisini yükle.',
    );
  }, []);

  const speakCompletedReply = useCallback(
    async (text: string) => {
      if (!speechEnabledRef.current || !text.trim()) return;
      const requestVersion = speechRequestVersionRef.current;
      try {
        const hasTurkishVoice = await hasTurkishSpeechVoice();
        if (
          !speechEnabledRef.current ||
          requestVersion !== speechRequestVersionRef.current
        ) {
          return;
        }
        if (!hasTurkishVoice) {
          showMissingTurkishVoiceWarning();
          return;
        }
        speakTurkishText(text);
      } catch {
        setError('Türkçe sesler kontrol edilemedi.');
      }
    },
    [showMissingTurkishVoiceWarning],
  );

  const toggleSpeech = async () => {
    if (!speechPreferenceReady || speechTogglePendingRef.current) return;
    speechTogglePendingRef.current = true;
    const enabled = !speechEnabledRef.current;
    speechEnabledRef.current = enabled;
    setSpeechEnabled(enabled);
    setError(null);

    if (!enabled) stopCurrentSpeech();

    try {
      await saveSpeechPreference(enabled);
    } catch {
      setError('Sesli yanıt tercihi kaydedilemedi.');
    }
    speechTogglePendingRef.current = false;

    if (enabled && speechEnabledRef.current) {
      try {
        const hasTurkishVoice = await hasTurkishSpeechVoice();
        if (speechEnabledRef.current && !hasTurkishVoice) {
          showMissingTurkishVoiceWarning();
        }
      } catch {
        setError('Türkçe sesler kontrol edilemedi.');
      }
    }
  };

  useEffect(() => {
    let active = true;
    const loadPreference = async () => {
      try {
        const enabled = await loadSpeechPreference();
        if (!active) return;
        speechEnabledRef.current = enabled;
        setSpeechEnabled(enabled);
        if (enabled) {
          const hasTurkishVoice = await hasTurkishSpeechVoice();
          if (active && speechEnabledRef.current && !hasTurkishVoice) {
            showMissingTurkishVoiceWarning();
          }
        }
      } catch {
        if (active) setError('Sesli yanıt tercihi yüklenemedi.');
      } finally {
        if (active) setSpeechPreferenceReady(true);
      }
    };

    void loadPreference();
    return () => {
      active = false;
      speechEnabledRef.current = false;
      stopCurrentSpeech();
    };
  }, [showMissingTurkishVoiceWarning, stopCurrentSpeech]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      const refresh = async () => {
        try {
          const [savedMessages, deviceProfile] = await Promise.all([
            listMessages(),
            readDeviceProfile(),
          ]);
          if (active) {
            setMessages(savedMessages);
            setProfile(deviceProfile);
            setError(null);
          }
        } catch {
          if (active) setError('Yerel hafızaya erişilemedi. Uygulamayı yeniden açıp tekrar deneyin.');
        } finally {
          if (active) setLoading(false);
        }
      };

      void refresh();
      const timer = setInterval(() => {
        void readDeviceProfile().then((value) => {
          if (active) setProfile(value);
        });
      }, 15_000);
      return () => {
        active = false;
        clearInterval(timer);
      };
    }, []),
  );

  const streamModelReply = async (
    history: ChatMessage[],
    prompt: string,
    liveMessage: ChatMessage,
  ) => {
    setMessages((current) => [...current, liveMessage]);
    setIsGenerating(true);
    stopRequestedRef.current = false;
    let streamedText = '';
    let generationSucceeded = true;

    try {
      const result = await generate(history, prompt, (token) => {
        if (stopRequestedRef.current) return;
        streamedText += token;
        const visible = getVisibleAssistantText(streamedText);
        const content = visible.text || (visible.thinking ? 'Düşünüyor…' : '');
        setMessages((current) =>
          current.map((message) =>
            message.id === liveMessage.id ? { ...message, content } : message,
          ),
        );
      });
      const finalText =
        stripThinkingBlocks(result.text).trim() ||
        getVisibleAssistantText(streamedText, true).text.trim();
      if (finalText) {
        const assistantMessage = await createMessage('assistant', finalText);
        setMessages((current) =>
          current.map((message) =>
            message.id === liveMessage.id ? assistantMessage : message,
          ),
        );
        if (!result.wasCutOff && !stopRequestedRef.current) {
          void speakCompletedReply(finalText);
        }
        setContinueMessageId(
          result.wasCutOff && !stopRequestedRef.current ? assistantMessage.id : null,
        );
      } else {
        setMessages((current) => current.filter((message) => message.id !== liveMessage.id));
        if (!stopRequestedRef.current) {
          generationSucceeded = false;
          setError('Model yanıt üretmedi. Lütfen yeniden deneyin.');
        }
      }
    } catch {
      const partialText = getVisibleAssistantText(streamedText, true).text.trim();
      if (stopRequestedRef.current && partialText) {
        const assistantMessage = await createMessage('assistant', stripThinkingBlocks(partialText));
        setMessages((current) =>
          current.map((message) =>
            message.id === liveMessage.id ? assistantMessage : message,
          ),
        );
      } else {
        generationSucceeded = false;
        setMessages((current) => current.filter((message) => message.id !== liveMessage.id));
        if (!stopRequestedRef.current) {
          setError('Çevrimdışı yanıt üretilemedi. Modeli Modeller sekmesinden yeniden yükleyin.');
        }
      }
    } finally {
      setIsGenerating(false);
    }

    if (generationSucceeded && !stopRequestedRef.current) {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }
  };

  const send = async (value = draft) => {
    const content = value.trim();
    if (!content || busy) return;
    stopCurrentSpeech();
    const history = messages.slice(-6);
    setDraft('');
    setBusy(true);
    setError(null);
    setContinueMessageId(null);
    try {
      await Haptics.selectionAsync();
      const userMessage = await createMessage('user', content);
      setMessages((current) => [...current, userMessage]);

      const reply = await runAssistantCommand(content);
      if (reply !== null) {
        const assistantMessage = await createMessage('assistant', reply);
        setMessages((current) => [...current, assistantMessage]);
        void speakCompletedReply(reply);
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        return;
      }

      if (modelRuntime.state !== 'loaded') {
        const guidance =
          modelRuntime.state === 'loading'
            ? 'Model yükleniyor. Hazır olduğunda mesajınızı yeniden gönderin.'
            : modelRuntime.loadError
              ? 'Model yüklenemedi. Modeller sekmesinden yeniden yükleyin.'
              : 'Serbest sohbet için Modeller sekmesinden bir model indirin ve yükleyin.';
        const assistantMessage = await createMessage('assistant', guidance);
        setMessages((current) => [...current, assistantMessage]);
        void speakCompletedReply(guidance);
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        return;
      }

      const liveMessage: ChatMessage = {
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 11)}`,
        role: 'assistant',
        content: '',
        createdAt: new Date().toISOString(),
      };
      await streamModelReply(history, content, liveMessage);
    } catch {
      setError('Komut çalıştırılamadı. Lütfen yeniden deneyin.');
    } finally {
      setBusy(false);
    }
  };

  const continueGeneration = async (messageId: string) => {
    if (busy || modelRuntime.state !== 'loaded') return;
    stopCurrentSpeech();
    const messageIndex = messages.findIndex((message) => message.id === messageId);
    if (messageIndex < 0) return;

    const history = messages.slice(0, messageIndex + 1).slice(-6);
    const liveMessage: ChatMessage = {
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 11)}`,
      role: 'assistant',
      content: '',
      createdAt: new Date().toISOString(),
    };
    setBusy(true);
    setError(null);
    setContinueMessageId(null);
    try {
      await streamModelReply(
        history,
        'Önceki yanıtını kaldığın yerden devam ettir. Tekrar etme.',
        liveMessage,
      );
    } catch {
      setError('Yanıt devam ettirilemedi. Lütfen yeniden deneyin.');
    } finally {
      setBusy(false);
    }
  };

  const stop = async () => {
    if (!isGenerating) return;
    stopRequestedRef.current = true;
    try {
      await stopGeneration();
    } catch {
      setError('Yanıt durdurulamadı. Lütfen tekrar deneyin.');
    }
  };

  const recommended = recommendedModel(profile);
  const activeModel = MODEL_CATALOG.find((model) => model.id === modelRuntime.modelId);
  const modelStateLabel =
    modelRuntime.state === 'loaded'
      ? 'YÜKLÜ'
      : modelRuntime.state === 'loading'
        ? 'YÜKLENİYOR'
        : 'YÜKLENMEDİ';
  const modelBadge = `${activeModel?.parameterCount ?? recommended.parameterCount} · ${modelStateLabel}`;
  const contentBottom = Platform.OS === 'web' ? 34 : Math.max(insets.bottom, 8);

  return (
    <KeyboardAvoidingView
      style={[styles.screen, { backgroundColor: colors.background }]}
      behavior="padding"
      keyboardVerticalOffset={0}
    >
      <View style={[styles.header, { paddingTop: Platform.OS === 'web' ? 67 : insets.top + 8 }]}>
        <View style={styles.brandLockup}>
          <View style={[styles.brandGlyph, { borderColor: colors.cyanDim }]}>
            <Ionicons name="aperture-outline" size={20} color={colors.cyan} />
          </View>
          <View>
            <Text style={[styles.brand, { color: colors.foreground }]}>JARVIS</Text>
            <Text style={[styles.brandSub, { color: colors.mutedForeground }]}>KİŞİSEL SİSTEM</Text>
          </View>
        </View>
        <View style={styles.headerRight}>
          <View style={[styles.offlineBadge, { borderColor: colors.outline }]}>
            <View style={[styles.liveDot, { backgroundColor: colors.success }]} />
            <Text style={[styles.offlineText, { color: colors.success }]}>ÇEVRİMDIŞI</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Model yöneticisini aç"
            testID="open-model-manager"
            onPress={() => router.push('/models')}
            hitSlop={10}
          >
            <Ionicons name="options-outline" size={22} color={colors.mutedForeground} />
          </Pressable>
        </View>
      </View>

      <View style={[styles.systemStrip, { borderColor: colors.border, backgroundColor: colors.surface }]}>
        <View style={styles.stripItem}>
          <Ionicons name="hardware-chip-outline" size={13} color={colors.cyan} />
          <Text style={[styles.stripText, { color: colors.secondaryForeground }]}>
            {formatBytes(profile?.totalMemoryBytes ?? null, 0)} RAM
          </Text>
        </View>
        <View style={[styles.stripDivider, { backgroundColor: colors.border }]} />
        <View style={styles.stripItem}>
          <Ionicons name="flash-outline" size={13} color={colors.cyan} />
          <Text style={[styles.stripText, { color: colors.secondaryForeground }]}>
            {profile ? cpuSummary(profile.cpuArchitectures) : 'Taranıyor'}
          </Text>
        </View>
        <View style={[styles.stripDivider, { backgroundColor: colors.border }]} />
        <View style={styles.stripItem}>
          <Ionicons name="cube-outline" size={13} color={colors.cyan} />
          <Text style={[styles.stripText, { color: colors.secondaryForeground }]} numberOfLines={1}>
            {modelBadge}
          </Text>
        </View>
      </View>

      {messages.length === 0 && !loading ? (
        <View style={styles.welcomeArea}>
          <CoreVisual color={colors.cyan} />
          <Text style={[styles.welcomeTitle, { color: colors.foreground }]}>Sistem hazır.</Text>
          <Text style={[styles.welcomeCopy, { color: colors.mutedForeground }]}>
            Notlarını kaydet, hatırlatıcı kur veya cihaz durumunu sor. Bu komutlar internet kullanmaz.
          </Text>
          <View style={styles.quickCommands}>
            {QUICK_COMMANDS.map((command) => (
              <Pressable
                key={command}
                accessibilityRole="button"
                testID={`quick-${command.toLowerCase().replaceAll(' ', '-')}`}
                onPress={() => {
                  if (command === 'Not al') {
                    setDraft('Not al: ');
                    inputRef.current?.focus();
                  } else {
                    void send(command.toLocaleLowerCase('tr-TR'));
                  }
                }}
                style={({ pressed }) => [
                  styles.quickChip,
                  { borderColor: colors.outline, backgroundColor: colors.card },
                  pressed && styles.pressed,
                ]}
              >
                <Text style={[styles.quickText, { color: colors.secondaryForeground }]}>{command}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : (
        <FlatList
          style={styles.messageList}
          contentContainerStyle={styles.messageListContent}
          data={[...messages].reverse()}
          inverted
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <MessageBubble
              message={item}
              canContinue={continueMessageId === item.id && !busy}
              onContinue={() => void continueGeneration(item.id)}
            />
          )}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          scrollEnabled={messages.length > 0}
            ListHeaderComponent={
            busy ? (
              <View style={styles.thinkingRow}>
                <ActivityIndicator color={colors.cyan} size="small" />
                <Text style={[styles.thinkingText, { color: colors.mutedForeground }]}>
                  {isGenerating ? 'Yerel model yanıt yazıyor' : 'Yerel komut işleniyor'}
                </Text>
              </View>
              ) : undefined
          }
          ListEmptyComponent={
            loading ? (
              <View style={styles.loadingView}>
                <ActivityIndicator color={colors.cyan} />
              </View>
              ) : undefined
          }
        />
      )}

      {error ? (
        <View style={[styles.errorBar, { borderColor: colors.destructive, backgroundColor: colors.card }]}>
          <Ionicons name="alert-circle-outline" size={16} color={colors.destructive} />
          <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text>
        </View>
      ) : null}

      <View style={[styles.composerDock, { paddingBottom: contentBottom }]}>
        <View style={[styles.composer, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <TextInput
            ref={inputRef}
            accessibilityLabel="JARVIS komutunu yaz"
            testID="assistant-input"
            value={draft}
            onChangeText={setDraft}
            onSubmitEditing={() => void send()}
            placeholder="Bir komut yaz…"
            placeholderTextColor={colors.mutedForeground}
            style={[styles.input, { color: colors.foreground }]}
            multiline
            maxLength={1200}
            returnKeyType="send"
            blurOnSubmit={false}
            editable={!busy}
          />
          <Pressable
            accessibilityRole="switch"
            accessibilityLabel={`Sesli yanıt ${speechEnabled ? 'açık' : 'kapalı'}`}
            accessibilityHint="Asistan yanıtlarını Türkçe sesle okur"
            accessibilityState={{ checked: speechEnabled, disabled: !speechPreferenceReady }}
            testID="toggle-speech"
            disabled={!speechPreferenceReady}
            onPress={() => void toggleSpeech()}
            style={({ pressed }) => [styles.speechToggle, pressed && styles.pressed]}
            hitSlop={8}
          >
            <Ionicons
              name={speechEnabled ? 'volume-high-outline' : 'volume-mute-outline'}
              size={22}
              color={speechEnabled ? colors.cyan : colors.mutedForeground}
            />
            <Text style={[styles.speechToggleText, { color: colors.secondaryForeground }]}>
              Sesli yanıt
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isGenerating ? 'Yanıtı durdur' : 'Komutu gönder'}
            testID={isGenerating ? 'stop-generation' : 'send-command'}
            disabled={isGenerating ? false : !draft.trim() || busy}
            onPress={() => void (isGenerating ? stop() : send())}
            hitSlop={10}
          >
            {isGenerating ? (
              <Ionicons name="stop-circle" size={32} color={colors.destructive} />
            ) : busy ? (
              <ActivityIndicator size="small" color={colors.cyan} />
            ) : (
              <Ionicons
                name="arrow-up-circle"
                size={34}
                color={draft.trim() ? colors.cyan : colors.mutedForeground}
              />
            )}
          </Pressable>
        </View>
        <Text style={[styles.footerNote, { color: colors.mutedForeground }]}>
          Konuşmalar bu cihazda saklanır
        </Text>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    paddingHorizontal: 22,
    paddingBottom: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  brandLockup: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  brandGlyph: {
    width: 38,
    height: 38,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brand: { fontSize: 17, fontWeight: '700', letterSpacing: 2.4 },
  brandSub: { fontSize: 8, fontWeight: '600', letterSpacing: 1.8, marginTop: 3 },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  offlineBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  offlineText: { fontSize: 8, letterSpacing: 1.15, fontWeight: '700' },
  liveDot: { width: 6, height: 6, borderRadius: 3 },
  systemStrip: {
    marginHorizontal: 18,
    minHeight: 38,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 8,
  },
  stripItem: { flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1 },
  stripText: { fontSize: 9, fontWeight: '600', letterSpacing: 0.2 },
  stripDivider: { width: 1, height: 15 },
  welcomeArea: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 28 },
  coreWrap: { alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  coreCaption: { marginTop: -7, flexDirection: 'row', alignItems: 'center', gap: 7 },
  coreCaptionText: { fontSize: 8, letterSpacing: 1.8, fontWeight: '700' },
  welcomeTitle: { fontSize: 27, fontWeight: '600', letterSpacing: 0.2, marginTop: 4 },
  welcomeCopy: {
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'center',
    maxWidth: 290,
    marginTop: 9,
  },
  quickCommands: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 20 },
  quickChip: { borderWidth: 1, paddingHorizontal: 12, paddingVertical: 9 },
  quickText: { fontSize: 11, fontWeight: '500' },
  messageList: { flex: 1, marginTop: 10 },
  messageListContent: { paddingHorizontal: 17, paddingTop: 16, paddingBottom: 14, flexGrow: 1 },
  messageRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginBottom: 14 },
  userMessageRow: { justifyContent: 'flex-end' },
  messageContent: { maxWidth: '84%', flexShrink: 1 },
  messageMark: {
    width: 26,
    height: 26,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  messageBubble: {
    maxWidth: '100%',
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingTop: 11,
    paddingBottom: 8,
    borderTopLeftRadius: 3,
    borderTopRightRadius: 15,
    borderBottomLeftRadius: 15,
    borderBottomRightRadius: 15,
  },
  userBubble: { borderTopLeftRadius: 15, borderTopRightRadius: 3 },
  messageText: { fontSize: 14, lineHeight: 21 },
  messageTime: { fontSize: 9, textAlign: 'right', marginTop: 6 },
  continueButton: {
    alignSelf: 'flex-start',
    marginTop: 6,
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  continueText: { fontSize: 10, fontWeight: '600' },
  thinkingRow: { flexDirection: 'row', alignItems: 'center', gap: 9, padding: 14 },
  thinkingText: { fontSize: 11 },
  loadingView: { flex: 1, minHeight: 100, justifyContent: 'center', alignItems: 'center' },
  errorBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginHorizontal: 18,
    marginBottom: 7,
  },
  errorText: { fontSize: 11, flex: 1 },
  composerDock: { paddingHorizontal: 16, paddingTop: 9 },
  composer: {
    minHeight: 54,
    maxHeight: 124,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 15,
    paddingRight: 11,
    gap: 8,
    borderRadius: 18,
  },
  input: { flex: 1, fontSize: 14, lineHeight: 20, paddingTop: 14, paddingBottom: 12, maxHeight: 98 },
  speechToggle: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    gap: 3,
  },
  speechToggleText: { fontSize: 8, fontWeight: '600' },
  footerNote: { fontSize: 9, textAlign: 'center', marginTop: 8, letterSpacing: 0.3 },
  pressed: { opacity: 0.72, transform: [{ scale: 0.98 }] },
});
