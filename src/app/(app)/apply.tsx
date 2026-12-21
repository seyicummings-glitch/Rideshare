import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TypedDateField } from '@/components/pickers';
import { Button, colors, Field, s, showError, Stepper } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { isoDate } from '@/lib/models';

const STEPS = ['Licence', 'Vehicle', 'Documents', 'Selfie'] as const;

type PhotoKey = 'license_front' | 'license_back' | 'car_front' | 'car_back' | 'car_interior' | 'registration' | 'insurance' | 'selfie';
type Photos = Partial<Record<PhotoKey, string>>;

/** Whole years from `from` to `to`, like a birthday. */
function yearsBetween(from: Date, to: Date) {
  const before = to.getMonth() < from.getMonth() || (to.getMonth() === from.getMonth() && to.getDate() < from.getDate());
  return to.getFullYear() - from.getFullYear() - (before ? 1 : 0);
}

const cleanPlate = (p: string) => p.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Shrinks a photo to a JPEG that uploads quickly (also turns iPhone HEIC photos into JPEG). */
async function shrink(uri: string, width = 1280) {
  const out = await manipulateAsync(uri, [{ resize: { width } }], { compress: 0.7, format: SaveFormat.JPEG });
  return out.uri;
}

/** Becoming a driver in four steps: licence, vehicle, car documents and a live selfie. */
export default function ApplyScreen() {
  const { profile, refreshProfile } = useAuth();
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState(0);
  const [photos, setPhotos] = useState<Photos>({});

  // Step 1
  const [holder, setHolder] = useState(profile?.full_name ?? '');
  const [birth, setBirth] = useState<Date | null>(null);
  const [number, setNumber] = useState('');
  const [issued, setIssued] = useState<Date | null>(null);
  const [expiry, setExpiry] = useState<Date | null>(null);
  // Step 2
  const [make, setMake] = useState('');
  const [model, setModel] = useState('');
  const [year, setYear] = useState('');
  const [color, setColor] = useState('');
  const [plate, setPlate] = useState('');
  const [seats, setSeats] = useState(3);

  const setPhoto = (key: PhotoKey, uri: string | undefined) => setPhotos((p) => ({ ...p, [key]: uri }));

  const today = new Date();
  const age = birth ? yearsBetween(birth, today) : null;
  const held = issued ? yearsBetween(issued, today) : null;

  // What is still missing on each step (empty = ready).
  const licenceProblems = [
    holder.trim().length < 2 && 'your legal name',
    !birth && 'date of birth',
    number.trim().length < 3 && 'licence number',
    !issued && 'issue date',
    !expiry && 'expiry date',
  ].filter(Boolean) as string[];
  const licenceRuleError =
    birth && (birth > today || (age !== null && age > 100))
      ? 'Check your date of birth'
      : issued && issued > today
        ? 'The issue date cannot be in the future'
        : age !== null && age < 18
      ? 'Drivers must be at least 18 years old'
      : issued && expiry && issued >= expiry
        ? 'The issue date must be before the expiry date'
        : held !== null && held < 1
          ? 'You need to have held your licence for at least 1 year'
          : expiry && expiry <= today
            ? 'Your licence has expired'
            : null;
  const yearNum = Number(year);
  const plateOk = cleanPlate(plate).length >= 2 && cleanPlate(plate).length <= 15;
  const vehicleRuleError =
    year.length === 4 && (yearNum < 1980 || yearNum > today.getFullYear() + 1) ? 'Check the car’s year' : null;
  const vehicleProblems = [!make.trim() && 'make', !model.trim() && 'model', year.length !== 4 && 'year', !color.trim() && 'colour', !plateOk && 'plate'].filter(Boolean) as string[];

  const needed: PhotoKey[][] = [['license_front', 'license_back'], ['car_front', 'car_back', 'car_interior'], ['registration', 'insurance'], ['selfie']];
  const missingPhotos = needed[step].filter((k) => !photos[k]);
  const fieldsReady =
    step === 0 ? licenceProblems.length === 0 && !licenceRuleError : step === 1 ? vehicleProblems.length === 0 && !vehicleRuleError : true;
  const ready = fieldsReady && missingPhotos.length === 0;

  const nextLabel = !fieldsReady
    ? 'Fill in every field to continue'
    : missingPhotos.length
      ? step === 3
        ? 'Take your selfie to continue'
        : 'Take all photos to continue'
      : step === 3
        ? 'Submit application'
        : 'Continue';

  const submit = async () => {
    const files = (Object.keys(photos) as PhotoKey[]).map((key) => ({ field: key, uri: photos[key]!, name: `${key}.jpg`, type: 'image/jpeg' }));
    try {
      await api.upload(
        '/driver/application',
        {
          license_holder_name: holder.trim(),
          date_of_birth: isoDate(birth!),
          license_number: number.trim(),
          license_issued_on: isoDate(issued!),
          license_expiry: isoDate(expiry!),
          vehicle_make: make.trim(),
          vehicle_model: model.trim(),
          vehicle_year: year,
          vehicle_color: color.trim(),
          vehicle_plate: plate.trim(),
          vehicle_seats: String(seats),
        },
        files,
        180000,
      );
    } catch (e) {
      // Send the driver back to the step that needs fixing.
      if (e instanceof ApiError) {
        if (['TOO_YOUNG', 'DATE_OF_BIRTH', 'LICENSE_EXPIRED', 'LICENSE_ISSUE_DATE', 'LICENSE_TOO_NEW', 'LICENSE_NAME'].includes(e.code)) setStep(0);
        else if (['VEHICLE_INVALID', 'PLATE_IN_USE'].includes(e.code)) setStep(1);
        else if (e.code.startsWith('SELFIE_')) setPhoto('selfie', undefined);
      }
      throw e;
    }
    await refreshProfile();
    Alert.alert('Application sent 🎉', 'Our team checks it soon. You will get a notification with the answer.');
    router.back();
  };

  const next = async () => {
    if (step < 3) {
      setStep(step + 1);
      return;
    }
    await submit();
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
      <Progress step={step} onJump={(i) => i < step && setStep(i)} />
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 30 }} keyboardShouldPersistTaps="handled">
        {step === 0 && (
          <>
            <Heading title="Your driving licence" sub="Must be valid and held for at least 1 year." />
            <Field label="Legal name" value={holder} onChangeText={setHolder} autoCapitalize="words" textContentType="name" hint="Exactly as printed on your licence" />
            <Row>
              <TypedDateField label="Date of birth" value={birth} onChange={setBirth} />
              <Field label="Licence number" value={number} onChangeText={setNumber} autoCapitalize="characters" />
            </Row>
            <Row>
              <TypedDateField label="Issue date" value={issued} onChange={setIssued} />
              <TypedDateField label="Expiry date" value={expiry} onChange={setExpiry} />
            </Row>
            {licenceRuleError ? (
              <Check ok={false} text={licenceRuleError} />
            ) : expiry && held !== null && age !== null ? (
              <Check ok text={`Not expired · held ${held} year${held === 1 ? '' : 's'} · age ${age}`} />
            ) : null}
            <Text style={[s.label, { marginTop: 10 }]}>Licence photos (tap to take)</Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <PhotoBox label="Front" uri={photos.license_front} onPick={(u) => setPhoto('license_front', u)} />
              <PhotoBox label="Back" uri={photos.license_back} onPick={(u) => setPhoto('license_back', u)} />
            </View>
          </>
        )}

        {step === 1 && (
          <>
            <Heading title="Your vehicle" sub="Every new or changed car is checked by our team." />
            <Row>
              <Field label="Make" value={make} onChangeText={setMake} placeholder="Toyota" autoCapitalize="words" maxLength={40} />
              <Field label="Model" value={model} onChangeText={setModel} placeholder="Corolla" autoCapitalize="words" maxLength={40} />
            </Row>
            <Row>
              <Field label="Year" value={year} onChangeText={(v) => setYear(v.replace(/\D/g, '').slice(0, 4))} placeholder="2019" keyboardType="number-pad" />
              <Field label="Colour" value={color} onChangeText={setColor} placeholder="White" autoCapitalize="words" maxLength={30} />
            </Row>
            <Field label="Plate number" value={plate} onChangeText={setPlate} placeholder="GH 482" autoCapitalize="characters" maxLength={20} />
            {plate.length > 0 && <Check ok={plateOk} text={plateOk ? 'Valid plate format' : 'Use letters and numbers only'} />}
            {vehicleRuleError && <Check ok={false} text={vehicleRuleError} />}
            <View style={{ marginTop: 12 }}>
              <Stepper label="Seats for passengers" value={seats} min={1} max={8} onChange={setSeats} />
            </View>
            <Text style={s.label}>Car photos (tap to take)</Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <PhotoBox label="Front + plate" uri={photos.car_front} onPick={(u) => setPhoto('car_front', u)} />
              <PhotoBox label="Back" uri={photos.car_back} onPick={(u) => setPhoto('car_back', u)} />
              <PhotoBox label="Interior" uri={photos.car_interior} onPick={(u) => setPhoto('car_interior', u)} />
            </View>
          </>
        )}

        {step === 2 && (
          <>
            <Heading title="Car documents" sub="Photograph them flat, in good light, with all four corners visible." />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <PhotoBox label="Registration" uri={photos.registration} onPick={(u) => setPhoto('registration', u)} />
              <PhotoBox label="Insurance" uri={photos.insurance} onPick={(u) => setPhoto('insurance', u)} />
            </View>
            <View style={{ marginTop: 16, backgroundColor: colors.card, borderRadius: 14, padding: 14, borderWidth: 1, borderColor: colors.border }}>
              <Text style={[s.muted, { lineHeight: 20 }]}>
                Our team checks that the documents are readable and match your car and plate. You can drive once your application is approved.
              </Text>
            </View>
          </>
        )}

        {step === 3 && (
          <>
            <Heading title="A new live selfie" sub="Our team compares it with your licence photo." />
            <SelfieStep uri={photos.selfie} onDone={(u) => setPhoto('selfie', u)} />
          </>
        )}
      </ScrollView>

      <View style={[s.row, { gap: 10, paddingHorizontal: 20, paddingTop: 10, paddingBottom: Math.max(insets.bottom, 14), borderTopWidth: 1, borderColor: colors.border }]}>
        {step > 0 && <Button title="Back" variant="outline" onPress={() => setStep(step - 1)} style={{ flex: 1 }} />}
        <Button title={nextLabel} onPress={next} disabled={!ready} style={{ flex: step > 0 ? 2 : 1 }} />
      </View>
    </KeyboardAvoidingView>
  );
}

