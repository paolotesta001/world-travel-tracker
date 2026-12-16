import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { Progress } from '../components/ui';
import { COUNTING_LABELS, COUNTRY_BY_CODE } from '../data/countries';
import { formatRange, tripDays } from '../lib/travel';

function CountUp({ value, decimals = 0 }: { value: number; decimals?: number }) {
  const [v, setV] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const start = performance.now(), a = from.current, dur = 900;
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / dur);
      const e = 1 - Math.pow(1 - p, 3);
      setV(a + (value - a) * e);
      if (p < 1) raf = requestAnimationFrame(tick);
      else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{v.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}</>;
}

function Ring({ pct, size = 150 }: { pct: number; size?: number }) {
  const r = size / 2 - 8, c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} className="ring">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--soft)" strokeWidth={8} />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--visited)" strokeWidth={8} strokeLinecap="round" strokeDasharray={`${(c * Math.min(100, pct)) / 100} ${c}`} style={{ transition: 'stroke-dasharray 1s cubic-bezier(.2,.8,.2,1)' }} />
    </svg>
  );
}

export default function StatsView() {
  const { stats: s, settings, index } = useStore();
  const maxYear = Math.max(1, ...s.byYear.map((y) => y.countries));
  const topCountries = [...index.countries.values()].sort((a, b) => b.days - a.days).slice(0, 6);

  return (
    <div className="page">
      <div className="page-inner">
        <div className="eyebrow">Geographic progress</div>
        <h1 className="page-title display">How much of the world<br />you’ve explored</h1>

        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: 28, flexWrap: 'wrap', padding: 28 }}>
          <div style={{ position: 'relative', width: 150, height: 150 }}>
            <Ring pct={s.pct} />
            <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }} className="display num">
              <span style={{ fontSize: 40 }}><CountUp value={s.pct} decimals={1} />%</span>
            </div>
          </div>
          <div style={{ flex: 1, minWidth: 220 }}>
            <div className="hero-stat display num"><CountUp value={s.countriesVisited} /><span className="muted" style={{ fontSize: '0.4em' }}> / {s.countriesTotal}</span></div>
            <div className="muted" style={{ marginTop: 10 }}>
              countries visited · counting rule: {COUNTING_LABELS[settings.counting].label}
              {s.territoriesVisited > 0 && ` · plus ${s.territoriesVisited} territor${s.territoriesVisited === 1 ? 'y' : 'ies'} not counted`}
            </div>
          </div>
        </div>

        <div className="grid grid-4" style={{ marginTop: 14 }}>
          {[
            ['cities visited', s.cities],
            ['continents', s.continents],
            ['trips taken', s.trips],
            ['days travelling', s.days],
            ['km travelled', Math.round(s.km)],
            ['flights', s.flights],
            ['times around Earth', +(s.km / 40075).toFixed(2)],
            ['avg. trip length', s.trips ? Math.round(s.days / s.trips) : 0],
          ].map(([l, v]) => (
            <div className="card kpi" key={l as string}>
              <div className="v display num"><CountUp value={v as number} decimals={l === 'times around Earth' ? 2 : 0} /></div>
              <div className="l">{l}</div>
            </div>
          ))}
        </div>

        <h2 className="group-title display">By continent</h2>
        <div className="grid grid-3">
          {s.byContinent.map((c) => (
            <div className="card cont-card" key={c.continent}>
              <div className="row between">
                <div className="eyebrow" style={{ color: 'var(--text)' }}>{c.continent}</div>
                <div className="muted num" style={{ fontSize: 13 }}>{c.total ? `${c.pct.toFixed(0)}%` : c.touched ? 'visited' : '—'}</div>
              </div>
              <div className="v display num" style={{ margin: '14px 0 10px' }}>
                {c.total ? <>{c.visited}<span className="muted" style={{ fontSize: '0.55em' }}> / {c.total} countries</span></> : <span style={{ fontSize: '0.7em' }}>{c.touched ? 'Visited' : 'Not visited'}</span>}
              </div>
              <Progress pct={c.total ? c.pct : c.touched ? 100 : 0} />
              <div className="muted" style={{ fontSize: 13, marginTop: 10 }}>{c.cities} cit{c.cities === 1 ? 'y' : 'ies'} visited{!c.total ? ' · no sovereign states under this rule' : ''}</div>
            </div>
          ))}
        </div>

        {s.byYear.length > 0 && (
          <>
            <h2 className="group-title display">Year by year</h2>
            <div className="card">
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, height: 180, overflowX: 'auto' }}>
                {s.byYear.map((y) => (
                  <div key={y.year} style={{ flex: '1 0 44px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, height: '100%', justifyContent: 'flex-end' }}>
                    <div className="num" style={{ fontSize: 12, fontWeight: 600 }}>{y.countries}</div>
                    <div style={{ width: '100%', maxWidth: 46, height: `${(y.countries / maxYear) * 120}px`, minHeight: 4, borderRadius: 8, background: 'var(--visited)', transition: 'height 1s' }} title={`${y.trips} trips, ${y.days} days`} />
                    <div className="muted num" style={{ fontSize: 12 }}>{y.year}</div>
                  </div>
                ))}
              </div>
              <div className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>Countries visited per year</div>
            </div>
          </>
        )}

        {topCountries.length > 0 && (
          <>
            <h2 className="group-title display">Where you spent most time</h2>
            <div className="card list" style={{ padding: '4px 20px' }}>
              {topCountries.map((c) => (
                <div className="list-item" key={c.code}>
                  <span style={{ fontSize: 22 }}>{COUNTRY_BY_CODE.get(c.code)?.flag}</span>
                  <span style={{ flex: 1 }}>{COUNTRY_BY_CODE.get(c.code)?.name}</span>
                  <span className="muted num">{Math.round(c.days)} days · {c.tripIds.length} trip{c.tripIds.length === 1 ? '' : 's'}</span>
                </div>
              ))}
            </div>
          </>
        )}

        {(s.longestTrip || s.farthest) && (
          <div className="grid grid-2" style={{ marginTop: 14 }}>
            {s.longestTrip && (
              <div className="card">
                <div className="eyebrow">Longest trip</div>
                <div className="display" style={{ fontSize: 28, marginTop: 8 }}>{s.longestTrip.name}</div>
                <div className="muted">{tripDays(s.longestTrip)} days · {formatRange(s.longestTrip.startDate, s.longestTrip.endDate)}</div>
              </div>
            )}
            {s.farthest && (
              <div className="card">
                <div className="eyebrow">Farthest from home</div>
                <div className="display" style={{ fontSize: 28, marginTop: 8 }}>{s.farthest.place.name}</div>
                <div className="muted">{Math.round(s.farthest.km).toLocaleString()} km from {settings.homePlace?.name}</div>
              </div>
            )}
          </div>
        )}
        <p className="muted" style={{ fontSize: 12.5, marginTop: 24 }}>
          Country list: ISO 3166-1 (250 entries). Continents follow the UN geoscheme; the Americas are split at Panama/Colombia, Russia and Cyprus count as Europe; Turkey and the Caucasus states as Asia. Disputed areas are drawn as in Natural Earth (de facto boundaries). Change the counting rule in Settings → Counting.
        </p>
      </div>
    </div>
  );
}
