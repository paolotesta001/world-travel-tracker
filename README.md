# Atlas — World Travel Tracker

A personal, local-first atlas of your travels: a 2D world map and a 3D globe that always show the same data, travel statistics, a trip journal, and a cinematic **flight animation studio** that can export MP4 video. Installable on iPhone as a PWA. No account, no backend, no subscription.

## Features

| Area | What you get |
|---|---|
| **World map (2D)** | Natural Earth 1:50m borders, 4 projections, pinch/zoom/pan, tap a country or city for details, visited countries highlighted, every city as its own marker, routes drawn as great circles. |
| **Globe (3D)** | Three.js globe (globe.gl): same visited countries and cities, atmosphere, starfield, optional satellite/night textures, auto-rotate, tap countries and cities. |
| **Statistics** | Countries visited and % of the world, cities, continents, trips, unique days travelling, km, flights, per-continent progress (Europe / Asia / Africa / N. & S. America / Oceania / Antarctica), year-by-year chart, time per country. Updates instantly. |
| **Trips** | Create / edit / delete. Name, dates, editable departure city, arrival + any number of stops (reorderable), per-leg travel mode and flight info (airline, flight no., IATA), return city or one-way, extra countries without a city, notes, photos. Browse by year, month, country, continent or city, with search. |
| **Animation studio** | Pick a year (or all), select and reorder trips, play/pause/scrub/skip, jump to any trip, speed and total duration, camera modes (follow / overview / orbit / free) and zoom, dwell time, 4 aircraft styles, 3 route styles, colours, progressive country reveal, captions with dates, distances and flight numbers. |
| **Video export** | MP4 (H.264) rendered frame-by-frame with WebCodecs, 16:9, 9:16, 1:1 or screen-shaped, 720p/1080p. On iPhone the share sheet offers *Save Video*. |
| **Customisation** | 4 themes + fully custom palette, light/dark, typography sets, density, projection, borders, labels, marker styles, globe surface and atmosphere. Changes are previewed live and applied with one tap. |
| **Data** | JSON backup/restore (incl. photos and settings), CSV export (one row per leg), validated import with merge or replace, duplicate and conflict handling, automatic local snapshots. |

## Getting started

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # production build in dist/
npm run preview    # serve the build
```

Node 20+ (22 recommended).

## Deploy to GitHub Pages

1. Create a GitHub repository and push this folder to the `main` branch.
2. In the repo: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Every push to `main` runs `.github/workflows/deploy.yml`, which builds with `BASE_PATH=/<repo-name>/` and publishes to `https://<user>.github.io/<repo-name>/`.

There is no client-side router (the current section is kept in the URL hash), so there are no deep-link 404s on Pages. Asset paths are derived from `BASE_PATH`, which also scopes the service worker correctly in a sub-directory.

## Install on iPhone

Open the Pages URL in **Safari → Share → Add to Home Screen**. The app then runs full-screen with its own icon and splash screen, respects the notch / home-indicator safe areas, and works offline (map data, city search and fonts are precached; globe textures are cached on first use).

> Your data lives in the browser storage of that device. GitHub Pages only hosts the app. To move your atlas between devices, use **Settings → Your data → Export JSON** and import it on the other device.

## Architecture

```
src/
  types.ts              Data model (Trip, TripStop, Place, settings…)
  store.tsx             React context: state, persistence, derived index + stats, import/merge, auto-backups
  data/
    countries.ts        250 ISO countries, continent + sovereignty class, counting rules
    geo.ts              Loads tagged Natural Earth TopoJSON
    cities.ts           Lazy GeoNames city index + search (with English exonyms)
    generated/          Built by scripts/build-data.cjs
  lib/
    db.ts               IndexedDB (idb) with in-memory fallback; separate stores for trips, photos, settings, backups
    travel.ts           Geometry (great circles), legs, visited index (single source of truth for 2D, 3D and stats), statistics
    animation.ts        Timeline engine — everything is a pure function of time t
    routeLayer.ts       Three.js routes (progressively drawn tubes/lines) and the oriented aircraft mesh
    videoExport.ts      WebCodecs + mp4-muxer export, MediaRecorder fallback, iOS share sheet
    io.ts               JSON/CSV export, import validation, merge planning
  components/           Map2D (D3/SVG), Globe3D (globe.gl), TripEditor, CitySearch, TripDetail…
  views/                Map, Stats, History, Animation studio, Settings
public/data/            world-50m.json (borders), cities.tsv (49k cities ≥ 5,000 inhabitants)
```

