import type { AppSettings, FlightInfo, ManualVisits, Place, TravelMode, Trip } from '../types';
import { CONTINENTS, COUNTRY_BY_CODE, countableCountries, counts, type Continent } from '../data/countries';

// ---------- Geometry ----------

const R = 6371; // km
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

export function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Point at fraction f along the great circle from a to b. */
export function interpolateGC(a: { lat: number; lon: number }, b: { lat: number; lon: number }, f: number) {
  const φ1 = rad(a.lat), λ1 = rad(a.lon), φ2 = rad(b.lat), λ2 = rad(b.lon);
  const d = 2 * Math.asin(Math.sqrt(Math.sin((φ2 - φ1) / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin((λ2 - λ1) / 2) ** 2));
  if (d < 1e-9) return { lat: a.lat, lon: a.lon };
  const A = Math.sin((1 - f) * d) / Math.sin(d);
  const B = Math.sin(f * d) / Math.sin(d);
  const x = A * Math.cos(φ1) * Math.cos(λ1) + B * Math.cos(φ2) * Math.cos(λ2);
  const y = A * Math.cos(φ1) * Math.sin(λ1) + B * Math.cos(φ2) * Math.sin(λ2);
  const z = A * Math.sin(φ1) + B * Math.sin(φ2);
  return { lat: deg(Math.atan2(z, Math.sqrt(x * x + y * y))), lon: deg(Math.atan2(y, x)) };
}

// ---------- Dates ----------

export const parseDate = (s: string) => new Date(`${s}T00:00:00`);
export const tripDays = (t: Trip) => Math.max(1, Math.round((parseDate(t.endDate).getTime() - parseDate(t.startDate).getTime()) / 864e5) + 1);
export const tripYear = (t: Trip) => +t.startDate.slice(0, 4);
const fmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const fmtShort = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
export const formatDate = (s?: string) => (s ? fmt.format(parseDate(s)) : '');
export function formatRange(a: string, b: string) {
  if (!a) return '';
  if (a === b || !b) return formatDate(a);
  const da = parseDate(a), db = parseDate(b);
  if (da.getFullYear() === db.getFullYear()) return `${fmtShort.format(da)} – ${fmt.format(db)}`;
  return `${formatDate(a)} – ${formatDate(b)}`;
}
export const sortTrips = (trips: Trip[]) => [...trips].sort((a, b) => a.startDate.localeCompare(b.startDate) || a.createdAt - b.createdAt);

// ---------- Legs ----------

export interface Leg {
  tripId: string;
  index: number;
  from: Place;
  to: Place;
  mode: TravelMode;
  flight?: FlightInfo;
  date: string;
  km: number;
  isReturn: boolean;
}

export function tripLegs(t: Trip): Leg[] {
  const legs: Leg[] = [];
  let prev = t.origin;
  t.stops.forEach((s, i) => {
    if (prev && !samePlace(prev, s.place)) {
      legs.push({ tripId: t.id, index: legs.length, from: prev, to: s.place, mode: s.mode, flight: s.flight, date: s.arrival || (i === 0 ? t.startDate : ''), km: distanceKm(prev, s.place), isReturn: false });
    }
    prev = s.place;
  });
  if (t.returnTo && prev && !samePlace(prev, t.returnTo)) {
    legs.push({ tripId: t.id, index: legs.length, from: prev, to: t.returnTo, mode: t.returnMode, flight: t.returnFlight, date: t.endDate, km: distanceKm(prev, t.returnTo), isReturn: true });
  }
  // Fill missing leg dates by carrying the previous one forward.
  let last = t.startDate;
  for (const l of legs) l.date = l.date || last, (last = l.date);
  return legs;
}

export const samePlace = (a: Place, b: Place) => a.key === b.key || (a.name === b.name && a.countryCode === b.countryCode && Math.abs(a.lat - b.lat) < 0.05 && Math.abs(a.lon - b.lon) < 0.05);

// ---------- Visited aggregation (single source of truth for 2D, 3D, stats) ----------

export interface CityVisit {
  place: Place;
  tripIds: string[];
  firstDate: string | null;
  manual: boolean;
}
export interface CountryVisit {
  code: string;
  tripIds: string[];
  cityKeys: string[];
  firstDate: string | null;
  days: number;
  manual: boolean;
}

export interface TravelIndex {
  cities: Map<string, CityVisit>;
  countries: Map<string, CountryVisit>;
  homes: Place[]; // departure / return places not counted as visited
}

export function buildIndex(trips: Trip[], manual: ManualVisits, settings: Pick<AppSettings, 'countOrigins'>): TravelIndex {
  const cities = new Map<string, CityVisit>();
  const countries = new Map<string, CountryVisit>();
  const homes = new Map<string, Place>();

  const touchCountry = (code: string, tripId: string | null, date: string | null, days = 0) => {
    if (!code) return;
    let c = countries.get(code);
    if (!c) countries.set(code, (c = { code, tripIds: [], cityKeys: [], firstDate: null, days: 0, manual: false }));
    if (tripId && !c.tripIds.includes(tripId)) (c.tripIds.push(tripId), (c.days += days));
    if (!tripId) c.manual = true;
    if (date && (!c.firstDate || date < c.firstDate)) c.firstDate = date;
    return c;
  };
  const touchCity = (p: Place, tripId: string | null, date: string | null) => {
    let v = cities.get(p.key);
    if (!v) cities.set(p.key, (v = { place: p, tripIds: [], firstDate: null, manual: false }));
    if (tripId && !v.tripIds.includes(tripId)) v.tripIds.push(tripId);
    if (!tripId) v.manual = true;
    if (date && (!v.firstDate || date < v.firstDate)) v.firstDate = date;
    const c = touchCountry(p.countryCode, tripId, date);
    if (c && !c.cityKeys.includes(p.key)) c.cityKeys.push(p.key);
  };

  for (const t of sortTrips(trips)) {
    // Days per country: split trip days evenly across its countries (approximation when stop dates are missing).
    const tripCountries = new Set<string>([...t.stops.map((s) => s.place.countryCode), ...t.extraCountries]);
    const perCountry = tripDays(t) / Math.max(1, tripCountries.size);
    for (const s of t.stops) touchCity(s.place, t.id, s.arrival || t.startDate);
    for (const code of tripCountries) touchCountry(code, t.id, t.startDate, perCountry);
    for (const p of [t.origin, t.returnTo]) {
      if (!p) continue;
      if (settings.countOrigins) touchCity(p, t.id, t.startDate);
      else if (!cities.has(p.key)) homes.set(p.key, p);
    }
  }
  for (const code of manual.countries) touchCountry(code, null, null);
  for (const p of manual.cities) touchCity(p, null, null);
  for (const k of cities.keys()) homes.delete(k);
  return { cities, countries, homes: [...homes.values()] };
}

// ---------- Statistics ----------

export interface ContinentStat {
  continent: Continent;
  visited: number;
  total: number;
  pct: number;
  cities: number;
  touched: boolean; // any visit there, incl. territories (relevant for Antarctica)
}

export interface Stats {
  countriesVisited: number;
  countriesTotal: number;
  pct: number;
  territoriesVisited: number;
  cities: number;
  continents: number;
  trips: number;
  days: number;
  km: number;
  flights: number;
  byContinent: ContinentStat[];
  byYear: { year: number; trips: number; countries: number; days: number }[];
  longestTrip: Trip | null;
  farthest: { place: Place; km: number } | null;
}

/** Total distinct days spent travelling (overlapping trips are merged). */
function uniqueDays(trips: Trip[]) {
  const ranges = trips.map((t) => [parseDate(t.startDate).getTime(), parseDate(t.endDate).getTime()] as const).sort((a, b) => a[0] - b[0]);
  let total = 0, cs = -Infinity, ce = -Infinity;
  for (const [s, e] of ranges) {
    if (s > ce + 864e5) {
      if (isFinite(cs)) total += Math.round((ce - cs) / 864e5) + 1;
      cs = s; ce = e;
    } else ce = Math.max(ce, e);
  }
  if (isFinite(cs)) total += Math.round((ce - cs) / 864e5) + 1;
  return total;
}

export function computeStats(trips: Trip[], index: TravelIndex, settings: AppSettings): Stats {
  const mode = settings.counting;
  const countable = countableCountries(mode);
  let visited = 0, territories = 0;
  for (const code of index.countries.keys()) {
    const c = COUNTRY_BY_CODE.get(code);
    if (!c) continue;
    if (counts(c, mode)) visited++;
    else territories++;
  }
  const byContinent: ContinentStat[] = CONTINENTS.map((cont) => {
    const total = countable.filter((c) => c.continent === cont).length;
    let v = 0, touched = false;
    for (const code of index.countries.keys()) {
      const c = COUNTRY_BY_CODE.get(code);
      if (c?.continent !== cont) continue;
      touched = true;
      if (counts(c, mode)) v++;
    }
    let cities = 0;
    for (const cv of index.cities.values()) if (COUNTRY_BY_CODE.get(cv.place.countryCode)?.continent === cont) cities++;
    return { continent: cont, visited: v, total, pct: total ? (v / total) * 100 : touched ? 100 : 0, cities, touched };
  });

  const legs = trips.flatMap(tripLegs);
  const years = new Map<number, { trips: number; countries: Set<string>; days: number }>();
  for (const t of trips) {
    const y = tripYear(t);
    const e = years.get(y) ?? { trips: 0, countries: new Set(), days: 0 };
    e.trips++;
    e.days += tripDays(t);
    t.stops.forEach((s) => e.countries.add(s.place.countryCode));
    t.extraCountries.forEach((c) => e.countries.add(c));
    years.set(y, e);
  }
  const home = settings.homePlace;
  let farthest: Stats['farthest'] = null;
  if (home) for (const c of index.cities.values()) {
    const km = distanceKm(home, c.place);
    if (!farthest || km > farthest.km) farthest = { place: c.place, km };
  }

  return {
    countriesVisited: visited,
    countriesTotal: countable.length,
    pct: countable.length ? (visited / countable.length) * 100 : 0,
    territoriesVisited: territories,
    cities: index.cities.size,
    continents: byContinent.filter((c) => c.touched).length,
    trips: trips.length,
    days: uniqueDays(trips),
    km: legs.reduce((s, l) => s + l.km, 0),
    flights: legs.filter((l) => l.mode === 'plane').length,
    byContinent,
    byYear: [...years.entries()].sort((a, b) => a[0] - b[0]).map(([year, e]) => ({ year, trips: e.trips, countries: e.countries.size, days: e.days })),
    longestTrip: trips.reduce<Trip | null>((m, t) => (!m || tripDays(t) > tripDays(m) ? t : m), null),
    farthest,
  };
}

export const MODE_LABEL: Record<TravelMode, string> = { plane: 'Plane', train: 'Train', car: 'Car', bus: 'Bus', boat: 'Boat', walk: 'On foot', other: 'Other' };
export const MODE_EMOJI: Record<TravelMode, string> = { plane: '✈', train: '🚆', car: '🚗', bus: '🚌', boat: '⛴', walk: '🚶', other: '•' };

export function autoTripName(t: Pick<Trip, 'stops' | 'startDate'>) {
  const cs = [...new Set(t.stops.map((s) => s.place.countryCode))];
  const names = cs.map((c) => COUNTRY_BY_CODE.get(c)?.name ?? c);
  const label = names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : names.join(' & ');
  if (!label) return '';
  const d = t.startDate ? parseDate(t.startDate) : null;
  return d ? `${label}, ${d.toLocaleString('en', { month: 'long' })} ${d.getFullYear()}` : label;
}
