import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Text, View } from 'react-native';

import { GlassCard, GoldButton, LinkText, Logo, night, NightField, NightPage } from '@/components/night';
import { showError } from '@/components/ui';
import { api } from '@/lib/api';

export default function ResetScreen() {
  const params = useLocalSearchParams<{ email?: string }>();
  const [email, setEmail] = useState(params.email ?? '');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [sent, setSent] = useState(false);

  const sendCode = async () => {
    if (!email.trim().includes('@')) {
      Alert.alert('Email needed', 'Enter the email address of your account.');
      return;
    }
    await api.post('/auth/password/forgot', { email: email.trim() }, false);
    setSent(true);
  };

  const resend = async () => {
    await api.post('/auth/password/forgot', { email: email.trim() }, false);
    Alert.alert('Code sent again', 'Use the newest code: older codes stop working.');
  };

  const reset = async () => {
    if (code.trim().length < 6) {
      Alert.alert('Code needed', 'Enter the code from the email.');
      return;
    }
    if (password !== confirm) {
      Alert.alert('Passwords do not match', 'Type the same new password in both boxes.');
      return;
    }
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
              We sent a code to {email.trim()}. It can take a minute; check your spam folder too.
            </Text>
            <NightField
              icon="keypad-outline"
              placeholder="Code from the email"
              value={code}
              onChangeText={(v) => setCode(v.replace(/\D/g, ''))}
              keyboardType="number-pad"
              textContentType="oneTimeCode"
              autoComplete="one-time-code"
              maxLength={10}
            />
            <NightField icon="lock-closed-outline" placeholder="New password" secret value={password} onChangeText={setPassword} textContentType="oneTimeCode" autoComplete="off" />
            <NightField icon="lock-closed-outline" placeholder="Confirm new password" secret value={confirm} onChangeText={setConfirm} textContentType="oneTimeCode" autoComplete="off" />
            <GoldButton title="Change Password" onPress={reset} style={{ marginTop: 6 }} />
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 18 }}>
              <LinkText onPress={() => resend().catch(showError)}>Send the code again</LinkText>
              <LinkText
                onPress={() => {
                  setSent(false);
                  setCode('');
                }}>
                Change email
              </LinkText>
            </View>
          </>
        )}
      </GlassCard>
    </NightPage>
  );
}