**Why these choices**

- **Three.js via globe.gl** for the globe: a real 3D sphere with full control over the scene, so custom route geometry and the aircraft are just Three.js objects in the same scene. CesiumJS would add ~3 MB and a terrain/imagery pipeline the app doesn't need.
- **D3 + SVG** for the 2D map: crisp at any zoom, accessible hit-testing, cheap re-colouring. The country layer is memoised so zooming only changes a transform.
- **No Tailwind / Framer Motion**: plain CSS variables make runtime theming trivial and keep the bundle small; animations are CSS or `requestAnimationFrame`.
- The **globe is code-split** (≈490 KB gzipped) and only loads when you open 3D, the studio or the settings preview. The first screen loads ≈120 KB of JS.

### Data model (simplified)

```ts
Trip      { id, name, startDate, endDate, origin: Place|null, stops: TripStop[], returnTo: Place|null,
            returnMode, returnFlight?, extraCountries: string[], notes, photoIds, createdAt, updatedAt }
TripStop  { id, place: Place, arrival?, mode: 'plane'|'train'|'car'|'bus'|'boat'|'walk'|'other', flight? }
Place     { key ('gn:<geonameId>' or 'c:<uuid>'), name, countryCode (ISO alpha-2), lat, lon, custom? }
```

Visited countries / cities are **derived** from trips (plus optional "visited without a trip" entries), so the map, globe and statistics can never disagree.

### Countries, continents and disputed territories

- Country list: ISO 3166-1 (250 entries) from `world-countries`.
- **Counting rule** (Settings → Counting): UN members (193) · UN + observers Vatican & Palestine (**195, default**) · + Kosovo & Taiwan (197) · all countries & territories (250). Territories you visit (e.g. Greenland, Hong Kong) are still highlighted and listed as "territories not counted".
- Continents follow the UN geoscheme; the Americas are split into North (incl. Central America & Caribbean) and South America; Russia and Cyprus count as Europe; Turkey and the Caucasus as Asia. Antarctica has no sovereign states, so it shows *visited / not visited*.
- Borders are Natural Earth **de facto** boundaries. Northern Cyprus is drawn with Cyprus, Somaliland with Somalia; Siachen Glacier is left neutral.
- Very small states missing from 1:50m polygons (e.g. Tuvalu, Gibraltar) are shown as a highlighted dot when visited.

### Cities

GeoNames cities with ≥ 5,000 inhabitants (≈49,000, real coordinates). Anything smaller (a village, a beach, an airport) can be added as a **custom place** with coordinates you enter — the app never invents locations.

## Known limitations & alternatives

- **Video export** uses WebCodecs (iOS/Safari 16.4+, Chrome, Edge). It renders faster than real time on modern phones; 1080p for a year with many long-haul trips can take a few minutes on older devices. Without WebCodecs the app falls back to real-time recording (MediaRecorder). If neither exists, use iOS *Screen Recording* while the animation plays.
- iOS may clear website storage of sites you haven't opened for weeks unless the app is **installed to the Home Screen**; the app also requests persistent storage. Keep a JSON backup anyway.
- No cross-device sync yet. A free optional sync (e.g. a private GitHub Gist or a user-owned Supabase project) could be added on top of the existing JSON format.

## Licences & attribution

Code: MIT. Borders: Natural Earth (public domain). Cities: GeoNames (CC BY 4.0). Country metadata: mledoze/countries (ODbL). Globe textures: three-globe examples (NASA Blue Marble / Visible Earth).
