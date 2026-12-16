import { useEffect, useRef, useState } from 'react';
import type { GlobeInstance } from 'globe.gl';
import * as THREE from 'three';
import type { Palette, Place, VizSettings } from '../types';
import { loadCountryFeatures, assetUrl, type CountryFeature } from '../data/geo';
import { countryFlag, countryName } from '../data/countries';

export interface GlobeArc {
  from: Place;
  to: Place;
  ground: boolean;
}

interface Props {
  palette: Palette;
  viz: VizSettings;
  visited: Set<string>;
  cities: Place[];
  homes?: Place[];
  arcs?: GlobeArc[];
  selected?: string | null;
  showLabels?: boolean;
  autoRotate?: boolean;
  onCountry?: (code: string) => void;
  onCity?: (key: string) => void;
  onReady?: (g: GlobeInstance) => void;
  rendererConfig?: THREE.WebGLRendererParameters;
  /** When false, the parent drives labels / colours directly (animation studio). */
  manageData?: boolean;
  labelSize?: number;
}

const TEXTURES: Record<string, string | null> = {
  flat: null,
  'blue-marble': 'textures/earth-blue-marble.jpg',
  day: 'textures/earth-day.jpg',
  night: 'textures/earth-night.jpg',
  dark: 'textures/earth-dark.jpg',
};

const withAlpha = (hex: string, a: number) => {
  const c = new THREE.Color(hex);
  return `rgba(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},${a})`;
};

type LabelDatum = { place: Place; home: boolean };

