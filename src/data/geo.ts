import { feature } from 'topojson-client';
import type { Feature, FeatureCollection, Geometry } from 'geojson';
import type { Topology } from 'topojson-specification';

export interface CountryProps {
  code: string | null;
  name: string;
}
export type CountryFeature = Feature<Geometry, CountryProps>;

let cache: Promise<CountryFeature[]> | null = null;

export const assetUrl = (p: string) => `${import.meta.env.BASE_URL}${p}`.replace(/\/\.\//, '/');

/** Natural Earth 1:50m country polygons, tagged with ISO alpha-2 codes (see scripts/build-data.cjs). */
export function loadCountryFeatures(): Promise<CountryFeature[]> {
  if (!cache) {
    cache = fetch(assetUrl('data/world-50m.json'))
      .then((r) => {
        if (!r.ok) throw new Error('Could not load map data');
        return r.json();
      })
      .then((topo: Topology) => {
        const fc = feature(topo, topo.objects.countries) as unknown as FeatureCollection<Geometry, CountryProps>;
        return fc.features;
      });
    cache.catch(() => (cache = null));
  }
  return cache;
}
