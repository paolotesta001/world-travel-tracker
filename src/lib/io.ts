import type { AnimationProject, AppSettings, ExportFile, ManualVisits, Photo, Place, Trip, VizSettings } from '../types';
import { COUNTRY_BY_CODE, countryName } from '../data/countries';
import { tripLegs } from './travel';
import { DEFAULT_SETTINGS, DEFAULT_VIZ, withDefaults } from './defaults';

export function buildExport(trips: Trip[], manual: ManualVisits, photos: Photo[], settings: AppSettings, viz: VizSettings, animation?: AnimationProject): ExportFile {
  return { app: 'world-travel-tracker', version: 1, exportedAt: new Date().toISOString(), trips, manual, photos, settings, viz, animation };
}

export function download(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const csvCell = (v: unknown) => {
  const s = v == null ? '' : String(v);
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** One row per leg of every trip: the most useful shape for spreadsheets. */
export function toCSV(trips: Trip[]): string {
  const header = ['trip_id', 'trip_name', 'start_date', 'end_date', 'leg', 'date', 'mode', 'from_city', 'from_country', 'from_lat', 'from_lon', 'to_city', 'to_country', 'to_continent', 'to_lat', 'to_lon', 'distance_km', 'airline', 'flight_number', 'is_return', 'trip_notes'];
  const rows: string[][] = [header];
  for (const t of trips) {
    const legs = tripLegs(t);
    if (!legs.length) {
      for (const s of t.stops) rows.push([t.id, t.name, t.startDate, t.endDate, '', s.arrival ?? '', s.mode, '', '', '', '', s.place.name, countryName(s.place.countryCode), COUNTRY_BY_CODE.get(s.place.countryCode)?.continent ?? '', String(s.place.lat), String(s.place.lon), '', '', '', 'false', t.notes]);
      continue;
    }
    for (const l of legs) {
      rows.push([t.id, t.name, t.startDate, t.endDate, String(l.index + 1), l.date, l.mode, l.from.name, countryName(l.from.countryCode), String(l.from.lat), String(l.from.lon), l.to.name, countryName(l.to.countryCode), COUNTRY_BY_CODE.get(l.to.countryCode)?.continent ?? '', String(l.to.lat), String(l.to.lon), l.km.toFixed(0), l.flight?.airline ?? '', l.flight?.flightNumber ?? '', String(l.isReturn), t.notes]);
    }
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\n');
}

// ---------- Import validation ----------

const isDate = (s: unknown) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const isNum = (n: unknown) => typeof n === 'number' && Number.isFinite(n);

function validPlace(p: unknown, path: string, errors: string[]): p is Place {
  const x = p as Place;
  if (!x || typeof x !== 'object') return errors.push(`${path}: missing place`), false;
  if (typeof x.key !== 'string' || typeof x.name !== 'string') errors.push(`${path}: place needs key and name`);
  if (!COUNTRY_BY_CODE.has(x.countryCode)) errors.push(`${path}: unknown country code "${x.countryCode}"`);
  if (!isNum(x.lat) || x.lat < -90 || x.lat > 90 || !isNum(x.lon) || x.lon < -180 || x.lon > 180) errors.push(`${path}: invalid coordinates`);
  return true;
}

export interface ParsedImport {
  file: ExportFile;
  errors: string[];
  warnings: string[];
}

export function parseImport(text: string): ParsedImport {
  const errors: string[] = [];
  const warnings: string[] = [];
  let data: ExportFile;
  try {
    data = JSON.parse(text);
  } catch {
    return { file: null as unknown as ExportFile, errors: ['The file is not valid JSON.'], warnings };
  }
  if (data?.app !== 'world-travel-tracker') errors.push('This file is not a World Travel Tracker backup.');
  if (data?.version !== 1) warnings.push(`Unknown backup version ${data?.version}; attempting import anyway.`);
  if (!Array.isArray(data?.trips)) errors.push('Backup has no trips array.');
  if (errors.length) return { file: data, errors, warnings };

  data.trips.forEach((t, i) => {
    const p = `Trip ${i + 1} (${t?.name ?? 'unnamed'})`;
    if (typeof t.id !== 'string') errors.push(`${p}: missing id`);
    if (!isDate(t.startDate) || !isDate(t.endDate)) errors.push(`${p}: invalid dates`);
    else if (t.endDate < t.startDate) errors.push(`${p}: return date is before departure`);
    if (!Array.isArray(t.stops)) errors.push(`${p}: stops missing`);
    else t.stops.forEach((s, j) => validPlace(s?.place, `${p} stop ${j + 1}`, errors));
    if (t.origin) validPlace(t.origin, `${p} departure`, errors);
    if (t.returnTo) validPlace(t.returnTo, `${p} return`, errors);
    t.extraCountries ??= [];
    t.photoIds ??= [];
    t.notes ??= '';
    t.returnMode ??= 'plane';
    t.createdAt ??= Date.now();
    t.updatedAt ??= t.createdAt;
  });
  data.manual = { countries: data.manual?.countries ?? [], cities: data.manual?.cities ?? [] };
  data.manual.cities.forEach((c, i) => validPlace(c, `Manual city ${i + 1}`, errors));
  data.photos = Array.isArray(data.photos) ? data.photos.filter((p) => typeof p?.dataUrl === 'string' && p.dataUrl.startsWith('data:image/')) : [];
  data.settings = withDefaults(DEFAULT_SETTINGS, data.settings);
  data.settings.palette = withDefaults(DEFAULT_SETTINGS.palette, data.settings.palette);
  data.viz = withDefaults(DEFAULT_VIZ, data.viz);
  return { file: data, errors, warnings };
}

export type ConflictPolicy = 'newer' | 'existing' | 'imported';

export interface ImportPlan {
  add: Trip[];
  update: Trip[];
  skipDuplicates: Trip[];
  conflicts: { existing: Trip; incoming: Trip }[];
}

const tripSignature = (t: Trip) => `${t.name.trim().toLowerCase()}|${t.startDate}|${t.endDate}|${t.stops.map((s) => s.place.key).join(',')}`;
const sameContent = (a: Trip, b: Trip) => JSON.stringify({ ...a, updatedAt: 0, createdAt: 0 }) === JSON.stringify({ ...b, updatedAt: 0, createdAt: 0 });

/** Compares incoming trips with existing ones: same id = possible conflict, same content under a new id = duplicate. */
export function planMerge(existing: Trip[], incoming: Trip[], policy: ConflictPolicy): ImportPlan {
  const byId = new Map(existing.map((t) => [t.id, t]));
  const sigs = new Set(existing.map(tripSignature));
  const plan: ImportPlan = { add: [], update: [], skipDuplicates: [], conflicts: [] };
  for (const t of incoming) {
    const e = byId.get(t.id);
    if (e) {
      if (sameContent(e, t)) plan.skipDuplicates.push(t);
      else {
        plan.conflicts.push({ existing: e, incoming: t });
        const takeIncoming = policy === 'imported' || (policy === 'newer' && t.updatedAt > e.updatedAt);
        if (takeIncoming) plan.update.push(t);
      }
    } else if (sigs.has(tripSignature(t))) plan.skipDuplicates.push(t);
    else plan.add.push(t);
  }
  return plan;
}

export function mergeManual(a: ManualVisits, b: ManualVisits): ManualVisits {
  const cities = [...a.cities];
  for (const c of b.cities) if (!cities.some((x) => x.key === c.key)) cities.push(c);
  return { countries: [...new Set([...a.countries, ...b.countries])], cities };
}
