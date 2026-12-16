import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GlobeInstance } from 'globe.gl';
import { ArrowDown, ArrowUp, Download, GripVertical, Pause, Play, RotateCcw, SkipBack, SkipForward, X } from 'lucide-react';
import { useStore } from '../store';
import type { CameraMode, PlaneIcon, RouteStyle, Trip, VizSettings } from '../types';
import { buildTimeline, formatClock, frameAt, overviewOf, type FrameState } from '../lib/animation';
import { RouteLayer } from '../lib/routeLayer';
import { exportVideo, deliverVideo, pickWebCodecsConfig } from '../lib/videoExport';
import { formatRange, sortTrips, tripYear } from '../lib/travel';
import type { CountryFeature } from '../data/geo';
import { FONT_STACKS } from '../lib/defaults';
import { SetRow, Switch } from '../components/ui';

const Globe3D = lazy(() => import('../components/Globe3D'));

type Format = 'screen' | '16:9' | '9:16' | '1:1';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'travels';

function dims(format: Format, res: 720 | 1080, stage: HTMLElement | null) {
  const s = res;
  if (format === '16:9') return { w: Math.round((s * 16) / 9 / 2) * 2, h: s };
  if (format === '9:16') return { w: s, h: Math.round((s * 16) / 9 / 2) * 2 };
  if (format === '1:1') return { w: s, h: s };
  const r = stage ? stage.clientWidth / stage.clientHeight : 16 / 9;
  const long = Math.round((s * 16) / 9);
  return r >= 1 ? { w: Math.round(long / 2) * 2, h: Math.round(long / r / 2) * 2 } : { w: Math.round((long * r) / 2) * 2, h: Math.round(long / 2) * 2 };
}

