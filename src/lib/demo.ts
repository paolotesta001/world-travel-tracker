import type { Place, Trip, TripStop, TravelMode } from '../types';
import { uid } from './db';

// Real GeoNames coordinates. Demo trips are flagged `demo: true` and can be removed in one tap (Settings → Data).
const P = (id: number, name: string, cc: string, lat: number, lon: number): Place => ({ key: `gn:${id}`, name, countryCode: cc, lat, lon });
const WAW = P(756135, 'Warsaw', 'PL', 52.2298, 21.0118);
const BRU = P(2800866, 'Brussels', 'BE', 50.8505, 4.3488);
const GHE = P(2797656, 'Gent', 'BE', 51.05, 3.7167);
const LIS = P(2267057, 'Lisbon', 'PT', 38.7167, -9.1333);
const OPO = P(2735943, 'Porto', 'PT', 41.1496, -8.611);
const TYO = P(1850147, 'Tokyo', 'JP', 35.6895, 139.6917);
const KYO = P(1857910, 'Kyoto', 'JP', 35.0211, 135.7538);
const OSA = P(1853909, 'Osaka', 'JP', 34.6937, 135.5022);
const REK = P(3413829, 'Reykjavík', 'IS', 64.1355, -21.8954);
const ROM = P(3169070, 'Rome', 'IT', 41.8919, 12.5113);
const FLR = P(3176959, 'Florence', 'IT', 43.7792, 11.2463);

const stop = (place: Place, arrival: string, mode: TravelMode = 'plane', flight?: TripStop['flight']): TripStop => ({ id: uid(), place, arrival, mode, flight });

function trip(name: string, start: string, end: string, stops: TripStop[], notes = '', returnMode: TravelMode = 'plane'): Trip {
  const now = Date.now();
  return { id: uid(), name, startDate: start, endDate: end, origin: WAW, stops, returnTo: WAW, returnMode, extraCountries: [], notes, photoIds: [], demo: true, createdAt: now, updatedAt: now };
}

export function demoTrips(): Trip[] {
  return [
    trip('Italy, September 2025', '2025-09-04', '2025-09-10', [stop(ROM, '2025-09-04'), stop(FLR, '2025-09-07', 'train')], 'Demo trip.'),
    trip('Belgium, March 2026', '2026-03-12', '2026-03-16', [stop(BRU, '2026-03-12', 'plane', { airline: 'LOT', flightNumber: 'LO231' }), stop(GHE, '2026-03-14', 'train')], 'Demo trip (example from the brief).'),
    trip('Portugal, May 2026', '2026-05-01', '2026-05-07', [stop(LIS, '2026-05-01'), stop(OPO, '2026-05-04', 'train')], 'Demo trip.'),
    trip('Iceland, July 2026', '2026-07-10', '2026-07-15', [stop(REK, '2026-07-10')], 'Demo trip.'),
    trip('Japan, October 2026', '2026-10-02', '2026-10-14', [stop(TYO, '2026-10-02'), stop(KYO, '2026-10-07', 'train'), stop(OSA, '2026-10-11', 'train')], 'Demo trip.'),
  ];
}
