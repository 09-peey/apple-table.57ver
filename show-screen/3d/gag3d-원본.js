// 3D 테마: 예전 3D 개그 시연을 발표회 화면 안으로 옮김
// - 시계는 항상 사과들보다 앞(카메라 쪽). 사과·바구니는 시계 뒤 공간에서만 움직이고, 시계 뒷면을 때리면 시계가 휘청
// - 사과끼리(바구니 포함) 닿으면 튕김
import * as THREE from 'three';
import { FontLoader } from 'three/examples/jsm/loaders/FontLoader.js';
import { TextGeometry } from 'three/examples/jsm/geometries/TextGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import fontJson from 'three/examples/fonts/helvetiker_bold.typeface.json';

let renderer, scene, camera, container, running = false, paused = false, raf = 0, dateEl;
const W = 1920, H = 1080;
let apples = [], basket, bk, clockMesh = null, cbox = null, lastHM = '', disco = [], sparks, clk;
const cr = { z: 0, vz: 0, rx: 0, vrx: 0, rz: 0, vrz: 0, ry: 0, vry: 0 };
let mode = 'lock';
const grabs = new Map(); // pointerId → {o, z, ox, oy, hist}
const ray = new THREE.Raycaster();
const CY = 2.7, ZBACK = -10;
const font = new FontLoader().parse(fontJson);