function rgba(hex: string, a: number) {
  const n = parseInt(hex.replace('#', '').padEnd(6, '0').slice(0, 6), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export default function AnimationView({ request, onRequestHandled }: { request: string[] | null; onRequestHandled: () => void }) {
  const { trips, viz, setViz, settings, setSettings, animation, setAnimation } = useStore();
  const byId = useMemo(() => new Map(trips.map((t) => [t.id, t])), [trips]);
  const years = useMemo(() => [...new Set(trips.map(tripYear))].sort((a, b) => b - a), [trips]);

  // ----- Selection state (persisted as the "animation project") -----
  const [year, setYear] = useState<number | null>(() => (animation.tripIds.length ? animation.year : years[0] ?? null));
  const [order, setOrder] = useState<string[]>(() => {
    const saved = animation.tripIds.filter((id) => byId.has(id));
    if (saved.length) return [...saved, ...sortTrips(trips).filter((t) => !saved.includes(t.id) && (animation.year == null || tripYear(t) === animation.year)).map((t) => t.id)];
    return sortTrips(trips).filter((t) => year == null || tripYear(t) === year).map((t) => t.id);
  });
  const [enabled, setEnabled] = useState<Set<string>>(() => new Set(animation.tripIds.length ? animation.tripIds : order));
  const [title, setTitle] = useState(animation.title);

  const pickYear = (y: number | null) => {
    const ids = sortTrips(trips).filter((t) => y == null || tripYear(t) === y).map((t) => t.id);
    setYear(y);
    setOrder(ids);
    setEnabled(new Set(ids));
    setTitle('');
  };

  // "Animate this trip" from the trip sheet
  useEffect(() => {
    if (!request) return;
    const y = byId.get(request[0]) ? tripYear(byId.get(request[0])!) : null;
    const pool = sortTrips(trips).filter((t) => y == null || tripYear(t) === y).map((t) => t.id);
    setYear(y);
    setOrder([...request, ...pool.filter((id) => !request.includes(id))]);
    setEnabled(new Set(request));
    setTitle(byId.get(request[0])?.name ?? '');
    onRequestHandled();
  }, [request, byId, trips, onRequestHandled]);

  const selected: Trip[] = useMemo(() => order.filter((id) => enabled.has(id)).map((id) => byId.get(id)!).filter(Boolean), [order, enabled, byId]);
  const displayTitle = title || (year != null ? String(year) : 'My travels');

  useEffect(() => {
    const t = setTimeout(() => setAnimation({ year, tripIds: selected.map((s) => s.id), title }), 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year, selected, title]);

  const tl = useMemo(() => buildTimeline(selected, viz, displayTitle), [selected, viz, displayTitle]);
  const ov = useMemo(() => overviewOf(tl), [tl]);

  // ----- Engine refs -----
  const globeRef = useRef<GlobeInstance | null>(null);
  const layerRef = useRef<RouteLayer | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const tRef = useRef(0);
  const needsApply = useRef(true);
  const reachedKey = useRef('');
  const exporting = useRef(false);
  const fillRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLDivElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const playingRef = useRef(false);
  playingRef.current = playing;
  const [overlay, setOverlay] = useState<{ caption: FrameState['caption']; titleCard: FrameState['titleCard']; legIdx: number; tripIdx: number }>({ caption: null, titleCard: null, legIdx: -1, tripIdx: 0 });
  const overlayKey = useRef('');
  const [format, setFormat] = useState<Format>('16:9');
  const [res, setRes] = useState<720 | 1080>(1080);
  const [exportState, setExportState] = useState<{ p: number } | null>(null);
  const [exportMethod, setExportMethod] = useState<string>('');
  const [msg, setMsg] = useState('');
  const cancelRef = useRef({ cancelled: false });
  const dragId = useRef<string | null>(null);

  const allCountries = useMemo(() => new Set(tl.legs.filter((l) => !l.isReturn).map((l) => l.to.countryCode).concat(tl.trips.flatMap((t) => t.extraCountries))), [tl]);

  const paint = useCallback(
    (f: FrameState) => {
      const g = globeRef.current;
      if (!g) return;
      const pal = settings.palette;
      const countries = viz.progressiveReveal ? f.reachedCountries : allCountries;
      const textured = viz.globeTexture !== 'flat';
      g.polygonCapColor((x) => {
        const c = (x as CountryFeature).properties.code;
        if (c && countries.has(c)) return rgba(pal.visited, textured ? 0.75 : 0.95);
        return textured ? 'rgba(255,255,255,0.02)' : pal.land;
      })
        .polygonStrokeColor(() => (viz.showBorders ? rgba(textured ? '#ffffff' : pal.border, textured ? 0.22 : 0.9) : 'rgba(0,0,0,0)'))
        .polygonAltitude((x) => ((x as CountryFeature).properties.code && countries.has((x as CountryFeature).properties.code!) ? 0.012 : 0.006));
      const places = viz.progressiveReveal ? tl.places.filter((p) => f.reachedKeys.has(p.key)) : tl.places;
      g.labelsData(places.map((place) => ({ place, home: false }))).labelColor(() => pal.city);
    },
    [settings.palette, viz, tl, allCountries],
  );

  /** Apply the scene state for timeline time t. Returns true when layers changed and need a digest tick. */
  const apply = useCallback(
    (t: number) => {
      const g = globeRef.current;
      if (!g) return false;
      const f = frameAt(tl, t, viz, ov);
      layerRef.current?.update(f, false);
      if (f.camera && viz.cameraMode !== 'free') g.pointOfView(f.camera, 0);
      const key = `${[...f.reachedKeys].join('|')}#${[...f.reachedCountries].join('|')}`;
      let changed = false;
      if (key !== reachedKey.current) {
        reachedKey.current = key;
        paint(f);
        changed = true;
      }
      const ok = `${f.caption?.title}|${f.caption?.sub}|${f.titleCard?.big}|${f.titleCard?.small}|${f.legIdx}|${f.seg.tripIdx}`;
      if (ok !== overlayKey.current) {
        overlayKey.current = ok;
        setOverlay({ caption: f.caption, titleCard: f.titleCard, legIdx: f.legIdx, tripIdx: f.seg.tripIdx });
      }
      const pct = tl.total ? (t / tl.total) * 100 : 0;
      if (fillRef.current) fillRef.current.style.width = `${pct}%`;
      if (knobRef.current) knobRef.current.style.left = `${pct}%`;
      if (timeRef.current) timeRef.current.textContent = `${formatClock(t / viz.speed)} / ${formatClock(tl.total / viz.speed)}`;
      return changed;
    },
    [tl, viz, ov, paint],
  );

  // (Re)build the route layer whenever the timeline or its visual style changes.
  useEffect(() => {
    const g = globeRef.current;
    if (!ready || !g) return;
    layerRef.current?.dispose();
    layerRef.current = new RouteLayer(g, tl, viz, settings.palette.route);
    reachedKey.current = '';
    needsApply.current = true;
    tRef.current = Math.min(tRef.current, tl.total);
    return () => {
      layerRef.current?.dispose();
      layerRef.current = null;
    };
  }, [ready, tl, viz, settings.palette.route]);

  // Playback loop
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!exporting.current) {
        if (playingRef.current) {
          tRef.current += dt * viz.speed;
          if (tRef.current >= tl.total) {
            tRef.current = tl.total;
            setPlaying(false);
          }
          apply(tRef.current);
        } else if (needsApply.current) {
          needsApply.current = false;
          apply(tRef.current);
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [apply, tl.total, viz.speed]);

  useEffect(() => {
    const g = globeRef.current;
    if (!g) return;
    g.controls().enabled = !playing || viz.cameraMode === 'free';
    g.controls().autoRotate = false;
  }, [playing, viz.cameraMode, ready]);

  const seek = (t: number) => {
    tRef.current = Math.max(0, Math.min(tl.total, t));
    needsApply.current = true;
  };
  const toggle = () => {
    if (!tl.legs.length) return;
    if (!playing && tRef.current >= tl.total - 0.01) seek(0);
    setPlaying(!playing);
  };
  const boundaries = useMemo(() => [...new Set([0, ...tl.tripStarts, ...tl.legStarts, tl.total])].sort((a, b) => a - b), [tl]);
  const next = () => seek(boundaries.find((b) => b > tRef.current + 0.05) ?? tl.total);
  const prev = () => seek([...boundaries].reverse().find((b) => b < tRef.current - 0.6) ?? 0);

  const scrubFrom = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    seek(((e.clientX - r.left) / r.width) * tl.total);
  };

  // Keyboard: space = play/pause, arrows = prev/next
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,textarea,select')) return;
      if (e.code === 'Space') (e.preventDefault(), toggle());
      if (e.code === 'ArrowRight') next();
      if (e.code === 'ArrowLeft') prev();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  useEffect(() => {
    pickWebCodecsConfig(1280, 720, 30).then((c) => setExportMethod(c ? 'MP4 (H.264), rendered frame by frame' : typeof MediaRecorder !== 'undefined' ? 'real-time recording (MediaRecorder)' : 'not supported in this browser'));
  }, []);

  const V = (patch: Partial<VizSettings>) => setViz({ ...viz, ...patch });

  // ----- Overlay drawing for video frames -----
  const drawOverlay = (ctx: CanvasRenderingContext2D, f: FrameState, w: number, h: number) => {
    const fonts = FONT_STACKS[settings.typography];
    const u = Math.min(w, h) / 100;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    if (f.titleCard && viz.showCaptions) {
      const fade = f.seg.kind === 'intro' ? Math.min(1, (1 - f.segP) * 3) : Math.min(1, f.segP * 3);
      ctx.save();
      ctx.globalAlpha = fade;
      const grd = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) * 0.7);
      grd.addColorStop(0, 'rgba(0,0,0,0.25)');
      grd.addColorStop(1, 'rgba(0,0,0,0.65)');
      ctx.fillStyle = grd;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#fff';
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = u * 3;
      ctx.font = `${u * 16}px ${fonts.display}`;
      ctx.fillText(f.titleCard.big, w / 2, h / 2 + u * 4);
      ctx.font = `600 ${u * 2.6}px ${fonts.body}`;
      ctx.fillText(f.titleCard.small.toUpperCase(), w / 2, h / 2 + u * 11);
      ctx.restore();
    } else if (f.caption && viz.showCaptions) {
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.85)';
      ctx.shadowBlur = u * 3;
      ctx.font = `${u * 7}px ${fonts.display}`;
      ctx.fillText(f.caption.title, w / 2, h - u * 13, w * 0.92);
      ctx.font = `600 ${u * 2.2}px ${fonts.body}`;
      ctx.fillText(f.caption.sub, w / 2, h - u * 7.5, w * 0.92);
      ctx.restore();
    }
  };

  const runExport = async () => {
    const g = globeRef.current;
    if (!g || !tl.legs.length) return;
    setPlaying(false);
    exporting.current = true;
    setExportState({ p: 0 });
    const { w, h } = dims(format, res, stageRef.current);
    const prev = { w: g.width(), h: g.height(), pr: g.renderer().getPixelRatio() };
    const fonts = FONT_STACKS[settings.typography];
    await Promise.all([document.fonts.load(`64px ${fonts.display}`), document.fonts.load(`600 20px ${fonts.body}`)]).catch(() => {});
    g.pauseAnimation();
    g.labelsTransitionDuration(0).polygonsTransitionDuration(0);
    g.renderer().setPixelRatio(1);
    g.width(w).height(h);
    await sleep(80);
    reachedKey.current = '';
    const signal = { cancelled: false };
    cancelRef.current = signal;
    try {
      const out = await exportVideo({
        width: w,
        height: h,
        fps: 30,
        duration: tl.total / viz.speed,
        signal,
        onProgress: (p) => setExportState({ p }),
        renderAt: async (tv) => {
          if (apply(tv * viz.speed)) await sleep(12); // let globe.gl digest new labels / colours
          g.renderer().render(g.scene(), g.camera());
        },
        compose: (ctx, tv) => {
          ctx.fillStyle = '#000';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(g.renderer().domElement, 0, 0, w, h);
          drawOverlay(ctx, frameAt(tl, tv * viz.speed, viz, ov), w, h);
        },
      });
      if (out) {
        await deliverVideo(out.blob, `${slug(displayTitle)}-${w}x${h}.${out.ext}`);
        setMsg(`Video ready (${(out.blob.size / 1e6).toFixed(1)} MB, ${out.ext.toUpperCase()}).`);
      }
    } catch (e) {
      setMsg(`Export failed: ${(e as Error).message ?? e}. Tip: use iOS screen recording while playing.`);
    } finally {
      g.renderer().setPixelRatio(prev.pr);
      g.width(prev.w).height(prev.h);
      g.labelsTransitionDuration(400).polygonsTransitionDuration(350);
      g.resumeAnimation();
      exporting.current = false;
      setExportState(null);
      reachedKey.current = '';
      needsApply.current = true;
    }
  };

  const moveItem = (id: string, d: -1 | 1) => {
    const i = order.indexOf(id), j = i + d;
    if (j < 0 || j >= order.length) return;
    const o = [...order];
    [o[i], o[j]] = [o[j], o[i]];
    setOrder(o);
  };
  const dropOn = (target: string) => {
    const src = dragId.current;
    if (!src || src === target) return;
    const o = order.filter((x) => x !== src);
    o.splice(o.indexOf(target), 0, src);
    setOrder(o);
  };

  const currentTripId = tl.trips[overlay.tripIdx]?.id;

  return (
    <div className="studio">
      <div className="studio-stage" ref={stageRef} style={{ overflow: 'hidden' }}>
        <Suspense fallback={<div className="loading">Loading globe…</div>}>
          <Globe3D
            palette={settings.palette}
            viz={viz}
            visited={new Set()}
            cities={[]}
            showLabels={viz.showAnimLabels}
            autoRotate={false}
            manageData={false}
            labelSize={0.85}
            onReady={(g) => {
              globeRef.current = g;
              setReady(true);
            }}
          />
        </Suspense>
        {viz.showCaptions && overlay.titleCard && (
          <div className="title-card">
            <div>
              <div className="big display">{overlay.titleCard.big}</div>
              <div className="eyebrow" style={{ color: '#fff', marginTop: 14 }}>{overlay.titleCard.small}</div>
            </div>
          </div>
        )}
        {viz.showCaptions && !overlay.titleCard && overlay.caption && (
          <div className="caption">
            <div className="t display">{overlay.caption.title}</div>
            <div className="s">{overlay.caption.sub}</div>
          </div>
        )}
        {!tl.legs.length && (
          <div className="title-card" style={{ pointerEvents: 'auto' }}>
            <div style={{ padding: 24 }}>
              <div className="display" style={{ fontSize: 40 }}>Nothing to animate yet</div>
              <p style={{ opacity: 0.8 }}>Select trips with at least one departure and destination city.</p>
            </div>
          </div>
        )}
        <div className="player">
          <button className="icon-btn play" aria-label={playing ? 'Pause' : 'Play'} onClick={toggle}>{playing ? <Pause size={18} /> : <Play size={18} />}</button>
          <button className="icon-btn" aria-label="Previous" onClick={prev}><SkipBack size={16} /></button>
          <button className="icon-btn" aria-label="Next" onClick={next}><SkipForward size={16} /></button>
          <button className="icon-btn" aria-label="Restart" onClick={() => (seek(0), setPlaying(true))}><RotateCcw size={16} /></button>
          <div className="scrub" onPointerDown={(e) => (e.currentTarget.setPointerCapture(e.pointerId), scrubFrom(e))} onPointerMove={(e) => e.buttons && scrubFrom(e)}>
            <div className="track" />
            <div className="fill" ref={fillRef} />
            {tl.tripStarts.map((s, i) => <div key={i} className="tick" style={{ left: `${(s / tl.total) * 100}%` }} title={tl.trips[i].name} />)}
            <div className="knob" ref={knobRef} />
          </div>
          <span className="time" ref={timeRef}>0:00</span>
        </div>
        {exportState && (
          <div className="title-card" style={{ pointerEvents: 'auto', background: 'rgba(0,0,0,.82)', zIndex: 20 }}>
            <div style={{ width: 'min(360px, 80%)' }}>
              <div className="row" style={{ justifyContent: 'center' }}><span className="rec-dot" /> <span className="eyebrow" style={{ color: '#fff' }}>Rendering video</span></div>
              <div className="display num" style={{ fontSize: 72, margin: '10px 0' }}>{Math.round(exportState.p * 100)}%</div>
              <div className="progress"><i style={{ width: `${exportState.p * 100}%`, transition: 'none' }} /></div>
              <button className="btn" style={{ marginTop: 18, color: '#fff' }} onClick={() => (cancelRef.current.cancelled = true)}><X size={16} /> Cancel</button>
            </div>
          </div>
        )}
      </div>

      <aside className="studio-panel">
        <div className="eyebrow">Flight animation studio</div>
        <input className="input display" style={{ fontSize: 30, height: 54, marginTop: 8, background: 'transparent', border: 0, padding: 0 }} value={title} placeholder={displayTitle} onChange={(e) => setTitle(e.target.value)} aria-label="Animation title" />

        <div className="row wrap" style={{ gap: 6, margin: '10px 0 14px' }}>
          {years.map((y) => <button key={y} className={`chip${year === y ? ' on' : ''}`} onClick={() => pickYear(y)}>{y}</button>)}
          <button className={`chip${year == null ? ' on' : ''}`} onClick={() => pickYear(null)}>All years</button>
        </div>

        <div className="row between" style={{ marginBottom: 8 }}>
          <span className="eyebrow">{selected.length} of {order.length} trips · {Math.round(tl.total / viz.speed)}s</span>
          <span className="row" style={{ gap: 4 }}>
            <button className="btn sm ghost" onClick={() => setOrder(sortTrips(order.map((id) => byId.get(id)!).filter(Boolean)).map((t) => t.id))}>Chronological</button>
            <button className="btn sm ghost" onClick={() => setEnabled(enabled.size === order.length ? new Set() : new Set(order))}>{enabled.size === order.length ? 'None' : 'All'}</button>
          </span>
        </div>
        <div className="stack" style={{ gap: 6 }}>
          {order.map((id, i) => {
            const t = byId.get(id);
            if (!t) return null;
            const on = enabled.has(id);
            return (
              <div
                key={id}
                className={`order-item${on ? '' : ' off'}${currentTripId === id && on ? ' current' : ''}`}
                draggable
                onDragStart={() => (dragId.current = id)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => dropOn(id)}
              >
                <GripVertical size={14} className="muted" style={{ cursor: 'grab' }} />
                <input type="checkbox" checked={on} aria-label={`Include ${t.name}`} onChange={(e) => { const s = new Set(enabled); e.target.checked ? s.add(id) : s.delete(id); setEnabled(s); }} />
                <button style={{ flex: 1, minWidth: 0, background: 'none', border: 0, textAlign: 'left', padding: 0 }} onClick={() => { const idx = selected.findIndex((s) => s.id === id); if (idx >= 0) seek(tl.tripStarts[idx]); }}>
                  <div style={{ fontWeight: 600, fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.name}</div>
                  <div className="muted" style={{ fontSize: 12 }}>{formatRange(t.startDate, t.endDate)}</div>
                </button>
                <button className="icon-btn" style={{ width: 30, height: 30 }} aria-label="Move up" disabled={i === 0} onClick={() => moveItem(id, -1)}><ArrowUp size={14} /></button>
                <button className="icon-btn" style={{ width: 30, height: 30 }} aria-label="Move down" disabled={i === order.length - 1} onClick={() => moveItem(id, 1)}><ArrowDown size={14} /></button>
              </div>
            );
          })}
          {!order.length && <div className="muted" style={{ fontSize: 14 }}>No trips{year ? ` in ${year}` : ''} yet.</div>}
        </div>

        <hr className="sep" />
        <div className="eyebrow" style={{ marginBottom: 6 }}>Camera</div>
        <div className="seg" style={{ marginBottom: 8, display: 'flex' }}>
          {(['follow', 'overview', 'orbit', 'free'] as CameraMode[]).map((m) => (
            <button key={m} style={{ flex: 1 }} className={viz.cameraMode === m ? 'on' : ''} onClick={() => V({ cameraMode: m })}>{m[0].toUpperCase() + m.slice(1)}</button>
          ))}
        </div>
        <SetRow label="Zoom (camera altitude)" hint={`${viz.cameraAltitude.toFixed(2)} × Earth radius`}>
          <input type="range" min={0.5} max={3.5} step={0.05} value={viz.cameraAltitude} onChange={(e) => V({ cameraAltitude: +e.target.value })} style={{ maxWidth: 150 }} />
        </SetRow>
        <SetRow label="Pause at destinations" hint={`${viz.dwell.toFixed(1)} s`}>
          <input type="range" min={0.3} max={5} step={0.1} value={viz.dwell} onChange={(e) => V({ dwell: +e.target.value })} style={{ maxWidth: 150 }} />
        </SetRow>

        <div className="eyebrow" style={{ margin: '16px 0 6px' }}>Timing</div>
        <SetRow label="Playback speed" hint={`${viz.speed}×`}>
          <input type="range" min={0.25} max={4} step={0.25} value={viz.speed} onChange={(e) => V({ speed: +e.target.value })} style={{ maxWidth: 150 }} />
        </SetRow>
        <SetRow label="Total duration" hint={viz.targetDuration ? `${viz.targetDuration} s (fixed)` : 'Automatic, based on distances'}>
          <input type="range" min={0} max={180} step={5} value={viz.targetDuration} onChange={(e) => V({ targetDuration: +e.target.value })} style={{ maxWidth: 150 }} />
        </SetRow>

        <div className="eyebrow" style={{ margin: '16px 0 6px' }}>Style</div>
        <div className="row wrap" style={{ gap: 6, marginBottom: 8 }}>
          {(['airliner', 'jet', 'paper', 'comet'] as PlaneIcon[]).map((p) => <button key={p} className={`chip${viz.planeIcon === p ? ' on' : ''}`} onClick={() => V({ planeIcon: p })}>{p === 'airliner' ? '✈ Airliner' : p === 'jet' ? '🛩 Jet' : p === 'paper' ? '➤ Paper plane' : '☄ Comet'}</button>)}
        </div>
        <div className="row wrap" style={{ gap: 6, marginBottom: 8 }}>
          {(['glow', 'solid', 'dashed'] as RouteStyle[]).map((s) => <button key={s} className={`chip${viz.routeStyle === s ? ' on' : ''}`} onClick={() => V({ routeStyle: s })}>{s[0].toUpperCase() + s.slice(1)} route</button>)}
        </div>
        <SetRow label="Route width"><input type="range" min={0.1} max={1} step={0.05} value={viz.routeWidth} onChange={(e) => V({ routeWidth: +e.target.value })} style={{ maxWidth: 150 }} /></SetRow>
        <SetRow label="Arc height"><input type="range" min={0.05} max={0.6} step={0.01} value={viz.arcHeight} onChange={(e) => V({ arcHeight: +e.target.value })} style={{ maxWidth: 150 }} /></SetRow>
        <SetRow label="Route colour"><input type="color" className="swatch" value={settings.palette.route} onChange={(e) => setSettings({ ...settings, palette: { ...settings.palette, route: e.target.value } })} /></SetRow>
        <SetRow label="Aircraft colour"><input type="color" className="swatch" value={viz.planeColor} onChange={(e) => V({ planeColor: e.target.value })} /></SetRow>

        <div className="eyebrow" style={{ margin: '16px 0 6px' }}>What appears</div>
        <SetRow label="Reveal countries as they’re reached" hint="Off: highlight all selected countries from the start"><Switch checked={viz.progressiveReveal} onChange={(v) => V({ progressiveReveal: v })} /></SetRow>
        <SetRow label="City labels"><Switch checked={viz.showAnimLabels} onChange={(v) => V({ showAnimLabels: v })} /></SetRow>
        <SetRow label="Titles, dates & trip info"><Switch checked={viz.showCaptions} onChange={(v) => V({ showCaptions: v })} /></SetRow>

        <hr className="sep" />
        <div className="eyebrow" style={{ marginBottom: 6 }}>Export video</div>
        <div className="row wrap" style={{ gap: 6, marginBottom: 8 }}>
          {(['16:9', '9:16', '1:1', 'screen'] as Format[]).map((f) => <button key={f} className={`chip${format === f ? ' on' : ''}`} onClick={() => setFormat(f)}>{f === 'screen' ? 'Like screen' : f}</button>)}
          {([720, 1080] as const).map((r) => <button key={r} className={`chip${res === r ? ' on' : ''}`} onClick={() => setRes(r)}>{r}p</button>)}
        </div>
        <button className="btn primary" style={{ width: '100%' }} disabled={!tl.legs.length || !!exportState} onClick={runExport}><Download size={16} /> Export video</button>
        <p className="muted" style={{ fontSize: 12.5 }}>Method on this device: {exportMethod || 'checking…'}. On iPhone the share sheet lets you “Save Video” to Photos.</p>
        {msg && <p style={{ fontSize: 13 }}>{msg}</p>}
      </aside>
    </div>
  );
}
