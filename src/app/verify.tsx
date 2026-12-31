import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { useEffect, useRef, useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, colors, errorText, s, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

const instructions: Record<string, string> = {
  neutral: 'Look at the camera',
  turn_left: 'Slowly turn your head to the LEFT',
  turn_right: 'Slowly turn your head to the RIGHT',
  smile: 'Give a big SMILE 😁',
  look_up: 'Tilt your head UP a little',
};

// Shown while the camera waits for the move.
const nudges: Record<string, string> = {
  neutral: 'Look straight at the phone, eyes open',
  turn_left: 'Keep turning left…',
  turn_right: 'Keep turning right…',
  smile: 'Bigger smile!',
  look_up: 'A bit more up…',
};

// Why a check failed, in plain words (codes come from the server).
const reasons: Record<string, string> = {
  FACE_COUNT: 'We need exactly one face in every photo.',
  NEUTRAL_POSE: 'In the first photo, look straight at the camera.',
  EYES_CLOSED: 'Keep your eyes open in the first photo.',
  TURN_NOT_DETECTED: 'Turn your head further to the side.',
  TURN_DIRECTION: 'Turn left and right in opposite directions.',
  LOOK_UP_NOT_DETECTED: 'Tilt your head further up.',
  SMILE_NOT_DETECTED: 'Give a bigger smile.',
  STATIC_IMAGE: 'The photos look the same. Move as asked for each photo.',
  FRAME_TOO_SMALL: 'The photo is too small. Try again.',
  FRAME_OUTSIDE_WINDOW: 'That took too long. Start again.',
  EDITED_IMAGE: 'Edited photos are not accepted.',
};

const SCAN_LIMIT_MS = 150_000; // the server's challenge lasts 3 minutes

type Shot = { uri: string; action: string; captured_at: string };
type Pose = { faces: number; yaw: number; pitch: number; smile: number; matches: string[] };

/** Does this live reading show the move asked for? */
function fits(step: string, pose: Pose, firstTurnYaw: number | null): boolean {
  if (pose.faces !== 1) return false;
  if (step === 'turn_left' || step === 'turn_right') {
    if (!pose.matches.includes('turn')) return false;
    // The second turn must go the other way from the first one.
    return firstTurnYaw === null || Math.sign(pose.yaw) !== Math.sign(firstTurnYaw);
  }
  return pose.matches.includes(step);
}

export default function VerifyScreen() {
  const { logout, refreshProfile } = useAuth();
  const [permission, requestPermission] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const [ready, setReady] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [steps, setSteps] = useState<string[]>([]);
  const [done, setDone] = useState(0);
  const [hint, setHint] = useState('');
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const start = async () => {
    setMessage(null);
    if (!permission?.granted) {
      const answer = await requestPermission();
      if (!answer.granted) {
        setMessage('RideShare needs the camera for this check. Allow it in your iPhone Settings.');
        return;
      }
    }
    const challenge = await api.post<{ session_id: string; actions: string[] }>('/face/challenge');
    setSteps(['neutral', ...challenge.actions]);
    setDone(0);
    setHint('Put your face inside the oval and look at the camera');
    setChecking(false);
    setReady(false);
    setSessionId(challenge.session_id);
  };

  const stop = (text: string) => {
    setSessionId(null);
    setMessage(text);
  };

  // The scan: take a small photo about every second, ask the server what it sees,
  // and keep the photo as soon as it shows the move asked for.
  useEffect(() => {
    if (!sessionId || !ready) return;
    let alive = true;

    (async () => {
      const shots: Shot[] = [];
      let firstTurnYaw: number | null = null;
      let failures = 0;
      const began = Date.now();

      while (alive && shots.length < steps.length) {
        if (Date.now() - began > SCAN_LIMIT_MS) {
          stop('That took too long. Tap Start to try again.');
          return;
        }
        const step = steps[shots.length];
        try {
          const photo = await camera.current!.takePictureAsync({ quality: 0.5, shutterSound: false });
          const small = await manipulateAsync(photo.uri, [{ resize: { width: 640 } }], {
            compress: 0.7,
            format: SaveFormat.JPEG,
          });
          const capturedAt = new Date().toISOString();
          const pose = await api.upload<Pose>(
            '/face/pose',
            {},
            [{ field: 'frame', uri: small.uri, name: 'live.jpg', type: 'image/jpeg' }],
            15000,
          );
          if (!alive) return;
          failures = 0;

          if (fits(step, pose, firstTurnYaw)) {
            if (step === 'turn_left' || step === 'turn_right') firstTurnYaw ??= pose.yaw;
            shots.push({ uri: small.uri, action: step, captured_at: capturedAt });
            setDone(shots.length);
            setHint(shots.length < steps.length ? '✓ Got it!' : '');
            if (shots.length < steps.length) await new Promise((r) => setTimeout(r, 700));
          } else if (pose.faces === 0) {
            setHint('Put your face inside the oval');
          } else if (pose.faces > 1) {
            setHint('Only one face, please');
          } else {
            setHint(nudges[step]);
          }
        } catch (e) {
          if (!alive) return;
          failures += 1;
          if (failures >= 4) {
            stop(errorText(e));
            return;
          }
          setHint('Weak connection, trying again…');
        }
      }
      if (!alive) return;

      // All moves captured: send them for the final check.
      setChecking(true);
      try {
        const result = await api.upload<{ passed: boolean; reason?: string }>(
          '/face/verify',
          {
            session_id: sessionId,
            metadata: JSON.stringify({ frames: shots.map(({ action, captured_at }) => ({ action, captured_at })) }),
          },
          shots.map((shot, i) => ({ field: 'frames', uri: shot.uri, name: `frame${i}.jpg`, type: 'image/jpeg' })),
          60000,
        );
        if (!alive) return;
        if (result.passed) {
          await refreshProfile(); // moves the app to the main screens
          return;
        }
        stop(`The check did not pass. ${reasons[result.reason ?? ''] ?? 'Please try again in good light.'}`);
      } catch (e) {
        if (alive) stop(errorText(e));
      }
    })();

    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, ready]);

  if (!sessionId) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
        <Screen>
          <View style={{ alignItems: 'center', marginTop: 24 }}>
            <View style={{ backgroundColor: colors.brandLight, borderRadius: 48, padding: 20 }}>
              <Ionicons name="scan-outline" size={56} color={colors.brand} />
            </View>
            <Text style={[s.title, { marginTop: 16 }]}>One last step</Text>
            <Text style={[s.body, { textAlign: 'center' }]}>
              For everyone's safety, we check that each member is a real person. Just look at the camera: it scans your
              face by itself. No buttons to press.{'\n\n'}Your photo is stored privately and is never shown to other
              members.
            </Text>
          </View>
          {message && <Text style={{ color: colors.danger, textAlign: 'center', marginTop: 16, fontSize: 15 }}>{message}</Text>}
          <Button title="Start" onPress={start} style={{ marginTop: 24 }} />
          {permission && !permission.granted && !permission.canAskAgain && (
            <Button title="Open Settings" variant="outline" onPress={() => Linking.openSettings()} />
          )}
          <Button title="Log out" variant="outline" onPress={logout} />
        </Screen>
      </SafeAreaView>
    );
  }

  const step = steps[Math.min(done, steps.length - 1)];
  const allDone = done === steps.length;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#000' }}>
      <View style={{ padding: 16 }}>
        {steps.length > 1 && (
          <>
            <View style={{ height: 6, backgroundColor: '#333', borderRadius: 3 }}>
              <View style={{ height: 6, width: `${(done / steps.length) * 100}%`, backgroundColor: colors.brand, borderRadius: 3 }} />
            </View>
            <Text style={{ color: '#aaa', textAlign: 'center', marginTop: 12 }}>
              {allDone ? 'All done' : `Move ${done + 1} of ${steps.length}`}
            </Text>
          </>
        )}
        <Text style={{ color: '#fff', textAlign: 'center', fontSize: 22, fontWeight: '700', marginTop: 6 }}>
          {allDone ? 'Checking your face…' : steps.length > 1 ? instructions[step] : 'Scanning your face…'}
        </Text>
      </View>
      <View
        style={{
          flex: 1,
          marginHorizontal: 24,
          borderRadius: 200,
          overflow: 'hidden',
          borderWidth: 4,
          borderColor: hint.startsWith('✓') || allDone ? colors.brand : '#444',
        }}>
        <CameraView ref={camera} style={{ flex: 1 }} facing="front" mirror onCameraReady={() => setReady(true)} />
      </View>
      <View style={{ alignItems: 'center', padding: 24, minHeight: 90 }}>
        <Text style={{ color: hint.startsWith('✓') ? colors.brand : '#fff', fontSize: 18, fontWeight: '600', textAlign: 'center' }}>
          {checking ? 'Almost done, this takes a few seconds…' : hint}
        </Text>
        <Button title="Cancel" variant="outline" onPress={() => setSessionId(null)} style={{ marginTop: 12, minWidth: 160 }} />
      </View>
    </SafeAreaView>
  );
}
