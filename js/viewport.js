// Interactive editor viewport: orbit / plan / look-through-camera, selection, gizmos.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { applyToThree } from './camera.js';
import { aspectValue } from './lens.js';

export class Viewport {
  constructor(container, world, hooks = {}) {
    this.el = container; this.world = world; this.hooks = hooks;
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.25;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);
    this.persp = new THREE.PerspectiveCamera(50, 1, 0.05, 2000);
    this.persp.position.set(8, 9, 12);
    this.ortho = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 500);
    this.ortho.position.set(0, 100, 0); this.ortho.up.set(0, 0, -1); this.ortho.lookAt(0, 0, 0);
    this.shotCam = new THREE.PerspectiveCamera();
    this.mode = 'orbit';
    this.controls = new OrbitControls(this.persp, this.renderer.domElement);
    this.controls.enableDamping = true; this.controls.target.set(0, 1, 0);
    this.orthoControls = new OrbitControls(this.ortho, this.renderer.domElement);
    this.orthoControls.enableRotate = false; this.orthoControls.screenSpacePanning = true; this.orthoControls.enabled = false;
    this.tc = new TransformControls(this.persp, this.renderer.domElement);
    this.tc.setSpace('world'); this.tc.showY = false; this.tc.setSize(0.9);
    this.tc.addEventListener('dragging-changed', e => { this.controls.enabled = !e.value && this.mode === 'orbit'; this.orthoControls.enabled = !e.value && this.mode === 'top'; });
    this.tc.addEventListener('objectChange', () => this.hooks.onTransform && this.hooks.onTransform(this.tc.object));
    this.tcHelper = this.tc.getHelper ? this.tc.getHelper() : this.tc;
    this.tcHelper.userData.isHelper = true;
    world.scene.add(this.tcHelper);
    this.gizmos = new THREE.Group(); this.gizmos.userData.isHelper = true; world.helperGroup.add(this.gizmos);
    this.grid = new THREE.GridHelper(60, 60, '#4a5260', '#2e343d'); this.grid.position.y = 0.002; this.grid.userData.isHelper = true; world.helperGroup.add(this.grid);
    this.selected = null;
    this.activeCam = null; // camera data when in 'camera' mode
    this.overlay = document.createElement('div'); this.overlay.className = 'vp-overlay'; container.appendChild(this.overlay);
    this.ray = new THREE.Raycaster();
    this._bindPointer();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(container);
    this.resize();
    this._loop = this._loop.bind(this); this.running = true; requestAnimationFrame(this._loop);
  }

  dispose() { this.running = false; this.ro.disconnect(); this.tc.detach(); this.tc.dispose(); this.controls.dispose(); this.orthoControls.dispose(); this.renderer.dispose(); this.renderer.domElement.remove(); this.overlay.remove(); this.world.scene.remove(this.tcHelper); this.world.helperGroup.remove(this.gizmos); this.world.helperGroup.remove(this.grid); }

  resize() {
    const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1;
    this.renderer.setSize(w, h);
    this.persp.aspect = w / h; this.persp.updateProjectionMatrix();
    this.fitOrtho();
    this.updateOverlay();
  }
  frameLocation() {
    const loc = this.world.loc; if (!loc) return;
    const { w, d, h } = loc.dims;
    this.persp.position.set(w * 0.75, Math.max(w, d) * (loc.kind === 'exterior' ? 0.9 : 1.15) + h * 0.3, d * 1.05);
    this.controls.target.set(0, loc.kind === 'exterior' ? 1 : 0.6, 0); this.controls.update();
  }
  fitOrtho() {
    const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1;
    const loc = this.world.loc; const S = loc ? Math.max(loc.dims.w, loc.dims.d) * 0.62 + 1 : 10;
    const a = w / h;
    const z = this.ortho.zoom;
    if (a > 1) { this.ortho.left = -S * a; this.ortho.right = S * a; this.ortho.top = S; this.ortho.bottom = -S; }
    else { this.ortho.left = -S; this.ortho.right = S; this.ortho.top = S / a; this.ortho.bottom = -S / a; }
    this.ortho.zoom = z; this.ortho.updateProjectionMatrix();
  }

  setMode(mode, camData) {
    this.mode = mode; this.activeCam = camData || null;
    this.controls.enabled = mode === 'orbit';
    this.orthoControls.enabled = mode === 'top';
    this.tc.camera = mode === 'top' ? this.ortho : this.persp;
    if (this.world.ceiling) this.world.ceiling.visible = mode === 'camera';
    this.gizmos.visible = mode !== 'camera';
    this.grid.visible = mode !== 'camera';
    if (mode === 'camera') this.tc.detach();
    else if (this.selected && this.editable(this.selected)) this.tc.attach(this.selected);
    this.updateOverlay();
  }
  editable(o) { return this.hooks.canEdit ? this.hooks.canEdit(o) : true; }

  currentCamera() {
    if (this.mode === 'top') return this.ortho;
    if (this.mode === 'camera' && this.activeCam) return this.shotCam;
    return this.persp;
  }

  select(obj) {
    this.selected = obj;
    if (obj && this.mode !== 'camera' && this.editable(obj)) this.tc.attach(obj); else this.tc.detach();
    this.drawGizmos();
  }
  setTransformMode(m) { this.tc.setMode(m); this.tc.showX = m !== 'rotate'; this.tc.showZ = m !== 'rotate'; this.tc.showY = m === 'rotate'; }

  _bindPointer() {
    const dom = this.renderer.domElement;
    let down = null, pinch = null;
    const pts = new Map();
    dom.addEventListener('pointerdown', e => {
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      down = { x: e.clientX, y: e.clientY, t: performance.now(), cam: this.activeCam ? { ...this.activeCam } : null };
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), cam: this.activeCam ? { ...this.activeCam } : null }; }
      if (this.mode === 'camera') dom.setPointerCapture(e.pointerId);
    });
    dom.addEventListener('pointermove', e => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.mode !== 'camera' || !this.activeCam || !down) return;
      const c = this.activeCam;
      if (pts.size === 2 && pinch && pinch.cam) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const k = (d - pinch.d) / 120;
        const y = c.yaw * Math.PI / 180;
        c.x = pinch.cam.x - Math.sin(y) * k; c.z = pinch.cam.z - Math.cos(y) * k;
        this.hooks.onCamDrag && this.hooks.onCamDrag(c);
        return;
      }
      if (!down.cam) return;
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      const fovScale = 0.12 * (35 / c.focal) * 2.2;
      if (e.shiftKey || e.buttons === 2) { // truck / pedestal
        const y = c.yaw * Math.PI / 180;
        c.x = down.cam.x - (Math.cos(y) * dx) / 120; c.z = down.cam.z + (Math.sin(y) * dx) / 120; c.y = Math.max(0.05, down.cam.y + dy / 120);
      } else {
        c.yaw = down.cam.yaw + dx * fovScale; c.pitch = Math.max(-89, Math.min(89, down.cam.pitch + dy * fovScale));
      }
      this.hooks.onCamDrag && this.hooks.onCamDrag(c);
    });
    const up = e => {
      const wasTap = down && pts.size === 1 && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6 && performance.now() - down.t < 400;
      pts.delete(e.pointerId); if (pts.size < 2) pinch = null;
      if (wasTap && !this.tc.dragging) this._tap(e);
      if (pts.size === 0) down = null;
    };
    dom.addEventListener('pointerup', up); dom.addEventListener('pointercancel', up);
    dom.addEventListener('contextmenu', e => e.preventDefault());
    dom.addEventListener('wheel', e => {
      if (this.mode !== 'camera' || !this.activeCam) return;
      e.preventDefault();
      const c = this.activeCam;
      if (e.altKey) { c.focal = Math.max(10, Math.min(300, c.focal * (e.deltaY > 0 ? 0.95 : 1.05))); }
      else { const y = c.yaw * Math.PI / 180, k = -e.deltaY / 400; c.x -= Math.sin(y) * k; c.z -= Math.cos(y) * k; }
      this.hooks.onCamDrag && this.hooks.onCamDrag(c);
    }, { passive: false });
  }

  _tap(e) {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    const cam = this.currentCamera();
    this.ray.setFromCamera(ndc, cam);
    // place mode: tap floor to move selected
    if (this.hooks.placeMode && this.hooks.placeMode()) {
      const p = new THREE.Vector3();
      if (this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), p)) this.hooks.onPlace && this.hooks.onPlace(p);
      return;
    }
    const gizHits = this.ray.intersectObjects(this.gizmos.children, true).filter(h => h.object.userData.camId);
    if (gizHits.length) { this.hooks.onPickCamera && this.hooks.onPickCamera(gizHits[0].object.userData.camId); return; }
    const hits = this.ray.intersectObjects(this.world.pickables(), false);
    const owner = hits.length ? hits[0].object.userData.owner : null;
    this.hooks.onPick && this.hooks.onPick(owner || null);
  }

  // Camera frusta, 180° line, movement paths.
  drawGizmos(extra = {}) {
    const g = this.gizmos;
    while (g.children.length) { const c = g.children.pop(); c.traverse(o => { o.geometry && o.geometry.dispose(); o.material && o.material.dispose && o.material.dispose(); }); }
    const cams = extra.cameras ?? this._lastCams ?? []; this._lastCams = cams;
    const activeId = extra.activeCamId ?? this._activeCamId; this._activeCamId = activeId;
    for (const c of cams) {
      const pc = applyToThree(c, new THREE.PerspectiveCamera());
      pc.far = Math.max(1.5, Math.min(c.focusDist || 3, 6));
      pc.updateProjectionMatrix();
      const h = new THREE.CameraHelper(pc);
      h.setColors && h.setColors(new THREE.Color(c.color), new THREE.Color(c.color), new THREE.Color(c.color), new THREE.Color(c.color), new THREE.Color(c.color));
      h.material.linewidth = 2; h.material.transparent = true; h.material.opacity = c.id === activeId ? 1 : 0.55;
      h.update(); g.add(h);
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.18, 0.35), new THREE.MeshBasicMaterial({ color: c.color }));
      body.position.set(c.x, c.y, c.z); body.rotation.order = 'YXZ'; body.rotation.set(c.pitch * Math.PI / 180, c.yaw * Math.PI / 180, (c.roll || 0) * Math.PI / 180);
      body.userData.camId = c.id; g.add(body);
      const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, c.y, 4), new THREE.MeshBasicMaterial({ color: c.color, transparent: true, opacity: 0.5 }));
      stand.position.set(c.x, c.y / 2, c.z); g.add(stand);
    }
    const axis = extra.axis ?? this._axis; this._axis = axis;
    if (axis) {
      const a = new THREE.Vector3(axis.a.x, 0.03, axis.a.z), b = new THREE.Vector3(axis.b.x, 0.03, axis.b.z);
      const dir = b.clone().sub(a).normalize();
      const p1 = a.clone().add(dir.clone().multiplyScalar(-25)), p2 = b.clone().add(dir.clone().multiplyScalar(25));
      const geo = new THREE.BufferGeometry().setFromPoints([p1, p2]);
      const line = new THREE.Line(geo, new THREE.LineDashedMaterial({ color: '#ff4081', dashSize: 0.3, gapSize: 0.2 }));
      line.computeLineDistances(); g.add(line);
    }
    const paths = extra.paths ?? this._paths ?? []; this._paths = paths;
    for (const p of paths) {
      const geo = new THREE.BufferGeometry().setFromPoints(p.pts.map(q => new THREE.Vector3(q.x, (q.y ?? 0) + 0.04, q.z)));
      g.add(new THREE.Line(geo, new THREE.LineBasicMaterial({ color: p.color || '#ffffff' })));
      const end = p.pts[p.pts.length - 1];
      const m = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.3, 8), new THREE.MeshBasicMaterial({ color: p.color || '#fff' }));
      const prev = p.pts[p.pts.length - 2] || p.pts[0];
      m.position.set(end.x, (end.y ?? 0) + 0.1, end.z);
      m.rotation.order = 'YXZ'; m.rotation.set(Math.PI / 2, Math.atan2(end.x - prev.x, end.z - prev.z), 0);
      g.add(m);
    }
    if (this.selected) {
      const box = new THREE.BoxHelper(this.selected, '#ffd54f'); box.userData.isHelper = true; g.add(box);
    }
  }

  updateOverlay() {
    const o = this.overlay;
    if (this.mode !== 'camera' || !this.activeCam) { o.style.display = 'none'; return; }
    o.style.display = 'block';
    const W = this.el.clientWidth, H = this.el.clientHeight;
    const a = aspectValue(this.activeCam.aspect);
    let fw = W, fh = W / a; if (fh > H) { fh = H; fw = H * a; }
    const x = (W - fw) / 2, y = (H - fh) / 2;
    o.innerHTML = `<div class="mask" style="left:0;top:0;width:${W}px;height:${y}px"></div><div class="mask" style="left:0;top:${y + fh}px;width:${W}px;height:${H - y - fh}px"></div><div class="mask" style="left:0;top:${y}px;width:${x}px;height:${fh}px"></div><div class="mask" style="left:${x + fw}px;top:${y}px;width:${W - x - fw}px;height:${fh}px"></div>
      <div class="frame" style="left:${x}px;top:${y}px;width:${fw}px;height:${fh}px"><i style="left:33.33%"></i><i style="left:66.66%"></i><b style="top:33.33%"></b><b style="top:66.66%"></b></div>
      <div class="hud">${this.activeCam.name} · ${Math.round(this.activeCam.focal)}mm · f/${this.activeCam.fstop} · ${this.activeCam.y.toFixed(2)}m · ${this.activeCam.aspect}</div>`;
    this._frame = { fw, fh };
  }

  _loop() {
    if (!this.running) return;
    requestAnimationFrame(this._loop);
    if (this.mode === 'orbit') this.controls.update();
    if (this.mode === 'top') this.orthoControls.update();
    let cam = this.currentCamera();
    // cutaway: in orbit/plan views hide walls standing between the viewer and the room
    const loc = this.world.loc;
    if (this.world.ceiling) this.world.ceiling.visible = this.mode === 'camera';
    if (loc && loc.kind !== 'exterior') {
      const p = cam.position, hw = loc.dims.w / 2, hd = loc.dims.d / 2;
      for (const g of this.world.locGroup.children) {
        const s = g.userData.wallSide; if (!s) continue;
        g.visible = this.mode === 'camera' || !((s === 'N' && p.z < -hd) || (s === 'S' && p.z > hd) || (s === 'W' && p.x < -hw) || (s === 'E' && p.x > hw));
      }
    }
    if (this.mode === 'camera' && this.activeCam) {
      const W = this.el.clientWidth, H = this.el.clientHeight;
      applyToThree(this.activeCam, this.shotCam, W / H);
      // keep vertical FOV of the sensor frame inside the letterbox
      const a = aspectValue(this.activeCam.aspect);
      let fh = W / a; if (fh > H) fh = H;
      const vf = this.shotCam.fov * Math.PI / 180;
      this.shotCam.fov = 2 * Math.atan(Math.tan(vf / 2) * (H / fh)) * 180 / Math.PI;
      this.shotCam.updateProjectionMatrix();
      if (this._hudCam !== JSON.stringify(this.activeCam)) { this._hudCam = JSON.stringify(this.activeCam); this.updateOverlay(); }
    }
    this.renderer.render(this.world.scene, cam);
  }
}
