import { lazy, Suspense, useMemo, useState } from 'react';
import { Plus, X } from 'lucide-react';
import Map2D, { type MapRoute } from '../components/Map2D';
import { useStore } from '../store';
import { COUNTRY_BY_CODE, countryFlag, countryName } from '../data/countries';
import { formatDate, formatRange, tripLegs } from '../lib/travel';
import type { Trip } from '../types';

const Globe3D = lazy(() => import('../components/Globe3D'));

type Sel = { kind: 'country'; code: string } | { kind: 'city'; key: string } | null;

const KIND_LABEL = { un: 'UN member state', observer: 'UN observer state', partial: 'Partially recognised', territory: 'Territory' };

export default function MapView({ onAddTrip, onOpenTrip }: { onAddTrip: () => void; onOpenTrip: (t: Trip) => void }) {
  const { index, stats, trips, settings, viz, manual, setManual } = useStore();
  const [mode, setMode] = useState<'2d' | '3d'>(settings.defaultView);
  const [sel, setSel] = useState<Sel>(null);
  const [focus, setFocus] = useState<string | null>(null);

  const visited = useMemo(() => new Set(index.countries.keys()), [index]);
  const cities = useMemo(() => [...index.cities.values()].map((c) => c.place), [index]);
  const routes: MapRoute[] = useMemo(() => trips.flatMap(tripLegs).map((l) => ({ from: l.from, to: l.to, ground: l.mode !== 'plane' })), [trips]);
  const centerLon = useMemo(() => {
    const pts = cities.length ? cities : settings.homePlace ? [settings.homePlace] : [];
    if (!pts.length) return 15;
    const x = pts.reduce((a, c) => a + Math.cos((c.lon * Math.PI) / 180), 0), y = pts.reduce((a, c) => a + Math.sin((c.lon * Math.PI) / 180), 0);
    return (Math.atan2(y, x) * 180) / Math.PI;
  }, [cities, settings.homePlace]);
  const tripById = useMemo(() => new Map(trips.map((t) => [t.id, t])), [trips]);

  const selectCountry = (code: string | null) => {
    setSel(code ? { kind: 'country', code } : null);
    setFocus(code);
  };
  const selectCity = (key: string) => setSel({ kind: 'city', key });

  const toggleManualCountry = (code: string) =>
    setManual({ ...manual, countries: manual.countries.includes(code) ? manual.countries.filter((c) => c !== code) : [...manual.countries, code] });

  const selectedCode = sel?.kind === 'country' ? sel.code : sel?.kind === 'city' ? index.cities.get(sel.key)?.place.countryCode ?? null : null;

  return (
    <div className="map-root">
      {mode === '2d' ? (
        <Map2D palette={settings.palette} viz={viz} visited={visited} cities={cities} homes={index.homes} routes={routes} selected={selectedCode} focus={focus} centerLon={centerLon} controls={!sel} onCountry={selectCountry} onCity={selectCity} />
      ) : (
        <Suspense fallback={<div className="loading">Loading globe…</div>}>
          <Globe3D
            palette={settings.palette}
            viz={viz}
            visited={visited}
            cities={cities}
            homes={index.homes}
            arcs={viz.showRoutes2D ? routes : []}
            selected={selectedCode}
            showLabels={viz.showGlobeLabels}
            autoRotate={viz.autoRotate && !sel}
            onCountry={selectCountry}
            onCity={selectCity}
          />
        </Suspense>
      )}

      <header className="map-header">
        <div className="brand">
          <h1 className="display">Atlas</h1>
          <p className="num">
            <b>{stats.countriesVisited}</b> {stats.countriesVisited === 1 ? 'country' : 'countries'} · <b>{stats.pct.toFixed(1)}%</b> of the world · <b>{stats.cities}</b> {stats.cities === 1 ? 'city' : 'cities'}
          </p>
        </div>
        <div className="seg" role="tablist" aria-label="Map mode">
          <button className={mode === '2d' ? 'on' : ''} onClick={() => setMode('2d')}>2D</button>
          <button className={mode === '3d' ? 'on' : ''} onClick={() => setMode('3d')}>3D</button>
        </div>
      </header>

      {!sel && (
        <button className="fab" onClick={onAddTrip}><Plus size={20} /> Add trip</button>
      )}

      {sel && (
        <div className="sheet">
          <div className="grab" />
          <button className="icon-btn close-x" aria-label="Close" onClick={() => (setSel(null), setFocus(null))}><X size={18} /></button>
          <div className="sheet-body">
            {sel.kind === 'country' ? (
              (() => {
                const c = COUNTRY_BY_CODE.get(sel.code);
                const v = index.countries.get(sel.code);
                const isManual = manual.countries.includes(sel.code);
                return (
                  <>
                    <div style={{ fontSize: 40 }}>{c?.flag}</div>
                    <h2 className="display" style={{ fontSize: 40, margin: '4px 0 6px', lineHeight: 1 }}>{c?.name ?? sel.code}</h2>
                    <div className="row wrap" style={{ gap: 6 }}>
                      {v ? <span className="badge visited">Visited</span> : <span className="badge">Not visited yet</span>}
                      <span className="badge">{c?.continent}</span>
                      {c && <span className="badge">{KIND_LABEL[c.kind]}</span>}
                    </div>
                    {v && (
                      <div className="grid grid-3" style={{ gridTemplateColumns: 'repeat(3,1fr)', margin: '18px 0 6px' }}>
                        <div className="kpi"><div className="v display num">{v.cityKeys.length}</div><div className="l">cities</div></div>
                        <div className="kpi"><div className="v display num">{v.tripIds.length}</div><div className="l">trips</div></div>
                        <div className="kpi"><div className="v display num">{Math.round(v.days)}</div><div className="l">days (est.)</div></div>
                      </div>
                    )}
                    {v?.firstDate && <p className="muted" style={{ fontSize: 13 }}>First visit {formatDate(v.firstDate)}</p>}
                    {v && v.cityKeys.length > 0 && (
                      <>
                        <hr className="sep" />
                        <div className="eyebrow">Cities</div>
                        <div className="list">
                          {v.cityKeys.map((k) => index.cities.get(k)).filter(Boolean).map((cv) => (
                            <button key={cv!.place.key} className="list-item" onClick={() => selectCity(cv!.place.key)}>
                              <span style={{ flex: 1 }}>{cv!.place.name}</span>
                              <span className="muted" style={{ fontSize: 13 }}>{cv!.tripIds.length} trip{cv!.tripIds.length === 1 ? '' : 's'}</span>
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                    {v && v.tripIds.length > 0 && (
                      <>
                        <hr className="sep" />
                        <div className="eyebrow">Trips</div>
                        <div className="list">
                          {v.tripIds.map((id) => tripById.get(id)).filter(Boolean).map((t) => (
                            <button key={t!.id} className="list-item" onClick={() => onOpenTrip(t!)}>
                              <span style={{ flex: 1 }}>{t!.name}</span>
                              <span className="muted" style={{ fontSize: 13 }}>{formatRange(t!.startDate, t!.endDate)}</span>
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                    <hr className="sep" />
                    <div className="row wrap">
                      <button className="btn sm" onClick={onAddTrip}><Plus size={14} /> Add trip</button>
                      {(!v || isManual) && (
                        <button className="btn sm" onClick={() => toggleManualCountry(sel.code)}>
                          {isManual ? 'Remove manual visit' : 'Mark as visited (no trip)'}
                        </button>
                      )}
                    </div>
                  </>
                );
              })()
            ) : (
              (() => {
                const cv = index.cities.get(sel.key);
                const home = index.homes.find((h) => h.key === sel.key);
                const place = cv?.place ?? home;
                if (!place) return null;
                const isManual = manual.cities.some((m) => m.key === place.key);
                const ts = trips.filter((t) => t.origin?.key === place.key || t.returnTo?.key === place.key || t.stops.some((s) => s.place.key === place.key));
                return (
                  <>
                    <div className="eyebrow">{countryFlag(place.countryCode)} {countryName(place.countryCode)}</div>
                    <h2 className="display" style={{ fontSize: 42, margin: '6px 0', lineHeight: 1 }}>{place.name}</h2>
                    <div className="row wrap" style={{ gap: 6 }}>
                      {cv ? <span className="badge visited">Visited</span> : <span className="badge">Departure city</span>}
                      <span className="badge num">{place.lat.toFixed(4)}, {place.lon.toFixed(4)}</span>
                    </div>
                    <hr className="sep" />
                    <div className="eyebrow">Trips</div>
                    <div className="list">
                      {ts.map((t) => (
                        <button key={t.id} className="list-item" onClick={() => onOpenTrip(t)}>
                          <span style={{ flex: 1 }}>{t.name}</span>
                          <span className="muted" style={{ fontSize: 13 }}>{formatRange(t.startDate, t.endDate)}</span>
                        </button>
                      ))}
                      {!ts.length && <div className="muted list-item">Recorded as a visit without a trip.</div>}
                    </div>
                    <hr className="sep" />
                    <div className="row wrap">
                      <button className="btn sm" onClick={() => selectCountry(place.countryCode)}>{countryFlag(place.countryCode)} Open {countryName(place.countryCode)}</button>
                      {isManual && <button className="btn sm danger" onClick={() => (setManual({ ...manual, cities: manual.cities.filter((m) => m.key !== place.key) }), setSel(null))}>Remove manual visit</button>}
                    </div>
                  </>
                );
              })()
            )}
          </div>
        </div>
      )}
    </div>
  );
}
