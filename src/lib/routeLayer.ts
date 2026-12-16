import * as THREE from 'three';
import type { GlobeInstance } from 'globe.gl';
import type { PlaneIcon, VizSettings } from '../types';
import { legPoint, type FrameState, type Timeline } from './animation';

/**
 * Three.js layer drawn inside the globe.gl scene: progressively drawn routes and the moving vehicle.
 * Route geometry is precomputed; each frame only changes draw ranges, the vehicle transform and its scale.
 */
const SEGMENTS = 120;
const RADIAL = 6;

function planeShape(icon: PlaneIcon): THREE.Shape {
  const s = new THREE.Shape();
  if (icon === 'airliner') {
    // Top view of an airliner, nose pointing +Y, length 2 units.
    const pts: [number, number][] = [
      [0, 1], [0.08, 0.86], [0.09, 0.25], [0.95, -0.1], [0.95, -0.2], [0.09, -0.05], [0.07, -0.62], [0.34, -0.82], [0.34, -0.9], [0, -0.82],
    ];
    s.moveTo(0, 1);
    for (const [x, y] of pts.slice(1)) s.lineTo(x, y);
    for (const [x, y] of pts.slice(1, -1).reverse()) s.lineTo(-x, y);
    s.lineTo(0, 1);
  } else if (icon === 'jet') {
    s.moveTo(0, 1); s.lineTo(0.12, 0.3); s.lineTo(0.7, -0.55); s.lineTo(0.7, -0.7); s.lineTo(0.12, -0.5); s.lineTo(0.25, -0.85);
    s.lineTo(-0.25, -0.85); s.lineTo(-0.12, -0.5); s.lineTo(-0.7, -0.7); s.lineTo(-0.7, -0.55); s.lineTo(-0.12, 0.3); s.lineTo(0, 1);
  } else {
    // paper plane
    s.moveTo(0, 1); s.lineTo(0.62, -0.85); s.lineTo(0, -0.45); s.lineTo(-0.62, -0.85); s.lineTo(0, 1);
  }
  return s;
}

function glowTexture(color: string) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, color);
  grd.addColorStop(0.25, color);
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface LegObj {
  group: THREE.Group;
  meshes: { obj: THREE.Mesh | THREE.Line; perSeg: number }[];
}

export class RouteLayer {
  root = new THREE.Group();
  private legs: LegObj[] = [];
  private vehicle = new THREE.Group();
  private planeMesh: THREE.Mesh | null = null;
  private dot: THREE.Sprite;
  private disposables: { dispose(): void }[] = [];

