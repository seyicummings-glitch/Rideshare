import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import { Text, View } from 'react-native';

import { Avatar, Stars } from '@/components/social';
import { Card, Chip, colors, Empty, ErrorView, Loading, s, Screen, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { agoText, type PublicProfile } from '@/lib/models';

const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Another member's profile: photo, rating, trips and reviews. */
export default function UserScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: user, error, loading, reload } = useLoad(() => api.get<PublicProfile>(`/users/${id}`), [id]);

  if (loading && !user) return <Loading />;
  if (error || !user) return <ErrorView error={error} onRetry={reload} />;

  const since = new Date(user.member_since);
  return (
    <Screen>
      <View style={{ alignItems: 'center', marginBottom: 16 }}>
        <Avatar name={user.full_name} url={user.avatar_url} size={100} />
        <Text style={{ fontSize: 24, fontWeight: '700', marginTop: 10, color: colors.text }}>{user.full_name}</Text>
        <View style={[s.row, { marginTop: 6, gap: 8 }]}>
          <Stars value={user.rating_avg} />
          <Text style={s.muted}>{user.rating_count === 0 ? 'No ratings yet' : `${user.rating_avg.toFixed(1)} · ${user.rating_count} ratings`}</Text>
        </View>
        <View style={[s.row, { marginTop: 10, gap: 8 }]}>
          <Chip text="Selfie verified" tone="good" />
          {user.verified_driver && <Chip text="Verified driver" tone="good" />}
        </View>
      </View>

      {user.bio ? (
        <Card>
          <Text style={s.body}>{user.bio}</Text>
        </Card>
      ) : null}

      <Card>
        <View style={[s.row, { justifyContent: 'space-around' }]}>
          <Stat icon="car-outline" n={user.rides_driven} label="rides driven" />
          <Stat icon="people-outline" n={user.rides_taken} label="rides taken" />
          <Stat icon="calendar-outline" n={`${months[since.getMonth()].slice(0, 3)} ${since.getFullYear()}`} label="member since" />
        </View>
      </Card>

      <Text style={s.h2}>Reviews</Text>
      {user.reviews.length === 0 && <Empty icon="star-outline" text="No reviews yet." />}
      {user.reviews.map((r, i) => (
        <Card key={i}>
          <View style={s.row}>
            <Avatar name={r.rater_name} url={r.rater_avatar_url} size={36} />
            <View style={{ flex: 1, marginLeft: 10 }}>
              <Text style={{ color: colors.text, fontWeight: '600' }}>{r.rater_name}</Text>
              <Text style={s.muted}>
                as a {r.ratee_role === 'driver' ? 'driver' : 'passenger'} · {agoText(r.created_at)}
              </Text>
            </View>
            <Stars value={r.score} size={14} />
          </View>
          {r.comment ? <Text style={[s.body, { marginTop: 8 }]}>{r.comment}</Text> : null}
        </Card>
      ))}
    </Screen>
  );
}

function Stat({ icon, n, label }: { icon: keyof typeof Ionicons.glyphMap; n: number | string; label: string }) {
  return (
    <View style={{ alignItems: 'center' }}>
      <Ionicons name={icon} size={22} color={colors.brand} />
      <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700', marginTop: 4 }}>{n}</Text>
      <Text style={s.muted}>{label}</Text>
    </View>
  );
}
