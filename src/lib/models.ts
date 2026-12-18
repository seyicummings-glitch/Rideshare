export type Place = { name: string; lat: number; lng: number };

export type Person = { id: string; full_name: string; rating_avg: number; rating_count: number };

export type Profile = {
  id: string;
  full_name: string;
  email: string;
  status: 'pending_email' | 'pending_face' | 'active' | 'suspended' | 'deleted';
  role: string;
  driver_status: string;
  language: string;
  rating_avg: number;
  rating_count: number;
};

export type Vehicle = { id: string; make: string; model: string; color: string; year: number; plate: string; seats: number };

export type Ride = {
  id: string;
  status: 'scheduled' | 'completed' | 'cancelled';
  origin: Place;
  destination: Place;
  departure_at: string;
  seats_total: number;
  seats_available: number;
  price_per_seat: number;
  currency: string;
  instant_booking: boolean;
  notes: string | null;
  driver: Person;
  vehicle: { make: string; model: string; color: string; year: number; plate: string | null };
  origin_distance_km: number | null;
  my_booking_id: string | null;
  my_booking_status: string | null;
};

export type Booking = {
  id: string;
  ride_id: string;
  seats: number;
  status: string;
  message: string | null;
  late_cancel: boolean;
  created_at: string;
  passenger?: Person | null;
  ride?: Ride | null;
};

export const ratingText = (p: Person) =>
  p.rating_count === 0 ? 'New' : `★ ${p.rating_avg.toFixed(1)} (${p.rating_count})`;

export const priceText = (r: Ride) =>
  r.price_per_seat === 0 ? 'Free' : `${Number.isInteger(r.price_per_seat) ? r.price_per_seat : r.price_per_seat.toFixed(2)} ${r.currency}`;

export const vehicleText = (r: Ride) => `${r.vehicle.color} ${r.vehicle.make} ${r.vehicle.model}`;

export const isActiveBooking = (status: string | null | undefined) => status === 'pending' || status === 'confirmed';

export const bookingStatusText: Record<string, string> = {
  pending: 'Waiting for driver',
  confirmed: 'Confirmed',
  rejected: 'Declined by driver',
  cancelled_by_passenger: 'Cancelled by you',
  cancelled_by_driver: 'Cancelled by driver',
  expired: 'Expired',
};

export const rideStatusText: Record<string, string> = {
  scheduled: 'Upcoming',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export const driverStatusText: Record<string, string> = {
  none: 'Not a driver yet',
  submitted: 'Application sent – waiting for review',
  under_review: 'Application under review',
  needs_info: 'More information needed',
  approved: 'Approved driver',
  rejected: 'Application not approved',
  suspended: 'Driver account suspended',
};

const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number) => String(n).padStart(2, '0');

export const dayText = (d: Date) => `${days[d.getDay()]} ${d.getDate()} ${months[d.getMonth()]}`;
export const timeText = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const whenText = (iso: string | Date) => {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return `${dayText(d)} · ${timeText(d)}`;
};
export const isoDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
