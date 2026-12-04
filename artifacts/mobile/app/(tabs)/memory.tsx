import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/useColors';
import {
  clearMessages,
  getStorageMode,
  listMessages,
  listNotes,
  listUpcomingReminders,
  removeMessage,
  removeNote,
  type ChatMessage,
  type NoteEntry,
  type ReminderEntry,
} from '@/services/db';

type Filter = 'all' | 'notes' | 'history' | 'reminders';
type MemoryRow =
  | { id: string; kind: 'section'; title: string }
  | { id: string; kind: 'empty'; text: string }
  | { id: string; kind: 'note'; entry: NoteEntry }
  | { id: string; kind: 'message'; entry: ChatMessage }
  | { id: string; kind: 'reminder'; entry: ReminderEntry };

const FILTERS: { id: Filter; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { id: 'all', label: 'Tümü', icon: 'layers-outline' },
  { id: 'notes', label: 'Notlar', icon: 'document-text-outline' },
  { id: 'history', label: 'Sohbet', icon: 'chatbubbles-outline' },
  { id: 'reminders', label: 'Hatırlatıcılar', icon: 'notifications-outline' },
];

function dateLabel(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Tarih okunamadı';
  return date.toLocaleString('tr-TR', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function MemoryScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [notes, setNotes] = useState<NoteEntry[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [reminders, setReminders] = useState<ReminderEntry[]>([]);
  const [storageMode, setStorageMode] = useState<'memory' | 'sqlite'>('memory');
  const [filter, setFilter] = useState<Filter>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [savedNotes, savedMessages, upcomingReminders, mode] = await Promise.all([
        listNotes(),
        listMessages(50),
        listUpcomingReminders(),
        getStorageMode(),
      ]);
      setNotes(savedNotes);
      setMessages(savedMessages);
      setReminders(upcomingReminders);
      setStorageMode(mode);
      setError(null);
    } catch {
      setError('Hafıza okunamadı. Lütfen yeniden deneyin.');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void Promise.all([listNotes(), listMessages(50), listUpcomingReminders(), getStorageMode()])
        .then(([savedNotes, savedMessages, upcomingReminders, mode]) => {
          if (!active) return;
          setNotes(savedNotes);
          setMessages(savedMessages);
          setReminders(upcomingReminders);
          setStorageMode(mode);
          setError(null);
        })
        .catch(() => {
          if (active) setError('Hafıza okunamadı. Lütfen yeniden deneyin.');
        })
        .finally(() => {
          if (active) setLoading(false);
        });
      return () => {
        active = false;
      };
    }, []),
  );

  const deleteEntry = async (row: MemoryRow) => {
    try {
      if (row.kind === 'note') await removeNote(row.entry.id);
      else if (row.kind === 'message') await removeMessage(row.entry.id);
      await refresh();
    } catch {
      setError('Kayıt silinemedi. Lütfen yeniden deneyin.');
    }
  };

  const confirmClearHistory = () => {
    const clear = async () => {
      try {
        await clearMessages();
        setMessages([]);
        setError(null);
      } catch {
        setError('Sohbet geçmişi temizlenemedi.');
      }
    };
    const message = 'Bu cihazdaki sohbet mesajları silinecek. Notlar ve hatırlatıcılar korunur.';
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm(message)) void clear();
      return;
    }
    Alert.alert('Sohbet geçmişini temizle?', message, [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Temizle', style: 'destructive', onPress: () => void clear() },
    ]);
  };

  const rows: MemoryRow[] = [];
  if (!loading) {
    if (filter === 'all' || filter === 'notes') {
      rows.push({ id: 'section-notes', kind: 'section', title: 'NOTLAR' });
      if (notes.length === 0) rows.push({ id: 'empty-notes', kind: 'empty', text: 'Kaydedilmiş not yok.' });
      else rows.push(...notes.map((entry) => ({ id: entry.id, kind: 'note' as const, entry })));
    }
    if (filter === 'all' || filter === 'history') {
      rows.push({ id: 'section-history', kind: 'section', title: 'SOHBET GEÇMİŞİ' });
      const newestFirst = [...messages].reverse();
      if (newestFirst.length === 0) {
        rows.push({ id: 'empty-history', kind: 'empty', text: 'Sohbet geçmişi boş.' });
      } else {
        rows.push(...newestFirst.map((entry) => ({ id: entry.id, kind: 'message' as const, entry })));
      }
    }
    if (filter === 'all' || filter === 'reminders') {
      rows.push({ id: 'section-reminders', kind: 'section', title: 'YAKLAŞAN HATIRLATICILAR' });
      if (reminders.length === 0) {
        rows.push({ id: 'empty-reminders', kind: 'empty', text: 'Yaklaşan hatırlatıcı yok.' });
      } else {
        rows.push(...reminders.map((entry) => ({ id: entry.id, kind: 'reminder' as const, entry })));
      }
    }
  }

  const totalCount = notes.length + messages.length + reminders.length;
  const contentBottom = Platform.OS === 'web' ? 42 : Math.max(insets.bottom, 18) + 18;

  return (
    <View
      style={[
        styles.screen,
        {
          backgroundColor: colors.background,
          paddingTop: Platform.OS === 'web' ? 67 : insets.top + 10,
        },
      ]}
    >
      <View style={styles.heading}>
        <View>
          <Text style={[styles.eyebrow, { color: colors.cyan }]}>
            {storageMode === 'sqlite' ? 'CİHAZDA KALICI' : 'GEÇİCİ BELLEK'}
          </Text>
          <Text style={[styles.title, { color: colors.foreground }]}>Hafıza</Text>
        </View>
        <View style={[styles.countBadge, { borderColor: colors.outline }]}>
          <Text style={[styles.countText, { color: colors.cyan }]}>{totalCount}</Text>
        </View>
      </View>
      <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
        {storageMode === 'sqlite'
          ? 'Notlar, sohbetler ve yaklaşan hatırlatıcılar bu cihazda tutulur.'
          : 'Önizlemede kayıtlar geçici bellekte tutulur.'}
      </Text>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Sohbet geçmişini temizle"
        testID="clear-chat-history"
        onPress={confirmClearHistory}
        style={({ pressed }) => [
          styles.clearButton,
          { borderColor: colors.destructive, backgroundColor: colors.card },
          pressed && styles.pressed,
        ]}
      >
        <Ionicons name="trash-outline" size={15} color={colors.destructive} />
        <Text style={[styles.clearText, { color: colors.destructive }]}>Sohbet geçmişini temizle</Text>
      </Pressable>

      <FlatList
        horizontal
        data={FILTERS}
        keyExtractor={(item) => item.id}
        showsHorizontalScrollIndicator={false}
        style={styles.filtersList}
        contentContainerStyle={styles.filters}
        renderItem={({ item }) => {
          const selected = filter === item.id;
          return (
            <Pressable
              accessibilityRole="button"
              testID={`memory-filter-${item.id}`}
              onPress={() => setFilter(item.id)}
              style={[
                styles.filterButton,
                {
                  backgroundColor: selected ? colors.accent : colors.surface,
                  borderColor: selected ? colors.cyanDim : colors.border,
                },
              ]}
            >
              <Ionicons
                name={item.icon}
                size={14}
                color={selected ? colors.cyan : colors.mutedForeground}
              />
              <Text
                style={[
                  styles.filterText,
                  { color: selected ? colors.accentForeground : colors.mutedForeground },
                ]}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        }}
      />

      {error ? (
        <View style={[styles.errorCard, { borderColor: colors.destructive }]}>
          <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text>
        </View>
      ) : null}

      <FlatList
        data={rows}
        keyExtractor={(item) => item.id}
        contentContainerStyle={[styles.listContent, { paddingBottom: contentBottom }]}
        showsVerticalScrollIndicator={false}
        refreshing={loading}
        onRefresh={() => void refresh()}
        ListEmptyComponent={loading ? <ActivityIndicator color={colors.cyan} /> : undefined}
        renderItem={({ item }) => {
          if (item.kind === 'section') {
            return <Text style={[styles.sectionLabel, { color: colors.cyan }]}>{item.title}</Text>;
          }
          if (item.kind === 'empty') {
            return <Text style={[styles.emptySection, { color: colors.mutedForeground }]}>{item.text}</Text>;
          }

          const isNote = item.kind === 'note';
          const isMessage = item.kind === 'message';
          const title = isNote
            ? item.entry.text
            : isMessage
              ? item.entry.role === 'assistant'
                ? 'JARVIS'
                : 'Sen'
              : item.entry.text;
          const body = isMessage ? item.entry.content : null;
          const timestamp = isNote
            ? item.entry.createdAt
            : isMessage
              ? item.entry.createdAt
              : item.entry.fireAt;
          const icon: keyof typeof Ionicons.glyphMap = isNote
            ? 'document-text-outline'
            : isMessage
              ? 'chatbubble-ellipses-outline'
              : 'notifications-outline';

          return (
            <View style={[styles.memoryCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={[styles.memoryIcon, { borderColor: colors.outline }]}>
                <Ionicons name={icon} size={18} color={colors.cyan} />
              </View>
              <View style={styles.memoryBody}>
                <View style={styles.memoryMeta}>
                  <Text style={[styles.typeLabel, { color: colors.cyan }]}>
                    {isNote ? 'NOT' : isMessage ? 'SOHBET' : 'HATIRLATICI'}
                  </Text>
                  <Text style={[styles.dateLabel, { color: colors.mutedForeground }]}>
                    {dateLabel(timestamp)}
                  </Text>
                </View>
                <Text style={[styles.memoryTitle, { color: colors.foreground }]} numberOfLines={isMessage ? 1 : undefined}>
                  {title}
                </Text>
                {body ? (
                  <Text style={[styles.memoryText, { color: colors.secondaryForeground }]} numberOfLines={3}>
                    {body}
                  </Text>
                ) : null}
              </View>
              {isNote || isMessage ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={isNote ? 'Notu sil' : 'Sohbet mesajını sil'}
                  testID={`${isNote ? 'delete-note' : 'delete-message'}-${item.entry.id}`}
                  onPress={() => void deleteEntry(item)}
                  hitSlop={10}
                >
                  <Ionicons name="close-outline" size={21} color={colors.mutedForeground} />
                </Pressable>
              ) : null}
            </View>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 20 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  eyebrow: { fontSize: 9, fontWeight: '700', letterSpacing: 1.7 },
  title: { fontSize: 29, fontWeight: '600', marginTop: 5 },
  countBadge: { width: 38, height: 38, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  countText: { fontSize: 14, fontWeight: '700' },
  subtitle: { fontSize: 12, lineHeight: 18, marginTop: 8 },
  clearButton: {
    alignSelf: 'flex-start',
    minHeight: 34,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 10,
    marginTop: 12,
  },
  clearText: { fontSize: 10, fontWeight: '600' },
  filtersList: { flexGrow: 0, marginTop: 14, marginHorizontal: -20 },
  filters: { paddingHorizontal: 20, gap: 8 },
  filterButton: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    paddingHorizontal: 11,
  },
  filterText: { fontSize: 10, fontWeight: '600' },
  listContent: { paddingTop: 14, gap: 9 },
  sectionLabel: { fontSize: 9, fontWeight: '700', letterSpacing: 1.4, marginTop: 10 },
  emptySection: { fontSize: 11, paddingVertical: 7, paddingHorizontal: 4 },
  memoryCard: { borderWidth: 1, padding: 12, flexDirection: 'row', alignItems: 'flex-start', gap: 11 },
  memoryIcon: {
    width: 34,
    height: 34,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  memoryBody: { flex: 1 },
  memoryMeta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  typeLabel: { fontSize: 8, fontWeight: '700', letterSpacing: 1.1 },
  dateLabel: { fontSize: 9 },
  memoryTitle: { fontSize: 13, lineHeight: 18, fontWeight: '600', marginTop: 7 },
  memoryText: { fontSize: 11, lineHeight: 16, marginTop: 3 },
  errorCard: { borderWidth: 1, padding: 10, marginTop: 12 },
  errorText: { fontSize: 11 },
  pressed: { opacity: 0.72, transform: [{ scale: 0.98 }] },
});
