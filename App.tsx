import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  HardwareSelectionResult,
  MODEL_PROFILES,
  QwenModelId,
  getLocalModelPath,
  selectOptimalQwenModel,
} from './src/services/hardwareModelSelector';
import { generateOfflineResponse, loadLocalQwenModel } from './src/services/localLlmService';
import {
  ChatMessageRecord,
  NoteRecord,
  executeJarvisCommand,
  initMemoryDatabase,
  listNotes,
  loadRecentMessages,
  saveChatMessage,
} from './src/services/memoryAndCommandsService';
import {
  VoiceActivityState,
  VoiceEngineStatus,
  getVoiceEngineStatus,
  speakWithPiper,
  startTurkishListening,
  stopVoicePlayback,
} from './src/services/voiceEngineService';

type ActiveTab = 'assistant' | 'memory' | 'models';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('assistant');
  const [hardware, setHardware] = useState<HardwareSelectionResult | null>(null);
  const [selectedModelId, setSelectedModelId] = useState<QwenModelId>('qwen3.5-0.8b-q4_k_m');
  const [modelStatusText, setModelStatusText] = useState<string>('Donanım taranıyor...');
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [notes, setNotes] = useState<NoteRecord[]>([]);
  const [inputText, setInputText] = useState<string>('');
  const [isBusy, setIsBusy] = useState<boolean>(false);
  const [voiceState, setVoiceState] = useState<VoiceActivityState>('idle');
  const [voiceStatus, setVoiceStatus] = useState<VoiceEngineStatus | null>(null);
  const [dbModeText, setDbModeText] = useState<string>('Başlatılıyor');

  const pulseAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: voiceState === 'idle' ? 1.06 : 1.22,
          duration: voiceState === 'idle' ? 1400 : 650,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: voiceState === 'idle' ? 1400 : 650,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulseAnim, voiceState]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const dbInit = await initMemoryDatabase();
      if (mounted) {
        setDbModeText(dbInit.sqliteActive ? 'SQLite Aktif' : 'Güvenli Bellek Modu');
      }

      const hw = await selectOptimalQwenModel();
      if (mounted) {
        setHardware(hw);
        setSelectedModelId(hw.selectedModel.id);
        setModelStatusText(hw.reason);
      }

      const history = await loadRecentMessages(50);
      const savedNotes = await listNotes();
      const vStatus = await getVoiceEngineStatus();

      if (mounted) {
        setMessages(history);
        setNotes(savedNotes);
        setVoiceStatus(vStatus);
        setVoiceState(vStatus.state);
      }
    })();

    return () => {
      mounted = false;
    };
  }, []);

  const refreshMemoryTab = async () => {
    const currentNotes = await listNotes();
    setNotes(currentNotes);
  };

  const handleSelectAndLoadModel = async (modelId: QwenModelId) => {
    setSelectedModelId(modelId);
    const updatedHw = await selectOptimalQwenModel(modelId);
    setHardware(updatedHw);
    const profile = MODEL_PROFILES[modelId];
    const loadRes = await loadLocalQwenModel(modelId, profile.contextSize);
    setModelStatusText(loadRes.message);
  };

  const handleSendPrompt = async (explicitText?: string) => {
    const query = (explicitText ?? inputText).trim();
    if (!query || isBusy) {
      return;
    }

    setIsBusy(true);
    setVoiceState('processing');
    if (!explicitText) {
      setInputText('');
    }

    try {
      const userRec = await saveChatMessage('user', query);
      setMessages((prev) => [...prev, userRec]);

      const llmResult = await generateOfflineResponse(query, selectedModelId);
      const cmdResult = await executeJarvisCommand(llmResult.command, hardware);

      const finalReply = cmdResult.handled
        ? `${cmdResult.outputText}\n${llmResult.text}`
        : llmResult.text;

      const assistantRec = await saveChatMessage('assistant', finalReply);
      setMessages((prev) => [...prev, assistantRec]);

      if (llmResult.command.type === 'note_add' || llmResult.command.type === 'note_list') {
        await refreshMemoryTab();
      }

      const ttsRes = await speakWithPiper(cmdResult.handled ? cmdResult.outputText : llmResult.text);
      setVoiceState(ttsRes.state);
      const vStatus = await getVoiceEngineStatus();
      setVoiceStatus(vStatus);
    } finally {
      setIsBusy(false);
      setVoiceState((prev) => (prev === 'speaking' ? 'idle' : 'idle'));
    }
  };

  const handleVoiceTrigger = async () => {
    if (isBusy) {
      return;
    }
    if (voiceState === 'speaking') {
      await stopVoicePlayback();
      setVoiceState('idle');
      return;
    }

    setVoiceState('listening');
    const sttRes = await startTurkishListening();
    const vStatus = await getVoiceEngineStatus();
    setVoiceStatus(vStatus);

    if (sttRes.ok && sttRes.transcript) {
      await handleSendPrompt(sttRes.transcript);
    } else {
      setVoiceState(sttRes.state);
      const infoRec = await saveChatMessage('system', sttRes.message);
      setMessages((prev) => [...prev, infoRec]);
    }
  };

  const ringColor =
    voiceState === 'listening'
      ? '#38BDF8'
      : voiceState === 'speaking'
      ? '#A855F7'
      : voiceState === 'processing'
      ? '#F59E0B'
      : voiceState === 'error'
      ? '#EF4444'
      : '#22D3EE';

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#070B14" />

      <View style={styles.header}>
        <View>
          <Text style={styles.brandTitle}>J.A.R.V.I.S // OFFLINE</Text>
          <Text style={styles.brandSub}>
            {MODEL_PROFILES[selectedModelId].label} • {dbModeText}
          </Text>
        </View>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{voiceState.toUpperCase()}</Text>
        </View>
      </View>

      <View style={styles.hudSection}>
        <Animated.View
          style={[
            styles.outerRing,
            {
              borderColor: ringColor,
              transform: [{ scale: pulseAnim }],
            },
          ]}
        >
          <View style={[styles.innerCore, { borderColor: ringColor }]}>
            <Text style={styles.coreLabel}>JARVIS</Text>
            <Text style={styles.coreSub}>
              RAM: {hardware?.ramGb !== null && hardware?.ramGb !== undefined ? `${hardware.ramGb}GB` : '--'} |{' '}
              {hardware?.freeStorageMb !== null && hardware?.freeStorageMb !== undefined
                ? `${hardware.freeStorageMb}MB`
                : '--'}
            </Text>
          </View>
        </Animated.View>
        <Text style={styles.statusHint} numberOfLines={2}>
          {modelStatusText}
        </Text>
      </View>

      <View style={styles.tabBar}>
        {(['assistant', 'memory', 'models'] as ActiveTab[]).map((tab) => {
          const active = activeTab === tab;
          const title = tab === 'assistant' ? 'Asistan' : tab === 'memory' ? 'Hafıza' : 'Modeller';
          return (
            <TouchableOpacity
              key={tab}
              style={[styles.tabBtn, active && styles.tabBtnActive]}
              onPress={() => {
                setActiveTab(tab);
                if (tab === 'memory') {
                  void refreshMemoryTab();
                }
              }}
            >
              <Text style={[styles.tabText, active && styles.tabTextActive]}>{title}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {activeTab === 'assistant' && (
        <View style={styles.panel}>
          <ScrollView style={styles.chatList} contentContainerStyle={styles.chatContent}>
            {messages.length === 0 ? (
              <Text style={styles.emptyText}>
                Komut veya mesaj girin. Örnek: "not al yarın 08:00 antrenman", "notları listele",
                "07:30 alarm kur", "sistem durumu".
              </Text>
            ) : (
              messages.map((m) => (
                <View
                  key={m.id}
                  style={[
                    styles.bubble,
                    m.role === 'user'
                      ? styles.userBubble
                      : m.role === 'system'
                      ? styles.sysBubble
                      : styles.aiBubble,
                  ]}
                >
                  <Text style={styles.bubbleRole}>{m.role.toUpperCase()}</Text>
                  <Text style={styles.bubbleText}>{m.content}</Text>
                </View>
              ))
            )}
          </ScrollView>

          <View style={styles.inputRow}>
            <TouchableOpacity style={styles.micBtn} onPress={() => void handleVoiceTrigger()}>
              <Text style={styles.micBtnText}>
                {voiceState === 'speaking' ? 'SUS' : voiceState === 'listening' ? 'DİNLE' : 'SES'}
              </Text>
            </TouchableOpacity>

            <TextInput
              style={styles.input}
              placeholder="JARVIS'e yaz veya komut ver..."
              placeholderTextColor="#64748B"
              value={inputText}
              onChangeText={setInputText}
              onSubmitEditing={() => void handleSendPrompt()}
            />

            <TouchableOpacity
              style={[styles.sendBtn, isBusy && styles.disabledBtn]}
              disabled={isBusy}
              onPress={() => void handleSendPrompt()}
            >
              <Text style={styles.sendBtnText}>{isBusy ? '...' : 'GÖNDER'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {activeTab === 'memory' && (
        <ScrollView style={styles.panel} contentContainerStyle={styles.cardList}>
          <Text style={styles.sectionTitle}>Kayıtlı Notlar ({notes.length})</Text>
          {notes.length === 0 ? (
            <Text style={styles.emptyText}>Henüz not eklenmedi.</Text>
          ) : (
            notes.map((n) => (
              <View key={n.id} style={styles.card}>
                <Text style={styles.cardTitle}>Not #{n.id}</Text>
                <Text style={styles.cardBody}>{n.content}</Text>
              </View>
            ))
          )}
        </ScrollView>
      )}

      {activeTab === 'models' && (
        <ScrollView style={styles.panel} contentContainerStyle={styles.cardList}>
          <Text style={styles.sectionTitle}>Qwen 3.5 GGUF Modelleri</Text>
          {(Object.keys(MODEL_PROFILES) as QwenModelId[]).map((id) => {
            const p = MODEL_PROFILES[id];
            const isSelected = id === selectedModelId;
            return (
              <TouchableOpacity
                key={id}
                style={[styles.card, isSelected && styles.cardSelected]}
                onPress={() => void handleSelectAndLoadModel(id)}
              >
                <Text style={styles.cardTitle}>
                  {p.label} {isSelected ? '• SEÇİLİ' : ''}
                </Text>
                <Text style={styles.cardBody}>
                  Boyut: ~{p.approxSizeMb} MB | Min RAM: {p.minRamGb} GB | Min Alan:{' '}
                  {p.minFreeStorageMb} MB
                </Text>
                <Text style={styles.pathText}>{getLocalModelPath(id)}</Text>
              </TouchableOpacity>
            );
          })}

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Ses Motoru Durumu (Whisper.cpp + Piper)</Text>
            <Text style={styles.cardBody}>
              {voiceStatus?.statusMessage ?? 'Ses durumu okunuyor...'}
            </Text>
            <Text style={styles.pathText}>STT: {voiceStatus?.sttModelPath ?? '-'}</Text>
            <Text style={styles.pathText}>TTS: {voiceStatus?.piperVoicePath ?? '-'}</Text>
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#070B14',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 8,
  },
  brandTitle: {
    color: '#E2E8F0',
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  brandSub: {
    color: '#38BDF8',
    fontSize: 12,
    marginTop: 2,
  },
  badge: {
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: '#1E293B',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  badgeText: {
    color: '#22D3EE',
    fontSize: 11,
    fontWeight: '700',
  },
  hudSection: {
    alignItems: 'center',
    paddingVertical: 8,
  },
  outerRing: {
    width: 116,
    height: 116,
    borderRadius: 58,
    borderWidth: 2,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(34, 211, 238, 0.05)',
  },
  innerCore: {
    width: 92,
    height: 92,
    borderRadius: 46,
    borderWidth: 1,
    backgroundColor: '#0B1220',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 6,
  },
  coreLabel: {
    color: '#F8FAFC',
    fontWeight: '800',
    fontSize: 13,
    letterSpacing: 1,
  },
  coreSub: {
    color: '#94A3B8',
    fontSize: 9,
    marginTop: 3,
    textAlign: 'center',
  },
  statusHint: {
    color: '#94A3B8',
    fontSize: 12,
    textAlign: 'center',
    paddingHorizontal: 20,
    marginTop: 8,
  },
  tabBar: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginTop: 8,
    backgroundColor: '#0E1626',
    borderRadius: 10,
    padding: 4,
    borderWidth: 1,
    borderColor: '#1E293B',
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: 8,
  },
  tabBtnActive: {
    backgroundColor: '#16243B',
  },
  tabText: {
    color: '#64748B',
    fontWeight: '700',
    fontSize: 13,
  },
  tabTextActive: {
    color: '#38BDF8',
  },
  panel: {
    flex: 1,
    marginTop: 10,
  },
  chatList: {
    flex: 1,
  },
  chatContent: {
    paddingHorizontal: 16,
    paddingBottom: 14,
    gap: 10,
  },
  emptyText: {
    color: '#64748B',
    fontSize: 13,
    lineHeight: 20,
    paddingHorizontal: 4,
  },
  bubble: {
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
  },
  userBubble: {
    backgroundColor: '#11223A',
    borderColor: '#1D4ED8',
    alignSelf: 'flex-end',
    maxWidth: '85%',
  },
  aiBubble: {
    backgroundColor: '#0D1524',
    borderColor: '#1E293B',
    alignSelf: 'flex-start',
    maxWidth: '88%',
  },
  sysBubble: {
    backgroundColor: '#1A1625',
    borderColor: '#6D28D9',
    alignSelf: 'stretch',
  },
  bubbleRole: {
    color: '#38BDF8',
    fontSize: 10,
    fontWeight: '700',
    marginBottom: 4,
  },
  bubbleText: {
    color: '#E2E8F0',
    fontSize: 14,
    lineHeight: 20,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderColor: '#1E293B',
    backgroundColor: '#090E1A',
    gap: 8,
  },
  micBtn: {
    backgroundColor: '#132036',
    borderWidth: 1,
    borderColor: '#22D3EE',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 11,
  },
  micBtnText: {
    color: '#22D3EE',
    fontSize: 11,
    fontWeight: '800',
  },
  input: {
    flex: 1,
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: '#1E293B',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    color: '#F8FAFC',
    fontSize: 14,
  },
  sendBtn: {
    backgroundColor: '#0284C7',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  disabledBtn: {
    opacity: 0.5,
  },
  sendBtnText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  cardList: {
    paddingHorizontal: 16,
    paddingBottom: 24,
    gap: 10,
  },
  sectionTitle: {
    color: '#E2E8F0',
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 4,
  },
  card: {
    backgroundColor: '#0E1626',
    borderWidth: 1,
    borderColor: '#1E293B',
    borderRadius: 12,
    padding: 12,
    gap: 4,
  },
  cardSelected: {
    borderColor: '#22D3EE',
  },
  cardTitle: {
    color: '#F8FAFC',
    fontSize: 14,
    fontWeight: '700',
  },
  cardBody: {
    color: '#94A3B8',
    fontSize: 12,
    lineHeight: 18,
  },
  pathText: {
    color: '#38BDF8',
    fontSize: 11,
    marginTop: 2,
  },
});
                       
