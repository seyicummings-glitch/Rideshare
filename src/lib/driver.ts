import { router } from 'expo-router';

import { api } from './api';
import type { Vehicle } from './models';

/** Opens "Offer a ride", or "Add vehicle" first when the driver has no car yet. */
export async function offerRide() {
  const vehicles = await api.get<Vehicle[]>('/driver/vehicles');
  router.push(vehicles.length === 0 ? '/add-vehicle' : '/offer');
}