  constructor(private globe: GlobeInstance, private tl: Timeline, viz: VizSettings, routeColor: string) {
    globe.scene().add(this.root);
    const color = new THREE.Color(routeColor);
    const width = viz.routeWidth;
    for (const leg of tl.legs) {
      const group = new THREE.Group();
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= SEGMENTS; i++) {
        const p = legPoint(leg, i / SEGMENTS, viz);
        const c = globe.getCoords(p.lat, p.lon, p.alt);
        pts.push(new THREE.Vector3(c.x, c.y, c.z));
      }
      const meshes: LegObj['meshes'] = [];
      const ground = leg.mode !== 'plane';
      if (viz.routeStyle === 'dashed' || ground) {
        const geo = new THREE.BufferGeometry().setFromPoints(pts);
        const mat = new THREE.LineDashedMaterial({ color, dashSize: ground ? 0.8 : 1.6, gapSize: 0.9, transparent: true, opacity: 0.95 });
        const line = new THREE.Line(geo, mat);
        line.computeLineDistances();
        group.add(line);
        meshes.push({ obj: line, perSeg: 1 });
        this.disposables.push(geo, mat);
      }
      if (!ground && viz.routeStyle !== 'dashed') {
        const curve = new THREE.CatmullRomCurve3(pts);
        const geo = new THREE.TubeGeometry(curve, SEGMENTS, width, RADIAL, false);
        const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95 });
        const tube = new THREE.Mesh(geo, mat);
        group.add(tube);
        meshes.push({ obj: tube, perSeg: RADIAL * 6 });
        this.disposables.push(geo, mat);
        if (viz.routeStyle === 'glow') {
          const g2 = new THREE.TubeGeometry(curve, SEGMENTS, width * 2.6, RADIAL, false);
          const m2 = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false });
          const glow = new THREE.Mesh(g2, m2);
          group.add(glow);
          meshes.push({ obj: glow, perSeg: RADIAL * 6 });
          this.disposables.push(g2, m2);
        }
      }
      this.root.add(group);
      this.legs.push({ group, meshes });
    }

    // Vehicle
    const planeColor = new THREE.Color(viz.planeColor);
    if (viz.planeIcon !== 'comet') {
      const geo = new THREE.ShapeGeometry(planeShape(viz.planeIcon));
      const mat = new THREE.MeshBasicMaterial({ color: planeColor, side: THREE.DoubleSide });
      this.planeMesh = new THREE.Mesh(geo, mat);
      this.vehicle.add(this.planeMesh);
      this.disposables.push(geo, mat);
    }
    const tex = glowTexture(viz.planeIcon === 'comet' ? viz.planeColor : routeColor);
    const smat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.dot = new THREE.Sprite(smat);
    this.vehicle.add(this.dot);
    this.disposables.push(tex, smat);
    this.vehicle.visible = false;
    this.root.add(this.vehicle);
  }

  update(f: FrameState, showAll: boolean) {
    this.legs.forEach((l, i) => {
      let p = 0;
      if (showAll) p = 1;
      else if (i < f.legIdx) p = 1;
      else if (i === f.legIdx) p = f.legP;
      l.group.visible = p > 0.001;
      const n = Math.floor(p * SEGMENTS);
      for (const m of l.meshes) {
        const geo = m.obj.geometry as THREE.BufferGeometry;
        if (m.perSeg === 1) geo.setDrawRange(0, n + 1);
        else geo.setDrawRange(0, n * m.perSeg);
      }
    });

    const cam = this.globe.camera();
    if (f.plane) {
      const { lat, lon, alt, ahead } = f.plane;
      const pos = this.globe.getCoords(lat, lon, alt + 0.01);
      const nxt = this.globe.getCoords(ahead.lat, ahead.lon, ahead.alt + 0.01);
      const p = new THREE.Vector3(pos.x, pos.y, pos.z);
      const up = p.clone().normalize();
      const fwd = new THREE.Vector3(nxt.x - pos.x, nxt.y - pos.y, nxt.z - pos.z);
      fwd.sub(up.clone().multiplyScalar(fwd.dot(up)));
      if (fwd.lengthSq() < 1e-10) fwd.set(0, 1, 0);
      fwd.normalize();
      const side = new THREE.Vector3().crossVectors(fwd, up).normalize();
      const m = new THREE.Matrix4().makeBasis(side, fwd, up);
      // Scale the vehicle with camera distance so it stays readable at every zoom level.
      const dist = cam.position.distanceTo(p);
      const s = Math.max(0.8, dist * 0.022);
      this.vehicle.position.copy(p);
      this.vehicle.quaternion.setFromRotationMatrix(m);
      this.vehicle.scale.setScalar(s);
      const ground = this.tl.legs[f.legIdx]?.mode !== 'plane';
      if (this.planeMesh) this.planeMesh.visible = !ground;
      this.dot.scale.setScalar(ground || !this.planeMesh ? 1.6 : 2.6);
      this.dot.material.opacity = ground || !this.planeMesh ? 1 : 0.35;
      this.vehicle.visible = true;
    } else this.vehicle.visible = false;
  }

  dispose() {
    this.globe.scene().remove(this.root);
    this.disposables.forEach((d) => d.dispose());
  }
}
