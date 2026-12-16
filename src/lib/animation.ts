import type { Place, Trip, VizSettings } from '../types';
import { formatDate, interpolateGC, MODE_EMOJI, samePlace, tripLegs, type Leg } from './travel';

/**
 * Animation timeline. Everything is a pure function of time `t` (seconds), so playback, scrubbing,
 * seeking to a trip and frame-exact video export all share the same code path.
 */

export type SegKind = 'intro' | 'title' | 'transfer' | 'fly' | 'dwell' | 'outro';

export interface Segment {
  kind: SegKind;
  start: number;
  dur: number;
  tripIdx: number;
  legIdx: number; // global leg index (fly/dwell), else index of the next leg
}

export interface TimelineLeg extends Leg {
  global: number;
  tripIdx: number;
}

export interface Timeline {
  trips: Trip[];
  legs: TimelineLeg[];
  segments: Segment[];
  total: number;
  tripStarts: number[]; // time at which each trip's title segment begins
  legStarts: number[]; // time at which each leg's flight begins
  places: Place[]; // every place in the selection
  title: string;
}

const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function flightDuration(km: number) {
  return clamp(1.4 + Math.sqrt(km) / 22, 1.6, 7);
}

export function buildTimeline(trips: Trip[], viz: VizSettings, title: string): Timeline {
  const segments: Segment[] = [];
  const legs: TimelineLeg[] = [];
  const tripStarts: number[] = [];
  const legStarts: number[] = [];
  const places = new Map<string, Place>();
  let t = 0;
  const push = (kind: SegKind, dur: number, tripIdx: number, legIdx: number) => {
    segments.push({ kind, start: t, dur, tripIdx, legIdx });
    t += dur;
  };
  push('intro', 2.4, 0, 0);
  let lastEnd: Place | null = null;
  trips.forEach((trip, ti) => {
    const tl = tripLegs(trip);
    const startPlace = tl[0]?.from ?? trip.origin ?? trip.stops[0]?.place ?? null;
    if (lastEnd && startPlace && !samePlace(lastEnd, startPlace)) push('transfer', 1.4, ti, legs.length);
    tripStarts.push(t);
    push('title', 2.0, ti, legs.length);
    for (const p of [trip.origin, ...trip.stops.map((s) => s.place), trip.returnTo]) if (p) places.set(p.key, p);
    tl.forEach((l, li) => {
      const g = legs.length;
      legs.push({ ...l, global: g, tripIdx: ti });
      legStarts.push(t);
      push('fly', flightDuration(l.km), ti, g);
      const last = li === tl.length - 1;
      push('dwell', last ? viz.dwell * 0.6 : viz.dwell, ti, g);
    });
    lastEnd = tl.length ? tl[tl.length - 1].to : startPlace;
  });
  push('outro', 3, Math.max(0, trips.length - 1), Math.max(0, legs.length - 1));

  // Optional fixed total duration: scale everything proportionally.
  if (viz.targetDuration > 0 && t > 0) {
    const k = viz.targetDuration / t;
    for (const s of segments) (s.start *= k), (s.dur *= k);
    tripStarts.forEach((v, i) => (tripStarts[i] = v * k));
    legStarts.forEach((v, i) => (legStarts[i] = v * k));
    t = viz.targetDuration;
  }
  return { trips, legs, segments, total: t, tripStarts, legStarts, places: [...places.values()], title };
}

export interface FrameState {
  seg: Segment;
  segP: number; // 0..1 inside segment
  legIdx: number; // current (or most recent) leg, -1 before first
  legP: number; // eased progress of current leg (1 when completed)
  plane: { lat: number; lon: number; alt: number; ahead: { lat: number; lon: number; alt: number } } | null;
  camera: { lat: number; lng: number; altitude: number } | null;
  caption: { title: string; sub: string } | null;
  titleCard: { big: string; small: string } | null;
  reachedKeys: Set<string>; // places already reached
  reachedCountries: Set<string>;
}

export function arcAltitude(leg: Leg, f: number, viz: VizSettings) {
  if (leg.mode !== 'plane') return 0.004;
  return viz.arcHeight * Math.sin(Math.PI * f) * clamp(leg.km / 3000, 0.12, 1) + 0.004;
}

