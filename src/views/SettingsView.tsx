import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Download, FileJson, FileSpreadsheet, RotateCcw, Upload } from 'lucide-react';
import { useStore } from '../store';
import type { AppSettings, CountingMode, ExportFile, GlobeTexture, MarkerStyle, Palette, Projection, Typography, VizSettings } from '../types';
import { THEMES, DEFAULT_SETTINGS, DEFAULT_VIZ } from '../lib/defaults';
import Map2D from '../components/Map2D';
import { Modal, SetRow, Switch } from '../components/ui';
import CitySearch from '../components/CitySearch';
import { COUNTING_LABELS } from '../data/countries';
import { download, parseImport, planMerge, toCSV, type ConflictPolicy, type ParsedImport } from '../lib/io';
import { listBackups } from '../lib/db';
import type { BackupEntry } from '../types';
import { demoTrips } from '../lib/demo';

const Globe3D = lazy(() => import('../components/Globe3D'));

const PALETTE_LABELS: [keyof Palette, string][] = [
  ['bg', 'Background'], ['surface', 'Panels'], ['text', 'Text'], ['accent', 'Accent'], ['ocean', 'Ocean'], ['land', 'Unvisited countries'],
  ['visited', 'Visited countries'], ['border', 'Country borders'], ['city', 'City markers'], ['home', 'Home / departure'], ['route', 'Routes'],
];

