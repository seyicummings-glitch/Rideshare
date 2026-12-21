import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Text, View } from 'react-native';

import { Card, colors, Empty, ErrorView, Loading, s, Screen, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { dayText, moneyText, type MoneyTotal, type Wallet } from '@/lib/models';

/** Cash received as a driver and paid as a passenger. */
export default function WalletScreen() {
  const { data, error, loading, reload } = useLoad(() => api.get<Wallet>('/me/wallet'));

  if (loading && !data) return <Loading />;
  if (error || !data) return <ErrorView error={error} onRetry={reload} />;

  return (
    <Screen>
      <LinearGradient colors={['#2A2140', '#141A2B']} style={{ borderRadius: 20, padding: 20, marginBottom: 12, borderWidth: 1, borderColor: colors.border }}>
        <View style={[s.row, { marginBottom: 14 }]}>
          <Ionicons name="wallet" size={24} color={colors.brand} />
          <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700', marginLeft: 8 }}>Cash wallet</Text>
        </View>
        <View style={[s.row, { gap: 12 }]}>
          <Totals title="Earned driving" totals={data.earned} />
          <Totals title="Spent on rides" totals={data.spent} />
        </View>
      </LinearGradient>
      <Text style={[s.muted, { marginBottom: 8 }]}>
        Passengers pay the driver in cash. The driver taps “Mark paid” on the ride, and the trip shows here for both of you.
      </Text>

      <Text style={s.h2}>Recent</Text>
      {data.recent.length === 0 && <Empty icon="cash-outline" text="No payments yet." />}
      {data.recent.map((e) => {
        const earned = e.role === 'driver';
        return (
          <Card key={e.booking_id}>
            <View style={s.row}>
              <Ionicons name={earned ? 'arrow-down-circle' : 'arrow-up-circle'} size={30} color={earned ? colors.brand : colors.muted} style={{ marginRight: 10 }} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text, fontWeight: '600' }} numberOfLines={1}>
                  {e.origin_name} → {e.destination_name}
                </Text>
                <Text style={s.muted}>
                  {earned ? `From ${e.other_name}` : `To ${e.other_name}`} · {dayText(new Date(e.paid_at))}
                </Text>
              </View>
              <Text style={{ color: earned ? colors.brand : colors.text, fontWeight: '700', fontSize: 16 }}>
                {earned ? '+' : '−'}
                {moneyText(e.amount, e.currency)}
              </Text>
            </View>
          </Card>
        );
      })}
    </Screen>
  );
}

function Totals({ title, totals }: { title: string; totals: MoneyTotal[] }) {
  return (
    <View style={{ flex: 1, backgroundColor: 'rgba(255,255,255,0.05)', borderRadius: 14, padding: 12 }}>
      <Text style={s.muted}>{title}</Text>
      {totals.length === 0 ? (
        <Text style={{ color: colors.text, fontSize: 22, fontWeight: '800', marginTop: 4 }}>0</Text>
      ) : (
        totals.map((t) => (
          <Text key={t.currency} style={{ color: colors.text, fontSize: 22, fontWeight: '800', marginTop: 4 }}>
            {moneyText(t.amount, t.currency)}
          </Text>
        ))
      )}
      <Text style={[s.muted, { fontSize: 12, marginTop: 2 }]}>
        {totals.reduce((n, t) => n + t.trips, 0)} trips
      </Text>
    </View>
  );
}
