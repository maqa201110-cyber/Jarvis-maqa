import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  FlatList,
  Keyboard,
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
import {
  cancelListening,
  finishListening,
  isVoiceInputAvailable,
  setListeningLevelHandler,
  startListening,
} from '../../src/services/voice';

const QUICK_COMMANDS = ['Sistem durumu', 'Yardım', 'Not al', 'Hatırlatıcı kur'];

type VoiceState = 'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking';

const VOICE_STATE_META: Record<VoiceState, { label: string; period: number; scale: number }> = {
  idle: { label: 'HAZIR', period: 2800, scale: 1.08 },
  listening: { label: 'DİNLİYORUM', period: 700, scale: 1.28 },
  transcribing: { label: 'ÇÖZÜMLÜYORUM', period: 950, scale: 1.14 },
  thinking: { label: 'DÜŞÜNÜYORUM', period: 1150, scale: 1.18 },
  speaking: { label: 'KONUŞUYORUM', period: 560, scale: 1.2 },
};

function stateColor(state: VoiceState, colors: ReturnType<typeof useColors>): string {
  switch (state) {
    case 'listening':
      return colors.destructive;
    case 'transcribing':
      return colors.warning;
    case 'speaking':
      return colors.success;
    default:
      return colors.cyan;
  }
}

function useVoicePulse(state: VoiceState): Animated.Value {
  const [pulse] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const half = VOICE_STATE_META[state].period / 2;
    pulse.setValue(0);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: half,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: half,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, state]);
  return pulse;
}

function StatusOrb({ state, size = 30 }: { state: VoiceState; size?: number }) {
  const colors = useColors();
  const pulse = useVoicePulse(state);
  const tint = stateColor(state, colors);
  const scale = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [1, VOICE_STATE_META[state].scale],
  });
  const ringOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.9, 0.25] });
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View
        style={{
          position: 'absolute',
          width: size,
          height: size,
          borderRadius: size / 2,
          borderWidth: 1.5,
          borderColor: tint,
          opacity: ringOpacity,
          transform: [{ scale }],
        }}
      />
      <View
        style={{
          width: size * 0.34,
          height: size * 0.34,
          borderRadius: size * 0.17,
          backgroundColor: tint,
        }}
      />
    </View>
  );
}

const BAR_COUNT = 23;

function barShape(index: number): number {
  const center = (BAR_COUNT - 1) / 2;
  const envelope = 1 - Math.abs(index - center) / (center + 1);
  const jitter = 0.55 + 0.45 * Math.abs(Math.sin(index * 2.399));
  return envelope * jitter;
}

function VoiceBars({ state, level }: { state: VoiceState; level: number }) {
  const colors = useColors();
  const pulse = useVoicePulse(state);
  const tint = stateColor(state, colors);
  const energy =
    state === 'listening'
      ? Math.max(0.2, level)
      : state === 'speaking'
        ? 0.85
        : state === 'thinking'
          ? 0.55
          : state === 'transcribing'
            ? 0.4
            : 0.1;
  return (
    <View
      style={styles.barsRow}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {Array.from({ length: BAR_COUNT }, (_, index) => {
        const shape = barShape(index);
        const low = 0.1 + 0.05 * shape;
        const high = Math.max(low + 0.05, Math.min(1, 0.1 + energy * shape * 1.15));
        const mid = (low + high) / 2;
        const phase = index % 3;
        const scaleY =
          phase === 0
            ? pulse.interpolate({ inputRange: [0, 1], outputRange: [low, high] })
            : phase === 1
              ? pulse.interpolate({ inputRange: [0, 1], outputRange: [high, low] })
              : pulse.interpolate({ inputRange: [0, 0.5, 1], outputRange: [mid, low, high] });
        return (
          <Animated.View
            key={index}
            style={[styles.bar, { backgroundColor: tint, transform: [{ scaleY }] }]}
          />
        );
      })}
    </View>
  );
}

