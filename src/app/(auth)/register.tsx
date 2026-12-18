import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { Button, Checkbox, colors, Field, s, Screen } from '@/components/ui';
import { api } from '@/lib/api';

export default function RegisterScreen() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [terms, setTerms] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [biometric, setBiometric] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const submit = async () => {
    await api.post(
      '/auth/register',
      {
        full_name: name,
        email: email.trim(),
        password,
        language: 'en',
        accept_terms: terms,
        accept_privacy: privacy,
        accept_biometric_retention: biometric,
      },
      false,
    );
    setSentTo(email.trim());
  };

  if (sentTo) {
    return (
      <Screen>
        <View style={{ alignItems: 'center', marginTop: 40 }}>
          <Ionicons name="mail-open-outline" size={72} color={colors.brand} />
          <Text style={[s.title, { marginTop: 16 }]}>Check your email</Text>
          <Text style={[s.body, { textAlign: 'center' }]}>
            We sent a link to {sentTo}.{'\n'}Open it to verify your address, then come back and log in.
          </Text>
        </View>
        <Button title="Go to login" onPress={() => router.back()} style={{ marginTop: 32 }} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Field label="Full name" value={name} onChangeText={setName} autoCapitalize="words" textContentType="name" />
      <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" textContentType="emailAddress" />
      <Field
        label="Password"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        textContentType="newPassword"
        hint="At least 8 characters with upper and lower case letters, a number and a symbol"
      />
      <Checkbox checked={terms} onChange={setTerms} label="I accept the Terms of Use" />
      <Checkbox checked={privacy} onChange={setPrivacy} label="I accept the Privacy Policy" />
      <Checkbox
        checked={biometric}
        onChange={setBiometric}
        label="I agree that my selfie is kept for safety checks"
        sub="Only shown to staff when there is a safety report"
      />
      <Button title="Create account" onPress={submit} disabled={!(terms && privacy && biometric)} style={{ marginTop: 8 }} />
    </Screen>
  );
}