function Progress({ step, onJump }: { step: number; onJump: (i: number) => void }) {
  return (
    <View style={{ flexDirection: 'row', gap: 6, paddingHorizontal: 20, paddingTop: 6, paddingBottom: 4 }}>
      {STEPS.map((name, i) => (
        <Pressable key={name} style={{ flex: 1 }} onPress={() => onJump(i)} disabled={i >= step}>
          <View style={{ height: 4, borderRadius: 2, backgroundColor: i <= step ? colors.brand : colors.border }} />
          <Text style={{ marginTop: 6, fontSize: 12, fontWeight: i === step ? '700' : '500', color: i === step ? colors.text : i < step ? colors.brand : colors.muted }}>
            {name}
            {i < step ? ' ✓' : ''}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

function Heading({ title, sub }: { title: string; sub: string }) {
  return (
    <View style={{ marginBottom: 16, marginTop: 8 }}>
      <Text style={{ fontSize: 22, fontWeight: '700', color: colors.text }}>{title}</Text>
      <Text style={[s.muted, { marginTop: 4 }]}>{sub}</Text>
    </View>
  );
}

function Row({ children }: { children: ReactNode }) {
  const items = Array.isArray(children) ? children : [children];
  return (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      {items.map((child, i) => (
        <View key={i} style={{ flex: 1 }}>
          {child}
        </View>
      ))}
    </View>
  );
}

function Check({ ok, text }: { ok: boolean; text: string }) {
  return (
    <View style={[s.row, { marginTop: -6, marginBottom: 8 }]}>
      <Ionicons name={ok ? 'checkmark-circle' : 'alert-circle'} size={16} color={ok ? colors.brand : colors.danger} style={{ marginRight: 6 }} />
      <Text style={{ color: ok ? colors.brand : colors.danger, fontSize: 13, fontWeight: '600', flex: 1 }}>{text}</Text>
    </View>
  );
}

function PhotoBox({ label, uri, onPick }: { label: string; uri?: string; onPick: (uri: string) => void }) {
  const [busy, setBusy] = useState(false);

  const handle = async (result: ImagePicker.ImagePickerResult) => {
    if (result.canceled || !result.assets[0]) return;
    setBusy(true);
    try {
      onPick(await shrink(result.assets[0].uri));
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  };

  const choose = () =>
    Alert.alert(label, 'Make sure all the text is sharp and readable.', [
      {
        text: 'Take a photo',
        onPress: async () => {
          const permission = await ImagePicker.requestCameraPermissionsAsync();
          if (!permission.granted) return Alert.alert('Camera needed', 'Allow the camera in your iPhone Settings.');
          handle(await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.8 }));
        },
      },
      { text: 'Choose from photos', onPress: async () => handle(await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 })) },
      { text: 'Cancel', style: 'cancel' },
    ]);

  return (
    <Pressable
      onPress={choose}
      style={{ flex: 1, height: 110, borderRadius: 14, borderWidth: 1.5, borderColor: uri ? colors.brand : colors.border, borderStyle: uri ? 'solid' : 'dashed', overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card }}
    >
      {busy ? (
        <ActivityIndicator color={colors.brand} />
      ) : uri ? (
        <>
          <Image source={{ uri }} style={{ width: '100%', height: '100%' }} />
          <View style={{ position: 'absolute', top: 6, right: 6, backgroundColor: colors.brand, borderRadius: 10 }}>
            <Ionicons name="checkmark" size={16} color={colors.onBrand} />
          </View>
        </>
      ) : (
        <>
          <Ionicons name="camera-outline" size={24} color={colors.brand} />
          <Text style={{ marginTop: 6, color: colors.text, fontSize: 12, textAlign: 'center' }}>{label}</Text>
        </>
      )}
    </Pressable>
  );
}

/** Front camera in a circle; the server checks there is one face looking at the camera. */
function SelfieStep({ uri, onDone }: { uri?: string; onDone: (uri: string | undefined) => void }) {
  const [permission, requestPermission] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const [ready, setReady] = useState(false);
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const take = async () => {
    if (!camera.current || checking) return;
    setChecking(true);
    setProblem(null);
    try {
      const photo = await camera.current.takePictureAsync({ quality: 0.7, shutterSound: false });
      const small = await shrink(photo.uri, 900);
      await api.upload('/driver/selfie-check', {}, [{ field: 'selfie', uri: small, name: 'selfie.jpg', type: 'image/jpeg' }], 60000);
      onDone(small);
    } catch (e) {
      setProblem(e instanceof ApiError ? e.message : 'Could not take the photo. Try again');
    } finally {
      setChecking(false);
    }
  };

  const size = 240;
  const circle = { width: size, height: size, borderRadius: size / 2, overflow: 'hidden' as const, borderWidth: 3 };

  if (!permission) return <ActivityIndicator color={colors.brand} />;
  if (!permission.granted) {
    return (
      <View style={{ alignItems: 'center', padding: 20 }}>
        <Text style={[s.body, { textAlign: 'center', marginBottom: 12 }]}>We need the camera for your selfie.</Text>
        <Button title="Allow camera" onPress={requestPermission} />
      </View>
    );
  }

  return (
    <View style={{ alignItems: 'center' }}>
      {uri ? (
        <>
          <View style={[circle, { borderColor: colors.brand }]}>
            <Image source={{ uri }} style={{ width: size, height: size, transform: [{ scaleX: -1 }] }} />
          </View>
          <View style={[s.row, { marginTop: 14 }]}>
            <Ionicons name="checkmark-circle" size={20} color={colors.brand} />
            <Text style={{ color: colors.brand, fontWeight: '700', fontSize: 16, marginLeft: 6 }}>Live, face found</Text>
          </View>
          <Button title="Retake" variant="outline" icon="refresh" onPress={() => onDone(undefined)} style={{ alignSelf: 'stretch', marginTop: 16 }} />
        </>
      ) : (
        <>
          <View style={[circle, { borderColor: problem ? colors.danger : colors.border }]}>
            <CameraView ref={camera} style={{ flex: 1 }} facing="front" mirror onCameraReady={() => setReady(true)} />
            {checking && (
              <View style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(10,14,26,0.6)', alignItems: 'center', justifyContent: 'center' }}>
                <ActivityIndicator color={colors.brand} size="large" />
                <Text style={{ color: colors.text, marginTop: 8 }}>Checking…</Text>
              </View>
            )}
          </View>
          <Text style={[s.muted, { marginTop: 12, textAlign: 'center' }, problem ? { color: colors.danger, fontWeight: '600' } : null]}>
            {problem ? `${problem}. Try again.` : 'Hold the phone at eye level, look straight at it, eyes open, good light.'}
          </Text>
          <Button title="Take selfie" icon="camera" onPress={take} disabled={!ready || checking} style={{ alignSelf: 'stretch', marginTop: 16 }} />
        </>
      )}
    </View>
  );
}