function makeApple() {
  const pts = [];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40, a = t * Math.PI;
    const r = Math.sin(a) * (1 + 0.12 * Math.sin(a * 2)) * (1 - 0.18 * Math.pow(Math.cos(a), 8));
    const y = -Math.cos(a) * 0.95;
    pts.push(new THREE.Vector2(Math.max(0.001, r), y - (t > 0.96 ? (t - 0.96) * 3 : 0) + (t < 0.04 ? (0.04 - t) * 3 : 0)));
  }
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.LatheGeometry(pts, 64),
    new THREE.MeshPhysicalMaterial({ color: '#d4141c', roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.05, sheen: 0.6, sheenColor: '#ff9a9a' }));
  body.castShadow = true; g.add(body);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.06, 0.5, 12), new THREE.MeshStandardMaterial({ color: '#5a3a1c', roughness: 0.9 }));
  stem.position.y = 0.95; stem.rotation.z = 0.2; stem.castShadow = true; g.add(stem);
  const leafShape = new THREE.Shape(); leafShape.moveTo(0, 0); leafShape.quadraticCurveTo(0.35, 0.3, 0.8, 0); leafShape.quadraticCurveTo(0.35, -0.3, 0, 0);
  const leaf = new THREE.Mesh(new THREE.ExtrudeGeometry(leafShape, { depth: 0.02, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02 }),
    new THREE.MeshPhysicalMaterial({ color: '#3fa34d', roughness: 0.35, clearcoat: 0.6 }));
  leaf.position.set(0.05, 1.08, 0); leaf.rotation.set(0.3, 0.4, 0.35); leaf.castShadow = true; g.add(leaf);
  return g;
}
function makeBasket() {
  const g = new THREE.Group();
  const wood = new THREE.MeshPhysicalMaterial({ color: '#d9a066', roughness: 0.45, clearcoat: 0.8, clearcoatRoughness: 0.2, side: THREE.DoubleSide });
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.0, 1.1, 32, 1, true), wood); bowl.castShadow = true; g.add(bowl);
  const bottom = new THREE.Mesh(new THREE.CircleGeometry(1.0, 32), wood); bottom.rotation.x = Math.PI / 2; bottom.position.y = -0.55; g.add(bottom);
  for (let i = 0; i < 4; i++) { const ring = new THREE.Mesh(new THREE.TorusGeometry(1.0 + i * 0.13, 0.05, 8, 40), new THREE.MeshStandardMaterial({ color: '#a8733f', roughness: 0.6 }));
    ring.rotation.x = Math.PI / 2; ring.position.y = -0.5 + i * 0.33; g.add(ring); }
  const handle = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.09, 12, 40, Math.PI), new THREE.MeshPhysicalMaterial({ color: '#a8733f', roughness: 0.3, clearcoat: 1 }));
  handle.position.y = 0.55; handle.castShadow = true; g.add(handle);
  return g;
}
const chromeMat = () => new THREE.MeshPhysicalMaterial({ color: '#ffd0e6', metalness: 1, roughness: 0.08, clearcoat: 1, iridescence: 1, iridescenceIOR: 1.6 });
let chrome;
function makeClock() {
  const d = new Date(); const hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  if (hm === lastHM) return; lastHM = hm;
  if (clockMesh) { scene.remove(clockMesh); clockMesh.geometry.dispose(); }
  const g = new TextGeometry(hm, { font, size: 2.6, height: 0.9, curveSegments: 12, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.08, bevelSegments: 6 });
  g.center(); g.computeBoundingBox(); cbox = g.boundingBox.max.clone();
  clockMesh = new THREE.Mesh(g, chrome); clockMesh.position.y = CY; clockMesh.castShadow = true; scene.add(clockMesh);
}
const DAYS = ['일', '월', '화', '수', '목', '금', '토'];
function tickDate() { const d = new Date(); if (dateEl) dateEl.textContent = `${d.getMonth() + 1}월 ${d.getDate()}일 ${DAYS[d.getDay()]}요일`; makeClock(); }
function walls(z) { const h = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * (camera.position.z - z); return { W: h * camera.aspect, H: h }; }
// 시계 뒷면 평면: 시계가 기울어도 사과가 앞으로 나오지 않게 여유를 둠
function zLimit(r) { return mode === 'home' ? -5 - r : cr.z - (cbox ? cbox.z : 0.6) - 0.9 - r; } // 홈에서는 사과를 멀리 뒤로 (앱 칸을 가리지 않게)
function move(o, v, r, dt, k) {
  const p = o.position;
  { const sp = Math.hypot(v.vx, v.vy); if (sp > 3.2) { const k = Math.pow(0.6, dt); v.vx *= k; v.vy *= k; } }
  p.x += v.vx * dt; p.y += v.vy * dt; p.z += v.vz * dt;
  if (p.z < ZBACK + r) { p.z = ZBACK + r; v.vz = Math.abs(v.vz); }
  const zl = zLimit(r);
  if (mode === 'home' && p.z > zl + 0.05) { p.z += (zl - p.z) * Math.min(1, dt * 2.5); v.vz = -Math.abs(v.vz) * 0.5; }
  else if (p.z > zl) {
    p.z = zl;
    const hit = mode === 'lock' && cbox && Math.abs(p.x) < cbox.x + r * 0.6 && Math.abs(p.y - CY) < cbox.y + r * 0.6;
    if (hit && v.vz > 0) { // 시계 뒷면을 때림 → 시계가 앞으로 밀리며 휘청
      cr.vz += 2.2 * k; cr.vrx += (p.y > CY ? -1 : 1) * 2.4 * k; cr.vrz += (p.x > 0 ? -1 : 1) * 1.6 * k;
    }
    v.vz = -Math.abs(v.vz);
  }
  const { W: ww, H: hh } = walls(p.z);
  if (p.x < -ww + r) { p.x = -ww + r; v.vx = Math.abs(v.vx); } if (p.x > ww - r) { p.x = ww - r; v.vx = -Math.abs(v.vx); }
  if (p.y < -hh + r) { p.y = -hh + r; v.vy = Math.abs(v.vy); } if (p.y > hh - r) { p.y = hh - r; v.vy = -Math.abs(v.vy); }
}
function collide(list) { // 사과끼리(바구니 포함) 공처럼 튕김
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j], pa = a.m.position, pb = b.m.position;
    const dx = pb.x - pa.x, dy = pb.y - pa.y, dz = pb.z - pa.z, d = Math.hypot(dx, dy, dz), mn = a.r + b.r;
    if (!(d < mn && d > 0)) continue;
    const nx = dx / d, ny = dy / d, nz = dz / d, ov = mn - d, ma = a.held ? 1e9 : a.r ** 3, mb = b.held ? 1e9 : b.r ** 3, tm = ma + mb;
    pa.x -= nx * ov * mb / tm; pa.y -= ny * ov * mb / tm; pa.z -= nz * ov * mb / tm; pb.x += nx * ov * ma / tm; pb.y += ny * ov * ma / tm; pb.z += nz * ov * ma / tm;
    const rv = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny + (b.vz - a.vz) * nz; if (rv >= 0) continue;
    const k = 2 * rv / (ma + mb);
    if (!a.held) { a.vx += k * mb * nx; a.vy += k * mb * ny; a.vz += k * mb * nz; }
    if (!b.held) { b.vx -= k * ma * nx; b.vy -= k * ma * ny; b.vz -= k * ma * nz; }
  }
}
function spring(o, key, vk, dt) { o[vk] += -o[key] * 40 * dt; o[vk] *= Math.pow(0.05, dt); o[key] += o[vk] * dt; }
function init() {
  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(1); renderer.setSize(W, H);
  renderer.domElement.style.width = W + 'px'; renderer.domElement.style.height = H + 'px';
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  scene = new THREE.Scene(); scene.background = new THREE.Color('#FFF7EE');
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  camera = new THREE.PerspectiveCamera(35, W / H, 0.1, 100); camera.position.set(0, 0, 20);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 50), new THREE.ShadowMaterial({ opacity: 0.25 }));
  floor.position.z = ZBACK - 1.5; floor.receiveShadow = true; scene.add(floor);
  scene.add(new THREE.AmbientLight('#ffffff', 0.4));
  const key = new THREE.DirectionalLight('#fff3e0', 2.2); key.position.set(6, 8, 14); key.castShadow = true; key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -22, right: 22, top: 15, bottom: -15, far: 70 }); scene.add(key);
  ['#ff7ab6', '#7ad7ff', '#b78cff'].forEach(c => { const l = new THREE.PointLight(c, 60, 30); scene.add(l); disco.push(l); });
  chrome = chromeMat();
  apples = [[1.6, -3, -1], [0.9, 4, 2], [0.9, -6, 2.5]].map(([s, x, y], i) => {
    const m = makeApple(); m.scale.setScalar(s); m.position.set(x, y, -5); scene.add(m);
    return { m, r: s * 0.95, vx: (i % 2 ? -1 : 1) * 2.6, vy: (i === 2 ? -1 : 1) * 2.6, vz: (i === 1 ? -1 : 1) * 1.8 };
  });
  basket = makeBasket(); basket.position.set(-7, 3.5, -6); scene.add(basket);
  bk = { m: basket, r: 1.5, vx: 2.1, vy: -1.7, vz: 1.4 };
  const sparkG = new THREE.BufferGeometry(); const N = 300, sp = new Float32Array(N * 3);
  for (let i = 0; i < N * 3; i++) sp[i] = (Math.random() - .5) * [30, 18, 6][i % 3];
  sparkG.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  sparks = new THREE.Points(sparkG, new THREE.PointsMaterial({ color: '#ffffff', size: 0.08, transparent: true, opacity: 0.9 }));
  scene.add(sparks);
  camera.updateMatrixWorld(); // 첫 그림 전이라 카메라 위치가 아직 반영 안 됨 → 틀 자리 계산 전에 반영
  buildSlider();
  clk = new THREE.Clock(); setInterval(() => { if (running) tickDate(); }, 1000);
}
function loop() {
  if (!running || paused) { raf = 0; return; }
  const dt = Math.min(clk.getDelta(), 0.05), t = clk.elapsedTime;
  const all = [...apples, bk, ...extras.filter(e => !e.leaving)];
  apples.forEach(a => { if (!a.held) move(a.m, a, a.r, dt, a.r);
    a.m.rotation.x -= a.vy * dt / a.r; a.m.rotation.z -= a.vx * dt / a.r * 0.6; a.m.rotation.y += dt * 0.8; });
  if (!bk.held) move(basket, bk, bk.r, dt, 1.2); basket.rotation.x += dt * 1.7; basket.rotation.y += dt * 1.1; basket.rotation.z += dt * 2.3;
  apples.concat([bk]).forEach(a => { if (a.held) { a.vx *= Math.pow(0.02, dt); a.vy *= Math.pow(0.02, dt); } });
  stepExtras(dt); collide(all);
  disco.forEach((l, i) => l.position.set(Math.cos(t * 0.9 + i * 2.1) * 10, Math.sin(t * 1.3 + i) * 6, 5));
  spring(cr, 'z', 'vz', dt); spring(cr, 'rx', 'vrx', dt); spring(cr, 'rz', 'vrz', dt);
  cr.vry += -cr.ry * 1.5 * dt; cr.vry *= Math.pow(0.35, dt); cr.ry += cr.vry * dt;
  if (clockMesh) { clockMesh.visible = mode === 'lock'; clockMesh.position.z = cr.z; clockMesh.rotation.y = Math.sin(t * 0.8) * 0.15 + cr.ry; clockMesh.rotation.x = Math.sin(t * 1.1) * 0.15 + cr.rx * 0.5; clockMesh.rotation.z = cr.rz * 0.5; }
  sparks.rotation.z = t * (0.05 + (party ? 0.6 : 0)); slideStep(dt); partyStep(dt, t);
  renderer.render(scene, camera);
  raf = requestAnimationFrame(loop);
}
function fitRes() {
  if (!renderer || !container) return;
  const sc = container.getBoundingClientRect().width / W || 1;
  const pr = Math.min(1.5, Math.max(1, (window.devicePixelRatio || 1) * sc));
  if (renderer.getPixelRatio() !== pr) { renderer.setPixelRatio(pr); renderer.setSize(W, H, false); }
}



