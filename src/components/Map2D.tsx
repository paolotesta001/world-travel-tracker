import { memo, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { geoEqualEarth, geoEquirectangular, geoMercator, geoNaturalEarth1, geoPath, geoGraticule10, type GeoProjection } from 'd3-geo';
import { select } from 'd3-selection';
import 'd3-transition';
import { zoom as d3zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from 'd3-zoom';
import { Minus, Plus, Maximize2 } from 'lucide-react';
import type { MarkerStyle, Palette, Place, Projection, VizSettings } from '../types';
import { loadCountryFeatures, type CountryFeature } from '../data/geo';
import { COUNTRY_BY_CODE, countryFlag, countryName } from '../data/countries';

export interface MapRoute {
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
  routes?: MapRoute[];
  selected?: string | null;
  focus?: string | null; // country code to zoom to
  interactive?: boolean;
  controls?: boolean;
  onCountry?: (code: string | null) => void;
  onCity?: (key: string) => void;
  /** Longitude to centre on when the map is wider than the screen (portrait phones). */
  centerLon?: number;
}

const PROJECTIONS: Record<Projection, () => GeoProjection> = {
  naturalEarth: geoNaturalEarth1,
  equalEarth: geoEqualEarth,
  mercator: geoMercator,
  equirectangular: geoEquirectangular,
};

interface Shape {
  code: string | null;
  name: string;
  d: string;
  area: number;
  centroid: [number, number];
  bounds: [[number, number], [number, number]];
}

/** Static country layer: memoised so zooming never re-renders hundreds of paths. */
const CountryLayer = memo(function CountryLayer({ shapes, visited, palette, viz, selected }: { shapes: Shape[]; visited: Set<string>; palette: Palette; viz: VizSettings; selected?: string | null }) {
  return (
    <g>
      {shapes.map((s, i) => (
        <path
          key={i}
          d={s.d}
          data-code={s.code ?? ''}
          className={`country${s.code && s.code === selected ? ' selected' : ''}`}
          fill={s.code && visited.has(s.code) ? palette.visited : palette.land}
          stroke={viz.showBorders ? palette.border : 'none'}
          strokeWidth={viz.borderWidth}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </g>
  );
});

function Marker({ style, x, y, r, color, stroke }: { style: MarkerStyle; x: number; y: number; r: number; color: string; stroke: string }) {
  switch (style) {
    case 'ring':
      return (
        <g>
          <circle cx={x} cy={y} r={r * 1.9} fill={color} opacity={0.18} />
          <circle cx={x} cy={y} r={r} fill={color} stroke={stroke} strokeWidth={r * 0.35} />
        </g>
      );
    case 'pin':
      return <path d={`M${x},${y} l${-r * 0.9},${-r * 1.6} a${r},${r} 0 1 1 ${r * 1.8},0 z`} fill={color} stroke={stroke} strokeWidth={r * 0.25} />;
    case 'diamond':
      return <rect x={x - r * 0.75} y={y - r * 0.75} width={r * 1.5} height={r * 1.5} transform={`rotate(45 ${x} ${y})`} fill={color} stroke={stroke} strokeWidth={r * 0.25} />;
    default:
      return <circle cx={x} cy={y} r={r * 0.8} fill={color} stroke={stroke} strokeWidth={r * 0.25} />;
  }
}

export default function Map2D(p: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const layer = useRef<SVGGElement>(null);
  const zb = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [features, setFeatures] = useState<CountryFeature[] | null>(null);
  const [error, setError] = useState('');
  const [k, setK] = useState(1);
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null);
  const interactive = p.interactive !== false;

  useEffect(() => {
    loadCountryFeatures().then(setFeatures, (e) => setError(String(e.message ?? e)));
  }, []);

  useEffect(() => {
    if (!wrap.current) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(wrap.current);
    return () => ro.disconnect();
  }, []);

  const projection = useMemo(() => {
    if (!size.w || !features) return null;
    const proj = PROJECTIONS[p.viz.projection]();
    const pad = Math.min(size.w, size.h) * 0.04;
    const target = p.viz.projection === 'mercator'
      ? ({ type: 'FeatureCollection', features: features.filter((f) => f.properties.code !== 'AQ') } as unknown as GeoJSON.FeatureCollection)
      : ({ type: 'Sphere' } as unknown as GeoJSON.GeoJsonObject);
    // Portrait screens: size the map by height (≈62% of the screen) so it stays legible, then pan horizontally.
    const portrait = size.h > size.w * 1.15 && p.interactive !== false;
    const W = portrait ? Math.max(size.w, size.h * 1.2) : size.w;
    const top = portrait ? size.h * 0.17 : pad;
    const bottom = portrait ? size.h * 0.79 : size.h - pad;
    proj.fitExtent([[pad, top], [W - pad, bottom]], target as never);
    if (W > size.w) {
      const [tx, ty] = proj.translate();
      const px = proj([p.centerLon ?? 15, 0])?.[0] ?? W / 2;
      const shift = Math.min(0, Math.max(size.w - W, size.w / 2 - px));
      proj.translate([tx + shift, ty]);
    }
    return proj;
  }, [size.w, size.h, features, p.viz.projection, p.centerLon, p.interactive]);

  const { shapes, sphere, graticule } = useMemo(() => {
    if (!projection || !features) return { shapes: [] as Shape[], sphere: '', graticule: '' };
    const path = geoPath(projection);
    const shapes: Shape[] = features.map((f) => ({
      code: f.properties.code,
      name: f.properties.name,
      d: path(f) ?? '',
      area: path.area(f),
      centroid: largestCentroid(f, path),
      bounds: path.bounds(f) as Shape['bounds'],
    }));
    return { shapes, sphere: path({ type: 'Sphere' }) ?? '', graticule: path(geoGraticule10()) ?? '' };
  }, [projection, features]);

  // Panning limits: the map's own bounds plus a little air, never smaller than the screen.
  const sphereBounds = useMemo(() => {
    if (!projection) return null;
    const [[x0, y0], [x1, y1]] = geoPath(projection).bounds({ type: 'Sphere' });
    const m = 40;
    return [[Math.min(x0 - m, 0), Math.min(y0 - m * 3, 0)], [Math.max(x1 + m, size.w), Math.max(y1 + m * 3, size.h)]] as [[number, number], [number, number]];
  }, [projection, size.w, size.h]);

  // Zoom & pan (d3-zoom handles mouse, wheel, touch and pinch)
  useEffect(() => {
    if (!svg.current || !size.w || !interactive) return;
    const z = d3zoom<SVGSVGElement, unknown>()
      .scaleExtent([1, 60])
      .translateExtent(sphereBounds ?? [[-size.w * 0.1, -size.h * 0.1], [size.w * 1.1, size.h * 1.1]])
      .on('zoom', (e: { transform: ZoomTransform }) => {
        layer.current?.setAttribute('transform', e.transform.toString());
        setK(e.transform.k);
        setTip(null);
      });
    zb.current = z;
    select(svg.current).call(z).on('dblclick.zoom', null);
    return () => void select(svg.current!).on('.zoom', null);
  }, [size.w, size.h, interactive, sphereBounds]);

  // Fly to a focused country
  useEffect(() => {
    if (!p.focus || !svg.current || !zb.current) return;
    const s = shapes.find((x) => x.code === p.focus && x.area > 0);
    if (!s) return;
    const [[x0, y0], [x1, y1]] = s.bounds;
    const scale = Math.min(14, 0.6 / Math.max((x1 - x0) / size.w, (y1 - y0) / size.h));
    const t = zoomIdentity.translate(size.w / 2, size.h * 0.4).scale(Math.max(1, scale)).translate(-(x0 + x1) / 2, -(y0 + y1) / 2);
    select(svg.current).transition().duration(750).call(zb.current.transform, t);
  }, [p.focus, shapes, size.w, size.h]);

  const zoomBy = (f: number) => svg.current && zb.current && select(svg.current).transition().duration(300).call(zb.current.scaleBy, f);
  const reset = () => svg.current && zb.current && select(svg.current).transition().duration(600).call(zb.current.transform, zoomIdentity);

  const project = (pl: { lat: number; lon: number }) => projection?.([pl.lon, pl.lat]) ?? null;
  const r = (p.viz.markerSize * 0.6) / Math.sqrt(k);

  // Visited countries too small for 1:50m polygons (e.g. Tuvalu, Gibraltar) get a marker instead.
  const tinyVisited = useMemo(() => {
    const have = new Set(shapes.filter((s) => s.area > 0.5).map((s) => s.code));
    return [...p.visited].filter((c) => !have.has(c)).map((c) => COUNTRY_BY_CODE.get(c)).filter(Boolean);
  }, [shapes, p.visited]);

  const routePath = useMemo(() => {
    if (!projection) return [] as { d: string; ground: boolean }[];
    const path = geoPath(projection);
    return (p.routes ?? []).map((rt) => ({ d: path({ type: 'LineString', coordinates: [[rt.from.lon, rt.from.lat], [rt.to.lon, rt.to.lat]] }) ?? '', ground: rt.ground }));
  }, [projection, p.routes]);

  const labels = p.viz.labels === 'none' ? [] : shapes.filter((s) => s.code && (p.viz.labels === 'all' || p.visited.has(s.code)) && s.area * k * k > 900);

  const onClick = (e: React.MouseEvent) => {
    if (!interactive) return;
    const code = (e.target as SVGElement).getAttribute?.('data-code');
    p.onCountry?.(code || null);
  };
  const onMove = (e: RPointerEvent) => {
    if (e.pointerType !== 'mouse' || !interactive) return;
    const t = e.target as SVGElement;
    const code = t.getAttribute('data-code');
    const city = t.closest?.('[data-city]')?.getAttribute('data-city');
    const rect = wrap.current!.getBoundingClientRect();
    if (city) setTip({ x: e.clientX - rect.left, y: e.clientY - rect.top, text: city });
    else if (code) setTip({ x: e.clientX - rect.left, y: e.clientY - rect.top, text: `${countryFlag(code)} ${countryName(code)}${p.visited.has(code) ? ' · visited' : ''}` });
    else setTip(null);
  };

  return (
    <div ref={wrap} style={{ position: 'absolute', inset: 0 }} onPointerLeave={() => setTip(null)}>
      {size.w > 0 && (
        <svg ref={svg} className="map2d" width={size.w} height={size.h} onClick={onClick} onPointerMove={onMove}>
          <g ref={layer}>
            <path d={sphere} fill={p.palette.ocean} />
            <path d={graticule} fill="none" stroke={p.palette.text} strokeOpacity={0.05} vectorEffect="non-scaling-stroke" />
            <CountryLayer shapes={shapes} visited={p.visited} palette={p.palette} viz={p.viz} selected={p.selected} />
            {tinyVisited.map((c) => {
              const xy = project({ lat: c!.lat, lon: c!.lon });
              return xy && <circle key={c!.code} cx={xy[0]} cy={xy[1]} r={r * 1.4} fill={p.palette.visited} opacity={0.6} data-code={c!.code} />;
            })}
            {p.viz.showRoutes2D &&
              routePath.map((rt, i) => (
                <path key={i} d={rt.d} fill="none" stroke={p.palette.route} strokeOpacity={0.7} strokeWidth={1.2} strokeDasharray={rt.ground ? '3 3' : undefined} vectorEffect="non-scaling-stroke" pointerEvents="none" />
              ))}
            {labels.map((s) => (
              <text key={s.code} className="label" x={s.centroid[0]} y={s.centroid[1]} fontSize={11 / k} strokeWidth={3 / k} textAnchor="middle" dy="0.35em">
                {s.name}
              </text>
            ))}
            {(p.homes ?? []).map((pl) => {
              const xy = project(pl);
              return xy && (
                <g key={pl.key} data-city={`${pl.name} (departure)`} onClick={(e) => (e.stopPropagation(), p.onCity?.(pl.key))}>
                  <Marker style="dot" x={xy[0]} y={xy[1]} r={r} color={p.palette.home} stroke={p.palette.ocean} />
                </g>
              );
            })}
            {p.cities.map((pl) => {
              const xy = project(pl);
              return xy && (
                <g key={pl.key} data-city={`${pl.name}, ${countryName(pl.countryCode)}`} style={{ cursor: 'pointer' }} onClick={(e) => (e.stopPropagation(), p.onCity?.(pl.key))}>
                  <Marker style={p.viz.markerStyle} x={xy[0]} y={xy[1]} r={r} color={p.palette.city} stroke={p.palette.ocean} />
                  {k > 3.5 && p.viz.labels !== 'none' && (
                    <text className="city-label" x={xy[0] + r * 1.6} y={xy[1]} dy="0.35em" fontSize={10 / k} strokeWidth={2.5 / k}>
                      {pl.name}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        </svg>
      )}
      {!features && <div className="loading">{error || 'Loading map…'}</div>}
      {tip && <div className="tooltip" style={{ left: tip.x, top: tip.y }}>{tip.text}</div>}
      {p.controls && interactive && (
        <div className="zoom-ctl">
          <button className="icon-btn zb" aria-label="Zoom in" onClick={() => zoomBy(1.8)}><Plus size={18} /></button>
          <button className="icon-btn zb" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.8)}><Minus size={18} /></button>
          <button className="icon-btn" aria-label="Reset view" onClick={reset}><Maximize2 size={16} /></button>
        </div>
      )}
    </div>
  );
}

function largestCentroid(f: CountryFeature, path: ReturnType<typeof geoPath>): [number, number] {
  const g = f.geometry;
  if (g.type === 'MultiPolygon') {
    let best: [number, number] = [0, 0], bestA = -1;
    for (const coords of g.coordinates) {
      const poly = { type: 'Polygon' as const, coordinates: coords };
      const a = path.area(poly);
      if (a > bestA) (bestA = a), (best = path.centroid(poly) as [number, number]);
    }
    return best;
  }
  return path.centroid(f) as [number, number];
}
