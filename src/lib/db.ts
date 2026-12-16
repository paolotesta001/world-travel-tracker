import { openDB, type IDBPDatabase } from 'idb';
import type { AnimationProject, AppSettings, BackupEntry, ManualVisits, Photo, Trip, VizSettings } from '../types';

/**
 * Local-first persistence in IndexedDB. Stores are separated by concern:
 *   trips    – travel data
 *   photos   – compressed trip photos
 *   kv       – "manual" visits, "settings" (app), "viz" (visualisation), "animation"
 *   backups  – automatic local snapshots
 * If IndexedDB is unavailable (private mode, some embedded browsers) we fall back to memory so the app still works.
 */
const DB_NAME = 'world-travel-tracker';
const VERSION = 1;

type KV = { manual: ManualVisits; settings: AppSettings; viz: VizSettings; animation: AnimationProject };

let dbp: Promise<IDBPDatabase> | null = null;
const memory = { trips: new Map<string, Trip>(), photos: new Map<string, Photo>(), kv: new Map<string, unknown>(), backups: new Map<string, BackupEntry>() };
let useMemory = false;

function db() {
  if (!dbp) {
    dbp = openDB(DB_NAME, VERSION, {
      upgrade(d) {
        d.createObjectStore('trips', { keyPath: 'id' });
        d.createObjectStore('photos', { keyPath: 'id' }).createIndex('tripId', 'tripId');
        d.createObjectStore('kv');
        d.createObjectStore('backups', { keyPath: 'id' });
      },
    });
  }
  return dbp;
}

export async function initStorage(): Promise<'indexeddb' | 'memory'> {
  try {
    await db();
    // Ask the browser not to evict our data under storage pressure (Safari/Chrome).
    navigator.storage?.persist?.().catch(() => {});
    return 'indexeddb';
  } catch {
    useMemory = true;
    return 'memory';
  }
}

export const storageMode = () => (useMemory ? 'memory' : 'indexeddb');

export async function getAllTrips(): Promise<Trip[]> {
  if (useMemory) return [...memory.trips.values()];
  return (await db()).getAll('trips');
}
export async function putTrip(t: Trip) {
  if (useMemory) return void memory.trips.set(t.id, t);
  await (await db()).put('trips', t);
}
export async function deleteTrip(id: string) {
  if (useMemory) {
    memory.trips.delete(id);
    for (const [k, p] of memory.photos) if (p.tripId === id) memory.photos.delete(k);
    return;
  }
  const d = await db();
  const tx = d.transaction(['trips', 'photos'], 'readwrite');
  await tx.objectStore('trips').delete(id);
  const keys = await tx.objectStore('photos').index('tripId').getAllKeys(id);
  for (const k of keys) await tx.objectStore('photos').delete(k);
  await tx.done;
}

export async function getKV<K extends keyof KV>(key: K): Promise<KV[K] | undefined> {
  if (useMemory) return memory.kv.get(key) as KV[K] | undefined;
  return (await db()).get('kv', key);
}
export async function setKV<K extends keyof KV>(key: K, value: KV[K]) {
  if (useMemory) return void memory.kv.set(key, value);
  await (await db()).put('kv', value, key);
}

export async function getPhotos(tripId?: string): Promise<Photo[]> {
  if (useMemory) return [...memory.photos.values()].filter((p) => !tripId || p.tripId === tripId);
  const d = await db();
  return tripId ? d.getAllFromIndex('photos', 'tripId', tripId) : d.getAll('photos');
}
export async function putPhoto(p: Photo) {
  if (useMemory) return void memory.photos.set(p.id, p);
  await (await db()).put('photos', p);
}
export async function deletePhoto(id: string) {
  if (useMemory) return void memory.photos.delete(id);
  await (await db()).delete('photos', id);
}

export async function listBackups(): Promise<BackupEntry[]> {
  const all = useMemory ? [...memory.backups.values()] : await (await db()).getAll('backups');
  return all.sort((a, b) => b.createdAt - a.createdAt);
}
export async function addBackup(b: BackupEntry, keep: number) {
  if (useMemory) memory.backups.set(b.id, b);
  else await (await db()).put('backups', b);
  const all = await listBackups();
  for (const old of all.slice(keep)) {
    if (useMemory) memory.backups.delete(old.id);
    else await (await db()).delete('backups', old.id);
  }
}

/** Wipe all travel data (used by "replace" import). Settings are written separately. */
export async function clearTravelData() {
  if (useMemory) {
    memory.trips.clear();
    memory.photos.clear();
    return;
  }
  const d = await db();
  const tx = d.transaction(['trips', 'photos'], 'readwrite');
  await tx.objectStore('trips').clear();
  await tx.objectStore('photos').clear();
  await tx.done;
}

export const uid = () =>
  (crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`).toString();
