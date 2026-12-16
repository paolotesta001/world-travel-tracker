import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { BarChart3, Clapperboard, Globe2, History, Settings2, Share, X } from 'lucide-react';
import { useStore } from './store';
import MapView from './views/MapView';
import StatsView from './views/StatsView';
import HistoryView from './views/HistoryView';
import TripEditor, { newTrip } from './components/TripEditor';
import TripDetail from './components/TripDetail';
import CitySearch from './components/CitySearch';
import { Toast } from './components/ui';
import { FONT_STACKS } from './lib/defaults';
import { demoTrips } from './lib/demo';
import type { Trip } from './types';

const AnimationView = lazy(() => import('./views/AnimationView'));
const SettingsView = lazy(() => import('./views/SettingsView'));

type Section = 'map' | 'stats' | 'history' | 'animate' | 'settings';
const NAV: { id: Section; label: string; Icon: typeof Globe2 }[] = [
  { id: 'map', label: 'Atlas', Icon: Globe2 },
  { id: 'stats', label: 'Stats', Icon: BarChart3 },
  { id: 'history', label: 'Trips', Icon: History },
  { id: 'animate', label: 'Animate', Icon: Clapperboard },
  { id: 'settings', label: 'Settings', Icon: Settings2 },
];

const ls = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } },
};

function useTheme() {
  const { settings } = useStore();
  useEffect(() => {
    const r = document.documentElement;
    for (const [k, v] of Object.entries(settings.palette)) r.style.setProperty(`--${k}`, v);
    const f = FONT_STACKS[settings.typography];
    r.style.setProperty('--font-display', f.display);
    r.style.setProperty('--font-body', f.body);
    r.dataset.mode = settings.mode;
    r.dataset.density = settings.density;
    r.dataset.reduceMotion = String(settings.reduceMotion);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', settings.palette.bg);
  }, [settings]);
}

export default function App() {
  const store = useStore();
  useTheme();
  const [section, setSection] = useState<Section>(() => (location.hash.slice(1) as Section) || 'map');
  const [editing, setEditing] = useState<Trip | null>(null);
  const [viewing, setViewing] = useState<Trip | null>(null);
  const [animRequest, setAnimRequest] = useState<string[] | null>(null);
  const [toast, setToast] = useState('');
  const [iosTip, setIosTip] = useState(false);

  useEffect(() => {
    if (!NAV.some((n) => n.id === section)) setSection('map');
    history.replaceState(null, '', `#${section}`);
  }, [section]);

  useEffect(() => {
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
    const standalone = (navigator as Navigator & { standalone?: boolean }).standalone || matchMedia('(display-mode: standalone)').matches;
    if (ios && !standalone && !ls.get('ios-tip-dismissed')) setIosTip(true);
  }, []);

  const openTrip = useCallback((t: Trip) => setViewing(store.trips.find((x) => x.id === t.id) ?? t), [store.trips]);
  const addTrip = () => setEditing(newTrip(store.settings.homePlace));
  const clearAnim = useCallback(() => setAnimRequest(null), []);

  if (!store.ready) return <div className="loading">Opening your atlas…</div>;
  const empty = !store.trips.length && !store.manual.countries.length && !store.manual.cities.length;

  return (
    <div className="app">
      <main className="main">
        {section === 'map' && <MapView onAddTrip={addTrip} onOpenTrip={openTrip} />}
        {section === 'stats' && <StatsView />}
        {section === 'history' && <HistoryView onOpenTrip={openTrip} onAddTrip={addTrip} />}
        <Suspense fallback={<div className="loading">Loading…</div>}>
          {section === 'animate' && <AnimationView request={animRequest} onRequestHandled={clearAnim} />}
          {section === 'settings' && <SettingsView toast={setToast} />}
        </Suspense>

        {section === 'map' && empty && (
          <div className="modal-backdrop" style={{ alignItems: 'center', background: 'rgba(0,0,0,.35)' }}>
            <div className="card" style={{ maxWidth: 440, width: 'calc(100% - 32px)', padding: 26 }}>
              <div className="eyebrow">Welcome</div>
              <h2 className="display" style={{ fontSize: 46, lineHeight: 1, margin: '8px 0 10px' }}>Your personal atlas of the world</h2>
              <p className="muted" style={{ marginTop: 0 }}>Record trips, watch countries light up on the map and globe, and turn any year into an animated flight documentary. Everything stays on this device.</p>
              <label className="field" style={{ marginBottom: 14 }}>Where is home?
                <CitySearch value={store.settings.homePlace} onChange={(p) => store.setSettings({ ...store.settings, homePlace: p })} placeholder="e.g. Warsaw" />
              </label>
              <div className="stack" style={{ gap: 8 }}>
                <button className="btn primary" onClick={addTrip}>Add my first trip</button>
                <button className="btn" onClick={async () => { for (const t of demoTrips()) await store.saveTrip(t); setToast('Demo trips loaded — remove them anytime in Settings'); }}>Explore with demo trips</button>
                <button className="btn ghost" onClick={() => setSection('settings')}>Import a backup</button>
              </div>
            </div>
          </div>
        )}
      </main>

      <nav className="nav" aria-label="Sections">
        {NAV.map(({ id, label, Icon }) => (
          <button key={id} className={section === id ? 'active' : ''} aria-current={section === id ? 'page' : undefined} onClick={() => setSection(id)}>
            <Icon size={20} strokeWidth={1.8} />
            {label}
          </button>
        ))}
      </nav>

      {iosTip && section === 'map' && !empty && (
        <div className="toast row" style={{ top: 'auto', bottom: 'calc(var(--safe-bottom) + var(--nav-h) + 100px)', width: 'min(420px, calc(100% - 32px))', whiteSpace: 'normal' }}>
          <Share size={16} /> <span style={{ flex: 1 }}>Install: tap Share, then “Add to Home Screen”.</span>
          <button className="btn sm ghost" style={{ color: 'inherit' }} aria-label="Dismiss" onClick={() => (setIosTip(false), ls.set('ios-tip-dismissed', '1'))}><X size={14} /></button>
        </div>
      )}

      {viewing && (
        <TripDetail
          trip={store.trips.find((t) => t.id === viewing.id) ?? viewing}
          onClose={() => setViewing(null)}
          onEdit={() => (setEditing(store.trips.find((t) => t.id === viewing.id) ?? viewing), setViewing(null))}
          onAnimate={() => (setAnimRequest([viewing.id]), setViewing(null), setSection('animate'))}
        />
      )}
      {editing && <TripEditor trip={editing} onClose={() => setEditing(null)} onSaved={(t) => setToast(`Saved “${t.name}”`)} />}
      {toast && <Toast text={toast} onDone={() => setToast('')} />}
    </div>
  );
}
