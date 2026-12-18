import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Text } from 'react-native';

import { GlassCard, GoldButton, Logo, night, NightField, NightPage } from '@/components/night';
import { api } from '@/lib/api';

export default function ResetScreen() {
  const params = useLocalSearchParams<{ email?: string }>();
  const [email, setEmail] = useState(params.email ?? '');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [sent, setSent] = useState(false);

  const sendCode = async () => {
    await api.post('/auth/password/forgot', { email: email.trim() }, false);
    setSent(true);
  };

  const reset = async () => {
    await api.post('/auth/password/reset', { email: email.trim(), code: code.trim(), new_password: password }, false);
    Alert.alert('Done', 'Password changed. Log in with your new password.');
    router.back();
  };

  return (
    <NightPage back>
      <Logo size={0.75} />
      <Text style={{ color: night.text, fontSize: 28, fontWeight: '700', textAlign: 'center', marginTop: 22 }}>Reset Password</Text>
      <Text style={{ color: night.muted, fontSize: 16, textAlign: 'center', marginTop: 6, marginBottom: 22 }}>
        {sent ? 'Enter the code we emailed you' : "We'll email you a code"}
      </Text>
      <GlassCard>
        <NightField
          icon="mail-outline"
          placeholder="Email Address"
          value={email}
          onChangeText={setEmail}
          editable={!sent}
          autoCapitalize="none"
          keyboardType="email-address"
        />
        {!sent ? (
          <GoldButton title="Send Code" onPress={sendCode} style={{ marginTop: 6 }} />
        ) : (
          <>
            <Text style={{ color: night.muted, fontSize: 14, marginBottom: 14 }}>
              If an account exists, the code is on its way. Check your spam folder too.
            </Text>
            <NightField icon="keypad-outline" placeholder="Code from the email" value={code} onChangeText={setCode} keyboardType="number-pad" textContentType="oneTimeCode" />
            <NightField icon="lock-closed-outline" placeholder="New password" secret value={password} onChangeText={setPassword} textContentType="newPassword" />
            <GoldButton title="Change Password" onPress={reset} style={{ marginTop: 6 }} />
          </>
        )}
      </GlassCard>
    </NightPage>
  );
}