// ===== 3D 바구니 누르면 사과 우르르: 떨어져 통통 튀다가 몇 초 뒤 옆으로 굴러 나감 =====
const extras = [];
function pour3d() {
  const bp = basket.position; bk.vx *= 0.3; bk.vy *= 0.3; basket.rotation.z += 1.2;
  for (let i = 0; i < 7; i++) setTimeout(() => {
    const s = 0.45 + Math.pow(Math.random(), 2.2) * (1.6 - 0.45); // 원래 큰 사과보다 안 크고, 작은 게 많게
    const m = makeApple(); m.scale.setScalar(s); m.position.set(bp.x + (Math.random() - .5), bp.y + 1, bp.z); scene.add(m);
    extras.push({ m, r: s * 0.95, vx: (Math.random() - .5) * 10, vy: 6 + Math.random() * 6, vz: (Math.random() - .5) * 4, born: performance.now(), extra: true });
    while (extras.length > 10) { const o = extras.shift(); scene.remove(o.m); }
  }, i * 110);
  if (!party && Math.random() < DISCO_CHANCE) setTimeout(startParty, 350); // 가끔 디스코볼이 같이 튀어나와 5초 파티 (유피)
}

// ===== 디스코볼 파티: 바구니에서 튀어나와 위로 올라가 5초 동안 파티장 → 다시 바구니로 쏙 =====
const DISCO_CHANCE = 0.25, PARTY_MS = 5000, BG0 = new THREE.Color('#FFF7EE');
let party = null;
function makeDiscoBall() {
  const g = new THREE.Group();
  const geo = new THREE.SphereGeometry(1.2, 28, 18).toNonIndexed();
  const col = [], pos = geo.attributes.position, c = new THREE.Color();
  for (let i = 0; i < pos.count; i += 3) { const v = 0.75 + Math.random() * 0.25; c.setRGB(v, v, v * (0.95 + Math.random() * 0.1)); for (let k = 0; k < 3; k++) col.push(c.r, c.g, c.b); }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.computeVertexNormals();
  const ball = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 1, roughness: 0.08, flatShading: true, clearcoat: 1, iridescence: 0.6 }));
  g.add(ball);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 0.3, 16), new THREE.MeshPhysicalMaterial({ color: '#ffd76a', metalness: 1, roughness: 0.2 }));
  cap.position.y = 1.25; g.add(cap);
  const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 6, 6), new THREE.MeshStandardMaterial({ color: '#cccccc' }));
  wire.position.y = 4.3; g.add(wire);
  const beams = new THREE.Group(); g.add(beams);
  const cols = ['#ff4fa3', '#4fd8ff', '#ffe14f', '#9b6bff', '#5dff9b', '#ff8a3d', '#ff4fa3', '#4fd8ff'];
  cols.forEach((cc, i) => {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(1.6, 24, 20, 1, true), new THREE.MeshBasicMaterial({ color: cc, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    cone.geometry.translate(0, -12, 0); // 꼭짓점이 공 쪽
    const piv = new THREE.Group(); piv.rotation.z = Math.PI + (i / cols.length - 0.5) * 2.2; piv.rotation.x = (i % 2 ? 0.35 : -0.35); piv.add(cone); beams.add(piv);
  });
  return { g, ball, beams };
}
function startParty() {
  if (party || !basket) return;
  const d = makeDiscoBall(), bp = basket.position.clone();
  d.g.position.copy(bp); d.g.scale.setScalar(0.01); scene.add(d.g);
  party = { d, t0: performance.now(), from: bp };
}
function partyStep(dt, t) {
  if (!party) return;
  const { d, from } = party, e = (performance.now() - party.t0) / 1000, T = PARTY_MS / 1000;
  const zz = -4, top = walls(zz).H - 1.6, home = new THREE.Vector3(0, top, zz);
  let k; // 0: 바구니 → 1: 천장
  if (e < 0.6) { k = e / 0.6; k = 1 - Math.pow(1 - k, 3); d.g.position.lerpVectors(from, home, k); d.g.scale.setScalar(0.01 + k); }
  else if (e < 0.6 + T) { d.g.position.copy(home); d.g.position.y += Math.sin(e * 3) * 0.12; d.g.scale.setScalar(1); }
  else if (e < 1.3 + T) { k = (e - 0.6 - T) / 0.7; k = k * k; const bpNow = basket.position; d.g.position.lerpVectors(home, bpNow, k); d.g.scale.setScalar(1 - k * 0.99); }
  else { scene.remove(d.g); party = null; scene.background.copy(BG0); disco.forEach(l => l.intensity = 60); sparks.material.color.set('#ffffff'); sparks.material.size = 0.08; return; }
  const on = e > 0.4 && e < 0.9 + T ? Math.min(1, (e - 0.4) / 0.4, (0.9 + T - e) / 0.4) : 0; // 파티 세기 0~1
  d.ball.rotation.y += dt * 2.5; d.beams.rotation.y += dt * 1.6;
  d.beams.children.forEach((p, i) => { p.children[0].material.opacity = on * (0.16 + 0.1 * Math.sin(t * 8 + i)); p.rotation.x = Math.sin(t * 1.7 + i) * 0.5; });
  const hue = (t * 0.35) % 1, flash = Math.sin(t * 14) > 0.6 ? 0.08 : 0;
  scene.background.copy(BG0).lerp(new THREE.Color().setHSL(hue, 0.75, 0.25 + flash), on * 0.92);
  disco.forEach((l, i) => { l.intensity = 60 + on * 220; l.position.set(Math.cos(t * 3 + i * 2.1) * 10, Math.sin(t * 4 + i) * 6, 5); });
  sparks.material.color.setHSL((hue + 0.5) % 1, 1, 0.5 + 0.5 * (1 - on)); sparks.material.size = 0.08 + on * 0.1;
}
function stepExtras(dt) {
  const now = performance.now();
  for (let i = extras.length - 1; i >= 0; i--) {
    const a = extras[i], p = a.m.position; if (a.held) continue;
    if (!a.leaving && now - a.born > 4500) { a.leaving = true; a.vx = (p.x < 0 ? -1 : 1) * (5 + Math.random() * 3); if (a.vy < 2) a.vy = 4; a.hops = 0; }
    a.vy -= 25 * dt; p.x += a.vx * dt; p.y += a.vy * dt; p.z += a.vz * dt;
    if (p.z < ZBACK + a.r) { p.z = ZBACK + a.r; a.vz = Math.abs(a.vz); } const zl = zLimit(a.r); if (p.z > zl) { p.z = zl; a.vz = -Math.abs(a.vz); }
    const { W: ww, H: hh } = walls(p.z);
    if (p.y < -hh + a.r) { p.y = -hh + a.r;
      if (a.leaving) { a.hops++; a.vy = Math.max(Math.abs(a.vy) * 0.55, 7 * Math.pow(0.62, a.hops)); if (a.hops > 6) a.vy = 0; }
      else { a.vy = Math.abs(a.vy) > 2 ? Math.abs(a.vy) * 0.45 : 0; a.vx *= 0.86; } }
    if (!a.leaving) { if (p.x < -ww + a.r) { p.x = -ww + a.r; a.vx = Math.abs(a.vx) * .6; } if (p.x > ww - a.r) { p.x = ww - a.r; a.vx = -Math.abs(a.vx) * .6; } }
    a.m.rotation.z -= a.vx * dt / a.r;
    if (Math.abs(p.x) > ww + a.r * 3) { scene.remove(a.m); extras.splice(i, 1); }
  }
}

// ===== 3D 잠금해제: 틀 안 사과를 밀수록 칸이 기울고, 끝까지 밀면 기울어지며 사과가 떨어짐 =====
const SL = { z: 1, g: null, tray: null, apple: null, ar: 0, x0: 0, x1: 0, p: 0, tilt: 0, drop: null };
const BAR = [570, 872, 906, 146];
function buildSlider() {
  const zz = SL.z, a = onPlane(BAR[0], BAR[1], zz), b = onPlane(BAR[0] + BAR[2], BAR[1] + BAR[3], zz);
  const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, w = b.x - a.x, h = a.y - b.y;
  const g = new THREE.Group(); g.position.set(cx, cy, zz); scene.add(g); SL.g = g;
  const back = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.25), new THREE.MeshPhysicalMaterial({ color: '#ffb3d9', roughness: 0.1, clearcoat: 1, transparent: true, opacity: 0.45, iridescence: 1 }));
  back.position.z = -0.5; g.add(back);
  const tube = new THREE.MeshPhysicalMaterial({ color: '#ffe0f0', metalness: 1, roughness: 0.06, clearcoat: 1, iridescence: 1, iridescenceIOR: 1.8 });
  const R = 0.12;
  [[0, h / 2, w, 0], [0, -h / 2, w, 0], [-w / 2, 0, h, 1], [w / 2, 0, h, 1]].forEach(([x, y, L, v]) => {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(R, R, L, 16), tube); c.position.set(x, y, 0); if (!v) c.rotation.z = Math.PI / 2; c.castShadow = true; g.add(c); });
  [[-1, -1], [-1, 1], [1, -1], [1, 1]].forEach(([sx, sy]) => { const k = new THREE.Mesh(new THREE.SphereGeometry(R * 1.6, 16, 12), tube); k.position.set(sx * w / 2, sy * h / 2, 0); g.add(k); });
  const tray = new THREE.Group(); tray.position.set(0, -h / 2 + 0.25, 0); g.add(tray); SL.tray = tray;
  const floor = new THREE.Mesh(new THREE.BoxGeometry(w - 0.5, 0.14, 0.9), new THREE.MeshPhysicalMaterial({ color: '#ff7ab6', metalness: 0.6, roughness: 0.15, clearcoat: 1 }));
  floor.castShadow = true; tray.add(floor);
  const txtMat = new THREE.MeshStandardMaterial({ color: '#ff2f86', emissive: '#ff2f86', emissiveIntensity: 0.55, roughness: 0.3, metalness: 0.1 });
  const txt = new THREE.Mesh(new TextGeometry('slide to unlock >>>', { font, size: h * 0.2, height: 0.08, curveSegments: 6, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.012, bevelSegments: 2 }), txtMat);
  txt.geometry.center(); txt.position.set(w * 0.08, h * 0.1, 0.05); g.add(txt);
  SL.ar = h * 0.36; SL.x0 = -w / 2 + SL.ar + 0.35; SL.x1 = w / 2 - SL.ar - 0.35;
  const ap = makeApple(); ap.scale.setScalar(SL.ar / 0.95); SL.apple = ap; resetSlider();
}
function resetSlider() { if (!SL.tray) return; SL.drop = null; SL.pend = false; SL.p = 0; SL.tilt = 0; const ap = SL.apple; if (ap.parent) ap.parent.remove(ap);
  SL.tray.add(ap); ap.position.set(SL.x0, SL.ar + 0.07, 0); ap.rotation.set(0, 0, 0); SL.tray.rotation.z = 0; SL.g.rotation.z = 0; }
