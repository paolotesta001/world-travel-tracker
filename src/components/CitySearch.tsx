import { useEffect, useMemo, useRef, useState } from 'react';
import { MapPin, Plus, Search } from 'lucide-react';
import type { Place } from '../types';
import { cityToPlace, loadCities, normalize, searchCities, type CityRecord } from '../data/cities';
import { COUNTRIES, countryFlag, countryName } from '../data/countries';
import { uid } from '../lib/db';

interface Props {
  value: Place | null;
  onChange: (p: Place | null) => void;
  placeholder?: string;
  recent?: Place[];
  autoFocus?: boolean;
}

/** Search ~49k real GeoNames cities; falls back to a custom place with explicit coordinates. */
export default function CitySearch({ value, onChange, placeholder = 'Search a city…', recent = [], autoFocus }: Props) {
  const [q, setQ] = useState('');
  const [all, setAll] = useState<CityRecord[] | null>(null);
  const [open, setOpen] = useState(false);
  const [hl, setHl] = useState(0);
  const [custom, setCustom] = useState<{ name: string; cc: string; lat: string; lon: string } | null>(null);
  const [err, setErr] = useState('');
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open && !all) loadCities().then(setAll, () => setErr('City list unavailable offline — add a custom place.'));
  }, [open, all]);

  useEffect(() => {
    const h = (e: PointerEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('pointerdown', h);
    return () => document.removeEventListener('pointerdown', h);
  }, []);

  const results = useMemo(() => {
    const out: Place[] = [];
    const nq = normalize(q);
    if (nq.length >= 1) for (const r of recent) if (normalize(r.name).startsWith(nq) && !out.some((o) => o.key === r.key)) out.push(r);
    if (all) for (const c of searchCities(all, q, 10)) if (!out.some((o) => o.key === `gn:${c.id}`)) out.push(cityToPlace(c));
    return out.slice(0, 10);
  }, [q, all, recent]);

  const pick = (p: Place) => {
    onChange(p);
    setQ('');
    setOpen(false);
  };

  const saveCustom = () => {
    if (!custom) return;
    const lat = parseFloat(custom.lat), lon = parseFloat(custom.lon);
    if (!custom.name.trim() || !custom.cc) return setErr('Name and country are required.');
    if (!(lat >= -90 && lat <= 90) || !(lon >= -180 && lon <= 180)) return setErr('Latitude must be −90…90 and longitude −180…180 (decimal degrees).');
    pick({ key: `c:${uid()}`, name: custom.name.trim(), countryCode: custom.cc, lat, lon, custom: true });
    setCustom(null);
    setErr('');
  };

  if (value && !open)
    return (
      <button type="button" className="input row" style={{ textAlign: 'left' }} onClick={() => setOpen(true)}>
        <MapPin size={16} className="muted" />
        <span style={{ flex: 1 }}>{value.name}</span>
        <span className="muted" style={{ fontSize: 13 }}>{countryFlag(value.countryCode)} {countryName(value.countryCode)}</span>
      </button>
    );

  return (
    <div ref={box} style={{ position: 'relative' }}>
      <div style={{ position: 'relative' }}>
        <Search size={16} className="muted" style={{ position: 'absolute', left: 12, top: 14 }} />
        <input
          className="input"
          style={{ paddingLeft: 36 }}
          value={q}
          autoFocus={autoFocus || open}
          placeholder={placeholder}
          onFocus={() => (setOpen(true), setTimeout(() => box.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 250))}
          onChange={(e) => (setQ(e.target.value), setOpen(true), setHl(0))}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') (e.preventDefault(), setHl((h) => Math.min(h + 1, results.length - 1)));
            if (e.key === 'ArrowUp') (e.preventDefault(), setHl((h) => Math.max(h - 1, 0)));
            if (e.key === 'Enter' && results[hl]) (e.preventDefault(), pick(results[hl]));
            if (e.key === 'Escape') setOpen(false);
          }}
        />
      </div>
      {open && (q.length >= 2 || custom) && (
        <div className="search-results">
          {!all && !err && <div style={{ padding: 12 }} className="muted">Loading cities…</div>}
          {results.map((r, i) => (
            <button type="button" key={r.key} className={i === hl ? 'hl' : ''} onClick={() => pick(r)}>
              <span style={{ fontSize: 18 }}>{countryFlag(r.countryCode)}</span>
              <span style={{ flex: 1 }}>
                <b style={{ fontWeight: 600 }}>{r.name}</b> <span className="muted">{countryName(r.countryCode)}</span>
              </span>
              <span className="muted num" style={{ fontSize: 12 }}>{r.lat.toFixed(2)}, {r.lon.toFixed(2)}</span>
            </button>
          ))}
          {!custom ? (
            <button type="button" onClick={() => setCustom({ name: q, cc: value?.countryCode ?? '', lat: '', lon: '' })}>
              <Plus size={16} /> <span>Add “{q}” as a custom place with coordinates</span>
            </button>
          ) : (
            <div style={{ padding: 12 }} className="stack">
              <input className="input" placeholder="Place name" value={custom.name} onChange={(e) => setCustom({ ...custom, name: e.target.value })} />
              <select className="input" value={custom.cc} onChange={(e) => setCustom({ ...custom, cc: e.target.value })}>
                <option value="">Country…</option>
                {COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>{c.flag} {c.name}</option>
                ))}
              </select>
              <div className="grid grid-2">
                <input className="input" inputMode="decimal" placeholder="Latitude e.g. -8.6478" value={custom.lat} onChange={(e) => setCustom({ ...custom, lat: e.target.value })} />
                <input className="input" inputMode="decimal" placeholder="Longitude e.g. 115.1385" value={custom.lon} onChange={(e) => setCustom({ ...custom, lon: e.target.value })} />
              </div>
              <div className="muted" style={{ fontSize: 12 }}>Tip: in Apple/Google Maps, long-press a spot to copy its coordinates.</div>
              <div className="row">
                <button type="button" className="btn sm primary" onClick={saveCustom}>Add place</button>
                <button type="button" className="btn sm ghost" onClick={() => (setCustom(null), setErr(''))}>Cancel</button>
              </div>
            </div>
          )}
          {err && <div style={{ padding: '8px 12px', color: '#f87171', fontSize: 13 }}>{err}</div>}
        </div>
      )}
    </div>
  );
}
