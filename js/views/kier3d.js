// Wykres 3D „waterfall” dla modułu Kierownik (WebGL, three.js z paczki lokalnej): powierzchnia (jak na wzorcu), wstęgi (kaskada) i słupki 3D.
// Obrót myszą (LPM), przesuwanie (PPM), zoom (kółko), autoobrót, gotowe ujęcia, skala wysokości, podpowiedź po najechaniu, zapis PNG.
// Etykiety osi to elementy HTML przeliczane z kamery (bez dodatkowych klas three.js); wybór punktu – najbliższy w rzucie na ekran.
import { h } from '../ui.js';
import { jet } from '../logic/kierownik.js';

let THREE_P = null;
const three = () => (THREE_P ||= import('../../vendor/three.js'));
const W = 20, HMAX = 8;   // wymiary „pudełka” wykresu (jednostki sceny): szerokość osi X i największa wysokość

/** Interpolacja Catmull-Rom (gładka krzywa przez punkty). */
const cr = (p0, p1, p2, p3, t) => 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
function upsample(grid, ux, uz) {
  const nz = grid.length, nx = grid[0].length, at = (i, k) => grid[Math.max(0, Math.min(nz - 1, i))][Math.max(0, Math.min(nx - 1, k))];
  const X = (nx - 1) * ux + 1, Z = (nz - 1) * uz + 1, out = [];
  for (let zi = 0; zi < Z; zi++) {
    const fz = zi / uz, i = Math.floor(fz), tz = fz - i, row = [];
    for (let xi = 0; xi < X; xi++) {
      const fx = xi / ux, k = Math.floor(fx), tx = fx - k;
      const col = (kk) => (nz > 1 ? cr(at(i - 1, kk), at(i, kk), at(i + 1, kk), at(i + 2, kk), tz) : at(0, kk));
      row.push(Math.max(0, nx > 1 ? cr(col(k - 1), col(k), col(k + 1), col(k + 2), tx) : col(0)));
    }
    out.push(row);
  }
  return out;
}

/**
 * Tworzy wykres w kontenerze. Zwraca { el, update(data, opts), view(preset), rotate(bool), png(), dispose() }.
 * data: { xs[], xLabels[], series:[{label, values[]}], max, unit }. opts: { style:'surface'|'ribbons'|'bars', yScale, smooth, fmt, measureLabel }.
 */
