import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Checkbox, colors, Field, Screen, showError } from '@/components/ui';
import { api, ApiError, rememberedEmail } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export default function LoginScreen() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [hide, setHide] = useState(true);
  const [remember, setRemember] = useState(false);

  useEffect(() => {
    rememberedEmail.get().then((saved) => {
      if (saved) {
        setEmail(saved);
        setRemember(true);
      }
    });
  }, []);

  const submit = async () => {
    try {
      await login(email, password, remember);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'EMAIL_NOT_VERIFIED') {
        Alert.alert('Verify your email', 'Open the link we emailed you, then log in. Need a new link?', [
          { text: 'Close', style: 'cancel' },
          {
            text: 'Send new link',
            onPress: async () => {
              try {
                await api.post('/auth/verification/resend', { email: email.trim() }, false);
                Alert.alert('Sent', 'If the account is waiting, we sent a new link.');
              } catch (err) {
                showError(err);
              }
            },
          },
        ]);
        return;
      }
      if (e instanceof ApiError && e.details.attempts_left !== undefined) {
        throw new ApiError(e.status, e.code, `${e.message}. ${e.details.attempts_left} tries left`);
      }
      throw e;
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <Screen>
        <View style={{ alignItems: 'center', marginTop: 32, marginBottom: 36 }}>
          <View style={{ backgroundColor: colors.brandLight, borderRadius: 40, padding: 18 }}>
            <Ionicons name="car-sport" size={48} color={colors.brand} />
          </View>
          <Text style={{ fontSize: 32, fontWeight: '800', color: colors.text, marginTop: 12 }}>RideShare</Text>
          <Text style={{ fontSize: 16, color: colors.muted, marginTop: 4 }}>Share the ride, split the cost</Text>
        </View>
        <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address" textContentType="emailAddress" />
        <View>
          <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry={hide} autoComplete="password" textContentType="password" onSubmitEditing={() => submit().catch(showError)} />
          <Pressable onPress={() => setHide(!hide)} style={{ position: 'absolute', right: 14, top: 38 }} hitSlop={10}>
            <Ionicons name={hide ? 'eye-outline' : 'eye-off-outline'} size={22} color={colors.muted} />
          </Pressable>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8 }}>
          <View style={{ flex: 1 }}>
            <Checkbox checked={remember} onChange={setRemember} label="Remember me" />
          </View>
          <Pressable onPress={() => router.push({ pathname: '/reset', params: { email: email.trim() } })} hitSlop={8}>
            <Text style={{ color: colors.brand, fontWeight: '600', fontSize: 15 }}>Forgot password?</Text>
          </Pressable>
        </View>
        <Button title="Log in" onPress={submit} />
        <Button title="Create an account" variant="outline" onPress={() => router.push('/register')} />
      </Screen>
    </SafeAreaView>
  );
}
