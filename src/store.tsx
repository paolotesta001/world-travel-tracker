import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AnimationProject, AppSettings, ManualVisits, Photo, Trip, VizSettings } from './types';
import * as db from './lib/db';
import { DEFAULT_SETTINGS, DEFAULT_VIZ, withDefaults } from './lib/defaults';
import { buildIndex, computeStats, sortTrips, type Stats, type TravelIndex } from './lib/travel';
import { buildExport, mergeManual, planMerge, type ConflictPolicy, type ImportPlan } from './lib/io';
import type { ExportFile } from './types';

interface Store {
  ready: boolean;
  storage: 'indexeddb' | 'memory';
  trips: Trip[];
  manual: ManualVisits;
  settings: AppSettings;
  viz: VizSettings;
  animation: AnimationProject;
  index: TravelIndex;
  stats: Stats;
  saveTrip(t: Trip, newPhotos?: Photo[], removedPhotoIds?: string[]): Promise<void>;
  removeTrip(id: string): Promise<void>;
  setManual(m: ManualVisits): Promise<void>;
  setSettings(s: AppSettings): Promise<void>;
  setViz(v: VizSettings): Promise<void>;
  setAnimation(a: AnimationProject): Promise<void>;
  exportAll(): Promise<ExportFile>;
  applyImport(file: ExportFile, mode: 'merge' | 'replace', policy: ConflictPolicy, includeSettings: boolean): Promise<ImportPlan | null>;
  backupNow(): Promise<void>;
}

const Ctx = createContext<Store | null>(null);
const EMPTY_MANUAL: ManualVisits = { countries: [], cities: [] };
const DEFAULT_ANIM: AnimationProject = { year: null, tripIds: [], title: '' };

export function StoreProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [storage, setStorage] = useState<'indexeddb' | 'memory'>('indexeddb');
  const [trips, setTrips] = useState<Trip[]>([]);
  const [manual, setManualState] = useState<ManualVisits>(EMPTY_MANUAL);
  const [settings, setSettingsState] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [viz, setVizState] = useState<VizSettings>(DEFAULT_VIZ);
  const [animation, setAnimationState] = useState<AnimationProject>(DEFAULT_ANIM);
  const dirty = useRef(false);

  useEffect(() => {
    (async () => {
      setStorage(await db.initStorage());
      const [t, m, s, v, a] = await Promise.all([db.getAllTrips(), db.getKV('manual'), db.getKV('settings'), db.getKV('viz'), db.getKV('animation')]);
      setTrips(sortTrips(t));
      setManualState(withDefaults(EMPTY_MANUAL, m));
      const st = withDefaults(DEFAULT_SETTINGS, s);
      st.palette = withDefaults(DEFAULT_SETTINGS.palette, st.palette);
      setSettingsState(st);
      setVizState(withDefaults(DEFAULT_VIZ, v));
      setAnimationState(withDefaults(DEFAULT_ANIM, a));
      setReady(true);
    })();
  }, []);

  const index = useMemo(() => buildIndex(trips, manual, settings), [trips, manual, settings]);
  const stats = useMemo(() => computeStats(trips, index, settings), [trips, index, settings]);

  const exportAll = useCallback(async () => buildExport(trips, manual, await db.getPhotos(), settings, viz, animation), [trips, manual, settings, viz, animation]);

  const backupNow = useCallback(async () => {
    const file = await exportAll();
    await db.addBackup({ id: db.uid(), createdAt: Date.now(), trips: file.trips.length, json: JSON.stringify(file) }, settings.backupKeep);
  }, [exportAll, settings.backupKeep]);

  // Automatic local backups: at most one snapshot every 10 minutes after travel data changes.
  useEffect(() => {
    if (!ready || !dirty.current || !settings.autoBackup) return;
    const timer = setTimeout(async () => {
      const last = (await db.listBackups())[0];
      if (last && Date.now() - last.createdAt < 10 * 60e3) return;
      dirty.current = false;
      await backupNow();
    }, 4000);
    return () => clearTimeout(timer);
  }, [trips, manual, ready, settings.autoBackup, backupNow]);

  const value: Store = {
    ready,
    storage,
    trips,
    manual,
    settings,
    viz,
    animation,
    index,
    stats,
    async saveTrip(t, newPhotos = [], removed = []) {
      const trip = { ...t, updatedAt: Date.now() };
      await db.putTrip(trip);
      for (const p of newPhotos) await db.putPhoto(p);
      for (const id of removed) await db.deletePhoto(id);
      dirty.current = true;
      setTrips((ts) => sortTrips([...ts.filter((x) => x.id !== t.id), trip]));
    },
    async removeTrip(id) {
      await db.deleteTrip(id);
      dirty.current = true;
      setTrips((ts) => ts.filter((x) => x.id !== id));
    },
    async setManual(m) {
      await db.setKV('manual', m);
      dirty.current = true;
      setManualState(m);
    },
    async setSettings(s) {
      await db.setKV('settings', s);
      setSettingsState(s);
    },
    async setViz(v) {
      await db.setKV('viz', v);
      setVizState(v);
    },
    async setAnimation(a) {
      await db.setKV('animation', a);
      setAnimationState(a);
    },
    exportAll,
    backupNow,
    async applyImport(file, mode, policy, includeSettings) {
      // Safety net: snapshot current state before any destructive change.
      if (trips.length) await backupNow();
      let plan: ImportPlan | null = null;
      if (mode === 'replace') {
        await db.clearTravelData();
        for (const t of file.trips) await db.putTrip(t);
        for (const p of file.photos) await db.putPhoto(p);
        await db.setKV('manual', file.manual);
        setManualState(file.manual);
        setTrips(sortTrips(file.trips));
      } else {
        plan = planMerge(trips, file.trips, policy);
        const incoming = [...plan.add, ...plan.update];
        const ids = new Set(incoming.map((t) => t.id));
        for (const t of incoming) await db.putTrip(t);
        for (const p of file.photos) if (ids.has(p.tripId)) await db.putPhoto(p);
        const m = mergeManual(manual, file.manual);
        await db.setKV('manual', m);
        setManualState(m);
        setTrips(sortTrips([...trips.filter((t) => !ids.has(t.id)), ...incoming]));
      }
      if (includeSettings) {
        await db.setKV('settings', file.settings);
        await db.setKV('viz', file.viz);
        setSettingsState(file.settings);
        setVizState(file.viz);
        if (file.animation) {
          await db.setKV('animation', file.animation);
          setAnimationState(file.animation);
        }
      }
      dirty.current = true;
      return plan;
    },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const s = useContext(Ctx);
  if (!s) throw new Error('useStore outside provider');
  return s;
}