export function createWaterfall({ height = 560 } = {}) {
  const wrap = h('div', { class: 'kr-3d', style: { height: height + 'px' } });
  const labels = h('div', { class: 'kr-3d-labels' }), tip = h('div', { class: 'kr-3d-tip' }), note = h('div', { class: 'kr-3d-note' });
  let T = null, renderer, scene, cam, ctl, group, raf = 0, alive = true, ro = null;
  let st = { data: null, opts: {}, pts: [], lab: [], dirty: true };
  const api = { el: wrap, update, view, rotate, png, dispose, ready: null };
  const cv = h('canvas', { style: { width: '100%', height: '100%', display: 'block' } });
  wrap.append(cv, labels, tip, note);

  const kick = () => { if (!raf && alive) raf = requestAnimationFrame(frame); };
  function frame() {
    raf = 0; if (!alive || !renderer) return;
    if (!wrap.isConnected) return dispose();
    if (ctl.update()) kick();
    renderer.render(scene, cam); placeLabels();
    if (ctl.autoRotate) kick();
  }
  const v3 = () => new T.Vector3();
  function project(x, y, z) { const p = v3(); p.set(x, y, z).project(cam); const r = cv.getBoundingClientRect(); return { sx: (p.x * 0.5 + 0.5) * r.width, sy: (-p.y * 0.5 + 0.5) * r.height, vis: p.z < 1 }; }
  function placeLabels() {
    for (const l of st.lab) { const p = project(l.x, l.y, l.z); l.el.style.transform = `translate(${p.sx}px, ${p.sy}px) translate(${l.dx || -50}%, ${l.dy || -50}%)`; l.el.style.display = p.vis ? '' : 'none'; }
  }

  async function init() {
    T = await three();
    try { renderer = new T.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, preserveDrawingBuffer: true }); } catch { note.textContent = 'Ta karta graficzna nie obsługuje WebGL – wykres 3D niedostępny.'; return false; }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    scene = new T.Scene(); cam = new T.PerspectiveCamera(38, 1, 0.1, 500);
    scene.add(new T.AmbientLight(0xffffff, 0.75)); const hemi = new T.HemisphereLight(0xffffff, 0x445566, 0.9); scene.add(hemi);
    const sun = new T.DirectionalLight(0xffffff, 1.1); sun.position.set(-12, 22, 14); scene.add(sun);
    group = new T.Group(); scene.add(group);
    ctl = new T.OrbitControls(cam, cv); ctl.enableDamping = true; ctl.dampingFactor = 0.12; ctl.autoRotateSpeed = 1.4; ctl.maxPolarAngle = Math.PI * 0.499 + 0.35;
    ctl.addEventListener('change', kick); ctl.addEventListener('start', kick);
    ro = new ResizeObserver(() => { const r = wrap.getBoundingClientRect(); if (!r.width) return; renderer.setSize(r.width, r.height, false); cam.aspect = r.width / r.height; cam.updateProjectionMatrix(); kick(); }); ro.observe(wrap);
    cv.addEventListener('mousemove', onMove); cv.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
    view('iso', false); return true;
  }

  function clearGroup() {
    for (const o of [...group.children]) { group.remove(o); if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }
    for (const l of st.lab) l.el.remove(); st.lab = []; st.pts = [];
  }
  const fmtV = (v) => (st.opts.fmt ? st.opts.fmt(v) : String(Math.round(v * 10) / 10));
  function addLabel(text, x, y, z, cls = '', dx = -50, dy = -50) { const el = h('div', { class: 'kr-3d-l ' + cls }, text); labels.append(el); st.lab.push({ el, x, y, z, dx, dy }); }

  function build() {
    clearGroup(); const d = st.data; if (!d || !d.series.length || !d.xs.length) { note.textContent = 'Brak danych do wykresu.'; note.style.display = ''; kick(); return; }
    note.style.display = 'none';
    const o = st.opts, style = d.series.length < 2 && o.style === 'surface' ? 'ribbons' : o.style || 'surface';
    const nx = d.xs.length, nz = d.series.length, max = Math.max(d.max, 1e-9), yK = HMAX * (o.yScale || 1) / max;
    const D = Math.min(16, Math.max(4, nz * 1.15)), sx = nx > 1 ? W / (nx - 1) : W, sz = nz > 1 ? D / (nz - 1) : D;
    const X = (k) => -W / 2 + k * sx, Z = (i) => -D / 2 + i * sz, col = (v) => jet(Math.sqrt(Math.min(1, v / max)) * 0.0 + Math.min(1, v / max));
    // ---- obszar: wzór „pudełka” (podłoga + ściany z podziałką)
    const grid = [], line = (a, b) => grid.push(...a, ...b), top = HMAX * (o.yScale || 1);
    const ticks = []; const tickN = 5; for (let t = 0; t <= tickN; t++) ticks.push(max * t / tickN);
    const zb = D / 2 + 0.6, xl = -W / 2 - 0.6, xr = W / 2 + 0.6;
    for (const tv of ticks) { const y = tv * yK; line([xl, y, -zb], [xr, y, -zb]); line([xl, y, -zb], [xl, y, zb]); addLabel(fmtV(tv), xl, y, zb, 'y', -110, -50); }
    for (let k = 0; k < nx; k++) { line([X(k), 0, -zb], [X(k), top, -zb]); line([X(k), 0, -zb], [X(k), 0, zb]); }
    for (let i = 0; i < nz; i++) { line([xl, 0, Z(i)], [xr, 0, Z(i)]); line([xl, 0, Z(i)], [xl, top, Z(i)]); }
    const gg = new T.BufferGeometry(); gg.setAttribute('position', new T.BufferAttribute(new Float32Array(grid), 3));
    group.add(new T.LineSegments(gg, new T.LineBasicMaterial({ color: 0x8a93a3, transparent: true, opacity: 0.35 })));
    const every = Math.max(1, Math.ceil(nx / 14));
    for (let k = 0; k < nx; k += every) addLabel(d.xLabels[k], X(k), 0, zb + 0.9, 'x', -50, -10);
    for (let i = 0; i < nz; i++) addLabel(d.series[i].label, xr + 0.9, 0, Z(i), 'z', 0, -50);
    // ---- siatka danych
    st.pts = [];
    const color = (arr, v) => { const c = col(v); arr.push(c[0], c[1], c[2]); };
    const pos = [], clr = [], idx = [];
    const vert = (x, y, z, v) => { pos.push(x, y, z); color(clr, v); return pos.length / 3 - 1; };
    if (style === 'surface') {
      const g0 = d.series.map((s) => s.values), smooth = o.smooth !== false && (nx > 2 || nz > 2), ux = smooth && nx > 1 ? Math.min(6, Math.max(1, Math.ceil(120 / nx))) : 1, uz = smooth && nz > 1 ? Math.min(8, Math.max(1, Math.ceil(60 / nz))) : 1;
      const gr = smooth ? upsample(g0, ux, uz) : g0, GZ = gr.length, GX = gr[0].length;
      for (let i = 0; i < GZ; i++) for (let k = 0; k < GX; k++) { const v = gr[i][k]; vert(-W / 2 + (nx > 1 ? k / (GX - 1) * W : 0), v * yK, -D / 2 + (nz > 1 ? i / (GZ - 1) * D : 0), v); }
      for (let i = 0; i < GZ - 1; i++) for (let k = 0; k < GX - 1; k++) { const a = i * GX + k, b = a + 1, c = a + GX, e = c + 1; idx.push(a, c, b, b, c, e); }
      // krawędzie „pod spodem” (kurtyna z przodu i po bokach), żeby powierzchnia wyglądała jak bryła
      const skirt = (pts) => { const base = pos.length / 3; for (const p of pts) { vert(p[0], p[1], p[2], p[3]); vert(p[0], 0, p[2], p[3]); } for (let j = 0; j < pts.length - 1; j++) { const a = base + 2 * j; idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); } };
      const e = [], f = [], l = [], r = [];
      for (let k = 0; k < GX; k++) { const v0 = gr[0][k], v1 = gr[GZ - 1][k]; e.push([-W / 2 + (nx > 1 ? k / (GX - 1) * W : 0), v0 * yK, -D / 2, v0]); f.push([-W / 2 + (nx > 1 ? k / (GX - 1) * W : 0), v1 * yK, D / 2, v1]); }
      for (let i = 0; i < GZ; i++) { const v0 = gr[i][0], v1 = gr[i][GX - 1], z = -D / 2 + (nz > 1 ? i / (GZ - 1) * D : 0); l.push([-W / 2, v0 * yK, z, v0]); r.push([W / 2, v1 * yK, z, v1]); }
      if (o.skirt) { skirt(e); skirt(f); skirt(l); skirt(r); }
    } else if (style === 'ribbons') {
      const tz = Math.min(sz * 0.7, 1.6);
      d.series.forEach((s, i) => {
        const z0 = Z(i) - tz / 2, z1 = Z(i) + tz / 2, base = pos.length / 3;
        for (let k = 0; k < nx; k++) { const v = s.values[k], x = X(k); vert(x, v * yK, z0, v); vert(x, v * yK, z1, v); vert(x, 0, z1, v); vert(x, 0, z0, v); }
        for (let k = 0; k < nx - 1; k++) { const a = base + 4 * k, b = a + 4; idx.push(a, a + 1, b, b, a + 1, b + 1, a + 1, a + 2, b + 1, b + 1, a + 2, b + 2); }
        if (nx > 0) { const a = base, b = base + 4 * (nx - 1); idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 2, b, b + 1, b + 3, b + 1, b + 2, b + 3); }
      });
    } else {
      const bw = Math.min(sx * 0.72, 1.4), bd = Math.min(sz * 0.72, 1.4);
      d.series.forEach((s, i) => s.values.forEach((v, k) => {
        if (!(v > 0)) return; const x0 = X(k) - bw / 2, x1 = X(k) + bw / 2, z0 = Z(i) - bd / 2, z1 = Z(i) + bd / 2, y = v * yK;
        const q = (a, b, c, e) => { const base = pos.length / 3; for (const p of [a, b, c, e]) vert(p[0], p[1], p[2], v); idx.push(base, base + 1, base + 2, base, base + 2, base + 3); };
        q([x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0]); q([x0, 0, z1], [x1, 0, z1], [x1, y, z1], [x0, y, z1]); q([x1, 0, z0], [x0, 0, z0], [x0, y, z0], [x1, y, z0]);
        q([x0, 0, z0], [x0, 0, z1], [x0, y, z1], [x0, y, z0]); q([x1, 0, z1], [x1, 0, z0], [x1, y, z0], [x1, y, z1]);
      }));
    }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('color', new T.BufferAttribute(new Float32Array(clr), 3)); g.setIndex(idx); g.computeVertexNormals();
    group.add(new T.Mesh(g, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.05, side: T.DoubleSide })));
    d.series.forEach((s, i) => s.values.forEach((v, k) => st.pts.push({ x: X(k), y: v * yK, z: Z(i), text: `${s.label} · ${d.xLabels[k]}: ${fmtV(v)}${d.unit && d.unit !== 'h' ? ' ' + d.unit : d.unit === 'h' ? ' h' : ''}` })));
    kick();
  }
  function onMove(e) {
    const r = cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top; let best = null, bd = 22 * 22;
    for (const p of st.pts) { const q = project(p.x, p.y, p.z); if (!q.vis) continue; const dd = (q.sx - mx) ** 2 + (q.sy - my) ** 2; if (dd < bd) { bd = dd; best = { p, q }; } }
    if (!best) { tip.style.display = 'none'; return; }
    tip.textContent = best.p.text; tip.style.display = 'block'; tip.style.left = Math.min(r.width - 220, best.q.sx + 12) + 'px'; tip.style.top = Math.max(0, best.q.sy - 30) + 'px';
  }
  function update(data, opts = {}) { st.data = data; st.opts = opts; if (T && renderer) build(); }
  function view(preset, animate = true) {
    if (!cam) return; const d = st.data ? Math.max(8, Math.min(16, st.data.series.length * 1.15)) : 8;
    const P = { iso: [W * 0.78, HMAX * 1.7, d * 1.7 + 17], front: [0, HMAX * 0.8, d * 1.4 + 33], top: [0.01, 46, 0.01], side: [W * 1.5 + 14, HMAX * 0.9, 0.01], back: [-W * 0.78, HMAX * 1.7, -(d * 1.7 + 17)] }[preset] || [W * 0.62, HMAX * 1.5, 30];
    cam.position.set(P[0], P[1], P[2]); ctl.target.set(0, HMAX * 0.3, 0); ctl.update(); kick(); void animate;
  }
  function rotate(on) { if (ctl) { ctl.autoRotate = !!on; kick(); } }
  function png() { if (!renderer) return null; renderer.render(scene, cam); return cv.toDataURL('image/png'); }
  function dispose() { alive = false; if (ro) ro.disconnect(); if (ctl) ctl.dispose(); if (group) clearGroup(); if (renderer) renderer.dispose(); }
  api.ready = init().then((ok) => { if (!ok) return false; if (st.data) build(); return true; });
  return api;
}
