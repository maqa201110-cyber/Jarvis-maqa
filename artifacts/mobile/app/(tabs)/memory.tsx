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
import * as Notifications from 'expo-notifications';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/useColors';
import {
  listMemories,
  removeMemory,
  type MemoryEntry,
  type MemoryType,
} from '@/services/storage/database';

type Filter = 'all' | MemoryType;
const FILTERS: { id: Filter; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { id: 'all', label: 'Tümü', icon: 'layers-outline' },
  { id: 'note', label: 'Notlar', icon: 'document-text-outline' },
  { id: 'reminder', label: 'Hatırlatıcılar', icon: 'notifications-outline' },
  { id: 'alarm', label: 'Alarmlar', icon: 'alarm-outline' },
];

function dateLabel(value: string | null): string {
  if (!value) return 'Yerel not';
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
  const [items, setItems] = useState<MemoryEntry[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setItems(await listMemories());
      setError(null);
    } catch {
      setError('Yerel hafıza okunamadı. Biraz sonra tekrar deneyin.');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void listMemories()
        .then((saved) => {
          if (active) {
            setItems(saved);
            setError(null);
          }
        })
        .catch(() => {
          if (active) setError('Yerel hafıza okunamadı. Biraz sonra tekrar deneyin.');
        })
        .finally(() => {
          if (active) setLoading(false);
        });
      return () => {
        active = false;
      };
    }, []),
  );

  const filtered = filter === 'all' ? items : items.filter((item) => item.type === filter);

  const confirmDelete = (item: MemoryEntry) => {
    const remove = async () => {
      if (item.notificationId && Platform.OS !== 'web') {
        try {
          await Notifications.cancelScheduledNotificationAsync(item.notificationId);
        } catch {
          // The notification may already have been delivered or removed by the OS.
        }
      }
      await removeMemory(item.id);
      await refresh();
    };

    if (Platform.OS === 'web') {
      void remove();
      return;
    }
    Alert.alert('Kaydı sil?', 'Bu işlem bu cihazdaki kaydı kaldırır.', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Sil', style: 'destructive', onPress: () => void remove() },
    ]);
  };

  const iconFor = (type: MemoryType): keyof typeof Ionicons.glyphMap => {
    if (type === 'alarm') return 'alarm-outline';
    if (type === 'reminder') return 'notifications-outline';
    return 'document-text-outline';
  };
  const labelFor = (type: MemoryType) => {
    if (type === 'alarm') return 'ALARM';
    if (type === 'reminder') return 'HATIRLATICI';
    return 'NOT';
  };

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
          <Text style={[styles.eyebrow, { color: colors.cyan }]}>CİHAZDA KALICI</Text>
          <Text style={[styles.title, { color: colors.foreground }]}>Hafıza</Text>
        </View>
        <View style={[styles.countBadge, { borderColor: colors.outline }]}>
          <Text style={[styles.countText, { color: colors.cyan }]}>{items.length}</Text>
        </View>
      </View>
      <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
        Notlar ve zamanlanmış uyarılar yalnızca bu cihazda saklanır.
      </Text>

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
        data={filtered}
        keyExtractor={(item) => item.id}
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: Platform.OS === 'web' ? 42 : Math.max(insets.bottom, 18) + 18 },
          filtered.length === 0 && styles.emptyListContent,
        ]}
        showsVerticalScrollIndicator={false}
        refreshing={loading}
        onRefresh={() => void refresh()}
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator color={colors.cyan} />
          ) : (
            <View style={styles.emptyState}>
              <Ionicons name="file-tray-outline" size={32} color={colors.cyanDim} />
              <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                {filter === 'all' ? 'Hafıza henüz boş' : 'Bu bölümde kayıt yok'}
              </Text>
              <Text style={[styles.emptyCopy, { color: colors.mutedForeground }]}>
                Asistan sekmesinde “Not al …” veya saat içeren bir hatırlatıcı komutu kullanın.
              </Text>
            </View>
          )
        }
        renderItem={({ item }) => (
          <View style={[styles.memoryCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={[styles.memoryIcon, { borderColor: colors.outline }]}>
              <Ionicons name={iconFor(item.type)} size={18} color={colors.cyan} />
            </View>
            <View style={styles.memoryBody}>
              <View style={styles.memoryMeta}>
                <Text style={[styles.typeLabel, { color: colors.cyan }]}>{labelFor(item.type)}</Text>
                <Text style={[styles.dateLabel, { color: colors.mutedForeground }]}>
                  {dateLabel(item.scheduledAt ?? item.createdAt)}
                </Text>
              </View>
              <Text style={[styles.memoryTitle, { color: colors.foreground }]}>{item.title}</Text>
              {item.body !== item.title ? (
                <Text style={[styles.memoryText, { color: colors.secondaryForeground }]}>{item.body}</Text>
              ) : null}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Kaydı sil"
              testID={`delete-memory-${item.id}`}
              onPress={() => confirmDelete(item)}
              hitSlop={10}
            >
              <Ionicons name="close-outline" size={21} color={colors.mutedForeground} />
            </Pressable>
          </View>
        )}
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
  filtersList: { flexGrow: 0, marginTop: 19, marginHorizontal: -20 },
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
  emptyListContent: { flexGrow: 1, justifyContent: 'center' },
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
  emptyState: { alignItems: 'center', paddingHorizontal: 30, paddingVertical: 40 },
  emptyTitle: { fontSize: 16, fontWeight: '600', marginTop: 15 },
  emptyCopy: { fontSize: 11, lineHeight: 17, textAlign: 'center', marginTop: 7, maxWidth: 280 },
  errorCard: { borderWidth: 1, padding: 10, marginTop: 12 },
  errorText: { fontSize: 11 },
});
