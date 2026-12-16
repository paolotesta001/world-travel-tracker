import type { Place } from '../types';
import { assetUrl } from './geo';
import { countryName } from './countries';

export interface CityRecord {
  id: number;
  name: string;
  alt: string;
  cc: string;
  lat: number;
  lon: number;
  pop: number;
  norm: string;
  normAlt: string;
}

/** Common English exonyms that GeoNames lists under the local name. */
const ALIASES: Record<string, string> = {
  ghent: 'gent',
  antwerp: 'antwerpen',
  cologne: 'koln',
  prague: 'praha',
  lisbon: 'lisboa',
  florence: 'firenze',
  naples: 'napoli',
  turin: 'torino',
  venice: 'venezia',
  milan: 'milano',
  gothenburg: 'goteborg',
  copenhagen: 'kobenhavn',
  'the hague': 'den haag',
  bruges: 'brugge',
  seville: 'sevilla',
  belgrade: 'beograd',
  bucharest: 'bucuresti',
  kiev: 'kyiv',
  cracow: 'krakow',
  nuremberg: 'nurnberg',
  zurich: 'zurich',
  geneva: 'geneve',
  saigon: 'ho chi minh city',
};

export const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/ø/g, 'o')
    .replace(/æ/g, 'ae')
    .replace(/ß/g, 'ss')
    .trim();

let cache: Promise<CityRecord[]> | null = null;

/** GeoNames cities with population ≥ 5,000 (≈49k entries). Loaded lazily, cached by the service worker. */
export function loadCities(): Promise<CityRecord[]> {
  if (!cache) {
    cache = fetch(assetUrl('data/cities.tsv'))
      .then((r) => {
        if (!r.ok) throw new Error('Could not load city data');
        return r.text();
      })
      .then((txt) =>
        txt.split('\n').map((line) => {
          const [id, name, alt, cc, lat, lon, pop] = line.split('\t');
          return { id: +id, name, alt, cc, lat: +lat, lon: +lon, pop: +pop, norm: normalize(name), normAlt: normalize(alt) };
        }),
      );
    cache.catch(() => (cache = null));
  }
  return cache;
}

export function searchCities(all: CityRecord[], query: string, limit = 12, country?: string): CityRecord[] {
  const q = normalize(query);
  if (q.length < 2) return [];
  const qc = normalize(query.split(',')[1] ?? '');
  const head = q.split(',')[0].trim();
  const alias = ALIASES[head] ?? '';
  const scored: { c: CityRecord; s: number }[] = [];
  for (const c of all) {
    if (country && c.cc !== country) continue;
    let s = 0;
    if (c.norm === head || c.normAlt === head || (alias && c.norm === alias)) s = 3;
    else if (c.norm.startsWith(head) || c.normAlt.startsWith(head)) s = 2;
    else if (head.length >= 3 && c.norm.includes(head)) s = 1;
    if (!s) continue;
    if (qc && !normalize(countryName(c.cc)).startsWith(qc) && c.cc.toLowerCase() !== qc) continue;
    scored.push({ c, s: s * 10 + Math.log10(c.pop + 1) });
  }
  scored.sort((a, b) => b.s - a.s);
  return scored.slice(0, limit).map((x) => x.c);
}

export const cityToPlace = (c: CityRecord): Place => ({
  key: `gn:${c.id}`,
  name: c.name,
  countryCode: c.cc,
  lat: c.lat,
  lon: c.lon,
});
