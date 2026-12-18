import { router } from 'expo-router';
import { useState } from 'react';

import { Button, Field, Screen, Stepper } from '@/components/ui';
import { api } from '@/lib/api';

export default function AddVehicleScreen() {
  const [make, setMake] = useState('');
  const [model, setModel] = useState('');
  const [color, setColor] = useState('');
  const [year, setYear] = useState('');
  const [plate, setPlate] = useState('');
  const [seats, setSeats] = useState(3);

  const save = async () => {
    await api.post('/driver/vehicles', { make, model, color, year: Number(year) || 0, plate, seats });
    router.back();
  };

  return (
    <Screen>
      <Field label="Make" placeholder="e.g. Toyota" value={make} onChangeText={setMake} autoCapitalize="words" />
      <Field label="Model" placeholder="e.g. Corolla" value={model} onChangeText={setModel} autoCapitalize="words" />
      <Field label="Colour" value={color} onChangeText={setColor} autoCapitalize="words" />
      <Field label="Year" value={year} onChangeText={setYear} keyboardType="number-pad" maxLength={4} />
      <Field label="Plate number" value={plate} onChangeText={setPlate} autoCapitalize="characters" />
      <Stepper label="Passenger seats" value={seats} min={1} max={8} onChange={setSeats} />
      <Button title="Save" onPress={save} />
    </Screen>
  );
}