export function legPoint(leg: Leg, f: number, viz: VizSettings) {
  const p = interpolateGC(leg.from, leg.to, f);
  return { lat: p.lat, lon: p.lon, alt: arcAltitude(leg, f, viz) };
}

function centerOf(places: Place[]) {
  let x = 0, y = 0, z = 0;
  for (const p of places) {
    const φ = (p.lat * Math.PI) / 180, λ = (p.lon * Math.PI) / 180;
    x += Math.cos(φ) * Math.cos(λ); y += Math.cos(φ) * Math.sin(λ); z += Math.sin(φ);
  }
  const lat = (Math.atan2(z, Math.hypot(x, y)) * 180) / Math.PI;
  const lng = (Math.atan2(y, x) * 180) / Math.PI;
  let maxAng = 0;
  for (const p of places) {
    const φ1 = (lat * Math.PI) / 180, φ2 = (p.lat * Math.PI) / 180, dλ = ((p.lon - lng) * Math.PI) / 180;
    maxAng = Math.max(maxAng, Math.acos(clamp(Math.sin(φ1) * Math.sin(φ2) + Math.cos(φ1) * Math.cos(φ2) * Math.cos(dλ), -1, 1)));
  }
  return { lat, lng, maxAng };
}

const lerpAngle = (a: number, b: number, f: number) => {
  const d = ((b - a + 540) % 360) - 180;
  return a + d * f;
};

