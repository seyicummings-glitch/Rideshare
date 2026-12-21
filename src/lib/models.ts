export type Place = { name: string; lat: number; lng: number };

export type Person = { id: string; full_name: string; rating_avg: number; rating_count: number; avatar_url?: string | null };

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
  phone?: string | null;
  bio?: string | null;
  avatar_url?: string | null;
  country?: string | null;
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
  paid_at?: string | null;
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

export type Review = {
  score: number;
  comment: string | null;
  created_at: string;
  rater_name: string;
  rater_avatar_url: string | null;
  ratee_role: string;
};

export type PublicProfile = {
  id: string;
  full_name: string;
  avatar_url: string | null;
  bio: string | null;
  rating_avg: number;
  rating_count: number;
  member_since: string;
  verified_driver: boolean;
  rides_driven: number;
  rides_taken: number;
  reviews: Review[];
};

export type PendingRating = {
  ride_id: string;
  origin_name: string;
  destination_name: string;
  departure_at: string;
  ratee_id: string;
  ratee_name: string;
  ratee_avatar_url: string | null;
  ratee_role: 'driver' | 'passenger';
};

export type ChatMessage = { id: number; body: string; mine: boolean; created_at: string; read: boolean };

export type Conversation = {
  booking_id: string;
  other_id: string;
  other_name: string;
  other_avatar_url: string | null;
  i_am_driver: boolean;
  origin_name: string;
  destination_name: string;
  departure_at: string;
  can_send: boolean;
  messages: ChatMessage[];
};

export type Thread = {
  booking_id: string;
  other_name: string;
  other_avatar_url: string | null;
  i_am_driver: boolean;
  origin_name: string;
  destination_name: string;
  departure_at: string;
  last_message: string | null;
  last_at: string | null;
  unread: number;
};

export type AppNotification = {
  id: number;
  kind: string;
  title: string;
  body: string;
  data: { url?: string; [key: string]: unknown };
  read: boolean;
  created_at: string;
};

export type MoneyTotal = { currency: string; amount: number; trips: number };

export type Wallet = {
  earned: MoneyTotal[];
  spent: MoneyTotal[];
  recent: {
    booking_id: string;
    role: 'driver' | 'passenger';
    amount: number;
    currency: string;
    paid_at: string;
    other_name: string;
    origin_name: string;
    destination_name: string;
  }[];
};

export type DriverApplication = {
  id: number;
  user_id: string;
  full_name: string;
  status: string;
  license_holder_name: string | null;
  license_number: string;
  license_issued_on: string | null;
  license_expiry: string;
  date_of_birth: string | null;
  vehicle_make: string | null;
  vehicle_model: string | null;
  vehicle_color: string | null;
  vehicle_year: number | null;
  vehicle_plate: string | null;
  vehicle_seats: number | null;
  admin_note: string | null;
  created_at: string;
  reviewed_at: string | null;
};

export const moneyText = (amount: number, currency: string) =>
  `${Number.isInteger(amount) ? amount : amount.toFixed(2)} ${currency}`;

/** "just now", "5 min", "3 h", "2 d", or a date. */
export const agoText = (iso: string) => {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min`;
  if (mins < 24 * 60) return `${Math.floor(mins / 60)} h`;
  if (mins < 7 * 24 * 60) return `${Math.floor(mins / 1440)} d`;
  return dayText(new Date(iso));
};

export type RequestOffer = {
  id: string;
  price_per_seat: number;
  currency: string;
  message: string | null;
  status: 'pending' | 'accepted' | 'declined' | 'withdrawn' | 'expired';
  created_at: string;
  driver: Person;
  vehicle: { make: string; model: string; color: string; year: number };
};

export type RideRequest = {
  id: string;
  status: 'open' | 'matched' | 'cancelled' | 'expired';
  origin: Place;
  destination: Place;
  seats: number;
  notes: string | null;
  created_at: string;
  closes_at: string;
  passenger: Person;
  /** The agreed price, once a driver was chosen. */
  price_per_seat: number | null;
  currency: string | null;
  ride_id: string | null;
  booking_id: string | null;
  distance_km: number | null;
  offer_count: number;
  offers: RequestOffer[];
  my_offer: RequestOffer | null;
};

/** Minutes left before an open request closes. */
export const minutesLeft = (r: RideRequest) => Math.max(0, Math.ceil((new Date(r.closes_at).getTime() - Date.now()) / 60000));

export const requestStatusText: Record<string, string> = {
  open: 'Waiting for drivers',
  matched: 'Driver chosen',
  cancelled: 'Cancelled',
  expired: 'Expired',
};
