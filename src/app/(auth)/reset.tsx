import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Text } from 'react-native';

import { Button, Field, s, Screen } from '@/components/ui';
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
    <Screen>
      <Field label="Email" value={email} onChangeText={setEmail} editable={!sent} autoCapitalize="none" keyboardType="email-address" />
      {!sent && <Button title="Send me a code" onPress={sendCode} />}
      {sent && (
        <>
          <Text style={[s.body, { marginBottom: 16 }]}>If an account exists, we emailed you a code. Check your spam folder too.</Text>
          <Field label="Code from the email" value={code} onChangeText={setCode} keyboardType="number-pad" textContentType="oneTimeCode" />
          <Field label="New password" value={password} onChangeText={setPassword} secureTextEntry textContentType="newPassword" />
          <Button title="Change password" onPress={reset} />
        </>
      )}
    </Screen>
  );
}
