import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Image, Pressable, Text, View } from 'react-native';

import { DayPicker } from '@/components/pickers';
import { Button, colors, Field, s, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { isoDate } from '@/lib/models';

type Photo = { uri: string; type: string };

/** Send a driving licence for review. */
export default function ApplyScreen() {
  const [number, setNumber] = useState('');
  const [expiry, setExpiry] = useState<Date | null>(null);
  const [year, setYear] = useState('');
  const [front, setFront] = useState<Photo | null>(null);
  const [back, setBack] = useState<Photo | null>(null);

  const pick = (set: (p: Photo) => void) => {
    const handle = (result: ImagePicker.ImagePickerResult) => {
      if (result.canceled) return;
      const asset = result.assets[0];
      const type = asset.mimeType ?? 'image/jpeg';
      if (type !== 'image/jpeg') {
        Alert.alert('Use a JPEG photo', 'Please take a new photo with the camera instead.');
        return;
      }
      set({ uri: asset.uri, type });
    };
    Alert.alert('Licence photo', undefined, [
      {
        text: 'Take a photo',
        onPress: async () => {
          const permission = await ImagePicker.requestCameraPermissionsAsync();
          if (!permission.granted) return Alert.alert('Camera needed', 'Allow the camera in your iPhone Settings.');
          handle(await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7 }));
        },
      },
      { text: 'Choose from photos', onPress: async () => handle(await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7 })) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  // Licences last years, so the expiry is a year plus a day and month.
  const expiryDate = (() => {
    const y = Number(year);
    if (!expiry || !Number.isInteger(y) || y < new Date().getFullYear() || y > new Date().getFullYear() + 30) return null;
    return new Date(y, expiry.getMonth(), expiry.getDate());
  })();

  const submit = async () => {
    if (number.trim().length < 3 || !expiryDate || !front || !back) {
      Alert.alert('Almost there', 'Fill in the licence number, the expiry date and both photos.');
      return;
    }
    await api.upload(
      '/driver/application',
      { license_number: number.trim(), license_expiry: isoDate(expiryDate) },
      [
        { field: 'license_front', uri: front.uri, name: 'front.jpg', type: front.type },
        { field: 'license_back', uri: back.uri, name: 'back.jpg', type: back.type },
      ],
    );
    Alert.alert('Application sent', 'We will review it soon.');
    router.back();
  };

  return (
    <Screen>
      <Field label="Licence number" value={number} onChangeText={setNumber} autoCapitalize="characters" />
      <Text style={s.label}>Expiry date – day and month</Text>
      <DayPicker value={expiry ?? new Date()} onChange={setExpiry} days={366} />
      <Field label="Expiry year" value={year} onChangeText={setYear} keyboardType="number-pad" maxLength={4} placeholder={String(new Date().getFullYear() + 5)} />
      <Text style={[s.label, { marginTop: 4 }]}>Photos of your licence – clear, all text readable</Text>
      <View style={{ flexDirection: 'row', gap: 12, marginBottom: 20 }}>
        <PhotoBox label="Front" photo={front} onPress={() => pick(setFront)} />
        <PhotoBox label="Back" photo={back} onPress={() => pick(setBack)} />
      </View>
      <Button title="Send application" onPress={submit} />
    </Screen>
  );
}

function PhotoBox({ label, photo, onPress }: { label: string; photo: Photo | null; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={{ flex: 1, height: 130, borderRadius: 14, borderWidth: 1.5, borderColor: colors.border, borderStyle: 'dashed', overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card }}
    >
      {photo ? (
        <Image source={{ uri: photo.uri }} style={{ width: '100%', height: '100%' }} />
      ) : (
        <>
          <Ionicons name="camera-outline" size={28} color={colors.brand} />
          <Text style={{ marginTop: 6, color: colors.text }}>{label}</Text>
        </>
      )}
    </Pressable>
  );
}
