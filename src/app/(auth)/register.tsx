import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { AgreementText, GoogleSignIn } from '@/components/GoogleSignIn';
import { GlassCard, GoldButton, LinkText, Logo, night, NightCheck, NightField, NightPage, OrLine, SafetyNote } from '@/components/night';
import { api } from '@/lib/api';

export default function RegisterScreen() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const submit = async () => {
    await api.post(
      '/auth/register',
      {
        full_name: name,
        email: email.trim(),
        password,
        language: 'en',
        accept_terms: agreed,
        accept_privacy: agreed,
        accept_biometric_retention: agreed,
      },
      false,
    );
    setSentTo(email.trim());
  };

  if (sentTo) {
    return (
      <NightPage>
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <GlassCard style={{ alignItems: 'center' }}>
            <View style={{ backgroundColor: 'rgba(232,176,78,0.15)', borderRadius: 44, padding: 18 }}>
              <Ionicons name="mail-open-outline" size={52} color={night.gold} />
            </View>
            <Text style={{ color: night.text, fontSize: 26, fontWeight: '700', marginTop: 18 }}>Check your email</Text>
            <Text style={{ color: night.muted, fontSize: 16, textAlign: 'center', lineHeight: 23, marginTop: 10, marginBottom: 24 }}>
              We sent a link to <Text style={{ color: night.text }}>{sentTo}</Text>.{'\n'}Open it to verify your address, then come back and log in.
            </Text>
            <GoldButton title="Go to Log In" onPress={() => router.replace('/login')} style={{ alignSelf: 'stretch' }} />
          </GlassCard>
        </View>
      </NightPage>
    );
  }

  return (
    <NightPage back>
      <Logo size={0.75} />
      <Text style={{ color: night.text, fontSize: 28, fontWeight: '700', textAlign: 'center', marginTop: 22 }}>Create Your Account</Text>
      <Text style={{ color: night.muted, fontSize: 16, textAlign: 'center', marginTop: 6, marginBottom: 22 }}>Join the ride in a minute</Text>

      <GlassCard>
        <GoogleSignIn title="Sign up with Google" />
        <OrLine />
        <NightField icon="person-outline" placeholder="Full Name" value={name} onChangeText={setName} autoCapitalize="words" textContentType="name" />
        <NightField
          icon="mail-outline"
          placeholder="Email Address"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          textContentType="emailAddress"
        />
        <NightField icon="lock-closed-outline" placeholder="Password" secret value={password} onChangeText={setPassword} textContentType="oneTimeCode" autoComplete="off" style={{ marginBottom: 6 }} />
        <Text style={{ color: night.muted, fontSize: 13, marginBottom: 18, marginLeft: 4 }}>
          8+ characters with upper and lower case letters, a number and a symbol
        </Text>
        <NightCheck checked={agreed} onChange={setAgreed}>
          <AgreementText />
        </NightCheck>
        <GoldButton title="Create Account" onPress={submit} disabled={!agreed} style={{ marginTop: 22 }} />
        <Text style={{ color: '#E4E7EF', textAlign: 'center', fontSize: 16, marginTop: 18 }}>
          Already have an account? <LinkText onPress={() => router.replace('/login')}>Log In</LinkText>
        </Text>
      </GlassCard>
      <SafetyNote />
    </NightPage>
  );
}
