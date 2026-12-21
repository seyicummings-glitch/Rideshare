import { Ionicons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { Text, View } from 'react-native';

import { priceText, ratingText, whenText, type Ride } from '@/lib/models';
import { Avatar } from './social';
import { Card, colors, s } from './ui';

/** One ride in a list: time, route, driver, seats and price. */
export function RideCard({ ride, onPress, footer }: { ride: Ride; onPress?: () => void; footer?: ReactNode }) {
  return (
    <Card onPress={onPress}>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Text style={{ fontSize: 16, fontWeight: '600', color: colors.text }}>{whenText(ride.departure_at)}</Text>
        <Text style={{ fontSize: 17, fontWeight: '700', color: colors.brand }}>{priceText(ride)}</Text>
      </View>
      <View style={{ marginTop: 10 }}>
        <Stop icon="radio-button-on" text={ride.origin.name} />
        <View style={{ width: 2, height: 12, backgroundColor: colors.border, marginLeft: 8 }} />
        <Stop icon="location" text={ride.destination.name} />
      </View>
      <View style={{ height: 1, backgroundColor: colors.border, marginVertical: 12 }} />
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <View style={[s.row, { flex: 1 }]}>
          <Avatar name={ride.driver.full_name} url={ride.driver.avatar_url} size={24} />
          <Text style={{ marginLeft: 8, color: colors.text, flexShrink: 1 }} numberOfLines={1}>
            {ride.driver.full_name} · {ratingText(ride.driver)}
          </Text>
        </View>
        <Text style={s.muted}>
          {ride.seats_available} seat{ride.seats_available === 1 ? '' : 's'} left
        </Text>
      </View>
      {footer && <View style={{ marginTop: 10 }}>{footer}</View>}
    </Card>
  );
}

function Stop({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
  return (
    <View style={s.row}>
      <Ionicons name={icon} size={18} color={colors.brand} />
      <Text style={{ marginLeft: 8, fontSize: 15, flex: 1, color: colors.text }} numberOfLines={1}>
        {text}
      </Text>
    </View>
  );
}
