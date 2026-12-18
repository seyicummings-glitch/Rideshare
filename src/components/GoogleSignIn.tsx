import { useState } from 'react';
import { Modal, Text, View } from 'react-native';

import { useAuth } from '@/lib/auth';

import { GlassCard, GoldButton, GoogleButton, night, NightCheck } from './night';

export function AgreementText() {
  return (
    <Text style={{ color: night.muted, fontSize: 14, lineHeight: 20 }}>
      I agree to the <Text style={{ color: night.text, fontWeight: '600' }}>Terms of Use</Text> and{' '}
      <Text style={{ color: night.text, fontWeight: '600' }}>Privacy Policy</Text>, and that my selfie is kept privately for
      safety checks.
    </Text>
  );
}

/** "Continue with Google", plus the one-time agreement for members who are new to RideShare. */
export function GoogleSignIn({ remember = true, title }: { remember?: boolean; title?: string }) {
  const { loginWithGoogle, acceptGoogleTerms, cancelGoogle } = useAuth();
  const [asking, setAsking] = useState(false);
  const [agreed, setAgreed] = useState(false);

  const start = async () => {
    const result = await loginWithGoogle(remember);
    if (result === 'consent') {
      setAgreed(false);
      setAsking(true);
    }
  };

  return (
    <>
      <GoogleButton onPress={start} title={title} />
      <Modal visible={asking} transparent animationType="fade" onRequestClose={() => setAsking(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 22 }}>
          <GlassCard style={{ backgroundColor: '#0E1220' }}>
            <Text style={{ color: night.text, fontSize: 22, fontWeight: '700' }}>One more thing</Text>
            <Text style={{ color: night.muted, fontSize: 15, marginTop: 6, marginBottom: 18 }}>
              You're new to RideShare. Please accept our terms to finish creating your account.
            </Text>
            <NightCheck checked={agreed} onChange={setAgreed}>
              <AgreementText />
            </NightCheck>
            <GoldButton
              title="Continue"
              disabled={!agreed}
              style={{ marginTop: 22 }}
              onPress={async () => {
                await acceptGoogleTerms();
                setAsking(false);
              }}
            />
            <Text
              onPress={async () => {
                await cancelGoogle();
                setAsking(false);
              }}
              style={{ color: night.muted, textAlign: 'center', marginTop: 16, fontSize: 15 }}>
              Cancel
            </Text>
          </GlassCard>
        </View>
      </Modal>
    </>
  );
}
