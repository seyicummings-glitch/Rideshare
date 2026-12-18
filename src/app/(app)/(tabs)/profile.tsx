import { Ionicons } from '@expo/vector-icons';
import { Text, View } from 'react-native';

import { Button, Card, Chip, colors, confirm, s, Screen } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { driverStatusText } from '@/lib/models';

export default function ProfileScreen() {
  const { profile, logout, deleteAccount } = useAuth();
  if (!profile) return null;

  const remove = async () => {
    const ok = await confirm(
      'Delete your account?',
      'Your upcoming rides and bookings will be cancelled. Your data is kept for 1 year for safety reasons, then deleted.',
      'Delete',
    );
    if (ok) await deleteAccount();
  };

  return (
    <Screen>
      <View style={{ alignItems: 'center', marginBottom: 20 }}>
        <Ionicons name="person-circle" size={88} color={colors.border} />
        <Text style={{ fontSize: 24, fontWeight: '700', marginTop: 8 }}>{profile.full_name}</Text>
        <Text style={s.muted}>{profile.email}</Text>
        <View style={{ marginTop: 10 }}>
          <Chip
            text={profile.rating_count === 0 ? 'No ratings yet' : `★ ${profile.rating_avg.toFixed(1)} · ${profile.rating_count} ratings`}
            tone="good"
          />
        </View>
      </View>
      <Card>
        <Row icon="shield-checkmark-outline" title="Identity" sub="Selfie verified" />
        <Row icon="id-card-outline" title="Driver" sub={driverStatusText[profile.driver_status] ?? profile.driver_status} />
      </Card>
      <Button title="Log out" variant="outline" icon="log-out-outline" onPress={logout} />
      <Button title="Delete account" variant="danger" icon="trash-outline" onPress={remove} />
    </Screen>
  );
}

function Row({ icon, title, sub }: { icon: keyof typeof Ionicons.glyphMap; title: string; sub: string }) {
  return (
    <View style={[s.row, { paddingVertical: 8 }]}>
      <Ionicons name={icon} size={22} color={colors.brand} style={{ marginRight: 12 }} />
      <View>
        <Text style={{ fontSize: 16 }}>{title}</Text>
        <Text style={s.muted}>{sub}</Text>
      </View>
    </View>
  );
}
