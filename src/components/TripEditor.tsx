import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ImagePlus, Plane, Trash2, X } from 'lucide-react';
import type { FlightInfo, Photo, Place, TravelMode, Trip, TripStop } from '../types';
import { Modal } from './ui';
import CitySearch from './CitySearch';
import { useStore } from '../store';
import { uid, getPhotos } from '../lib/db';
import { autoTripName, MODE_LABEL } from '../lib/travel';
import { compressImage } from '../lib/photos';
import { COUNTRIES, countryFlag, countryName } from '../data/countries';

const MODES = Object.keys(MODE_LABEL) as TravelMode[];
const today = () => new Date().toISOString().slice(0, 10);

export function newTrip(home: Place | null): Trip {
  const now = Date.now();
  return { id: uid(), name: '', startDate: today(), endDate: today(), origin: home, stops: [], returnTo: home, returnMode: 'plane', extraCountries: [], notes: '', photoIds: [], createdAt: now, updatedAt: now };
}

function FlightFields({ value, onChange }: { value?: FlightInfo; onChange: (f: FlightInfo) => void }) {
  const v = value ?? {};
  return (
    <div className="grid grid-2">
      <input className="input" placeholder="Airline" value={v.airline ?? ''} onChange={(e) => onChange({ ...v, airline: e.target.value })} />
      <input className="input" placeholder="Flight no. e.g. LO231" value={v.flightNumber ?? ''} onChange={(e) => onChange({ ...v, flightNumber: e.target.value })} />
      <input className="input" placeholder="From (IATA)" value={v.from ?? ''} onChange={(e) => onChange({ ...v, from: e.target.value.toUpperCase() })} />
      <input className="input" placeholder="To (IATA)" value={v.to ?? ''} onChange={(e) => onChange({ ...v, to: e.target.value.toUpperCase() })} />
    </div>
  );
}

