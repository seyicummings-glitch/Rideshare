import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';

import { MiniScene, night } from '@/components/night';
import { DayPicker, PlaceField } from '@/components/pickers';
import { Button, Card, colors, Screen, Stepper } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import type { Place } from '@/lib/models';

export default function SearchScreen() {
  const { profile } = useAuth();
  const [from, setFrom] = useState<Place | null>(null);
  const [to, setTo] = useState<Place | null>(null);
  const [day, setDay] = useState(new Date());
  const [seats, setSeats] = useState(1);

  const search = () => {
    if (!from || !to) {
      Alert.alert('Almost there', 'Choose where you leave from and where you are going.');
      return;
    }
    router.push({
      pathname: '/results',
      params: {
        from: JSON.stringify(from),
        to: JSON.stringify(to),
        day: String(new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime()),
        seats: String(seats),
      },
    });
  };

  return (
    <Screen>
      <MiniScene>
        <Text style={{ color: night.muted, fontSize: 15 }}>Hi {profile?.full_name.split(' ')[0]} 👋</Text>
        <Text style={{ color: night.text, fontSize: 24, fontWeight: '800', marginTop: 2 }}>
          Where are you <Text style={{ color: night.gold }}>going?</Text>
        </Text>
      </MiniScene>
      <Card style={{ marginTop: 16, padding: 18 }}>
        <PlaceField label="Leaving from" value={from} onChange={setFrom} icon="radio-button-on" />
        <Pressable
          onPress={() => {
            setFrom(to);
            setTo(from);
          }}
          style={{ alignSelf: 'center', marginTop: -6, marginBottom: 4 }}
          hitSlop={10}
        >
          <View style={{ backgroundColor: colors.brandLight, borderRadius: 20, padding: 6 }}>
            <Ionicons name="swap-vertical" size={20} color={colors.brand} />
          </View>
        </Pressable>
        <PlaceField label="Going to" value={to} onChange={setTo} />
        <DayPicker value={day} onChange={setDay} days={90} />
        <Stepper label="Seats needed" value={seats} min={1} max={8} onChange={setSeats} />
        <Button title="Search" icon="search" onPress={search} />
      </Card>
    </Screen>
  );
}
