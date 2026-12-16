import { useMemo, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { useStore } from '../store';
import type { Trip } from '../types';
import { CONTINENTS, COUNTRY_BY_CODE, countryFlag, countryName } from '../data/countries';
import { formatRange, parseDate, tripDays, tripLegs } from '../lib/travel';
import { normalize } from '../data/cities';

type Group = 'year' | 'month' | 'country' | 'continent' | 'city';

function TripCard({ t, onOpen }: { t: Trip; onOpen: () => void }) {
  const d = parseDate(t.startDate);
  const countries = [...new Set([...t.stops.map((s) => s.place.countryCode), ...t.extraCountries])];
  const km = tripLegs(t).reduce((s, l) => s + l.km, 0);
  return (
    <button className="trip-card" onClick={onOpen}>
      <div className="trip-date">
        <div className="d display num">{d.getDate()}</div>
        <div className="m">{d.toLocaleString('en', { month: 'short' })} {String(d.getFullYear()).slice(2)}</div>
      </div>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 650, fontSize: 16 }}>{t.name} {t.demo && <span className="badge" style={{ marginLeft: 6 }}>Demo</span>}</div>
        <div className="muted" style={{ fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {[t.origin?.name, ...t.stops.map((s) => s.place.name)].filter(Boolean).join(' → ')}
          {t.returnTo ? ` → ${t.returnTo.name}` : ''}
        </div>
        <div className="muted num" style={{ fontSize: 12.5, marginTop: 2 }}>{formatRange(t.startDate, t.endDate)} · {tripDays(t)} days · {Math.round(km).toLocaleString()} km</div>
      </div>
      <div style={{ fontSize: 20, letterSpacing: 2 }}>{countries.slice(0, 3).map(countryFlag).join('')}</div>
    </button>
  );
}

export default function HistoryView({ onOpenTrip, onAddTrip }: { onOpenTrip: (t: Trip) => void; onAddTrip: () => void }) {
  const { trips, index } = useStore();
  const [group, setGroup] = useState<Group>('year');
  const [q, setQ] = useState('');
  const [year, setYear] = useState<number | null>(null);

  const years = useMemo(() => [...new Set(trips.map((t) => +t.startDate.slice(0, 4)))].sort((a, b) => b - a), [trips]);

  const filtered = useMemo(() => {
    const nq = normalize(q);
    return [...trips]
      .reverse()
      .filter((t) => !year || t.startDate.startsWith(String(year)))
      .filter((t) => !nq || normalize([t.name, t.notes, ...t.stops.map((s) => `${s.place.name} ${countryName(s.place.countryCode)}`), ...t.extraCountries.map(countryName)].join(' ')).includes(nq));
  }, [trips, q, year]);

  const groups = useMemo(() => {
    const m = new Map<string, { title: string; sub?: string; trips: Trip[]; order: string }>();
    const add = (key: string, title: string, t: Trip, order: string, sub?: string) => {
      const g = m.get(key) ?? { title, sub, trips: [], order };
      if (!g.trips.includes(t)) g.trips.push(t);
      m.set(key, g);
    };
    for (const t of filtered) {
      const d = parseDate(t.startDate);
      if (group === 'year') add(String(d.getFullYear()), String(d.getFullYear()), t, String(9999 - d.getFullYear()));
      else if (group === 'month') add(t.startDate.slice(0, 7), d.toLocaleString('en', { month: 'long', year: 'numeric' }), t, String(999999 - +t.startDate.slice(0, 7).replace('-', '')));
      else if (group === 'country') for (const c of new Set([...t.stops.map((s) => s.place.countryCode), ...t.extraCountries])) add(c, `${countryFlag(c)} ${countryName(c)}`, t, countryName(c));
      else if (group === 'continent') for (const c of new Set(t.stops.map((s) => COUNTRY_BY_CODE.get(s.place.countryCode)?.continent ?? 'Other'))) add(c, c, t, String(CONTINENTS.indexOf(c as never)).padStart(2, '0'));
      else for (const s of t.stops) add(s.place.key, s.place.name, t, s.place.name, `${countryFlag(s.place.countryCode)} ${countryName(s.place.countryCode)}`);
    }
    return [...m.values()].sort((a, b) => a.order.localeCompare(b.order));
  }, [filtered, group]);

  return (
    <div className="page">
      <div className="page-inner">
        <div className="row between" style={{ alignItems: 'flex-end' }}>
          <div>
            <div className="eyebrow">Travel history</div>
            <h1 className="page-title display">{trips.length} trips</h1>
          </div>
          <button className="btn primary" style={{ marginBottom: 24 }} onClick={onAddTrip}><Plus size={16} /> New trip</button>
        </div>

        <div className="stack" style={{ gap: 10 }}>
          <div style={{ position: 'relative' }}>
            <Search size={16} className="muted" style={{ position: 'absolute', left: 12, top: 14 }} />
            <input className="input" style={{ paddingLeft: 36 }} placeholder="Search trips, cities, countries, notes…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="row wrap" style={{ gap: 6 }}>
            <span className="eyebrow" style={{ marginRight: 4 }}>Group by</span>
            {(['year', 'month', 'country', 'continent', 'city'] as Group[]).map((g) => (
              <button key={g} className={`chip${group === g ? ' on' : ''}`} onClick={() => setGroup(g)}>{g[0].toUpperCase() + g.slice(1)}</button>
            ))}
          </div>
          {years.length > 1 && (
            <div className="row wrap" style={{ gap: 6 }}>
              <span className="eyebrow" style={{ marginRight: 4 }}>Year</span>
              <button className={`chip${!year ? ' on' : ''}`} onClick={() => setYear(null)}>All</button>
              {years.map((y) => <button key={y} className={`chip${year === y ? ' on' : ''}`} onClick={() => setYear(y)}>{y}</button>)}
            </div>
          )}
        </div>

        {!trips.length && (
          <div className="empty">
            <div className="display">No trips yet</div>
            <p className="muted">Record your first journey and it will appear on the map and globe.</p>
          </div>
        )}

        {groups.map((g) => (
          <section key={g.title + g.order}>
            <h2 className="group-title display">{g.title} <small>{g.sub ? `${g.sub} · ` : ''}{g.trips.length} trip{g.trips.length === 1 ? '' : 's'}</small></h2>
            <div className="stack" style={{ gap: 10 }}>
              {g.trips.map((t) => <TripCard key={t.id} t={t} onOpen={() => onOpenTrip(t)} />)}
            </div>
          </section>
        ))}

        {index.countries.size > 0 && filtered.length === 0 && trips.length > 0 && <div className="empty muted">No trips match your filters.</div>}
      </div>
    </div>
  );
}