function setSlide(p) { if (!SL.tray || SL.drop) return; SL.p = p; }
function dropSlider() { if (!SL.tray || SL.drop) return; SL.p = 1; if (SL.apple.position.x < SL.x1 - 0.08) { SL.pend = true; return; } SL.pend = false; const ap = SL.apple, wp = new THREE.Vector3(); ap.getWorldPosition(wp);
  SL.tray.remove(ap); scene.add(ap); ap.position.copy(wp); SL.drop = { vx: 7, vy: 2, vz: 4, t: 0 }; }
function slideStep(dt) {
  if (!SL.g) return; SL.g.visible = mode === 'lock';
  if (SL.drop) { const d = SL.drop; d.t += dt; SL.tilt += (-0.6 - SL.tilt) * Math.min(1, dt * 10); SL.g.rotation.z = SL.tilt;
    d.vy -= 30 * dt; const ap = SL.apple; ap.position.x += d.vx * dt; ap.position.y += d.vy * dt; ap.position.z += d.vz * dt; ap.rotation.z -= 9 * dt; ap.rotation.x += 5 * dt;
    if (d.t > 2.5) { ap.visible = false; } return; }
  SL.apple.visible = true;
  SL.tilt += (-SL.p * 0.22 - SL.tilt) * Math.min(1, dt * 14); SL.g.rotation.z = SL.tilt;
  const tx = SL.x0 + (SL.x1 - SL.x0) * SL.p, ap = SL.apple, x = ap.position.x + (tx - ap.position.x) * Math.min(1, dt * (SL.pend ? 9 : 16));
  ap.rotation.z -= (x - ap.position.x) / SL.ar; ap.position.x = x;
  if (SL.pend && x >= SL.x1 - 0.08) dropSlider(); // 바를 따라 끝까지 굴러간 뒤에 떨어짐
  ap.position.y = SL.ar + 0.07 + Math.abs(Math.sin(performance.now() / 300)) * 0.06 * (1 - SL.p);
}

