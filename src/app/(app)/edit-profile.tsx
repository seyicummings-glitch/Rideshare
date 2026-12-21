import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Text, View } from 'react-native';

import { Avatar } from '@/components/social';
import { Button, colors, Field, s, Screen, showError } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export default function EditProfileScreen() {
  const { profile, refreshProfile } = useAuth();
  const [name, setName] = useState(profile?.full_name ?? '');
  const [phone, setPhone] = useState(profile?.phone ?? '');
  const [bio, setBio] = useState(profile?.bio ?? '');
  const [uploading, setUploading] = useState(false);
  if (!profile) return null;

  const upload = async (result: ImagePicker.ImagePickerResult) => {
    if (result.canceled || !result.assets[0]) return;
    setUploading(true);
    try {
      // A small square JPEG keeps the upload quick.
      const small = await manipulateAsync(result.assets[0].uri, [{ resize: { width: 512 } }], {
        compress: 0.8,
        format: SaveFormat.JPEG,
      });
      await api.upload('/me/avatar', {}, [{ field: 'photo', uri: small.uri, name: 'avatar.jpg', type: 'image/jpeg' }]);
      await refreshProfile();
    } catch (e) {
      showError(e);
    } finally {
      setUploading(false);
    }
  };

  const options = { mediaTypes: ['images'] as ImagePicker.MediaType[], allowsEditing: true, aspect: [1, 1] as [number, number], quality: 0.8 };

  const changePhoto = () => {
    const choices: { text: string; style?: 'cancel' | 'destructive'; onPress?: () => void }[] = [
      {
        text: 'Take a photo',
        onPress: async () => {
          const permission = await ImagePicker.requestCameraPermissionsAsync();
          if (!permission.granted) return Alert.alert('Camera needed', 'Allow the camera in Settings to take a photo.');
          upload(await ImagePicker.launchCameraAsync(options));
        },
      },
      { text: 'Choose from photos', onPress: async () => upload(await ImagePicker.launchImageLibraryAsync(options)) },
    ];
    if (profile.avatar_url) {
      choices.push({
        text: 'Remove photo',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.delete('/me/avatar');
            await refreshProfile();
          } catch (e) {
            showError(e);
          }
        },
      });
    }
    choices.push({ text: 'Cancel', style: 'cancel' });
    Alert.alert('Profile photo', 'People see it when you drive or book a seat.', choices);
  };

  const save = async () => {
    await api.patch('/me', { full_name: name.trim(), phone: phone.trim(), bio: bio.trim() });
    await refreshProfile();
    router.back();
  };

  return (
    <Screen>
      <View style={{ alignItems: 'center', marginBottom: 24 }}>
        <Pressable onPress={changePhoto} disabled={uploading}>
          <Avatar name={profile.full_name} url={profile.avatar_url} size={110} />
          <View style={{ position: 'absolute', right: 0, bottom: 0, backgroundColor: colors.brand, borderRadius: 16, width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }}>
            {uploading ? <ActivityIndicator color={colors.onBrand} size="small" /> : <Text style={{ fontSize: 16 }}>📷</Text>}
          </View>
        </Pressable>
        <Text style={[s.muted, { marginTop: 8 }]}>Tap to change your photo</Text>
      </View>
      <Field label="Full name" value={name} onChangeText={setName} maxLength={80} autoCapitalize="words" />
      <Field
        label="Phone (optional)"
        value={phone}
        onChangeText={setPhone}
        keyboardType="phone-pad"
        placeholder="+90 533 000 0000"
        maxLength={20}
        hint="Kept private. Other members do not see it."
      />
      <Field
        label="About me (optional)"
        value={bio}
        onChangeText={setBio}
        multiline
        maxLength={300}
        placeholder="e.g. Student at FIU, I like quiet rides and good music."
        hint={`${bio.length}/300`}
      />
      <Button title="Save" onPress={save} disabled={name.trim().length < 2} />
    </Screen>
  );
}
