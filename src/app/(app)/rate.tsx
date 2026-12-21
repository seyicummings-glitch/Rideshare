import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';

import { Avatar, Stars } from '@/components/social';
import { Button, Card, colors, Empty, ErrorView, Loading, s, Screen, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { dayText, type PendingRating } from '@/lib/models';

const words = ['', 'Bad', 'Not great', 'OK', 'Good', 'Excellent'];

/** Everyone the user travelled with recently and has not rated yet. */
export default function RateScreen() {
  const { data, error, loading, reload } = useLoad(() => api.get<PendingRating[]>('/ratings/pending'));

  if (loading && !data) return <Loading />;
  if (error || !data) return <ErrorView error={error} onRetry={reload} />;

  return (
    <Screen>
      {data.length === 0 ? (
        <Empty icon="star-outline" text={'All done!\nAfter a finished trip you can rate the people you travelled with here.'} />
      ) : (
        <Text style={[s.muted, { marginBottom: 12 }]}>Ratings help everyone travel safely. They are open for 2 weeks after a trip.</Text>
      )}
      {data.map((item) => (
        <RateCard key={`${item.ride_id}-${item.ratee_id}`} item={item} onDone={reload} />
      ))}
    </Screen>
  );
}

function RateCard({ item, onDone }: { item: PendingRating; onDone: () => void }) {
  const [score, setScore] = useState(0);
  const [comment, setComment] = useState('');

  const send = async () => {
    await api.post(`/rides/${item.ride_id}/ratings`, {
      ratee_id: item.ratee_id,
      score,
      ...(comment.trim() ? { comment: comment.trim() } : {}),
    });
    onDone();
  };

  return (
    <Card>
      <View style={s.row}>
        <Avatar name={item.ratee_name} url={item.ratee_avatar_url} size={44} />
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={{ color: colors.text, fontSize: 16, fontWeight: '600' }}>{item.ratee_name}</Text>
          <Text style={s.muted}>
            {item.ratee_role === 'driver' ? 'Your driver' : 'Your passenger'} · {dayText(new Date(item.departure_at))}
          </Text>
          <Text style={s.muted} numberOfLines={1}>
            {item.origin_name} → {item.destination_name}
          </Text>
        </View>
      </View>
      <View style={{ alignItems: 'center', marginVertical: 14 }}>
        <Stars value={score} size={34} onChange={setScore} />
        <Text style={[s.muted, { marginTop: 6 }]}>{score ? words[score] : 'Tap a star'}</Text>
      </View>
      <TextInput
        value={comment}
        onChangeText={setComment}
        placeholder="Say something about the trip (optional)"
        placeholderTextColor={colors.muted}
        maxLength={500}
        multiline
        style={[s.input, { minHeight: 70 }]}
      />
      <Button title="Send rating" onPress={send} disabled={score === 0} />
    </Card>
  );
}
