import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';

import { GoogleSignIn } from '@/components/GoogleSignIn';
import { GlassCard, GoldButton, LinkText, Logo, night, NightCheck, NightField, NightPage, OrLine, SafetyNote } from '@/components/night';
import { showError } from '@/components/ui';
import { api, ApiError, rememberedEmail } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export default function LoginScreen() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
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
    <NightPage back>
      <Logo size={0.85} />
      <Text style={{ color: night.text, fontSize: 28, fontWeight: '700', textAlign: 'center', marginTop: 26 }}>Login to Your Account</Text>
      <Text style={{ color: night.muted, fontSize: 16, textAlign: 'center', marginTop: 6, marginBottom: 22 }}>Get back on the road</Text>

      <GlassCard>
        <NightField
          icon="mail-outline"
          placeholder="Email Address"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          textContentType="emailAddress"
        />
        <NightField
          icon="lock-closed-outline"
          placeholder="Password"
          secret
          value={password}
          onChangeText={setPassword}
          autoComplete="password"
          textContentType="password"
          onSubmitEditing={() => submit().catch(showError)}
        />
        <Pressable
          onPress={() => router.push({ pathname: '/reset', params: { email: email.trim() } })}
          hitSlop={10}
          style={{ alignSelf: 'flex-end', marginTop: -4, marginBottom: 14 }}>
          <Text style={{ color: night.gold, fontWeight: '700', fontSize: 16 }}>Forgot password?</Text>
        </Pressable>
        <View style={{ marginBottom: 20 }}>
          <NightCheck checked={remember} onChange={setRemember}>
            <Text style={{ color: night.text, fontSize: 15 }}>Remember me</Text>
          </NightCheck>
        </View>
        <GoldButton title="Log In" onPress={submit} />
        <OrLine />
        <GoogleSignIn title="Log in with Google" remember={remember} />
        <Text style={{ color: '#E4E7EF', textAlign: 'center', fontSize: 16, marginTop: 18 }}>
          Don't have an account? <LinkText onPress={() => router.replace('/register')}>Register</LinkText>
        </Text>
      </GlassCard>
      <SafetyNote />
    </NightPage>
  );
}