export default function Globe3D(p: Props) {
  const el = useRef<HTMLDivElement>(null);
  const g = useRef<GlobeInstance | null>(null);
  const [features, setFeatures] = useState<CountryFeature[] | null>(null);
  const featuresRef = useRef<CountryFeature[] | null>(null);
  featuresRef.current = features;
  const [error, setError] = useState('');
  const hover = useRef<string | null>(null);
  const props = useRef(p);
  props.current = p;

  useEffect(() => {
    loadCountryFeatures().then(setFeatures, (e) => setError(String(e.message ?? e)));
  }, []);

  // Create the globe once
  useEffect(() => {
    if (!el.current) return;
    let disposed = false;
    let ro: ResizeObserver | null = null;
    import('globe.gl').then(({ default: Globe }) => {
      if (disposed || !el.current) return;
      const globe = new Globe(el.current, {
        rendererConfig: { antialias: true, alpha: true, preserveDrawingBuffer: true, ...props.current.rendererConfig },
        animateIn: true,
      });
      g.current = globe;
      globe.renderer().setPixelRatio(Math.min(window.devicePixelRatio, 2));
      const size = () => el.current && globe.width(el.current.clientWidth).height(el.current.clientHeight);
      size();
      ro = new ResizeObserver(size);
      ro.observe(el.current);
      globe
        .polygonSideColor(() => 'rgba(0,0,0,0.15)')
        .polygonsTransitionDuration(350)
        .onPolygonClick((f) => {
          const code = (f as CountryFeature).properties.code;
          if (code) props.current.onCountry?.(code);
        })
        .onPolygonHover((f) => {
          hover.current = (f as CountryFeature | null)?.properties.code ?? null;
          el.current && (el.current.style.cursor = f ? 'pointer' : 'grab');
          globe.polygonAltitude(globe.polygonAltitude());
        })
        .polygonLabel((f) => {
          const c = (f as CountryFeature).properties.code;
          if (!c) return '';
          const v = props.current.visited.has(c);
          return `<div class="tooltip" style="position:static;transform:none">${countryFlag(c)} ${countryName(c)}${v ? ' · visited' : ''}</div>`;
        })
        .labelLat((d) => (d as LabelDatum).place.lat)
        .labelLng((d) => (d as LabelDatum).place.lon)
        .labelText((d) => (props.current.showLabels ? (d as LabelDatum).place.name : ''))
        .labelSize(() => props.current.labelSize ?? 0.5)
        .labelDotRadius((d) => ((d as LabelDatum).home ? 0.32 : 0.26) * ((props.current.labelSize ?? 0.5) / 0.5))
        .labelAltitude(0.013)
        .labelResolution(3)
        .labelsTransitionDuration(400)
        .onLabelClick((d) => props.current.onCity?.((d as LabelDatum).place.key))
        .arcStartLat((d) => (d as GlobeArc).from.lat)
        .arcStartLng((d) => (d as GlobeArc).from.lon)
        .arcEndLat((d) => (d as GlobeArc).to.lat)
        .arcEndLng((d) => (d as GlobeArc).to.lon)
        .arcStroke(0.35)
        .arcDashLength(0.5)
        .arcDashGap(0.12)
        .arcDashAnimateTime(4500)
        .arcAltitudeAutoScale((d) => ((d as GlobeArc).ground ? 0.02 : 0.38))
        .arcsTransitionDuration(0);
      globe.controls().autoRotateSpeed = 0.35;
      globe.controls().enableDamping = true;
      globe.pointOfView({ lat: 30, lng: 15, altitude: 2.3 });
      props.current.onReady?.(globe);
      applyAppearance();
      applyData();
    });
    return () => {
      disposed = true;
      ro?.disconnect();
      if (g.current) {
        g.current.pauseAnimation();
        g.current._destructor();
        g.current.renderer().dispose();
        g.current.renderer().forceContextLoss();
        g.current = null;
      }
      if (el.current) el.current.innerHTML = '';
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function applyAppearance() {
    const globe = g.current;
    if (!globe) return;
    const { palette, viz } = props.current;
    const tex = TEXTURES[viz.globeTexture];
    globe.globeImageUrl((tex ? assetUrl(tex) : null) as string);
    globe.bumpImageUrl((viz.globeTexture === 'blue-marble' || viz.globeTexture === 'day' ? assetUrl('textures/earth-topology.png') : null) as string);
    const mat = globe.globeMaterial() as THREE.MeshPhongMaterial;
    mat.color = new THREE.Color(tex ? '#ffffff' : palette.ocean);
    mat.shininess = tex ? 12 : 4;
    mat.needsUpdate = true;
    globe.showAtmosphere(viz.atmosphere).atmosphereColor(viz.atmosphereColor).atmosphereAltitude(viz.atmosphereAltitude);
    globe.backgroundColor(viz.stars ? '#000005' : palette.bg);
    globe.backgroundImageUrl(viz.stars ? assetUrl('textures/night-sky.png') : null);
    globe.controls().autoRotate = (props.current.autoRotate ?? viz.autoRotate) && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    recolor();
  }

  function recolor() {
    const globe = g.current;
    if (!globe || props.current.manageData === false) return;
    const { palette, viz, visited, selected } = props.current;
    const textured = viz.globeTexture !== 'flat';
    globe
      .polygonCapColor((f) => {
        const c = (f as CountryFeature).properties.code;
        if (c && visited.has(c)) return withAlpha(palette.visited, textured ? 0.72 : 0.95);
        return textured ? 'rgba(255,255,255,0.02)' : palette.land;
      })
      .polygonStrokeColor((f) => {
        const c = (f as CountryFeature).properties.code;
        if (c && c === props.current.selected) return palette.text;
        return viz.showBorders ? withAlpha(textured ? '#ffffff' : palette.border, textured ? 0.25 : 0.9) : 'rgba(0,0,0,0)';
      })
      .polygonAltitude((f) => {
        const c = (f as CountryFeature).properties.code;
        if (c && (c === selected || c === hover.current)) return 0.028;
        return c && visited.has(c) ? 0.012 : 0.006;
      });
  }

  function applyData() {
    const globe = g.current;
    const features = featuresRef.current;
    if (!globe || !features) return;
    const { palette, cities, homes = [], arcs = [] } = props.current;
    if (globe.polygonsData() !== features) globe.polygonsData(features);
    if (props.current.manageData === false) return;
    const labels: LabelDatum[] = [...cities.map((place) => ({ place, home: false })), ...homes.map((place) => ({ place, home: true }))];
    globe.labelsData(labels).labelColor((d) => ((d as LabelDatum).home ? palette.home : palette.city));
    globe.arcsData(arcs).arcColor(() => [withAlpha(palette.route, 0.15), withAlpha(palette.route, 0.95), withAlpha(palette.route, 0.15)]);
    recolor();
  }

  useEffect(applyAppearance, [p.palette, p.viz, p.autoRotate]);
  useEffect(applyData, [features, p.cities, p.homes, p.arcs, p.palette, p.showLabels]);
  useEffect(recolor, [p.visited, p.selected]);

  return (
    <div style={{ position: 'absolute', inset: 0 }}>
      <div ref={el} style={{ position: 'absolute', inset: 0 }} />
      {!features && <div className="loading">{error || 'Loading globe…'}</div>}
    </div>
  );
}
