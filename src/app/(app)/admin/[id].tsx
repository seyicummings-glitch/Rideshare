import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Image, Pressable, Text, View } from 'react-native';

import { Avatar } from '@/components/social';
import { Button, Card, Chip, colors, ErrorView, Field, Loading, s, Screen, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { driverStatusText, whenText, type DriverApplication } from '@/lib/models';

type Docs = {
  front_url: string | null;
  back_url: string | null;
  car_front_url: string | null;
  car_back_url: string | null;
  car_interior_url: string | null;
  registration_url: string | null;
  insurance_url: string | null;
  selfie_url: string | null;
  expires_in: number;
};

/** One driver application: details, photos and the decision. */
export default function AdminApplicationScreen() {
  const { id, status } = useLocalSearchParams<{ id: string; status: string }>();
  const { data: app, error, loading, reload } = useLoad(async () => {
    const list = await api.get<DriverApplication[]>('/admin/driver-applications', { status });
    const found = list.find((a) => String(a.id) === id);
    if (!found) throw new Error('This application has moved to another list.');
    return found;
  }, [id, status]);
  const [reason, setReason] = useState('');
  const [docs, setDocs] = useState<Docs | null>(null);
  const [face, setFace] = useState<string | null>(null);
  const [note, setNote] = useState('');

  if (loading && !app) return <Loading />;
  if (error || !app) return <ErrorView error={error} onRetry={reload} />;

  // Every look at private photos is logged on the server with this reason.
  const showPhotos = async () => {
    const why = reason.trim();
    const [d, f] = await Promise.all([
      api.get<Docs>(`/admin/driver-applications/${app.id}/documents`, { reason: why }),
      api.get<{ url: string }>(`/admin/users/${app.user_id}/face-photo`, { reason: why }).catch(() => null),
    ]);
    setDocs(d);
    setFace(f?.url ?? null);
  };

  const decide = async (decision: 'under_review' | 'approve' | 'reject' | 'needs_info', done: string) => {
    await api.post(`/admin/driver-applications/${app.id}/decision`, {
      decision,
      ...(note.trim() ? { note: note.trim() } : {}),
    });
    Alert.alert(done);
    router.back();
  };

  const open = !['approved', 'rejected'].includes(app.status);

  return (
    <Screen>
      <Card>
        <View style={s.row}>
          <Avatar name={app.full_name} size={48} />
          <View style={{ flex: 1, marginLeft: 12 }}>
            <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700' }}>{app.full_name}</Text>
            <Text style={s.muted}>Sent {whenText(app.created_at)}</Text>
          </View>
        </View>
        <View style={{ marginTop: 10 }}>
          <Chip text={driverStatusText[app.status] ?? app.status} />
        </View>
      </Card>

      <Card>
        <Info label="Name on licence" value={app.license_holder_name ?? '—'} />
        {app.date_of_birth ? <Info label="Date of birth" value={app.date_of_birth} /> : null}
        <Info label="Licence number" value={app.license_number} />
        <Info label="Issued" value={app.license_issued_on ?? '—'} />
        <Info label="Expires" value={app.license_expiry} />
        {app.admin_note ? <Info label="Last note" value={app.admin_note} /> : null}
      </Card>

      {app.vehicle_plate ? (
        <Card>
          <Info label="Car" value={`${app.vehicle_color} ${app.vehicle_make} ${app.vehicle_model} (${app.vehicle_year})`} />
          <Info label="Plate" value={app.vehicle_plate} />
          <Info label="Seats for passengers" value={String(app.vehicle_seats)} />
          <Text style={[s.muted, { marginTop: 4 }]}>Approving adds this car to the driver's vehicles.</Text>
        </Card>
      ) : null}

      <Text style={s.h2}>Photos</Text>
      {docs ? (
        <>
          {docs.selfie_url && face ? <Text style={[s.muted, { marginBottom: 8 }]}>Compare the new selfie with the licence photo and the sign-up selfie.</Text> : null}
          {(
            [
              ['Licence front', docs.front_url],
              ['Licence back', docs.back_url],
              ['New live selfie', docs.selfie_url],
              ['Sign-up selfie', face],
              ['Car front + plate', docs.car_front_url],
              ['Car back', docs.car_back_url],
              ['Car interior', docs.car_interior_url],
              ['Registration', docs.registration_url],
              ['Insurance', docs.insurance_url],
            ] as const
          ).map(([label, url]) => (url ? <Photo key={label} label={label} url={url} /> : null))}
          <Text style={s.muted}>Links stop working after {Math.round(docs.expires_in / 60)} minutes.</Text>
        </>
      ) : (
        <>
          <Field
            label="Why are you opening the photos?"
            value={reason}
            onChangeText={setReason}
            placeholder="e.g. Checking driver application"
            hint="Saved in the access log."
          />
          <Button title="Show photos" variant="outline" icon="images-outline" onPress={showPhotos} disabled={reason.trim().length < 5} />
        </>
      )}

      {open && (
        <>
          <Text style={s.h2}>Decision</Text>
          <Field
            label="Note to the applicant"
            value={note}
            onChangeText={setNote}
            multiline
            maxLength={1000}
            hint="Needed when you reject or ask for more information."
          />
          <Button title="Approve driver" icon="checkmark-circle-outline" onPress={() => decide('approve', 'Driver approved')} />
          <Button
            title="Ask for more information"
            variant="outline"
            icon="help-circle-outline"
            onPress={() => decide('needs_info', 'Asked for more information')}
            disabled={!note.trim()}
          />
          {app.status === 'submitted' && (
            <Button title="Mark as reviewing" variant="outline" icon="time-outline" onPress={() => decide('under_review', 'Marked as reviewing')} />
          )}
          <Button title="Reject" variant="danger" icon="close-circle-outline" onPress={() => decide('reject', 'Application rejected')} disabled={!note.trim()} />
        </>
      )}
    </Screen>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ paddingVertical: 6 }}>
      <Text style={s.muted}>{label}</Text>
      <Text style={{ color: colors.text, fontSize: 16 }}>{value}</Text>
    </View>
  );
}

function Photo({ label, url }: { label: string; url: string }) {
  const [big, setBig] = useState(false);
  return (
    <Card>
      <Text style={[s.muted, { marginBottom: 8 }]}>{label}</Text>
      <Pressable onPress={() => setBig(!big)}>
        <Image source={{ uri: url }} style={{ width: '100%', height: big ? 420 : 200, borderRadius: 12 }} resizeMode="contain" />
      </Pressable>
    </Card>
  );
}