export default function TripEditor({ trip: initial, onClose, onSaved }: { trip: Trip; onClose: () => void; onSaved?: (t: Trip) => void }) {
  const { saveTrip, removeTrip, index, trips } = useStore();
  const isNew = !trips.some((t) => t.id === initial.id);
  const [t, setT] = useState<Trip>(initial);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [removedPhotos, setRemovedPhotos] = useState<string[]>([]);
  const [newPhotos, setNewPhotos] = useState<Photo[]>([]);
  const [nameTouched, setNameTouched] = useState(!!initial.name);
  const [oneWay, setOneWay] = useState(initial.returnTo === null && !isNew);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    getPhotos(initial.id).then(setPhotos);
  }, [initial.id]);

  const recent = useMemo(() => {
    const m = new Map<string, Place>();
    for (const c of index.cities.values()) m.set(c.place.key, c.place);
    for (const h of index.homes) m.set(h.key, h);
    return [...m.values()];
  }, [index]);

  const set = (patch: Partial<Trip>) => setT((x) => {
    const n = { ...x, ...patch };
    if (!nameTouched) n.name = autoTripName(n);
    return n;
  });
  const setStop = (i: number, patch: Partial<TripStop>) => set({ stops: t.stops.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const move = (i: number, d: -1 | 1) => {
    const s = [...t.stops];
    const [x] = s.splice(i, 1);
    s.splice(i + d, 0, x);
    set({ stops: s });
  };

  const addPhotos = async (files: FileList | null) => {
    if (!files) return;
    setBusy(true);
    const added: Photo[] = [];
    for (const f of Array.from(files)) {
      try {
        added.push({ id: uid(), tripId: t.id, dataUrl: await compressImage(f), createdAt: Date.now() });
      } catch (e) {
        setErrors([String((e as Error).message)]);
      }
    }
    setNewPhotos((p) => [...p, ...added]);
    setBusy(false);
  };

  const validate = () => {
    const e: string[] = [];
    if (!t.name.trim()) e.push('Give the trip a name.');
    if (!t.startDate || !t.endDate) e.push('Departure and return dates are required.');
    else if (t.endDate < t.startDate) e.push('Return date is before the departure date.');
    if (!t.stops.length && !t.extraCountries.length) e.push('Add at least one destination city or country.');
    for (const s of t.stops) if (s.arrival && t.startDate && (s.arrival < t.startDate || s.arrival > t.endDate)) e.push(`${s.place.name}: arrival date is outside the trip dates.`);
    return e;
  };

  const save = async () => {
    const e = validate();
    setErrors(e);
    if (e.length) return;
    const allPhotos = [...photos.filter((p) => !removedPhotos.includes(p.id)), ...newPhotos];
    const final: Trip = { ...t, name: t.name.trim(), returnTo: oneWay ? null : t.returnTo ?? t.origin, photoIds: allPhotos.map((p) => p.id), demo: false };
    await saveTrip(final, newPhotos, removedPhotos);
    onSaved?.(final);
    onClose();
  };

  const visiblePhotos = [...photos.filter((p) => !removedPhotos.includes(p.id)), ...newPhotos];

  return (
    <Modal
      title={isNew ? 'New trip' : 'Edit trip'}
      onClose={onClose}
      footer={
        <>
          {!isNew && (confirmDelete ? (
            <button className="btn danger" onClick={async () => (await removeTrip(t.id), onClose())}>Delete permanently?</button>
          ) : (
            <button className="btn ghost danger" onClick={() => setConfirmDelete(true)}><Trash2 size={16} /> Delete</button>
          ))}
          <span className="spacer" />
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" onClick={save} disabled={busy}>{isNew ? 'Add trip' : 'Save'}</button>
        </>
      }
    >
      {errors.length > 0 && (
        <div className="card" style={{ borderColor: '#f87171', color: '#f87171', fontSize: 14 }}>
          {errors.map((e) => <div key={e}>{e}</div>)}
        </div>
      )}

      <label className="field">Trip name
        <input className="input" value={t.name} placeholder="Belgium, March 2026" onChange={(e) => (setNameTouched(true), setT({ ...t, name: e.target.value }))} />
      </label>
      <div className="grid grid-2">
        <label className="field">Departure date
          <input type="date" className="input" value={t.startDate} onChange={(e) => set({ startDate: e.target.value, endDate: t.endDate < e.target.value ? e.target.value : t.endDate })} />
        </label>
        <label className="field">Return date
          <input type="date" className="input" value={t.endDate} min={t.startDate} onChange={(e) => set({ endDate: e.target.value })} />
        </label>
      </div>

      <label className="field">Departure city
        <CitySearch value={t.origin} onChange={(p) => set({ origin: p, returnTo: !t.returnTo || t.returnTo?.key === t.origin?.key ? p : t.returnTo })} recent={recent} placeholder="Where did you leave from?" />
      </label>

      <div className="stack">
        <div className="eyebrow">Destinations · arrival first, then further stops</div>
        {t.stops.map((s, i) => (
          <div className="stop" key={s.id}>
            <div className="stop-head">
              <span className="stop-num">{i + 1}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>{s.place.name}</div>
                <div className="muted" style={{ fontSize: 12.5 }}>{countryFlag(s.place.countryCode)} {countryName(s.place.countryCode)} · {s.place.lat.toFixed(3)}, {s.place.lon.toFixed(3)}</div>
              </div>
              <button className="icon-btn" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={16} /></button>
              <button className="icon-btn" aria-label="Move down" disabled={i === t.stops.length - 1} onClick={() => move(i, 1)}><ArrowDown size={16} /></button>
              <button className="icon-btn" aria-label="Remove stop" onClick={() => set({ stops: t.stops.filter((_, j) => j !== i) })}><X size={16} /></button>
            </div>
            <div className="grid grid-2">
              <label className="field">Arrived by
                <select className="input" value={s.mode} onChange={(e) => setStop(i, { mode: e.target.value as TravelMode })}>
                  {MODES.map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}
                </select>
              </label>
              <label className="field">Arrival date
                <input type="date" className="input" value={s.arrival ?? ''} min={t.startDate} max={t.endDate} onChange={(e) => setStop(i, { arrival: e.target.value })} />
              </label>
            </div>
            {s.mode === 'plane' && <FlightFields value={s.flight} onChange={(f) => setStop(i, { flight: f })} />}
          </div>
        ))}
        <CitySearch
          value={null}
          recent={recent}
          placeholder={t.stops.length ? 'Add another stop…' : 'Add the arrival city…'}
          onChange={(p) => p && set({ stops: [...t.stops, { id: uid(), place: p, mode: t.stops.length ? 'train' : 'plane', arrival: t.stops.length ? '' : t.startDate }] })}
        />
      </div>

      <div className="stack">
        <div className="row between">
          <div className="eyebrow">Return</div>
          <label className="row" style={{ fontSize: 13 }}>
            <input type="checkbox" checked={oneWay} onChange={(e) => setOneWay(e.target.checked)} /> One-way trip
          </label>
        </div>
        {!oneWay && (
          <>
            <CitySearch value={t.returnTo ?? t.origin} onChange={(p) => set({ returnTo: p })} recent={recent} placeholder="Return to…" />
            <select className="input" value={t.returnMode} onChange={(e) => set({ returnMode: e.target.value as TravelMode })}>
              {MODES.map((m) => <option key={m} value={m}>Return by {MODE_LABEL[m].toLowerCase()}</option>)}
            </select>
            {t.returnMode === 'plane' && <FlightFields value={t.returnFlight} onChange={(f) => set({ returnFlight: f })} />}
          </>
        )}
      </div>

      <label className="field">Other countries visited on this trip (no specific city)
        <select className="input" value="" onChange={(e) => e.target.value && !t.extraCountries.includes(e.target.value) && set({ extraCountries: [...t.extraCountries, e.target.value] })}>
          <option value="">Add a country…</option>
          {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.flag} {c.name}</option>)}
        </select>
      </label>
      {t.extraCountries.length > 0 && (
        <div className="row wrap">
          {t.extraCountries.map((c) => (
            <button key={c} className="chip" onClick={() => set({ extraCountries: t.extraCountries.filter((x) => x !== c) })}>{countryFlag(c)} {countryName(c)} <X size={12} /></button>
          ))}
        </div>
      )}

      <label className="field">Notes
        <textarea className="input" value={t.notes} placeholder="Memories, people, recommendations…" onChange={(e) => setT({ ...t, notes: e.target.value })} />
      </label>

      <div className="stack">
        <div className="eyebrow">Photos</div>
        <div className="photos">
          {visiblePhotos.map((p) => (
            <div className="ph" key={p.id}>
              <img src={p.dataUrl} alt="" />
              <button aria-label="Remove photo" onClick={() => (newPhotos.some((n) => n.id === p.id) ? setNewPhotos(newPhotos.filter((n) => n.id !== p.id)) : setRemovedPhotos([...removedPhotos, p.id]))}><X size={14} /></button>
            </div>
          ))}
          <label className="ph" style={{ display: 'grid', placeItems: 'center', cursor: 'pointer', border: '1px dashed var(--line-strong)' }}>
            <ImagePlus size={22} className="muted" />
            <input type="file" accept="image/*" multiple hidden onChange={(e) => addPhotos(e.target.files)} />
          </label>
        </div>
        {busy && <div className="muted" style={{ fontSize: 13 }}><Plane size={12} /> Processing photos…</div>}
      </div>
    </Modal>
  );
}

