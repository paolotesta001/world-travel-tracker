// ---------- Core travel data ----------

export type TravelMode = 'plane' | 'train' | 'car' | 'bus' | 'boat' | 'walk' | 'other';

/** A real geographic place. Coordinates come from GeoNames or are entered by the user. */
export interface Place {
  /** Stable key: "gn:<geonameId>" for dataset cities, "c:<uuid>" for custom places */
  key: string;
  name: string;
  countryCode: string; // ISO 3166-1 alpha-2
  lat: number;
  lon: number;
  custom?: boolean;
}

export interface FlightInfo {
  airline?: string;
  flightNumber?: string;
  from?: string; // IATA or free text
  to?: string;
  notes?: string;
}

/** One destination in a trip. The leg *into* this stop uses `mode` / `flight`. */
export interface TripStop {
  id: string;
  place: Place;
  arrival?: string; // ISO date (YYYY-MM-DD)
  departure?: string;
  mode: TravelMode;
  flight?: FlightInfo;
  notes?: string;
}

export interface Trip {
  id: string;
  name: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  origin: Place | null; // departure city
  stops: TripStop[]; // first stop = arrival city; others = further / intermediate stops
  returnTo: Place | null; // null = one-way (no return leg)
  returnMode: TravelMode;
  returnFlight?: FlightInfo;
  extraCountries: string[]; // countries visited without a recorded city (e.g. transit by car)
  notes: string;
  photoIds: string[];
  demo?: boolean;
  createdAt: number;
  updatedAt: number;
}

/** Visits recorded outside trips (e.g. travel before you started tracking). */
export interface ManualVisits {
  countries: string[];
  cities: Place[];
}

export interface Photo {
  id: string;
  tripId: string;
  dataUrl: string; // compressed JPEG data URL
  caption?: string;
  createdAt: number;
}

// ---------- Settings ----------

export type CountingMode = 'un193' | 'un195' | 'un197' | 'all';
export type Projection = 'naturalEarth' | 'equalEarth' | 'mercator' | 'equirectangular';
export type MarkerStyle = 'dot' | 'ring' | 'pin' | 'diamond';
export type GlobeTexture = 'flat' | 'blue-marble' | 'day' | 'night' | 'dark';
export type PlaneIcon = 'airliner' | 'jet' | 'paper' | 'comet';
export type RouteStyle = 'solid' | 'glow' | 'dashed';
export type CameraMode = 'follow' | 'overview' | 'orbit' | 'free';
export type Typography = 'editorial' | 'modern' | 'technical';
export type ThemeName = 'midnight' | 'paper' | 'aurora' | 'sahara' | 'custom';

export interface Palette {
  bg: string;
  surface: string;
  text: string;
  muted: string;
  accent: string;
  ocean: string;
  land: string; // unvisited countries
  visited: string;
  border: string;
  city: string;
  home: string;
  route: string;
}

/** Application-level settings (theme, typography, counting rules, backups). */
export interface AppSettings {
  theme: ThemeName;
  mode: 'dark' | 'light';
  palette: Palette;
  typography: Typography;
  density: 'comfortable' | 'compact';
  defaultView: '2d' | '3d';
  reduceMotion: boolean;
  counting: CountingMode;
  countOrigins: boolean; // count departure / return cities as visited
  homePlace: Place | null;
  autoBackup: boolean;
  backupKeep: number;
}

/** Visualization preferences (map, globe, animation). Stored separately from app settings. */
export interface VizSettings {
  projection: Projection;
  showBorders: boolean;
  borderWidth: number;
  labels: 'none' | 'visited' | 'all';
  markerStyle: MarkerStyle;
  markerSize: number;
  showRoutes2D: boolean;
  globeTexture: GlobeTexture;
  atmosphere: boolean;
  atmosphereColor: string;
  atmosphereAltitude: number;
  stars: boolean;
  autoRotate: boolean;
  showGlobeLabels: boolean;
  planeIcon: PlaneIcon;
  routeStyle: RouteStyle;
  routeWidth: number;
  arcHeight: number;
  planeColor: string;
  cameraMode: CameraMode;
  cameraAltitude: number;
  dwell: number; // seconds at each destination
  speed: number; // playback rate
  targetDuration: number; // 0 = automatic, else total seconds
  progressiveReveal: boolean; // countries light up as they are reached
  showCaptions: boolean;
  showAnimLabels: boolean;
}

export interface BackupEntry {
  id: string;
  createdAt: number;
  trips: number;
  json: string;
}

export interface ExportFile {
  app: 'world-travel-tracker';
  version: 1;
  exportedAt: string;
  trips: Trip[];
  manual: ManualVisits;
  photos: Photo[];
  settings: AppSettings;
  viz: VizSettings;
  animation?: AnimationProject;
}

export interface AnimationProject {
  year: number | null;
  tripIds: string[]; // ordered
  title: string;
}