function CoreVisual({ state, size = 198 }: { state: VoiceState; size?: number }) {
  const colors = useColors();
  const color = stateColor(state, colors);
  const meta = VOICE_STATE_META[state];
  return (
    <View style={styles.coreWrap} accessibilityLabel="JARVIS çevrimdışı çekirdeği">
      <View style={styles.coreArtwork}>
        <Svg width={size} height={size} viewBox="0 0 200 200">
          <Circle cx="100" cy="100" r="94" fill="none" stroke={color} strokeOpacity="0.10" strokeWidth="1" />
          <Circle cx="100" cy="100" r="84" fill="none" stroke={color} strokeOpacity="0.22" strokeWidth="1" strokeDasharray="2 5" />
          <Circle cx="100" cy="100" r="70" fill="none" stroke={color} strokeOpacity="0.38" strokeWidth="1.2" strokeDasharray="38 5 8 5" />
          <Circle cx="100" cy="100" r="57" fill="none" stroke={color} strokeOpacity="0.18" strokeWidth="1" />
          <Circle cx="100" cy="100" r="43" fill={color} fillOpacity="0.035" stroke={color} strokeOpacity="0.62" strokeWidth="1.3" />
          <Circle cx="100" cy="100" r="27" fill={color} fillOpacity="0.07" stroke={color} strokeOpacity="0.48" strokeWidth="1" />
          {Array.from({ length: 48 }, (_, i) => {
            const angle = (Math.PI * 2 * i) / 48;
            const major = i % 4 === 0;
            const r1 = major ? 83 : 87;
            const r2 = 93;
            return (
              <Line
                key={i}
                x1={100 + Math.cos(angle) * r1}
                y1={100 + Math.sin(angle) * r1}
                x2={100 + Math.cos(angle) * r2}
                y2={100 + Math.sin(angle) * r2}
                stroke={color}
                strokeOpacity={major ? 0.72 : 0.28}
                strokeWidth={major ? 1.4 : 0.8}
              />
            );
          })}
          <Line x1="100" y1="8" x2="100" y2="48" stroke={color} strokeOpacity="0.5" strokeWidth="1" />
          <Line x1="100" y1="152" x2="100" y2="192" stroke={color} strokeOpacity="0.5" strokeWidth="1" />
          <Line x1="8" y1="100" x2="48" y2="100" stroke={color} strokeOpacity="0.5" strokeWidth="1" />
          <Line x1="152" y1="100" x2="192" y2="100" stroke={color} strokeOpacity="0.5" strokeWidth="1" />
          <Circle cx="100" cy="100" r="16" fill={color} fillOpacity="0.08" stroke={color} strokeOpacity="0.72" strokeWidth="1" />
          <Circle cx="100" cy="100" r="5" fill={color} />
          <Circle cx="100" cy="30" r="3" fill={color} />
          <Circle cx="170" cy="100" r="3" fill={color} />
          <Circle cx="100" cy="170" r="3" fill={color} />
          <Circle cx="30" cy="100" r="3" fill={color} />
          <Circle cx="149" cy="51" r="2.5" fill={color} fillOpacity="0.8" />
          <Circle cx="51" cy="149" r="2.5" fill={color} fillOpacity="0.8" />
        </Svg>
        <View style={[styles.coreCenterGlow, { borderColor: color, backgroundColor: color + '12' }]}>
          <Ionicons name="aperture-outline" size={30} color={color} />
        </View>
      </View>
      <View style={styles.coreCaption}>
        <View style={[styles.liveDot, { backgroundColor: color }]} />
        <Text style={[styles.coreCaptionText, { color }]}>
          {state === 'idle' ? 'YEREL SİSTEM AKTİF' : meta.label}
        </Text>
        <View style={[styles.liveDot, { backgroundColor: color }]} />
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
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [level, setLevel] = useState(0);
  const voiceInputAvailable = isVoiceInputAvailable();
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const stopRequestedRef = useRef(false);
  const speechEnabledRef = useRef(false);
  const speechTogglePendingRef = useRef(false);
  const speechRequestVersionRef = useRef(0);
  const missingTurkishVoiceWarnedRef = useRef(false);

  const stopCurrentSpeech = useCallback(() => {
    speechRequestVersionRef.current += 1;
    setSpeaking(false);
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
        speakTurkishText(text, {
          onStart: () => setSpeaking(true),
          onDone: () => setSpeaking(false),
          onStopped: () => setSpeaking(false),
          onError: () => setSpeaking(false),
        });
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

  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardVisible(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardVisible(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  useEffect(() => {
    setListeningLevelHandler(setLevel);
    return () => setListeningLevelHandler(null);
  }, []);

  useFocusEffect(
    useCallback(
      () => () => {
        void cancelListening();
        setListening(false);
      },
      [],
    ),
  );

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

  const toggleListening = async () => {
    if (busy || transcribing) return;
    setError(null);

    if (listening) {
      setListening(false);
      setTranscribing(true);
      let recognized: string | null = null;
      try {
        const outcome = await finishListening();
        if (outcome.ok) {
          recognized = outcome.text;
        } else {
          setError(outcome.message);
        }
      } catch {
        setError('Ses çözümlenemedi. Lütfen yeniden deneyin.');
      } finally {
        setTranscribing(false);
      }
      if (recognized) await send(recognized);
      return;
    }

    stopCurrentSpeech();
    try {
      const outcome = await startListening();
      if (outcome.ok) {
        setListening(true);
        await Haptics.selectionAsync();
      } else {
        setError(outcome.message);
      }
    } catch {
      setError('Mikrofon başlatılamadı. Lütfen yeniden deneyin.');
    }
  };

  const voiceState: VoiceState = listening
    ? 'listening'
    : transcribing
      ? 'transcribing'
      : busy || isGenerating
        ? 'thinking'
        : speaking
          ? 'speaking'
          : 'idle';
  const voiceMeta = VOICE_STATE_META[voiceState];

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
            <Text style={[styles.brandSub, { color: colors.mutedForeground }]}>KİŞİSEL YAPAY ZEKA SİSTEMİ</Text>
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

      {messages.length > 0 && !keyboardVisible ? (
        <View style={styles.persistentCore}>
          <CoreVisual state={voiceState} size={92} />
          <VoiceBars state={voiceState} level={level} />
        </View>
      ) : null}

      {messages.length > 0 && keyboardVisible ? (
        <View
          style={styles.statusRow}
          accessibilityRole="text"
          accessibilityLabel={`Durum: ${voiceMeta.label}`}
        >
          <StatusOrb state={voiceState} />
          <Text style={[styles.statusText, { color: stateColor(voiceState, colors) }]}>
            {voiceMeta.label}
          </Text>
        </View>
      ) : null}

      {messages.length === 0 && !loading ? (
        <View style={styles.welcomeArea}>
          <CoreVisual state={voiceState} />
          <VoiceBars state={voiceState} level={level} />
          <Text style={[styles.welcomeTitle, { color: colors.foreground }]}>Sistem hazır.</Text>
          <Text style={[styles.welcomeCopy, { color: colors.mutedForeground }]}>
            Notlarını kaydet, hatırlatıcı kur veya cihaz durumunu sor. Bu komutlar internet kullanmaz.
          </Text>
          <View style={styles.quickCommands}>
            {QUICK_COMMANDS.map((command) => {
              const icon = command === 'Sistem durumu'
                ? 'pulse-outline'
                : command === 'Yardım'
                  ? 'help-circle-outline'
                  : command === 'Not al'
                    ? 'create-outline'
                    : 'alarm-outline';
              const description = command === 'Sistem durumu'
                ? 'Cihaz bilgilerini görüntüle'
                : command === 'Yardım'
                  ? 'Kullanılabilir komutları gör'
                  : command === 'Not al'
                    ? 'Hızlıca bir not oluştur'
                    : 'Yeni bir hatırlatıcı ekle';
              return (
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
                    styles.quickCard,
                    { borderColor: colors.border, backgroundColor: colors.surface },
                    pressed && styles.pressed,
                  ]}
                >
                  <View style={[styles.quickIcon, { borderColor: colors.cyanDim, backgroundColor: colors.cyan + '12' }]}>
                    <Ionicons name={icon as any} size={19} color={colors.cyan} />
                  </View>
                  <View style={styles.quickCardCopy}>
                    <Text style={[styles.quickText, { color: colors.foreground }]}>{command}</Text>
                    <Text style={[styles.quickDescription, { color: colors.mutedForeground }]}>{description}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
                </Pressable>
              );
            })}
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
          {voiceInputAvailable ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={listening ? 'Dinlemeyi bitir ve gönder' : 'Konuşarak komut ver'}
              testID="toggle-listening"
              disabled={busy || transcribing}
              onPress={() => void toggleListening()}
              style={({ pressed }) => [styles.micButton, pressed && styles.pressed]}
              hitSlop={8}
            >
              {transcribing ? (
                <ActivityIndicator size="small" color={colors.warning} />
              ) : (
                <Ionicons
                  name={listening ? 'stop-circle' : 'mic-outline'}
                  size={listening ? 30 : 24}
                  color={listening ? colors.destructive : colors.cyan}
                />
              )}
            </Pressable>
          ) : null}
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
  coreArtwork: { alignItems: 'center', justifyContent: 'center' },
  coreCenterGlow: { position: 'absolute', width: 54, height: 54, borderRadius: 27, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  coreCaption: { marginTop: -2, flexDirection: 'row', alignItems: 'center', gap: 9 },
  coreCaptionText: { fontSize: 8, letterSpacing: 1.8, fontWeight: '700' },
  welcomeTitle: { fontSize: 27, fontWeight: '600', letterSpacing: 0.2, marginTop: 4 },
  welcomeCopy: {
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'center',
    maxWidth: 290,
    marginTop: 9,
  },
  quickCommands: { width: '100%', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 9, marginTop: 20 },
  quickCard: { width: '48.3%', minHeight: 68, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 8 },
  quickIcon: { width: 34, height: 34, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  quickCardCopy: { flex: 1, minWidth: 0 },
  quickText: { fontSize: 11, fontWeight: '700' },
  quickDescription: { fontSize: 8, lineHeight: 12, marginTop: 4 },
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
  persistentCore: { alignItems: 'center', marginTop: 6 },
  barsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    height: 36,
    marginTop: 6,
    marginBottom: 6,
  },
  bar: { width: 3, height: 34, borderRadius: 2 },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    marginTop: 8,
    minHeight: 34,
  },
  statusText: { fontSize: 9, fontWeight: '700', letterSpacing: 1.6 },
  micButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  footerNote: { fontSize: 9, textAlign: 'center', marginTop: 8, letterSpacing: 0.3 },
  pressed: { opacity: 0.72, transform: [{ scale: 0.98 }] },
});
