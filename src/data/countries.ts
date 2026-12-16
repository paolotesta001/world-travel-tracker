import raw from './generated/countries.json';
import type { CountingMode } from '../types';

export type Continent = 'Europe' | 'Asia' | 'Africa' | 'North America' | 'South America' | 'Oceania' | 'Antarctica';
export const CONTINENTS: Continent[] = ['Europe', 'Asia', 'Africa', 'North America', 'South America', 'Oceania', 'Antarctica'];

export interface Country {
  code: string;
  ccn3: string;
  cca3: string;
  name: string;
  official: string;
  continent: Continent;
  subregion: string;
  /** un = UN member state, observer = UN observer (Vatican, Palestine), partial = partially recognised (Kosovo, Taiwan), territory = dependent / other */
  kind: 'un' | 'observer' | 'partial' | 'territory';
  flag: string;
  capital: string;
  lat: number;
  lon: number;
  area: number;
}

export const COUNTRIES = raw as Country[];
export const COUNTRY_BY_CODE = new Map(COUNTRIES.map((c) => [c.code, c]));

export const countryName = (code: string) => COUNTRY_BY_CODE.get(code)?.name ?? code;
export const countryFlag = (code: string) => COUNTRY_BY_CODE.get(code)?.flag ?? '🏳️';
export const continentOf = (code: string): Continent | null => COUNTRY_BY_CODE.get(code)?.continent ?? null;

export const COUNTING_LABELS: Record<CountingMode, { label: string; detail: string }> = {
  un193: { label: 'UN members (193)', detail: 'Only the 193 United Nations member states count.' },
  un195: { label: 'UN + observers (195)', detail: '193 UN members plus the two observer states: Vatican City and Palestine. Most common convention.' },
  un197: { label: '195 + Kosovo & Taiwan (197)', detail: 'Adds the two widely but partially recognised states.' },
  all: { label: 'All countries & territories (250)', detail: 'Every ISO 3166-1 entry, incl. dependent territories such as Greenland, Hong Kong or Puerto Rico.' },
};

/** Whether a country counts toward totals under the chosen counting rule. */
export function counts(c: Country, mode: CountingMode): boolean {
  switch (mode) {
    case 'un193':
      return c.kind === 'un';
    case 'un195':
      return c.kind === 'un' || c.kind === 'observer';
    case 'un197':
      return c.kind !== 'territory';
    case 'all':
      return true;
  }
}

export function countableCountries(mode: CountingMode) {
  return COUNTRIES.filter((c) => counts(c, mode));
}