export default function SettingsView({ toast }: { toast: (s: string) => void }) {
  const store = useStore();
  const { settings, viz, setSettings, setViz, trips, index, storage } = store;
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [vdraft, setVdraft] = useState<VizSettings>(viz);
  const [previewMode, setPreviewMode] = useState<'2d' | '3d'>('2d');
  const [imp, setImp] = useState<ParsedImport | null>(null);
  const [impMode, setImpMode] = useState<'merge' | 'replace'>('merge');
  const [policy, setPolicy] = useState<ConflictPolicy>('newer');
  const [impSettings, setImpSettings] = useState(false);
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [restoreFrom, setRestoreFrom] = useState<BackupEntry | null>(null);

  useEffect(() => setDraft(settings), [settings]);
  useEffect(() => setVdraft(viz), [viz]);
  useEffect(() => void listBackups().then(setBackups), [trips]);

  const dirty = JSON.stringify(draft) !== JSON.stringify(settings) || JSON.stringify(vdraft) !== JSON.stringify(viz);
  const S = (p: Partial<AppSettings>) => setDraft({ ...draft, ...p });
  const V = (p: Partial<VizSettings>) => setVdraft({ ...vdraft, ...p });
  const apply = async () => {
    await setSettings(draft);
    await setViz(vdraft);
    toast('Appearance applied');
  };

  // Live preview of the draft inside the settings page only
  useEffect(() => {
    const el = document.getElementById('preview-scope');
    if (!el) return;
    for (const [k, v] of Object.entries(draft.palette)) el.style.setProperty(`--${k}`, v);
  }, [draft.palette]);

  const visited = useMemo(() => new Set(index.countries.keys()), [index]);
  const cities = useMemo(() => [...index.cities.values()].map((c) => c.place), [index]);

  const exportJSON = async () => {
    const f = await store.exportAll();
    download(`travel-atlas-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(f, null, 1), 'application/json');
    toast(`Exported ${f.trips.length} trips`);
  };
  const exportCSV = () => download(`travel-history-${new Date().toISOString().slice(0, 10)}.csv`, toCSV(trips), 'text/csv;charset=utf-8');

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setImp(parseImport(await file.text()));
  };
  const plan = useMemo(() => (imp && !imp.errors.length ? planMerge(trips, imp.file.trips, policy) : null), [imp, trips, policy]);
  const confirmImport = async (file: ExportFile) => {
    await store.applyImport(file, impMode, policy, impSettings);
    setImp(null);
    setRestoreFrom(null);
    toast(impMode === 'replace' ? `Replaced with ${file.trips.length} trips` : `Imported ${plan ? plan.add.length + plan.update.length : 0} trips`);
  };

  const removeDemo = async () => {
    for (const t of trips.filter((t) => t.demo)) await store.removeTrip(t.id);
    toast('Demo trips removed');
  };
  const addDemo = async () => {
    for (const t of demoTrips()) await store.saveTrip(t);
    toast('Demo trips added');
  };

  return (
    <div className="page">
      <div className="page-inner" id="preview-scope" style={{ maxWidth: 820 }}>
        <div className="eyebrow">Settings</div>
        <h1 className="page-title display">Make it yours</h1>

        <section className="set-section">
          <h3>Preview</h3>
          <div className="preview-box" style={{ background: draft.palette.ocean }}>
            {previewMode === '2d' ? (
              <Map2D palette={draft.palette} viz={vdraft} visited={visited} cities={cities} homes={index.homes} interactive={false} />
            ) : (
              <Suspense fallback={null}>
                <Globe3D palette={draft.palette} viz={vdraft} visited={visited} cities={cities} homes={index.homes} showLabels={vdraft.showGlobeLabels} />
              </Suspense>
            )}
            <div className="seg" style={{ position: 'absolute', top: 10, right: 10 }}>
              <button className={previewMode === '2d' ? 'on' : ''} onClick={() => setPreviewMode('2d')}>2D</button>
              <button className={previewMode === '3d' ? 'on' : ''} onClick={() => setPreviewMode('3d')}>3D</button>
            </div>
          </div>
          <p className="muted" style={{ fontSize: 13 }}>Changes below are previewed here. Nothing changes in the app until you press Apply.</p>
        </section>

        <section className="set-section">
          <h3>Theme</h3>
          <div className="theme-tiles">
            {Object.entries(THEMES).map(([k, t]) => (
              <button key={k} className={`theme-tile${draft.theme === k ? ' on' : ''}`} onClick={() => (S({ theme: k as AppSettings['theme'], mode: t.mode, palette: { ...t.palette } }), V({ atmosphereColor: t.atmosphere }))}>
                <div className="sw" style={{ background: t.palette.ocean }}>
                  <div style={{ position: 'absolute', left: 10, top: 14, width: 34, height: 22, borderRadius: 6, background: t.palette.land }} />
                  <div style={{ position: 'absolute', left: 40, top: 22, width: 30, height: 18, borderRadius: 6, background: t.palette.visited }} />
                  <div style={{ position: 'absolute', right: 10, bottom: 8, width: 8, height: 8, borderRadius: 9, background: t.palette.city }} />
                </div>
                <div style={{ fontWeight: 600, fontSize: 14 }}>{t.label}</div>
                <div className="muted" style={{ fontSize: 12 }}>{t.mode}</div>
              </button>
            ))}
            <button className={`theme-tile${draft.theme === 'custom' ? ' on' : ''}`} onClick={() => S({ theme: 'custom' })}>
              <div className="sw" style={{ background: `conic-gradient(${draft.palette.visited}, ${draft.palette.accent}, ${draft.palette.home}, ${draft.palette.visited})` }} />
              <div style={{ fontWeight: 600, fontSize: 14 }}>Custom</div>
              <div className="muted" style={{ fontSize: 12 }}>your colours</div>
            </button>
          </div>
          <div className="card" style={{ marginTop: 12, padding: '4px 16px' }}>
            <SetRow label="Light interface"><Switch checked={draft.mode === 'light'} onChange={(v) => S({ mode: v ? 'light' : 'dark', theme: 'custom' })} /></SetRow>
            {PALETTE_LABELS.map(([k, l]) => (
              <SetRow key={k} label={l}>
                <input type="color" className="swatch" value={draft.palette[k]} onChange={(e) => S({ theme: 'custom', palette: { ...draft.palette, [k]: e.target.value } })} />
              </SetRow>
            ))}
          </div>
        </section>

        <section className="set-section">
          <h3>Map</h3>
          <div className="card" style={{ padding: '4px 16px' }}>
            <SetRow label="Projection">
              <select className="input" value={vdraft.projection} onChange={(e) => V({ projection: e.target.value as Projection })}>
                <option value="naturalEarth">Natural Earth</option>
                <option value="equalEarth">Equal Earth</option>
                <option value="mercator">Mercator</option>
                <option value="equirectangular">Equirectangular</option>
              </select>
            </SetRow>
            <SetRow label="Country borders"><Switch checked={vdraft.showBorders} onChange={(v) => V({ showBorders: v })} /></SetRow>
            <SetRow label="Border width"><input type="range" min={0.2} max={2} step={0.1} value={vdraft.borderWidth} onChange={(e) => V({ borderWidth: +e.target.value })} style={{ maxWidth: 160 }} /></SetRow>
            <SetRow label="Labels">
              <select className="input" value={vdraft.labels} onChange={(e) => V({ labels: e.target.value as VizSettings['labels'] })}>
                <option value="none">None</option>
                <option value="visited">Visited countries</option>
                <option value="all">All countries</option>
              </select>
            </SetRow>
            <SetRow label="City marker">
              <select className="input" value={vdraft.markerStyle} onChange={(e) => V({ markerStyle: e.target.value as MarkerStyle })}>
                <option value="ring">Halo</option>
                <option value="dot">Dot</option>
                <option value="pin">Pin</option>
                <option value="diamond">Diamond</option>
              </select>
            </SetRow>
            <SetRow label="Marker size"><input type="range" min={2} max={12} step={0.5} value={vdraft.markerSize} onChange={(e) => V({ markerSize: +e.target.value })} style={{ maxWidth: 160 }} /></SetRow>
            <SetRow label="Show travel routes"><Switch checked={vdraft.showRoutes2D} onChange={(v) => V({ showRoutes2D: v })} /></SetRow>
          </div>
        </section>

        <section className="set-section">
          <h3>Globe</h3>
          <div className="card" style={{ padding: '4px 16px' }}>
            <SetRow label="Surface">
              <select className="input" value={vdraft.globeTexture} onChange={(e) => V({ globeTexture: e.target.value as GlobeTexture })}>
                <option value="flat">Flat colours (theme)</option>
                <option value="blue-marble">Blue Marble (satellite)</option>
                <option value="day">Day</option>
                <option value="night">Night lights</option>
                <option value="dark">Dark</option>
              </select>
            </SetRow>
            <SetRow label="Atmosphere glow"><Switch checked={vdraft.atmosphere} onChange={(v) => V({ atmosphere: v })} /></SetRow>
            <SetRow label="Atmosphere colour"><input type="color" className="swatch" value={vdraft.atmosphereColor} onChange={(e) => V({ atmosphereColor: e.target.value })} /></SetRow>
            <SetRow label="Atmosphere thickness"><input type="range" min={0.05} max={0.4} step={0.01} value={vdraft.atmosphereAltitude} onChange={(e) => V({ atmosphereAltitude: +e.target.value })} style={{ maxWidth: 160 }} /></SetRow>
            <SetRow label="Starfield background"><Switch checked={vdraft.stars} onChange={(v) => V({ stars: v })} /></SetRow>
            <SetRow label="Slow auto-rotation"><Switch checked={vdraft.autoRotate} onChange={(v) => V({ autoRotate: v })} /></SetRow>
            <SetRow label="City labels on globe"><Switch checked={vdraft.showGlobeLabels} onChange={(v) => V({ showGlobeLabels: v })} /></SetRow>
          </div>
        </section>

        <section className="set-section">
          <h3>Interface</h3>
          <div className="card" style={{ padding: '4px 16px' }}>
            <SetRow label="Typography">
              <select className="input" value={draft.typography} onChange={(e) => S({ typography: e.target.value as Typography })}>
                <option value="editorial">Editorial (serif + sans)</option>
                <option value="modern">Modern (sans)</option>
                <option value="technical">Technical (mono)</option>
              </select>
            </SetRow>
            <SetRow label="Density">
              <select className="input" value={draft.density} onChange={(e) => S({ density: e.target.value as AppSettings['density'] })}>
                <option value="comfortable">Comfortable</option>
                <option value="compact">Compact</option>
              </select>
            </SetRow>
            <SetRow label="Open map in">
              <select className="input" value={draft.defaultView} onChange={(e) => S({ defaultView: e.target.value as '2d' | '3d' })}>
                <option value="2d">2D map</option>
                <option value="3d">3D globe</option>
              </select>
            </SetRow>
            <SetRow label="Reduce motion"><Switch checked={draft.reduceMotion} onChange={(v) => S({ reduceMotion: v })} /></SetRow>
          </div>
          {dirty && (
            <div className="sticky-apply">
              <span style={{ flex: 1, fontWeight: 600, fontSize: 14 }}>Unapplied changes</span>
              <button className="btn sm ghost" onClick={() => (setDraft(settings), setVdraft(viz))}>Discard</button>
              <button className="btn sm primary" onClick={apply}>Apply</button>
            </div>
          )}
          <button className="btn sm ghost" style={{ marginTop: 10 }} onClick={() => (setDraft({ ...DEFAULT_SETTINGS, homePlace: settings.homePlace, counting: settings.counting }), setVdraft(DEFAULT_VIZ))}><RotateCcw size={14} /> Reset appearance to defaults</button>
        </section>

        <section className="set-section">
          <h3>Counting & home</h3>
          <div className="card" style={{ padding: '4px 16px' }}>
            <SetRow label="What counts as a country" hint={COUNTING_LABELS[settings.counting].detail}>
              <select className="input" value={settings.counting} onChange={(e) => setSettings({ ...settings, counting: e.target.value as CountingMode })}>
                {Object.entries(COUNTING_LABELS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </SetRow>
            <SetRow label="Count departure & return cities as visited" hint="Off: your home city shows as a departure marker only"><Switch checked={settings.countOrigins} onChange={(v) => setSettings({ ...settings, countOrigins: v })} /></SetRow>
            <div className="set-row" style={{ display: 'block' }}>
              <div className="lbl" style={{ marginBottom: 8 }}>Home city <span className="muted" style={{ fontWeight: 400, fontSize: 13 }}>— default departure for new trips</span></div>
              <CitySearch value={settings.homePlace} onChange={(p) => setSettings({ ...settings, homePlace: p })} placeholder="e.g. Warsaw" />
            </div>
          </div>
        </section>

        <section className="set-section">
          <h3>Your data</h3>
          <div className="card stack">
            <p className="muted" style={{ margin: 0, fontSize: 14 }}>
              Everything is stored only on this device ({storage === 'indexeddb' ? 'IndexedDB' : 'temporary memory — data will not survive a reload in this browser mode'}). GitHub Pages hosts the app, not your data: use a JSON backup to move your atlas between devices.
            </p>
            <div className="row wrap">
              <button className="btn primary" onClick={exportJSON}><FileJson size={16} /> Export JSON backup</button>
              <button className="btn" onClick={exportCSV}><FileSpreadsheet size={16} /> Export CSV</button>
              <label className="btn"><Upload size={16} /> Import JSON<input type="file" accept="application/json,.json" hidden onChange={(e) => (onFile(e.target.files?.[0]), (e.target.value = ''))} /></label>
            </div>
            <SetRow label="Automatic local backups" hint={`Keeps the last ${settings.backupKeep} snapshots on this device after changes`}><Switch checked={settings.autoBackup} onChange={(v) => setSettings({ ...settings, autoBackup: v })} /></SetRow>
            {backups.length > 0 && (
              <div className="list">
                {backups.map((b) => (
                  <div className="list-item" key={b.id}>
                    <span style={{ flex: 1 }}>{new Date(b.createdAt).toLocaleString()} <span className="muted">· {b.trips} trips</span></span>
                    <button className="btn sm ghost" onClick={() => download(`travel-atlas-snapshot-${b.createdAt}.json`, b.json, 'application/json')}><Download size={14} /></button>
                    <button className="btn sm" onClick={() => (setRestoreFrom(b), setImp(parseImport(b.json)), setImpMode('replace'))}>Restore</button>
                  </div>
                ))}
              </div>
            )}
            <button className="btn sm ghost" style={{ alignSelf: 'flex-start' }} onClick={async () => (await store.backupNow(), setBackups(await listBackups()), toast('Snapshot saved'))}>Save a snapshot now</button>
            <hr className="sep" style={{ margin: '6px 0' }} />
            <div className="row wrap">
              {trips.some((t) => t.demo) ? (
                <button className="btn sm danger" onClick={removeDemo}>Remove demo trips</button>
              ) : (
                <button className="btn sm ghost" onClick={addDemo}>Load demo trips</button>
              )}
            </div>
          </div>
        </section>

        <p className="muted" style={{ fontSize: 12 }}>
          Data sources: borders © Natural Earth (public domain) via world-atlas; cities © GeoNames (CC BY 4.0); country metadata from mledoze/countries (ODbL); globe textures from three-globe examples (NASA Blue Marble).
        </p>
      </div>

      {imp && (
        <Modal
          small
          title={restoreFrom ? 'Restore snapshot' : 'Import backup'}
          onClose={() => (setImp(null), setRestoreFrom(null))}
          footer={
            <>
              <button className="btn" onClick={() => (setImp(null), setRestoreFrom(null))}>Cancel</button>
              <span className="spacer" />
              <button className="btn primary" disabled={imp.errors.length > 0} onClick={() => confirmImport(imp.file)}>{impMode === 'replace' ? 'Replace my data' : 'Merge into my data'}</button>
            </>
          }
        >
          {imp.errors.length > 0 ? (
            <div style={{ color: '#f87171', fontSize: 14 }}>
              <b>This file can’t be imported:</b>
              <ul>{imp.errors.slice(0, 12).map((e) => <li key={e}>{e}</li>)}</ul>
              {imp.errors.length > 12 && <div>…and {imp.errors.length - 12} more problems.</div>}
            </div>
          ) : (
            <>
              <div className="card" style={{ fontSize: 14 }}>
                <b>{imp.file.trips.length}</b> trips · <b>{imp.file.photos.length}</b> photos · <b>{imp.file.manual.countries.length}</b> manual countries · exported {new Date(imp.file.exportedAt).toLocaleString()}
                {imp.warnings.map((w) => <div key={w} className="muted">{w}</div>)}
              </div>
              <div className="seg" style={{ display: 'flex' }}>
                <button style={{ flex: 1 }} className={impMode === 'merge' ? 'on' : ''} onClick={() => setImpMode('merge')}>Merge</button>
                <button style={{ flex: 1 }} className={impMode === 'replace' ? 'on' : ''} onClick={() => setImpMode('replace')}>Replace all</button>
              </div>
              {impMode === 'merge' && plan && (
                <div className="stack" style={{ fontSize: 14 }}>
                  <div>➕ <b>{plan.add.length}</b> new trips will be added</div>
                  <div>⏭ <b>{plan.skipDuplicates.length}</b> duplicates will be skipped</div>
                  <div>⚠️ <b>{plan.conflicts.length}</b> trips exist in both with different content</div>
                  {plan.conflicts.length > 0 && (
                    <label className="field">For conflicting trips keep
                      <select className="input" value={policy} onChange={(e) => setPolicy(e.target.value as ConflictPolicy)}>
                        <option value="newer">The most recently edited version</option>
                        <option value="existing">My current version</option>
                        <option value="imported">The imported version</option>
                      </select>
                    </label>
                  )}
                </div>
              )}
              {impMode === 'replace' && <div style={{ color: '#f59e0b', fontSize: 14 }}>All {trips.length} current trips will be replaced. A snapshot of your current data is saved automatically first.</div>}
              <label className="row" style={{ fontSize: 14 }}><input type="checkbox" checked={impSettings} onChange={(e) => setImpSettings(e.target.checked)} /> Also import appearance & animation settings</label>
            </>
          )}
        </Modal>
      )}
    </div>
  );
}
