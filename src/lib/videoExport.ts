import { Muxer, ArrayBufferTarget } from 'mp4-muxer';

/**
 * Video export.
 * 1. Preferred: WebCodecs (H.264) + MP4 muxing. Frame-exact, renders offline as fast as the device allows,
 *    so no dropped frames even on slower phones. Safari 16.4+ (iOS 16.4+), Chrome, Edge.
 * 2. Fallback: MediaRecorder on a canvas stream. Records in real time (MP4 on Safari, WebM elsewhere).
 */

export interface ExportOptions {
  width: number;
  height: number;
  fps: number;
  duration: number; // seconds of output video
  /** Prepare the scene for output time `t` (seconds). Must render the WebGL frame synchronously or after awaiting. */
  renderAt: (t: number) => Promise<void> | void;
  /** Draw the finished frame (WebGL canvas + overlays) into the 2D context. */
  compose: (ctx: CanvasRenderingContext2D, t: number) => void;
  onProgress: (p: number) => void;
  signal: { cancelled: boolean };
}

export interface ExportResult {
  blob: Blob;
  ext: 'mp4' | 'webm';
  method: 'webcodecs' | 'mediarecorder';
}

const AVC_CODECS = ['avc1.640033', 'avc1.640028', 'avc1.4d0028', 'avc1.42003e', 'avc1.42001f'];

export async function pickWebCodecsConfig(width: number, height: number, fps: number): Promise<VideoEncoderConfig | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return null;
  const bitrate = Math.round(width * height * fps * 0.12);
  for (const codec of AVC_CODECS) {
    const cfg: VideoEncoderConfig = { codec, width, height, bitrate, framerate: fps, avc: { format: 'avc' } };
    try {
      const s = await VideoEncoder.isConfigSupported(cfg);
      if (s.supported) return cfg;
    } catch {
      /* try next */
    }
  }
  return null;
}

export async function exportVideo(o: ExportOptions): Promise<ExportResult | null> {
  const canvas = document.createElement('canvas');
  canvas.width = o.width;
  canvas.height = o.height;
  const ctx = canvas.getContext('2d', { alpha: false })!;
  const frames = Math.ceil(o.duration * o.fps);
  const cfg = await pickWebCodecsConfig(o.width, o.height, o.fps);

  if (cfg) {
    const target = new ArrayBufferTarget();
    const muxer = new Muxer({ target, video: { codec: 'avc', width: o.width, height: o.height, frameRate: o.fps }, fastStart: 'in-memory' });
    let failure: unknown = null;
    const enc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => (failure = e) });
    enc.configure(cfg);
    for (let i = 0; i < frames; i++) {
      if (o.signal.cancelled || failure) break;
      const t = i / o.fps;
      await o.renderAt(t);
      o.compose(ctx, t);
      const vf = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / o.fps), duration: Math.round(1e6 / o.fps) });
      enc.encode(vf, { keyFrame: i % (o.fps * 2) === 0 });
      vf.close();
      while (enc.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 4));
      if (i % 4 === 0) {
        o.onProgress(i / frames);
        // Give the browser a chance to paint the progress UI (rAF), without stalling if rAF is throttled.
        await Promise.race([new Promise((r) => requestAnimationFrame(() => r(null))), new Promise((r) => setTimeout(r, 50))]);
      }
    }
    if (o.signal.cancelled) return enc.close(), null;
    if (failure) throw failure;
    await enc.flush();
    muxer.finalize();
    enc.close();
    o.onProgress(1);
    return { blob: new Blob([target.buffer], { type: 'video/mp4' }), ext: 'mp4', method: 'webcodecs' };
  }

  // ---- MediaRecorder fallback (real time) ----
  if (typeof MediaRecorder === 'undefined' || !canvas.captureStream) throw new Error('This browser cannot record video. Use iOS screen recording as an alternative.');
  const types = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  const mimeType = types.find((t) => MediaRecorder.isTypeSupported(t)) ?? '';
  const stream = canvas.captureStream(o.fps);
  const rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: Math.round(o.width * o.height * o.fps * 0.12) });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const done = new Promise<void>((r) => (rec.onstop = () => r()));
  rec.start(250);
  const t0 = performance.now();
  for (;;) {
    if (o.signal.cancelled) break;
    const t = (performance.now() - t0) / 1000;
    if (t > o.duration) break;
    await o.renderAt(t);
    o.compose(ctx, t);
    o.onProgress(t / o.duration);
    await new Promise((r) => requestAnimationFrame(() => r(null)));
  }
  rec.stop();
  await done;
  if (o.signal.cancelled) return null;
  const type = rec.mimeType || mimeType || 'video/webm';
  return { blob: new Blob(chunks, { type }), ext: type.includes('mp4') ? 'mp4' : 'webm', method: 'mediarecorder' };
}

/** Save or share a finished video. On iPhone the share sheet offers “Save Video” to Photos. */
export async function deliverVideo(blob: Blob, filename: string) {
  const file = new File([blob], filename, { type: blob.type });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (/iPhone|iPad|iPod/.test(navigator.userAgent) && nav.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      return;
    } catch {
      /* user cancelled share: fall through to download */
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
