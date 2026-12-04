export type MessageRole = 'user' | 'assistant';

export interface ChatMessage {
  id: string;
  role: MessageRole;
  content: string;
  createdAt: string;
}

export interface NoteEntry {
  id: string;
  text: string;
  createdAt: string;
}

export interface ReminderEntry {
  id: string;
  text: string;
  fireAt: string;
  notificationId: string | null;
  done: boolean;
}

const messages: ChatMessage[] = [];
const notes: NoteEntry[] = [];
const reminders: ReminderEntry[] = [];
const settings = new Map<string, string>();

export async function getStorageMode(): Promise<'memory' | 'sqlite'> {
  return 'memory';
}

export function createId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 11)}`;
}

export function rememberMessage(message: ChatMessage): ChatMessage {
  messages.push(message);
  return message;
}

export async function createMessage(
  role: MessageRole,
  content: string,
): Promise<ChatMessage> {
  return rememberMessage({
    id: createId(),
    role,
    content,
    createdAt: new Date().toISOString(),
  });
}

export async function listMessages(limit = 50): Promise<ChatMessage[]> {
  return messages.slice(-limit);
}

export async function clearMessages(): Promise<void> {
  messages.length = 0;
}

export async function removeMessage(id: string): Promise<boolean> {
  const index = messages.findIndex((message) => message.id === id);
  if (index === -1) return false;
  messages.splice(index, 1);
  return true;
}

export function rememberNote(note: NoteEntry): NoteEntry {
  notes.push(note);
  return note;
}

export async function createNote(text: string): Promise<NoteEntry> {
  return rememberNote({ id: createId(), text, createdAt: new Date().toISOString() });
}

export async function listNotes(): Promise<NoteEntry[]> {
  return [...notes].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function removeNote(id: string): Promise<boolean> {
  const index = notes.findIndex((note) => note.id === id);
  if (index === -1) return false;
  notes.splice(index, 1);
  return true;
}

export function rememberReminder(reminder: ReminderEntry): ReminderEntry {
  reminders.push(reminder);
  return reminder;
}

export async function createReminder(
  reminder: Omit<ReminderEntry, 'id' | 'done'>,
): Promise<ReminderEntry> {
  return rememberReminder({ ...reminder, id: createId(), done: false });
}

export async function listUpcomingReminders(): Promise<ReminderEntry[]> {
  const now = new Date().toISOString();
  return reminders
    .filter((reminder) => !reminder.done && reminder.fireAt >= now)
    .sort((a, b) => a.fireAt.localeCompare(b.fireAt));
}

export async function removeReminder(id: string): Promise<void> {
  const index = reminders.findIndex((reminder) => reminder.id === id);
  if (index !== -1) reminders.splice(index, 1);
}

export async function getSetting(key: string): Promise<string | null> {
  return settings.get(key) ?? null;
}

export async function setSetting(key: string, value: string): Promise<void> {
  settings.set(key, value);
}