export function frameAt(tl: Timeline, tRaw: number, viz: VizSettings, overviewCache?: { lat: number; lng: number; maxAng: number }): FrameState {
  const t = clamp(tRaw, 0, tl.total);
  // Binary search for current segment
  let lo = 0, hi = tl.segments.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (tl.segments[mid].start <= t) lo = mid;
    else hi = mid - 1;
  }
  const seg = tl.segments[lo];
  const segP = seg.dur ? clamp((t - seg.start) / seg.dur, 0, 1) : 1;

  let legIdx = -1, legP = 0;
  if (seg.kind === 'fly') (legIdx = seg.legIdx), (legP = easeInOut(segP));
  else if (seg.kind === 'dwell' || seg.kind === 'outro') (legIdx = seg.legIdx), (legP = 1);
  else (legIdx = seg.legIdx - 1), (legP = 1);
  if (!tl.legs.length) legIdx = -1;

  const reachedKeys = new Set<string>();
  const reachedCountries = new Set<string>();
  const firstTrip = tl.trips[0];
  if (firstTrip?.origin && seg.kind !== 'intro') reachedKeys.add(firstTrip.origin.key);
  for (let i = 0; i <= legIdx && i < tl.legs.length; i++) {
    const l = tl.legs[i];
    reachedKeys.add(l.from.key);
    if (i < legIdx || legP >= 0.999) {
      reachedKeys.add(l.to.key);
      if (!l.isReturn) reachedCountries.add(l.to.countryCode);
    }
  }
  // Countries listed only as "extra" light up once their trip has started.
  tl.trips.forEach((trip, i) => {
    if (tl.tripStarts[i] <= t) trip.extraCountries.forEach((c) => reachedCountries.add(c));
  });

  // Plane
  let plane: FrameState['plane'] = null;
  const leg = legIdx >= 0 ? tl.legs[legIdx] : null;
  if (seg.kind === 'fly' && leg) {
    const pos = legPoint(leg, legP, viz);
    plane = { ...pos, ahead: legPoint(leg, Math.min(1, legP + 0.01), viz) };
  }

  // Camera
  const ov = overviewCache ?? centerOf(tl.places.length ? tl.places : [{ key: '', name: '', countryCode: '', lat: 20, lon: 0 }]);
  const overviewAlt = clamp(0.7 + ov.maxAng * 1.7, 1.3, 3.6);
  let camera: FrameState['camera'] = null;
  const base = viz.cameraAltitude;
  const at = (p: { lat: number; lon: number }, alt: number) => ({ lat: p.lat, lng: p.lon, altitude: alt });
  const nextLeg = tl.legs[seg.legIdx];
  if (viz.cameraMode === 'overview') camera = { lat: ov.lat, lng: ov.lng + t * 1.2, altitude: overviewAlt };
  else if (viz.cameraMode === 'orbit') camera = { lat: ov.lat * 0.6, lng: ov.lng + t * 9, altitude: Math.max(overviewAlt, 2.2) };
  else if (viz.cameraMode === 'follow') {
    if (seg.kind === 'intro') {
      const target = nextLeg?.from ?? tl.places[0];
      const f = easeInOut(segP);
      camera = target
        ? { lat: ov.lat + (target.lat - ov.lat) * f, lng: lerpAngle(ov.lng, target.lon, f), altitude: overviewAlt + (base - overviewAlt) * f }
        : { lat: ov.lat, lng: ov.lng, altitude: overviewAlt };
    } else if (seg.kind === 'fly' && leg) {
      const p = interpolateGC(leg.from, leg.to, legP);
      const lift = clamp(leg.km / 3500, 0.15, 1.8) * Math.sin(Math.PI * legP);
      camera = at(p, base + lift);
    } else if (seg.kind === 'transfer') {
      const prev = tl.legs[seg.legIdx - 1]?.to;
      const next = nextLeg?.from ?? tl.trips[seg.tripIdx]?.origin;
      if (prev && next) {
        const f = easeInOut(segP);
        const p = interpolateGC(prev, next, f);
        camera = at(p, base + Math.sin(Math.PI * f) * 0.8);
      }
    } else if (seg.kind === 'title') {
      const p = nextLeg?.tripIdx === seg.tripIdx ? nextLeg.from : tl.trips[seg.tripIdx]?.origin ?? tl.trips[seg.tripIdx]?.stops[0]?.place;
      if (p) camera = at(p, base);
    } else if (seg.kind === 'dwell' && leg) camera = at(leg.to, base - 0.15 * Math.sin(Math.PI * segP));
    else if (seg.kind === 'outro') {
      const end = leg?.to ?? tl.places[0];
      const f = easeInOut(segP);
      camera = end ? { lat: end.lat + (ov.lat - end.lat) * f, lng: lerpAngle(end.lon, ov.lng, f), altitude: base + (overviewAlt - base) * f } : null;
    }
  }

  // Captions
  let caption: FrameState['caption'] = null;
  let titleCard: FrameState['titleCard'] = null;
  const trip = tl.trips[seg.tripIdx];
  const plural = (n: number, w: string, ws = `${w}s`) => `${n.toLocaleString()} ${n === 1 ? w : ws}`;
  if (seg.kind === 'intro') titleCard = { big: tl.title, small: `${plural(tl.trips.length, 'trip')} · ${plural(new Set(tl.legs.filter((l) => !l.isReturn).map((l) => l.to.countryCode)).size, 'country', 'countries')}` };
  else if (seg.kind === 'outro') {
    const km = tl.legs.reduce((s, l) => s + l.km, 0);
    titleCard = { big: tl.title, small: `${Math.round(km).toLocaleString()} km · ${plural(reachedCountries.size, 'country', 'countries')} · ${plural(reachedKeys.size, 'place')}` };
  } else if (trip && (seg.kind === 'title' || seg.kind === 'transfer')) caption = { title: trip.name, sub: formatDate(trip.startDate) };
  else if (leg && trip) {
    const fl = leg.flight?.flightNumber ? ` · ${leg.flight.airline ? leg.flight.airline + ' ' : ''}${leg.flight.flightNumber}` : '';
    caption = {
      title: seg.kind === 'dwell' ? leg.to.name : `${leg.from.name} → ${leg.to.name}`,
      sub: `${trip.name} · ${formatDate(leg.date)} · ${MODE_EMOJI[leg.mode]} ${Math.round(leg.km).toLocaleString()} km${fl}`,
    };
  }
  return { seg, segP, legIdx, legP, plane, camera, caption, titleCard, reachedKeys, reachedCountries };
}

export const overviewOf = (tl: Timeline) => centerOf(tl.places.length ? tl.places : [{ key: '', name: '', countryCode: '', lat: 20, lon: 0 }]);

export const formatClock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
