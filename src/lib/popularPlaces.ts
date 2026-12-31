import type { Place } from './models';

export type City = { city: string; places: Place[] };

/** Well-known spots people often travel between, by city. */
export const POPULAR_PLACES: City[] = [
  {
    city: 'Lefkoşa',
    places: [
      { name: 'Lefkoşa city centre (Sarayönü)', lat: 35.17794, lng: 33.36091 },
      { name: 'Arasta, Lefkoşa', lat: 35.17589, lng: 33.362 },
      { name: 'Dereboyu, Lefkoşa', lat: 35.18498, lng: 33.35134 },
      { name: 'Near East University', lat: 35.22789, lng: 33.32275 },
      { name: 'Cyprus International University', lat: 35.22192, lng: 33.41699 },
      { name: 'Ercan Airport', lat: 35.15175, lng: 33.50353 },
      { name: 'Gönyeli', lat: 35.21937, lng: 33.30204 },
      { name: 'Yenikent, Gönyeli', lat: 35.20451, lng: 33.31805 },
      { name: 'Hamitköy', lat: 35.21435, lng: 33.3784 },
      { name: 'Haspolat', lat: 35.20637, lng: 33.42002 },
    ],
  },
  {
    city: 'Girne',
    places: [
      { name: 'Girne city centre (Ramadan Cemil Meydanı)', lat: 35.33963, lng: 33.32056 },
      { name: 'Girne harbour', lat: 35.34259, lng: 33.31897 },
      { name: 'Girne castle', lat: 35.34178, lng: 33.32229 },
      { name: 'Final International University', lat: 35.32962, lng: 33.3615 },
      { name: 'Girne American University', lat: 35.33347, lng: 33.27454 },
      { name: 'Karakum', lat: 35.33269, lng: 33.34207 },
      { name: 'Doğanköy', lat: 35.32566, lng: 33.33441 },
      { name: 'Karaoğlanoğlu', lat: 35.34242, lng: 33.27166 },
      { name: 'Alsancak', lat: 35.33941, lng: 33.19607 },
      { name: 'Lapta', lat: 35.33873, lng: 33.17228 },
      { name: 'Çatalköy', lat: 35.32134, lng: 33.39066 },
      { name: 'Bellapais', lat: 35.30661, lng: 33.3537 },
    ],
  },
  {
    city: 'Mağusa',
    places: [
      { name: 'Mağusa city centre', lat: 35.12053, lng: 33.93879 },
      { name: 'Mağusa old town (Namık Kemal Meydanı)', lat: 35.12476, lng: 33.94175 },
      { name: 'Eastern Mediterranean University', lat: 35.14521, lng: 33.90731 },
      { name: 'Mağusa port', lat: 35.13163, lng: 33.93482 },
      { name: 'Tuzla', lat: 35.1611, lng: 33.88309 },
      { name: 'Salamis', lat: 35.1793, lng: 33.90249 },
      { name: 'İskele', lat: 35.28568, lng: 33.89306 },
      { name: 'Long Beach, İskele', lat: 35.25668, lng: 33.90347 },
    ],
  },
];

/** Straight-line distance in metres. */
export function metresBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

/** Two places this close count as the same spot: nobody needs a ride there. */
export const SAME_PLACE_METRES = 300;

export const isSamePlace = (a: Place | null | undefined, b: Place | null | undefined) =>
  !!a && !!b && metresBetween(a, b) < SAME_PLACE_METRES;
