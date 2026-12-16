import { useEffect, useState } from 'react';
import { Clapperboard, Pencil } from 'lucide-react';
import type { Photo, Trip } from '../types';
import { Modal } from './ui';
import { getPhotos } from '../lib/db';
import { formatDate, formatRange, MODE_EMOJI, MODE_LABEL, tripDays, tripLegs } from '../lib/travel';
import { countryFlag, countryName } from '../data/countries';

export default function TripDetail({ trip, onClose, onEdit, onAnimate }: { trip: Trip; onClose: () => void; onEdit: () => void; onAnimate: () => void }) {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [big, setBig] = useState<string | null>(null);
  useEffect(() => void getPhotos(trip.id).then(setPhotos), [trip.id]);
  const legs = tripLegs(trip);
  const km = legs.reduce((s, l) => s + l.km, 0);
  const countries = [...new Set([...trip.stops.map((s) => s.place.countryCode), ...trip.extraCountries])];

  return (
    <Modal
      title={trip.name}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onAnimate}><Clapperboard size={16} /> Animate</button>
          <span className="spacer" />
          <button className="btn primary" onClick={onEdit}><Pencil size={16} /> Edit</button>
        </>
      }
    >
      <div className="row wrap" style={{ gap: 8 }}>
        <span className="badge">{formatRange(trip.startDate, trip.endDate)}</span>
        <span className="badge">{tripDays(trip)} days</span>
        <span className="badge">{Math.round(km).toLocaleString()} km</span>
        {trip.demo && <span className="badge">Demo</span>}
      </div>
      <div className="row wrap">
        {countries.map((c) => <span key={c} className="chip">{countryFlag(c)} {countryName(c)}</span>)}
      </div>
      <div className="list card" style={{ padding: '4px 16px' }}>
        {trip.origin && (
          <div className="list-item"><span className="muted" style={{ width: 22 }}>●</span><div><b>{trip.origin.name}</b> <span className="muted">· departure · {formatDate(trip.startDate)}</span></div></div>
        )}
        {legs.map((l) => (
          <div className="list-item" key={l.index}>
            <span style={{ width: 22 }}>{MODE_EMOJI[l.mode]}</span>
            <div style={{ flex: 1 }}>
              <div><b>{l.to.name}</b> <span className="muted">{countryFlag(l.to.countryCode)} {l.isReturn ? '· return' : ''}</span></div>
              <div className="muted" style={{ fontSize: 13 }}>
                {MODE_LABEL[l.mode]} from {l.from.name} · {formatDate(l.date)} · {Math.round(l.km).toLocaleString()} km
                {l.flight?.flightNumber ? ` · ${l.flight.airline ?? ''} ${l.flight.flightNumber}` : ''}
                {l.flight?.from || l.flight?.to ? ` · ${l.flight.from ?? ''}→${l.flight.to ?? ''}` : ''}
              </div>
            </div>
          </div>
        ))}
        {!legs.length && trip.stops.map((s) => <div className="list-item" key={s.id}><b>{s.place.name}</b></div>)}
      </div>
      {trip.notes && <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{trip.notes}</p>}
      {photos.length > 0 && (
        <div className="photos">
          {photos.map((p) => (
            <button key={p.id} className="ph" style={{ border: 0, padding: 0 }} onClick={() => setBig(p.dataUrl)}><img src={p.dataUrl} alt="" /></button>
          ))}
        </div>
      )}
      {big && (
        <div className="modal-backdrop" style={{ alignItems: 'center', zIndex: 70 }} onClick={() => setBig(null)}>
          <img src={big} alt="" style={{ maxWidth: '94%', maxHeight: '86%', borderRadius: 12 }} />
        </div>
      )}
    </Modal>
  );
}
