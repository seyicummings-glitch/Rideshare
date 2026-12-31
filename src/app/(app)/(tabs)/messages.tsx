import { Redirect } from 'expo-router';

import { useMode } from '@/lib/mode';
import InboxScreen from '../inbox';

/** The drivers' Messages tab: the same chats as the inbox. */
export default function MessagesTab() {
  const { mode } = useMode();
  if (mode !== 'driver') return <Redirect href="/inbox" />;
  return <InboxScreen />;
}
