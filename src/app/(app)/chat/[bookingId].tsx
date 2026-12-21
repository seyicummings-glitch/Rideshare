import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar, useCounts } from '@/components/social';
import { colors, ErrorView, Loading, s, showError } from '@/components/ui';
import { api } from '@/lib/api';
import { timeText, whenText, type ChatMessage, type Conversation } from '@/lib/models';

const POLL_MS = 4000;

/** Chat between the driver and one passenger of a ride. */
export default function ChatScreen() {
  const { bookingId } = useLocalSearchParams<{ bookingId: string }>();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { refresh: refreshCounts } = useCounts();
  const [chat, setChat] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const lastId = useRef(0);
  const list = useRef<FlatList<ChatMessage>>(null);

  const load = useCallback(async () => {
    try {
      const data = await api.get<Conversation>(`/bookings/${bookingId}/messages`, { after_id: lastId.current });
      setChat(data);
      setError(null);
      if (data.messages.length) {
        lastId.current = data.messages[data.messages.length - 1].id;
        setMessages((old) => {
          const known = new Set(old.map((m) => m.id));
          return [...old, ...data.messages.filter((m) => !known.has(m.id))];
        });
        refreshCounts();
      }
    } catch (e) {
      setError(e);
    }
  }, [bookingId, refreshCounts]);

  // New messages are fetched every few seconds while the chat is open.
  useEffect(() => {
    load();
    const timer = setInterval(load, POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  useLayoutEffect(() => {
    if (!chat) return;
    navigation.setOptions({
      headerTitle: () => (
        <Pressable onPress={() => router.push(`/user/${chat.other_id}`)} style={s.row}>
          <Avatar name={chat.other_name} url={chat.other_avatar_url} size={30} />
          <Text style={{ color: colors.text, fontWeight: '700', fontSize: 16, marginLeft: 8 }}>{chat.other_name}</Text>
        </Pressable>
      ),
    });
  }, [chat, navigation]);

  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      const saved = await api.post<ChatMessage>(`/bookings/${bookingId}/messages`, { body });
      setText('');
      lastId.current = Math.max(lastId.current, saved.id);
      setMessages((old) => [...old, saved]);
    } catch (e) {
      showError(e);
    } finally {
      setSending(false);
    }
  };

  if (!chat && error) return <ErrorView error={error} onRetry={load} />;
  if (!chat) return <Loading />;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
      <View style={{ paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderColor: colors.border }}>
        <Text style={{ color: colors.text, fontWeight: '600' }} numberOfLines={1}>
          {chat.origin_name} → {chat.destination_name}
        </Text>
        <Text style={s.muted}>
          {whenText(chat.departure_at)} · {chat.i_am_driver ? 'Your passenger' : 'Your driver'}
        </Text>
      </View>
      <FlatList
        ref={list}
        data={messages}
        keyExtractor={(m) => String(m.id)}
        contentContainerStyle={{ padding: 16, flexGrow: 1 }}
        onContentSizeChange={() => list.current?.scrollToEnd({ animated: true })}
        ListEmptyComponent={
          <Text style={[s.muted, { textAlign: 'center', marginTop: 40 }]}>
            {'Say hello 👋\nAgree on the exact pick-up spot here.'}
          </Text>
        }
        renderItem={({ item }) => <Bubble message={item} />}
      />
      {chat.can_send ? (
        <View style={[s.row, { padding: 10, paddingBottom: Math.max(insets.bottom, 10), borderTopWidth: 1, borderColor: colors.border, gap: 8 }]}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="Write a message"
            placeholderTextColor={colors.muted}
            maxLength={1000}
            multiline
            style={[s.input, { flex: 1, maxHeight: 120, paddingVertical: 10 }]}
          />
          <Pressable
            onPress={send}
            disabled={!text.trim() || sending}
            style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center', opacity: text.trim() ? 1 : 0.4 }}
          >
            {sending ? <ActivityIndicator color={colors.onBrand} /> : <Ionicons name="send" size={20} color={colors.onBrand} />}
          </Pressable>
        </View>
      ) : (
        <Text style={[s.muted, { textAlign: 'center', padding: 16, paddingBottom: Math.max(insets.bottom, 16) }]}>This chat is closed.</Text>
      )}
    </KeyboardAvoidingView>
  );
}

function Bubble({ message }: { message: ChatMessage }) {
  const mine = message.mine;
  return (
    <View style={{ alignItems: mine ? 'flex-end' : 'flex-start', marginBottom: 8 }}>
      <View
        style={{
          maxWidth: '80%',
          backgroundColor: mine ? colors.brand : colors.card,
          borderRadius: 18,
          borderBottomRightRadius: mine ? 4 : 18,
          borderBottomLeftRadius: mine ? 18 : 4,
          paddingHorizontal: 14,
          paddingVertical: 9,
          borderWidth: mine ? 0 : 1,
          borderColor: colors.border,
        }}
      >
        <Text style={{ color: mine ? colors.onBrand : colors.text, fontSize: 16 }}>{message.body}</Text>
      </View>
      <Text style={[s.muted, { fontSize: 11, marginTop: 2 }]}>
        {timeText(new Date(message.created_at))}
        {mine ? (message.read ? ' · Seen' : ' · Sent') : ''}
      </Text>
    </View>
  );
}