// ===== 손으로 건드리기: 사과·바구니 잡아 던지기, 시계 때리기·돌리기 =====
function ndc(x, y) { return new THREE.Vector2(x / W * 2 - 1, -(y / H * 2 - 1)); }
function onPlane(x, y, z) { camera.updateMatrixWorld(); ray.setFromCamera(ndc(x, y), camera); const o = ray.ray.origin, d = ray.ray.direction, t = (z - o.z) / d.z; return new THREE.Vector3(o.x + d.x * t, o.y + d.y * t, z); }
function ownerOf(obj) { while (obj) { const a = apples.find(q => q.m === obj) || extras.find(q => q.m === obj); if (a) return a; if (obj === basket) return bk; if (obj === clockMesh) return 'clock'; obj = obj.parent; } return null; }
function pDown(x, y, id) {
  if (!renderer || !running || paused && mode === 'lock') return false;
  ray.setFromCamera(ndc(x, y), camera);
  const targets = apples.map(a => a.m).concat([basket], extras.map(e => e.m)); if (clockMesh && mode === 'lock') targets.unshift(clockMesh);
  const hits = ray.intersectObjects(targets, true); if (!hits.length) return false;
  const who = ownerOf(hits[0].object); if (!who) return false;
  if (who === 'clock') { // 때리면 맞은 쪽으로 휘청, 끌면 빙글
    const pt = hits[0].point; cr.vz -= 4; cr.vrx += (pt.y > CY ? 1 : -1) * 5; cr.vrz += (pt.x > 0 ? 1 : -1) * 3;
    grabs.set(id, { clock: true, x0: x, hist: [[performance.now(), x, y]] }); return true; }
  if ([...grabs.values()].some(g => g.o === who)) return false;
  const z = who.m.position.z, p = onPlane(x, y, z);
  who.held = true; who.vx = who.vy = who.vz = 0;
  grabs.set(id, { o: who, z, ox: who.m.position.x - p.x, oy: who.m.position.y - p.y, hist: [[performance.now(), p.x, p.y]], t0: performance.now(), sx: x, sy: y, moved: false });
  return true;
}
function pMove(x, y, id) {
  const g = grabs.get(id); if (!g) return false;
  if (g.clock) { cr.vry += (x - g.x0) * 0.02; g.x0 = x; return true; }
  if (Math.hypot(x - g.sx, y - g.sy) > 14) g.moved = true;
  const p = onPlane(x, y, g.z), o = g.o, { W: ww, H: hh } = walls(g.z);
  o.m.position.x = Math.max(-ww + o.r, Math.min(ww - o.r, p.x + g.ox));
  o.m.position.y = Math.max(-hh + o.r, Math.min(hh - o.r, p.y + g.oy));
  g.hist.push([performance.now(), p.x, p.y]); if (g.hist.length > 8) g.hist.shift();
  return true;
}
function pUp(x, y, id) {
  const g = grabs.get(id); if (!g) return false; grabs.delete(id);
  if (g.clock) return true;
  const o = g.o, h = g.hist, now = performance.now();
  if (o === bk && !g.moved && now - g.t0 < 400) { o.held = false; o.vx = (Math.random() - .5) * 3; o.vy = (Math.random() - .5) * 3; pour3d(); return true; }
  if (o.extra && !g.moved) { o.held = false; return true; }
  let i = 0; while (i < h.length - 1 && now - h[i][0] > 100) i++;
  const [t0, x0, y0] = h[i], [t1, x1, y1] = h[h.length - 1], dt = Math.max((t1 - t0) / 1000, 0.016);
  let vx = (x1 - x0) / dt, vy = (y1 - y0) / dt; const sp = Math.hypot(vx, vy);
  if (sp > 40) { vx *= 40 / sp; vy *= 40 / sp; }
  if (sp < 1) { const a = Math.random() * Math.PI * 2; vx = Math.cos(a) * 2.6; vy = Math.sin(a) * 2.6; }
  o.vx = vx; o.vy = vy; o.vz = (Math.random() - 0.5) * 3; o.held = false;
  return true;
}
function setMode(m) { mode = m; if (m === 'lock') resetSlider(); if (dateEl) dateEl.style.display = m === 'lock' ? '' : 'none'; }
window.Gag3D = {
  start(el) {
    if (!renderer) init();
    container = el; el.innerHTML = '';
    el.appendChild(renderer.domElement);
    fitRes(); window.addEventListener('resize', fitRes);
    dateEl = document.createElement('div');
    Object.assign(dateEl.style, { position: 'absolute', left: '0', width: '1920px', top: '389px', textAlign: 'center', color: '#86124A', fontSize: '44px', fontFamily: "'Gowun Dodum',sans-serif", pointerEvents: 'none' });
    el.appendChild(dateEl);
    lastHM = ''; tickDate(); running = true; paused = false; clk.getDelta(); if (!raf) loop();
  },
  stop() { running = false; },
  down: pDown, move: pMove, up: pUp, setMode, slide: setSlide, drop: dropSlider, resetSlide: resetSlider,
  pause(p) { paused = p; if (!p && running) { clk.getDelta(); if (!raf) loop(); } }
};
