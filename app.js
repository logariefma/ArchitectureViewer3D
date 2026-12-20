import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildDemoHouse } from './house.js';
import { UNITS, guessUnits, findParts, meshBox, prettyName, sunDirection, edgeCorners, yawFromTo, alignTransform, NOTE_RE } from './core.js';

{
const THREE_VER = '0.170.0';
const MV_URL = 'https://unpkg.com/@google/model-viewer@3.5.0/dist/model-viewer.min.js';
const $ = (id) => document.getElementById(id);
const V3 = THREE.Vector3;
const ACCENT = 0xff4f00;
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const inFrame = (() => { try { return window.self !== window.top; } catch { return true; } })();

const S = {
  tab: 'present', explode: 0, cutH: 1, cutZ: 1, style: 'real', opacity: 1, units: 'm', unitsForced: false,
  hour: 15, month: new Date().getMonth() + 1, lat: -6.2, north: 0, grid: true, tool: null, edge: 'front', quality: 'auto', tris: 0,
};

// ---------- Renderer & scene ----------
const view = $('view');
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.autoUpdate = false; // bayangan dihitung ulang hanya saat ada perubahan
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.localClippingEnabled = true;
renderer.xr.enabled = true;
view.appendChild(renderer.domElement);
renderer.domElement.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  toast('Tampilan 3D berhenti karena memori grafis perangkat habis. Coba model yang lebih kecil, lalu muat ulang halaman.', 15000);
});
addEventListener('error', (e) => { if (e.message) toast('Terjadi error: ' + e.message, 9000); });
addEventListener('unhandledrejection', (e) => toast('Terjadi error: ' + (e.reason?.message || e.reason), 9000));

const scene = new THREE.Scene();
const DAY_BG = new THREE.Color(0xe9eaec), NIGHT_BG = new THREE.Color(0x1b1f27);
scene.background = DAY_BG.clone();
const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 3000);
camera.position.set(18, 11, 22);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.495;
// Render hanya saat ada perubahan, supaya HP tidak panas dan tetap lancar.
let activeUntil = 0;
function invalidate(ms = 1200) { activeUntil = Math.max(activeUntil, performance.now() + ms); }
function shadowDirty() { renderer.shadowMap.needsUpdate = true; invalidate(); }
controls.addEventListener('change', () => invalidate());
for (const ev of ['pointerdown', 'pointermove', 'wheel', 'keydown', 'input', 'change', 'click', 'touchstart'])
  addEventListener(ev, () => invalidate(), { capture: true, passive: true });

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.6;
const hemi = new THREE.HemisphereLight(0xdfe8f5, 0x6b6250, 0.7);
const sun = new THREE.DirectionalLight(0xfff1dc, 2.6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0003;
sun.shadow.normalBias = 0.03;
scene.add(hemi, sun, sun.target);

const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshStandardMaterial({ color: 0xd3d5d8, roughness: 1 }));
ground.rotation.x = -Math.PI / 2; ground.position.y = -0.04; ground.receiveShadow = true;
const grid = new THREE.GridHelper(120, 120, 0x8a8f96, 0xb6b9be);
grid.position.y = -0.035; grid.material.transparent = true; grid.material.opacity = 0.45;
scene.add(ground, grid);

// stage = penempatan AR; alignG = penyelarasan sudut lahan; holder = satuan + pemusatan
const stage = new THREE.Group(), alignG = new THREE.Group(), holder = new THREE.Group();
stage.add(alignG); alignG.add(holder); scene.add(stage);
const shadowCatcher = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.3 }));
shadowCatcher.rotation.x = -Math.PI / 2; shadowCatcher.position.y = 0.002; shadowCatcher.receiveShadow = true; shadowCatcher.visible = false;
alignG.add(shadowCatcher);

let model = null, modelName = 'Rumah contoh', parts = [], gap = 3;
const box = new THREE.Box3();          // batas model (meter, explode 0, ruang alignG)
const refBox = new THREE.Box3();       // tapak bangunan untuk sudut acuan di lahan
let notes = [], measures = [], pending = null;
let sunDirty = true;

// ---------- Materials, look & clipping ----------
const clipPlanes = [];
let clipCount = 0;
const tracked = new Set();
function track(m) {
  if (!tracked.has(m)) { tracked.add(m); m.clippingPlanes = clipPlanes; m.clipShadows = true; m.needsUpdate = true; }
  return m;
}
const clayMat = track(new THREE.MeshStandardMaterial({ color: 0xf5f4f1, roughness: 0.85 }));
const clayGlass = track(new THREE.MeshStandardMaterial({ color: 0xbcd6e6, roughness: 0.1, transparent: true, opacity: 0.35, depthWrite: false }));
const edgeMat = track(new THREE.LineBasicMaterial({ color: 0x24262a, transparent: true, opacity: 0.85 }));
const transCache = new Map();

function lookMaterial(base) {
  let m = base;
  if (S.style !== 'real') m = (base.transparent && base.opacity < 0.7) ? clayGlass : clayMat;
  if (S.opacity < 0.999) {
    let c = transCache.get(m);
    if (!c) { c = m.clone(); transCache.set(m, c); }
    c.transparent = true; c.depthWrite = false;
    c.opacity = (m.transparent ? m.opacity : 1) * S.opacity;
    m = c;
  }
  return track(m);
}
function applyLook() {
  if (!model) return;
  model.traverse((o) => {
    if (o.isMesh && o.userData.baseMat) {
      const b = o.userData.baseMat;
      o.material = Array.isArray(b) ? b.map(lookMaterial) : lookMaterial(b);
    }
  });
  const edges = S.style === 'line';
  if (edges && !model.userData.edgesBuilt) {
    const meshes = []; model.traverse((o) => o.isMesh && o.userData.baseMat && meshes.push(o));
    for (const o of meshes) {
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 25), edgeMat);
      e.userData.isEdge = true; e.raycast = () => {};
      o.add(e);
    }
    model.userData.edgesBuilt = true;
  }
  model.traverse((o) => { if (o.userData.isEdge) o.visible = edges; });
  edgeMat.color.setHex(S.opacity < 0.6 ? ACCENT : 0x24262a);
  shadowDirty();
}

const planeH = new THREE.Plane(), planeZ = new THREE.Plane();
let lastClipSig = '';
function updateClip() {
  clipPlanes.length = 0;
  const size = box.getSize(new V3());
  if (S.cutH < 0.999) {
    planeH.set(new V3(0, -1, 0), box.min.y + size.y * S.cutH).applyMatrix4(alignG.matrixWorld);
    clipPlanes.push(planeH);
  }
  if (S.cutZ < 0.999) {
    planeZ.set(new V3(0, 0, -1), box.min.z + size.z * S.cutZ).applyMatrix4(alignG.matrixWorld);
    clipPlanes.push(planeZ);
  }
  if (clipPlanes.length !== clipCount) { clipCount = clipPlanes.length; tracked.forEach((m) => (m.needsUpdate = true)); }
  const sig = clipPlanes.map((p) => p.constant.toFixed(4) + p.normal.toArray().map((v) => v.toFixed(3)).join()).join('|');
  if (sig !== lastClipSig) { lastClipSig = sig; shadowDirty(); }
}

// ---------- Model loading ----------
function disposeTree(o) {
  o.traverse((n) => {
    if (n.geometry) n.geometry.dispose();
    const ms = n.userData?.baseMat ? [].concat(n.userData.baseMat) : [];
    ms.forEach((m) => { if (!m?.isMaterial) return; for (const k in m) if (m[k]?.isTexture) m[k].dispose(); m.dispose(); tracked.delete(m); });
  });
}

function setModel(obj, name) {
  if (model) { holder.remove(model); disposeTree(model); }
  transCache.forEach((m) => { m.dispose(); tracked.delete(m); });
  transCache.clear();
  clearMeasures(); clearNotes(); exitWalk();
  // Model baru mulai tanpa potongan dan explode
  S.cutH = 1; S.cutZ = 1; syncInputs('cutH', 1); syncInputs('cutZ', 1); syncInputs('explode', 0);
  model = obj; modelName = name || 'Model';
  $('mname').textContent = modelName;
  mergeInfo = null;
  let meshCount = 0; model.traverse((o) => { if (o.isMesh) meshCount++; });
  if ($('mergeChk').checked && meshCount > 200) { try { mergeInfo = mergeStatic(model); } catch (e) { console.warn('Gabung objek gagal', e); } }
  model.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = o.receiveShadow = true;
      o.frustumCulled = true;
      // Material yang tak terlihat dari belakang sering membuat model "hilang" bila normal terbalik
      [].concat(o.material).forEach((m) => { if (m && m.side === THREE.FrontSide) m.side = THREE.DoubleSide; });
      o.userData.baseMat = o.material;
    }
  });
  holder.add(model);
  if (!S.unitsForced) {
    holder.scale.setScalar(1); holder.position.set(0, 0, 0); holder.updateMatrixWorld(true);
    const raw = meshBox(model).getSize(new V3());
    S.units = guessUnits(Math.max(raw.x, raw.y, raw.z));
    $('units').value = S.units;
  }
  applyUnits(true);
  applyLook();
  loadNotes();
}

function resetStage() {
  stage.position.set(0, 0, 0); stage.quaternion.identity(); stage.scale.setScalar(1);
  alignG.position.set(0, 0, 0); alignG.rotation.set(0, 0, 0);
  stage.updateMatrixWorld(true);
}

function applyUnits(frame) {
  if (!model) return;
  setExplode(0, true);
  resetStage();
  holder.scale.setScalar(UNITS[S.units]); holder.position.set(0, 0, 0); holder.updateMatrixWorld(true);
  parts = findParts(model);
  // Batas bangunan = semua mesh kecuali tapak/lahan; dipakai untuk pemusatan, kamera, potongan dan sudut acuan.
  const siteNodes = parts.filter((p) => p.static).map((p) => p.node);
  const bld = () => {
    let bb = meshBox(holder, siteNodes);
    if (bb.isEmpty()) bb = meshBox(holder);
    if (bb.isEmpty()) bb.set(new V3(-1, 0, -1), new V3(1, 1, 1));
    return bb;
  };
  const b = bld(), c = b.getCenter(new V3());
  holder.position.set(-c.x, -b.min.y, -c.z);
  holder.updateMatrixWorld(true);
  box.copy(bld());
  // Sudut acuan: objek bernama ACUAN/FOOTPRINT bila ada, kalau tidak lantai terbawah (tanpa pondasi), kalau tidak seluruh bangunan.
  let refNode = null;
  model.traverse((o) => { if (!refNode && /^(acuan|footprint|reference|denah_acuan)/i.test(o.name || '')) refNode = o; });
  const low = parts.filter((p) => !p.static && p.kind !== 'base').sort((p, q) => p.idx - q.idx)[0];
  refBox.makeEmpty();
  if (refNode) refBox.setFromObject(refNode);
  else if (low && parts.filter((p) => !p.static).length > 1) refBox.copy(meshBox(low.node));
  if (refBox.isEmpty()) refBox.copy(box);
  const rs = refBox.getSize(new V3());
  $('refInfo').textContent = `Sudut acuan diambil dari ${refNode ? 'objek ' + refNode.name : low && parts.length > 1 ? low.label : 'seluruh bangunan'}: ${rs.x.toFixed(2)} m (depan/belakang) × ${rs.z.toFixed(2)} m (kiri/kanan).`;
  for (const p of parts) {
    p.base = p.node.position.clone();
    const par = p.node.parent;
    const a = par.worldToLocal(new V3(0, 0, 0)), up = par.worldToLocal(new V3(0, 1, 0));
    p.dir = up.sub(a);
  }
  const moving = parts.filter((p) => !p.static).length;
  const size = box.getSize(new V3());
  const md = Math.max(size.x, size.y, size.z, 0.01);
  gap = Math.max(md * 0.05, (size.y / Math.max(1, moving)) * 0.9);
  const s = Math.max(size.x, size.z) * 1.6;
  shadowCatcher.scale.set(s, s, 1);
  // Lantai dasar, grid dan kamera menyesuaikan ukuran model
  ground.scale.setScalar(Math.max(1, (md * 20) / 600));
  grid.scale.setScalar(md > 150 ? md / 40 : 1);
  camera.near = Math.max(0.005, md / 4000); camera.far = Math.max(3000, md * 60); camera.updateProjectionMatrix();
  controls.maxDistance = md * 25; controls.minDistance = md / 200;
  buildPartsUI();
  $('dims').textContent = `${size.x.toFixed(2)} × ${size.z.toFixed(2)} m, tinggi ${size.y.toFixed(2)} m`;
  sunDirty = true;
  updateReadouts();
  if (frame) setView('persp', true);
}

const DRACO_PATH = `https://cdn.jsdelivr.net/npm/three@${THREE_VER}/examples/jsm/libs/draco/gltf/`;
const BASIS_PATH = `https://cdn.jsdelivr.net/npm/three@${THREE_VER}/examples/jsm/libs/basis/`;
const draco = new DRACOLoader().setDecoderPath(DRACO_PATH);
let ktx2 = null, meshopt = null;
async function makeGLTFLoader(mgr) {
  const l = new GLTFLoader(mgr);
  l.setDRACOLoader(draco);
  try { if (!meshopt) meshopt = (await import('three/addons/libs/meshopt_decoder.module.js')).MeshoptDecoder; l.setMeshoptDecoder(meshopt); } catch (e) { console.warn('Meshopt tidak tersedia', e); }
  try {
    if (!ktx2) { const { KTX2Loader } = await import('three/addons/loaders/KTX2Loader.js'); ktx2 = new KTX2Loader().setTranscoderPath(BASIS_PATH).detectSupport(renderer); }
    l.setKTX2Loader(ktx2);
  } catch (e) { console.warn('KTX2 tidak tersedia', e); }
  return l;
}

const UNIT_NAME = { m: 'meter', cm: 'sentimeter', mm: 'milimeter', in: 'inci', ft: 'kaki' };
function finishLoad(root, name, fileMB) {
  if (!root) throw new Error('file tidak berisi scene 3D.');
  let meshes = 0, tris = 0;
  root.traverse((o) => {
    if (o.isMesh && o.geometry?.attributes?.position) {
      meshes++;
      const g = o.geometry, n = g.index ? g.index.count : g.attributes.position.count;
      tris += (n / 3) * (o.isInstancedMesh ? o.count : 1);
    }
  });
  if (!meshes) throw new Error('file terbuka, tetapi tidak berisi objek 3D (mesh). Pastikan saat ekspor objeknya ikut terpilih.');
  if (meshBox(root).isEmpty()) throw new Error('koordinat objek di file ini tidak valid.');
  const prev = model;
  try { setModel(root, name); }
  catch (e) { if (prev && prev !== root) { try { setModel(buildDemoHouse(), 'Rumah contoh'); } catch { /* abaikan */ } } throw e; }
  hideLoading();
  S.tris = tris;
  if (S.quality === 'auto') applyQuality('auto');
  const size = box.getSize(new V3()), md = Math.max(size.x, size.y, size.z);
  $('modelStat').textContent = `${meshes.toLocaleString('id-ID')} objek${mergeInfo ? ` (digabung jadi ${mergeInfo.after.toLocaleString('id-ID')} agar ringan)` : ''}, ${Math.round(tris).toLocaleString('id-ID')} segitiga${fileMB ? ', ' + fileMB.toFixed(1) + ' MB' : ''}. Satuan dianggap ${UNIT_NAME[S.units]}.`;
  if (fileMB > 25) $('compressHint').textContent = `File ${fileMB.toFixed(0)} MB cukup berat untuk HP. Coba "Kompres model ini" di bawah.`;
  else $('compressHint').textContent = '';
  let msg = `Model dimuat: ${name}, ${size.x.toFixed(1)} × ${size.z.toFixed(1)} m, tinggi ${size.y.toFixed(1)} m (satuan dianggap ${UNIT_NAME[S.units]}).`;
  if (md < 1 || md > 500) msg += ' Ukuran ini tampak janggal. Ganti "Satuan file" di panel bila perlu.';
  invalidate(2000);
  toast(msg, 9000);
  if (window.matchMedia?.('(max-width: 760px)')?.matches) $('panel').classList.add('min');
}

function loadError(e) {
  hideLoading(); stopWatchdog();
  console.error(e);
  const msg = String(e?.message || e);
  let text;
  if (/draco/i.test(msg)) text = 'Model ini memakai kompresi Draco.' + (inFrame ? ' Kompresi ini hanya bisa dibuka di versi GitHub Pages, bukan di halaman Claude.' : ' Dekoder Draco gagal dimuat; cek koneksi internet atau ekspor ulang tanpa Draco.');
  else if (/ktx2|basis/i.test(msg)) text = 'Model ini memakai tekstur KTX2.' + (inFrame ? ' Buka di versi GitHub Pages, atau ekspor ulang dengan tekstur JPG/PNG.' : ' Ekspor ulang dengan tekstur JPG/PNG.');
  else if (/meshopt/i.test(msg)) text = 'Model ini memakai kompresi Meshopt yang gagal dibuka. Ekspor ulang tanpa kompresi.';
  else if (/fetch|load|404|network|Failed to/i.test(msg)) text = 'File pendukung model tidak ditemukan (.bin atau tekstur). Pilih semua file sekaligus, atau ekspor sebagai satu file .glb. Detail: ' + msg;
  else text = 'Gagal membuka model: ' + msg;
  toast(text, 12000);
  $('modelStat').textContent = text;
}

let watchT = 0;
function startWatchdog() { clearTimeout(watchT); watchT = setTimeout(() => { if (!$('loading').hidden) showLoading('Masih memproses… Bila tidak berubah, file mungkin terlalu besar untuk perangkat ini atau memakai format yang tidak didukung.'); }, 45000); }
function stopWatchdog() { clearTimeout(watchT); }

// Kenali format dari isi file, bukan nama (di Android nama/ekstensi file kadang tidak lengkap).
async function sniff(file) {
  const head = new Uint8Array(await file.slice(0, 64).arrayBuffer());
  const txt = new TextDecoder('latin1').decode(head);
  const t = txt.replace(/^\uFEFF/, '').trimStart();
  if (txt.startsWith('glTF')) return 'glb';
  if (txt.startsWith('Kaydara FBX') || t.startsWith('; FBX')) return 'fbx';
  if (t.startsWith('{')) return 'gltf';
  if (txt.startsWith('PK')) return 'zip';
  if (/\.skp$/i.test(file.name)) return 'skp';
  if (/\.(rvt|rfa|3dm|blend|dwg|ifc|max|pln)$/i.test(file.name)) return 'native';
  if (/\.(png|jpe?g|webp|ktx2|bin)$/i.test(file.name)) return 'asset';
  if (/\.obj$/i.test(file.name) || /^(#|v |vn |vt |o |g |mtllib |usemtl )/m.test(t)) return 'obj';
  if (/\.mtl$/i.test(file.name)) return 'asset';
  return 'unknown';
}

async function loadFiles(fileList) {
  const files = [...fileList];           // salin dulu, sebelum input direset
  if (!files.length) return;
  S.unitsForced = false;
  showLoading('Membaca file…');
  let kinds;
  try { kinds = await Promise.all(files.map(sniff)); } catch (e) { return loadError(e); }
  const order = ['glb', 'gltf', 'fbx', 'obj'];
  let i = -1;
  for (const k of order) { i = kinds.indexOf(k); if (i >= 0) break; }
  if (i < 0) {
    hideLoading();
    const k = kinds[0], f = files[0].name;
    const why = k === 'skp' ? 'File SketchUp (.skp) tidak bisa dibuka langsung. Ekspor dulu ke .glb.'
      : k === 'native' ? `File "${f}" adalah file asli software (bukan file 3D umum). Ekspor dulu ke .glb.`
      : k === 'zip' ? 'Ini file .zip. Ekstrak dulu, lalu pilih file .glb atau .gltf di dalamnya.'
      : `File "${f}" bukan GLB, glTF, FBX, atau OBJ.`;
    toast(why, 10000); $('modelStat').textContent = why;
    return;
  }
  const main = files[i], kind = kinds[i], mb = main.size / 1048576;
  lastSource = kind === 'glb' ? main : null; lastName = main.name.replace(/\.[a-z0-9]{2,5}$/i, '') || 'model';
  const name = main.name.replace(/\.[a-z0-9]{2,5}$/i, '') || 'Model';
  showLoading(`Membuka ${main.name} (${mb.toFixed(1)} MB)…`);
  if (mb > 80) toast(`File besar (${mb.toFixed(0)} MB). HP bisa kehabisan memori; kecilkan model bila gagal.`, 8000);
  startWatchdog();
  const urls = {};
  files.forEach((f) => (urls[f.name] = URL.createObjectURL(f)));
  const mgr = new THREE.LoadingManager();
  mgr.setURLModifier((u) => { const base = decodeURIComponent(u.split(/[\\/]/).pop().split('?')[0]); return urls[base] || u; });
  try {
    let root;
    if (kind === 'glb' || kind === 'gltf') {
      const loader = await makeGLTFLoader(mgr);
      const gltf = kind === 'glb' ? await loader.parseAsync(await main.arrayBuffer(), '') : await loader.loadAsync(urls[main.name]);
      root = gltf.scene || gltf.scenes?.[0];
    } else if (kind === 'fbx') {
      const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');
      root = new FBXLoader(mgr).parse(await main.arrayBuffer(), '');
    } else {
      const { OBJLoader } = await import('three/addons/loaders/OBJLoader.js');
      root = new OBJLoader(mgr).parse(await main.text());
    }
    finishLoad(root, name, mb);
  } catch (e) { loadError(e); }
  finally { stopWatchdog(); }
}

async function loadFromURL(url) {
  showLoading('Memuat model…');
  startWatchdog();
  const name = decodeURIComponent(url.split('/').pop().split('?')[0]).replace(/\.(glb|gltf)$/i, '');
  try {
    const loader = await makeGLTFLoader();
    const gltf = await loader.loadAsync(url, (ev) => {
      if (ev.total) showLoading(`Memuat model… ${Math.round(ev.loaded / ev.total * 100)}%`);
      else showLoading(`Memuat model… ${(ev.loaded / 1048576).toFixed(1)} MB`);
    });
    finishLoad(gltf.scene || gltf.scenes?.[0], name);
    lastSource = url; lastName = name || 'model';
  } catch (e) { loadError(e); }
  finally { stopWatchdog(); }
}

// ---------- Performa: gabung objek, kualitas, kompres ----------
let mergeInfo = null, lastSource = null, lastName = 'model', optimized = null;
const NOMERGE = /^(acuan|footprint|reference|denah_acuan)/i;

// Gabungkan mesh dengan material sama di dalam tiap bagian (lantai/atap/...) supaya jumlah draw call turun drastis.
function mergeStatic(root) {
  const ps = findParts(root);
  const containers = ps.map((p) => p.node).filter((n) => n !== root);
  const jobs = containers.map((c) => ({ c, skip: new Set() }));
  jobs.push({ c: root, skip: new Set(containers) });
  root.updateMatrixWorld(true);
  let before = 0;
  for (const { c, skip } of jobs) {
    const inv = c.matrixWorld.clone().invert();
    const groups = new Map();
    const walkTree = (o, blocked) => {
      if (o !== c && skip.has(o)) return;
      const nb = blocked || NOMERGE.test(o.name || '');
      if (o.isMesh) {
        before++;
        const g = o.geometry;
        if (!nb && !o.isInstancedMesh && !o.isSkinnedMesh && !o.morphTargetInfluences && !Array.isArray(o.material) && !o.children.length && g?.attributes?.position) {
          const sig = Object.keys(g.attributes).sort().map((k) => k + g.attributes[k].itemSize + (g.attributes[k].normalized ? 'n' : '') + g.attributes[k].array.constructor.name + (g.attributes[k].isInterleavedBufferAttribute ? 'i' : '')).join(',')
            + (g.index ? 'I' : 'N') + Object.keys(g.morphAttributes).length + (o.matrixWorld.determinant() < 0 ? '-' : '+');
          const key = o.material.uuid + '|' + sig;
          if (!groups.has(key)) groups.set(key, []);
          groups.get(key).push(o);
        }
      }
      for (const ch of [...o.children]) walkTree(ch, nb);
    };
    walkTree(c, false);
    for (const list of groups.values()) {
      if (list.length < 2) continue;
      const geos = list.map((o) => {
        const g = o.geometry.clone();
        g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
        return g;
      });
      let merged = null;
      try { merged = mergeGeometries(geos, false); } catch { merged = null; }
      geos.forEach((g) => g.dispose());
      if (!merged) continue;
      const m = new THREE.Mesh(merged, list[0].material);
      m.name = (list[0].name || 'objek') + '_gabungan';
      c.add(m);
      for (const o of list) o.parent.remove(o);
    }
  }
  let after = 0; root.traverse((o) => { if (o.isMesh) after++; });
  return { before, after };
}

const QUALITY = { low: { pr: 1, shadow: 0 }, mid: { pr: 1.5, shadow: 1024 }, high: { pr: 2, shadow: 2048 } };
const coarse = window.matchMedia?.('(pointer: coarse)')?.matches;
function applyQuality(q) {
  S.quality = q;
  const key = q !== 'auto' ? q : coarse ? (S.tris > 1.2e6 ? 'low' : 'mid') : (S.tris > 4e6 ? 'mid' : 'high');
  const c = QUALITY[key];
  renderer.setPixelRatio(Math.min(devicePixelRatio, c.pr));
  const on = c.shadow > 0;
  if (renderer.shadowMap.enabled !== on) {
    renderer.shadowMap.enabled = on; sun.castShadow = on;
    scene.traverse((o) => { if (o.material) [].concat(o.material).forEach((m) => (m.needsUpdate = true)); });
  }
  if (on && sun.shadow.mapSize.x !== c.shadow) { sun.shadow.mapSize.set(c.shadow, c.shadow); sun.shadow.map?.dispose(); sun.shadow.map = null; }
  $('qualityInfo').textContent = q === 'auto' ? `Otomatis memilih: ${{ low: 'ringan', mid: 'normal', high: 'tinggi' }[key]}.` : '';
  onResize(); shadowDirty();
}

// Kecilkan tekstur di browser (dipakai oleh optimizer). Hasil: WebP bila bisa, kalau tidak JPEG/PNG.
async function resizeImage(bytes, mime, max) {
  const bmp = await createImageBitmap(new Blob([bytes], { type: mime }));
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d');
  ctx.drawImage(bmp, 0, 0, w, h); bmp.close?.();
  let alpha = false;
  if (mime !== 'image/jpeg') { const d = ctx.getImageData(0, 0, w, h).data; for (let i = 3; i < d.length; i += 28) if (d[i] < 250) { alpha = true; break; } }
  const toBlob = (type, q) => new Promise((r) => cv.toBlob(r, type, q));
  let out = await toBlob('image/webp', 0.85);
  if (!out || out.type !== 'image/webp') out = await toBlob(alpha ? 'image/png' : 'image/jpeg', 0.85);
  if (!out) return null;
  return { data: new Uint8Array(await out.arrayBuffer()), mime: out.type };
}

const fmtMB = (b) => (b / 1048576).toFixed(b < 1048576 * 10 ? 2 : 1) + ' MB';
async function sourceBytes() {
  if (lastSource instanceof Blob) return new Uint8Array(await lastSource.arrayBuffer());
  if (typeof lastSource === 'string') return new Uint8Array(await (await fetch(lastSource)).arrayBuffer());
  // Model dari format lain atau contoh: ekspor dulu ke GLB dengan material asli, tanpa explode dan garis tepi.
  const ex = S.explode; setExplode(0, true);
  const edges = []; model.traverse((o) => { if (o.userData.isEdge) edges.push(o); });
  edges.forEach((e) => e.parent.remove(e));
  const cur = [], uds = [];
  model.traverse((o) => {
    if (o.isMesh && o.userData.baseMat) { cur.push([o, o.material]); o.material = o.userData.baseMat; }
    uds.push([o, o.userData]); o.userData = {}; // data internal viewer tidak ikut ke file
  });
  try { return new Uint8Array(await new GLTFExporter().parseAsync(model, { binary: true })); }
  finally {
    cur.forEach(([o, m]) => (o.material = m)); uds.forEach(([o, u]) => (o.userData = u));
    model.userData.edgesBuilt = false; setExplode(ex, true); applyLook();
  }
}

async function compressModel() {
  if (!model) return;
  const btn = $('compressBtn'); btn.disabled = true; $('saveBtn').hidden = true;
  startWatchdog();
  try {
    showLoading('Menyiapkan model…');
    const input = await sourceBytes();
    const { optimizeGLB } = await import('./optimizer.js');
    const r = await optimizeGLB(input, { maxTexture: +$('cTex').value, detail: $('cDetail').value, resizeImage, onProgress: (m) => showLoading(m) });
    showLoading('Membuka hasil kompres…');
    const loader = await makeGLTFLoader();
    const buf = r.data.buffer.slice(r.data.byteOffset, r.data.byteOffset + r.data.byteLength);
    const gltf = await loader.parseAsync(buf, '');
    const units = S.units; S.unitsForced = true; S.units = units;
    const name = lastName.replace(/-ringan$/, '') + '-ringan';
    finishLoad(gltf.scene || gltf.scenes?.[0], name, r.data.byteLength / 1048576);
    optimized = { data: r.data, name };
    lastSource = new Blob([r.data], { type: 'model/gltf-binary' }); lastName = name;
    const pct = Math.max(0, Math.round((1 - r.data.byteLength / input.byteLength) * 100));
    $('compressInfo').textContent = `Ukuran file ${fmtMB(input.byteLength)} → ${fmtMB(r.data.byteLength)} (${pct}% lebih kecil). Segitiga ${r.before.tris.toLocaleString('id-ID')} → ${r.after.tris.toLocaleString('id-ID')}.${r.before.texBytes ? ` Tekstur ${fmtMB(r.before.texBytes)} → ${fmtMB(r.after.texBytes)}.` : ''}`;
    $('saveBtn').hidden = false;
    toast(`Model dikompres: ${fmtMB(input.byteLength)} → ${fmtMB(r.data.byteLength)}. Simpan file ringannya lewat tombol di panel.`, 9000);
  } catch (e) {
    console.error(e); hideLoading();
    const msg = /WebAssembly|wasm/i.test(String(e?.message)) && inFrame
      ? 'Kompres tidak bisa jalan di halaman Claude. Buka versi GitHub Pages untuk mengompres.'
      : 'Kompres gagal: ' + (e?.message || e);
    toast(msg, 12000); $('compressInfo').textContent = msg;
  } finally { btn.disabled = false; stopWatchdog(); hideLoading(); }
}

async function saveOptimized() {
  if (!optimized) return;
  const file = optimized.name.replace(/[^\w\-]+/g, '_') + '.glb';
  const claudeUse = window.claude?.use;
  if (inFrame && claudeUse) {
    const dl = await claudeUse('downloads');
    if (!dl) { toast('Halaman ini tidak bisa menyimpan file. Buka versi GitHub Pages untuk mengunduh .glb ringan.', 9000); return; }
    const { zipSync } = await import('three/addons/libs/fflate.module.js');
    try {
      await dl.save({ filename: file.replace(/\.glb$/, '') + '.zip', data: new Blob([zipSync({ [file]: optimized.data }, { level: 0 })]) });
      toast('Tersimpan sebagai .zip. Ekstrak untuk mendapat file .glb.', 8000);
    } catch (e) { if (e?.code !== 'declined') toast('Tidak bisa menyimpan: ' + (e?.message || e.code), 9000); }
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([optimized.data], { type: 'model/gltf-binary' }));
  a.download = file; document.body.append(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 10000);
  toast('File ' + file + ' diunduh. Unggah ke folder models/ di GitHub lalu bagikan link ?model=models/' + file, 10000);
}

// ---------- Explode & parts ----------
function setExplode(v, silent) {
  S.explode = v;
  for (const p of parts) if (!p.static && p.base) p.node.position.copy(p.base).addScaledVector(p.dir, v * gap * p.idx);
  shadowDirty();
  if (!silent) { sunDirty = true; syncInputs('explode', v); }
}

function buildPartsUI() {
  const el = $('parts');
  el.innerHTML = '';
  if (!parts.length) { el.textContent = 'Tidak ada bagian terdeteksi.'; return; }
  parts.forEach((p, i) => {
    const id = 'part' + i;
    const lab = document.createElement('label');
    lab.className = 'chk';
    const inp = document.createElement('input');
    inp.type = 'checkbox'; inp.id = id; inp.checked = p.node.visible;
    inp.addEventListener('change', () => { p.node.visible = inp.checked; sunDirty = true; });
    const span = document.createElement('span');
    span.textContent = p.label;
    lab.append(inp, span);
    el.append(lab);
  });
  const auto = parts.some((p) => p.kind === 'auto');
  $('partsHint').textContent = auto
    ? 'Nama lantai tidak dikenali, jadi bagian diurutkan otomatis dari bawah ke atas. Beri nama grup LANTAI_1, LANTAI_2, ATAP agar explode lebih rapi.'
    : 'Bagian dikenali dari nama grup di model.';
}
function setPartVisible(pred, v) {
  parts.forEach((p, i) => { if (pred(p)) { p.node.visible = v; const c = $('part' + i); if (c) c.checked = v; } });
  sunDirty = true;
}

// ---------- Sun ----------
function updateSun() {
  sunDirty = false;
  const { dir, elevation } = sunDirection(S.lat, S.month, S.hour, S.north);
  const wb = model ? new THREE.Box3().setFromObject(holder) : new THREE.Box3(new V3(-5, 0, -5), new V3(5, 5, 5));
  const c = wb.getCenter(new V3()), r = Math.max(1, wb.getSize(new V3()).length() / 2);
  sun.position.copy(c).addScaledVector(dir, r * 3);
  sun.target.position.copy(c);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -r * 1.2; sc.right = sc.top = r * 1.2; sc.near = r * 0.5; sc.far = r * 6;
  sc.updateProjectionMatrix();
  const day = Math.max(0, Math.sin(elevation * Math.PI / 180));
  const night = elevation < 0;
  sun.intensity = night ? 0 : 0.4 + 2.6 * Math.min(1, day * 1.6);
  sun.color.setHSL(0.09, 0.9, 0.62 + 0.3 * Math.min(1, day * 2));
  hemi.intensity = night ? 0.25 : 0.45 + 0.35 * day;
  scene.environmentIntensity = night ? 0.15 : 0.6;
  if (!renderer.xr.isPresenting || xrMode === 'vr') {
    scene.background = night ? NIGHT_BG.clone() : DAY_BG.clone().lerp(new THREE.Color(0xf3d9b8), Math.max(0, 0.35 - day));
    ground.material.color.setHex(night ? 0x3a3e46 : 0xd3d5d8);
  }
  shadowDirty();
  $('sunInfo').textContent = night ? 'Matahari di bawah horizon (malam)' : `Ketinggian matahari ${elevation.toFixed(0)}°`;
}

// ---------- Camera views & walk ----------
let tween = null;
function setView(v, instant) {
  exitWalk();
  if (v === 'walk') return enterWalk();
  const c = box.getCenter(new V3()), size = box.getSize(new V3());
  const dist = Math.max(size.x, size.y, size.z) * 1.5 + 4;
  const dirs = { persp: new V3(0.75, 0.5, 1), front: new V3(0, 0.12, 1), side: new V3(1, 0.12, 0), top: new V3(0, 1, 0.0001) };
  const pos = c.clone().addScaledVector((dirs[v] || dirs.persp).normalize(), dist);
  const target = c.clone();
  if (v === 'front' || v === 'side') target.y = size.y * 0.4;
  document.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
  if (instant) { camera.position.copy(pos); controls.target.copy(target); controls.update(); return; }
  tween = { t: 0, p0: camera.position.clone(), t0: controls.target.clone(), p1: pos, t1: target };
}

const walk = { on: false, yaw: 0, pitch: 0, floorY: 0, keys: {}, pad: { f: 0, s: 0 } };
const ray = new THREE.Raycaster();
function walkTargets() { return [holder, ground]; }
function groundBelow(x, y, z) {
  ray.set(new V3(x, y, z), new V3(0, -1, 0)); ray.far = 60;
  const hits = ray.intersectObjects(walkTargets(), true).filter((h) => h.object.visible && isVisible(h.object) && !isGlass(h.object));
  return hits.length ? hits[0].point.y : null;
}
function isGlass(o) { const m = o.material; return m && !Array.isArray(m) && m.transparent && m.opacity < 0.5; }
function isVisible(o) { while (o) { if (!o.visible) return false; o = o.parent; } return true; }
function enterWalk() {
  walk.on = true; controls.enabled = false;
  const c = box.getCenter(new V3());
  const x = c.x, z = box.max.z + 3;
  walk.floorY = groundBelow(x, box.max.y + 5, z) ?? 0;
  camera.position.set(x, walk.floorY + 1.6, z);
  walk.yaw = 0; walk.pitch = -0.05;
  $('dpad').hidden = false;
  document.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === 'walk'));
  toast('Mode jalan: geser layar untuk menoleh, pakai tombol panah atau W A S D untuk berjalan.');
}
function exitWalk() {
  if (!walk.on) return;
  walk.on = false; controls.enabled = true; $('dpad').hidden = true;
  const fwd = new V3(0, 0, -1).applyEuler(camera.rotation);
  controls.target.copy(camera.position).addScaledVector(fwd, 5);
}
function walkStep(dt) {
  const k = walk.keys, f = (k.w || k.arrowup ? 1 : 0) - (k.s || k.arrowdown ? 1 : 0) + walk.pad.f;
  const s = (k.d || k.arrowright ? 1 : 0) - (k.a || k.arrowleft ? 1 : 0) + walk.pad.s;
  const speed = (k.shift ? 3.2 : 1.6) * dt;
  const fw = new V3(-Math.sin(walk.yaw), 0, -Math.cos(walk.yaw)), rt = new V3(Math.cos(walk.yaw), 0, -Math.sin(walk.yaw));
  camera.position.addScaledVector(fw, f * speed).addScaledVector(rt, s * speed);
  const g = groundBelow(camera.position.x, walk.floorY + 1.6, camera.position.z);
  if (g !== null && g <= walk.floorY + 0.45) walk.floorY = g;
  camera.position.y += (walk.floorY + 1.6 - camera.position.y) * Math.min(1, dt * 10);
  camera.rotation.order = 'YXZ';
  camera.rotation.set(walk.pitch, walk.yaw, 0);
}
function walkLevel(dir) {
  const p = camera.position;
  const g = dir > 0 ? groundBelow(p.x, walk.floorY + 4.2, p.z) : groundBelow(p.x, walk.floorY - 0.3, p.z);
  if (g !== null && Math.abs(g - walk.floorY) > 0.8) { walk.floorY = g; camera.position.y = g + 1.6; }
  else toast(dir > 0 ? 'Tidak ada lantai di atas titik ini.' : 'Tidak ada lantai di bawah titik ini.');
}

// ---------- Picking, measure & notes ----------
function pick(ev) {
  const r = renderer.domElement.getBoundingClientRect();
  const ndc = new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera); ray.far = Infinity;
  const hits = ray.intersectObject(holder, true).filter((h) => isVisible(h.object) && passesClip(h.point));
  return hits[0] || null;
}
function passesClip(p) { return clipPlanes.every((pl) => pl.distanceToPoint(p) >= -1e-4); }
function partOf(o) {
  while (o) { const i = parts.findIndex((p) => p.node === o); if (i >= 0) return i; o = o.parent; }
  return -1;
}
function anchorFor(obj, worldPoint) {
  const pi = partOf(obj);
  const node = pi >= 0 ? parts[pi].node : holder;
  return { node, pi, local: node.worldToLocal(worldPoint.clone()) };
}
const worldOf = (a) => a.node.localToWorld(a.local.clone());

function makeLabel(cls, text) {
  const d = document.createElement('div');
  d.className = 'lbl ' + cls; d.textContent = text;
  $('labels').append(d);
  return d;
}

function addMeasurePoint(hit) {
  const a = anchorFor(hit.object, hit.point);
  if (!pending) {
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), new THREE.MeshBasicMaterial({ color: ACCENT, depthTest: false }));
    dot.renderOrder = 10; scene.add(dot);
    pending = { a, dot };
    toast('Pilih titik kedua.');
    return;
  }
  const geo = new THREE.BufferGeometry().setFromPoints([new V3(), new V3()]);
  const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: ACCENT, depthTest: false }));
  line.renderOrder = 10;
  const dot2 = pending.dot.clone(); scene.add(line, dot2);
  measures.push({ a: pending.a, b: a, line, dots: [pending.dot, dot2], el: makeLabel('m', '') });
  pending = null;
}
function clearMeasures() {
  for (const m of measures) { scene.remove(m.line, ...m.dots); m.el.remove(); }
  if (pending) scene.remove(pending.dot);
  measures = []; pending = null;
}

function addNote(anchor, text, fromModel) {
  const el = makeLabel('n', '');
  const num = document.createElement('b'); num.textContent = String(notes.length + 1);
  const span = document.createElement('span'); span.textContent = text;
  el.append(num, span);
  el.addEventListener('click', () => el.classList.toggle('open'));
  notes.push({ ...anchor, text, el, fromModel });
}
function clearNotes() { notes.forEach((n) => n.el.remove()); notes = []; }
const noteKey = () => 'maket-notes:' + modelName;
function loadNotes() {
  clearNotes();
  model.updateMatrixWorld(true);
  const empties = [];
  model.traverse((o) => { const m = (o.name || '').match(NOTE_RE); if (m) empties.push([o, prettyName(m[2])]); });
  for (const [o, text] of empties) addNote(anchorFor(o, o.getWorldPosition(new V3())), text, true);
  try {
    const saved = JSON.parse(localStorage.getItem(noteKey()) || '[]');
    for (const s of saved) {
      const node = parts[s.pi]?.node || holder;
      addNote({ node, pi: s.pi, local: new V3().fromArray(s.p) }, s.text, false);
    }
  } catch { /* penyimpanan lokal tidak tersedia */ }
}
function saveNotes() {
  try {
    localStorage.setItem(noteKey(), JSON.stringify(notes.filter((n) => !n.fromModel).map((n) => ({ pi: n.pi, p: n.local.toArray(), text: n.text }))));
  } catch { /* abaikan */ }
}

let noteHit = null;
function openNoteDialog(hit) {
  noteHit = hit;
  $('noteText').value = '';
  $('noteDlg').hidden = false;
  $('noteText').focus();
}

const _p = new V3();
function updateLabels() {
  const w = renderer.domElement.clientWidth, h = renderer.domElement.clientHeight;
  const place = (el, p, extraHide) => {
    _p.copy(p).project(camera);
    const hide = extraHide || _p.z > 1 || renderer.xr.isPresenting;
    el.style.display = hide ? 'none' : '';
    if (!hide) el.style.transform = `translate(${(_p.x * 0.5 + 0.5) * w}px, ${(-_p.y * 0.5 + 0.5) * h}px) translate(-50%, -50%)`;
  };
  for (const n of notes) { const p = worldOf(n); place(n.el, p, !isVisible(n.node) || !passesClip(p)); }
  for (const m of measures) {
    const a = worldOf(m.a), b = worldOf(m.b);
    m.dots[0].position.copy(a); m.dots[1].position.copy(b);
    const pos = m.line.geometry.attributes.position;
    pos.setXYZ(0, a.x, a.y, a.z); pos.setXYZ(1, b.x, b.y, b.z); pos.needsUpdate = true;
    m.line.geometry.computeBoundingSphere();
    const d = a.distanceTo(b) / stage.scale.x;
    m.el.textContent = d.toFixed(2) + ' m';
    place(m.el, a.clone().add(b).multiplyScalar(0.5));
  }
  if (pending) pending.dot.position.copy(worldOf(pending.a));
}

// ---------- WebXR ----------
let xrMode = null; // 'table' | 'site' | 'vr'
const xrSupport = { ar: false, vr: false };
const ar = {
  hitSrc: null, lastHit: null, hitPos: new V3(), placed: false, phase: '', A: null,
  base: new THREE.Matrix4(), anchor: null, anchorRel: null, nudge: { x: 0, y: 0, z: 0, yaw: 0 }, rot: 0, scale: 1 / 50, step: 0.05, pins: [],
};
const reticle = new THREE.Mesh(new THREE.RingGeometry(0.07, 0.095, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: ACCENT }));
reticle.matrixAutoUpdate = false; reticle.visible = false; scene.add(reticle);

async function checkXR() {
  if (navigator.xr) {
    try { xrSupport.ar = await navigator.xr.isSessionSupported('immersive-ar'); } catch { /* tidak didukung */ }
    try { xrSupport.vr = await navigator.xr.isSessionSupported('immersive-vr'); } catch { /* tidak didukung */ }
  }
  const lines = [];
  lines.push(xrSupport.ar ? 'AR tersedia di perangkat ini.' : 'AR (WebXR) tidak tersedia di browser ini.');
  lines.push(xrSupport.vr ? 'VR tersedia (headset terdeteksi).' : 'VR tidak terdeteksi.');
  if (isIOS) lines.push('iPhone/iPad belum mendukung WebXR di Safari. Pakai tombol AR iPhone (Quick Look): model bisa ditaruh di meja atau lantai, tapi tanpa explode dan potongan.');
  if (inFrame) lines.push('Halaman ini sedang dibuka di dalam bingkai. Browser biasanya memblokir kamera dan AR di dalam bingkai; buka versi yang di-hosting untuk AR.');
  $('xrInfo').textContent = lines.join(' ');
  $('arTableBtn').disabled = !xrSupport.ar; $('arSiteBtn').disabled = !xrSupport.ar; $('vrBtn').disabled = !xrSupport.vr;
  $('iosBox').hidden = !isIOS;
}

function xrError(e) {
  console.error(e);
  toast('AR/VR tidak bisa dimulai di halaman ini: ' + (e?.message || e) + (inFrame ? ' Buka versi yang di-hosting (bukan di dalam bingkai).' : ''), 8000);
}

async function startAR(mode) {
  if (!navigator.xr) return xrError(new Error('browser tidak punya WebXR'));
  if (renderer.xr.isPresenting) return;
  exitWalk();
  let session;
  $('arOverlay').hidden = false;
  try {
    session = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['hit-test'], optionalFeatures: ['dom-overlay', 'anchors', 'light-estimation'], domOverlay: { root: $('arOverlay') },
    });
  } catch (e) { $('arOverlay').hidden = true; return xrError(e); }
  xrMode = mode;
  renderer.shadowMap.autoUpdate = true;
  renderer.xr.setReferenceSpaceType('local');
  await renderer.xr.setSession(session);
  scene.background = null; ground.visible = grid.visible = false; shadowCatcher.visible = true;
  stage.visible = false;
  ar.placed = false; ar.nudge = { x: 0, y: 0, z: 0, yaw: 0 }; ar.rot = 0; ar.anchor = null; ar.anchorRel = null;
  ar.phase = mode === 'site' ? ($('siteMethod').value === 'quick' ? 'quick' : 'A') : 'table';
  ar.scale = mode === 'table' ? 1 / Number($('arScale').value) : 1;
  if (mode === 'site') setPartVisible((p) => p.kind === 'site', false);
  session.requestReferenceSpace('viewer').then((vs) => session.requestHitTestSource({ space: vs })).then((s) => (ar.hitSrc = s)).catch(xrError);
  session.addEventListener('select', onARSelect);
  session.addEventListener('end', onXREnd);
  const ov = $('arOverlay');
  ov.hidden = false; ov.dataset.mode = mode;
  ov.classList.toggle('placed', false);
  updateARHint();
  updateSun();
}

function updateARHint() {
  const h = $('arHint');
  if (!ar.lastHit && !ar.placed) h.textContent = 'Gerakkan HP perlahan ke arah lantai atau meja sampai cincin oranye muncul.';
  else if (ar.phase === 'table' && !ar.placed) h.textContent = 'Tap untuk menaruh maket di atas meja.';
  else if (ar.phase === 'quick' && !ar.placed) h.textContent = 'Tap di tanah untuk menaruh bangunan skala 1:1. Bagian depan akan menghadap Anda.';
  else if (ar.phase === 'A') h.textContent = `Titik A: tap sudut KIRI sisi ${edgeName(S.edge)} (patok atau sudut lahan).`;
  else if (ar.phase === 'B') h.textContent = `Titik B: tap sudut KANAN sisi ${edgeName(S.edge)}.`;
  else h.textContent = xrMode === 'table' ? 'Putar, ubah skala, explode, atau potong maket dengan tombol di bawah.' : 'Geser dan putar halus agar pas dengan patok. Pakai transparansi atau garis untuk cek progres.';
}
const edgeName = (e) => ({ front: 'depan', back: 'belakang', left: 'kiri', right: 'kanan' }[e]);

function faceYaw(pos) {
  const cam = renderer.xr.getCamera().getWorldPosition(new V3());
  return Math.atan2(cam.x - pos.x, cam.z - pos.z);
}
function setBase(pos, yaw) { ar.base.makeRotationY(yaw).setPosition(pos); }
function createAnchor(hit) {
  if (ar.anchor) { try { ar.anchor.delete(); } catch { /* abaikan */ } }
  ar.anchor = null; ar.anchorRel = null;
  if (hit?.createAnchor) hit.createAnchor().then((a) => { ar.anchor = a; ar.anchorRel = null; }).catch(() => {});
}
function addPin(pos) {
  const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.6, 10), new THREE.MeshBasicMaterial({ color: ACCENT }));
  pin.position.copy(pos).add(new V3(0, 0.3, 0)); scene.add(pin); ar.pins.push(pin);
}
function clearPins() { ar.pins.forEach((p) => scene.remove(p)); ar.pins = []; }

function onARSelect(e) {
  if (ar.placed && ar.phase !== 'B') return;
  if (e?.frame && ar.hitSrc) {
    const res = e.frame.getHitTestResults(ar.hitSrc);
    const pose = res[0]?.getPose(renderer.xr.getReferenceSpace());
    if (pose) { ar.lastHit = res[0]; ar.hitPos.setFromMatrixPosition(new THREE.Matrix4().fromArray(pose.transform.matrix)); }
  }
  if (!ar.lastHit) { updateARHint(); return; }
  const pos = ar.hitPos.clone();
  if (ar.phase === 'table' || ar.phase === 'quick') {
    alignG.position.set(0, 0, 0); alignG.rotation.set(0, 0, 0);
    setBase(pos, faceYaw(pos));
    createAnchor(ar.lastHit);
    placeDone();
  } else if (ar.phase === 'A') {
    ar.A = pos; addPin(pos); ar.phase = 'B';
    createAnchor(ar.lastHit);
  } else if (ar.phase === 'B') {
    const B = pos; addPin(B);
    const [ap, bp] = edgeCorners(refBox, S.edge);
    const t = alignTransform(ap, bp);
    alignG.rotation.set(0, t.rotY, 0); alignG.position.copy(t.pos);
    setBase(ar.A, yawFromTo(ar.A, B));
    ar.anchorRel = null;
    const measured = Math.hypot(B.x - ar.A.x, B.z - ar.A.z);
    const diff = Math.round((measured - t.length) * 100) || 0;
    $('arInfo').textContent = `Jarak A–B terukur ${measured.toFixed(2)} m, sisi model ${t.length.toFixed(2)} m (selisih ${diff > 0 ? '+' : ''}${diff} cm).`;
    ar.phase = 'done';
    placeDone();
  }
  updateARHint();
}
function placeDone() {
  ar.placed = true; stage.visible = true; reticle.visible = false;
  $('arOverlay').classList.add('placed');
  composeStage();
  sunDirty = true;
}
function composeStage() {
  const n = new THREE.Matrix4();
  if (xrMode === 'table') n.makeRotationY(ar.rot).scale(new V3(ar.scale, ar.scale, ar.scale));
  else n.makeTranslation(ar.nudge.x, ar.nudge.y, ar.nudge.z).multiply(new THREE.Matrix4().makeRotationY(ar.nudge.yaw));
  const m = ar.base.clone().multiply(n);
  m.decompose(stage.position, stage.quaternion, stage.scale);
  stage.updateMatrixWorld(true);
  shadowDirty();
}
function rePlace() {
  ar.placed = false; stage.visible = false; clearPins();
  ar.phase = xrMode === 'table' ? 'table' : ($('siteMethod').value === 'quick' ? 'quick' : 'A');
  ar.nudge = { x: 0, y: 0, z: 0, yaw: 0 }; $('arInfo').textContent = '';
  $('arOverlay').classList.remove('placed');
  updateARHint();
}

function arFrame(frame) {
  const ref = renderer.xr.getReferenceSpace();
  if (ar.hitSrc) {
    const res = frame.getHitTestResults(ar.hitSrc);
    if (res.length) {
      const pose = res[0].getPose(ref);
      if (pose) {
        reticle.matrix.fromArray(pose.transform.matrix);
        ar.hitPos.setFromMatrixPosition(reticle.matrix);
        if (!ar.lastHit) { ar.lastHit = res[0]; updateARHint(); } else ar.lastHit = res[0];
      }
    } else ar.lastHit = null;
    reticle.visible = !!ar.lastHit && (!ar.placed || ar.phase === 'B');
  }
  if (ar.anchor && frame.trackedAnchors?.has(ar.anchor)) {
    const ap = frame.getPose(ar.anchor.anchorSpace, ref);
    if (ap) {
      const M = new THREE.Matrix4().fromArray(ap.transform.matrix);
      if (!ar.anchorRel) { if (ar.placed) ar.anchorRel = M.clone().invert().multiply(ar.base); }
      else { ar.base.copy(M).multiply(ar.anchorRel); if (ar.placed) composeStage(); }
    }
  }
}

function onXREnd() {
  const was = xrMode;
  xrMode = null;
  renderer.shadowMap.autoUpdate = false; shadowDirty();
  if (ar.anchor) { try { ar.anchor.delete(); } catch { /* abaikan */ } }
  ar.hitSrc = null; ar.lastHit = null; ar.anchor = null; ar.placed = false;
  clearPins(); reticle.visible = false; vrMarker.visible = false;
  $('arOverlay').hidden = true;
  resetStage();
  stage.visible = true; ground.visible = true; grid.visible = S.grid; shadowCatcher.visible = false;
  if (was === 'site') setPartVisible((p) => p.kind === 'site', true);
  setExplode(S.explode);
  sunDirty = true;
  onResize();
}

// --- VR ---
const vrMarker = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.28, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: ACCENT }));
vrMarker.visible = false; scene.add(vrMarker);
const vr = { baseRef: null, maket: false, target: 0, hit: null };
const controllers = [0, 1].map((i) => {
  const c = renderer.xr.getController(i);
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new V3(), new V3(0, 0, -1)]), new THREE.LineBasicMaterial({ color: ACCENT }));
  line.scale.z = 8; c.add(line);
  c.addEventListener('selectstart', () => (c.userData.sel = true));
  c.addEventListener('selectend', () => {
    c.userData.sel = false;
    if (xrMode !== 'vr') return;
    if (vr.maket) { vr.target = vr.target > 0.5 ? 0 : 1; return; }
    if (vr.hit) teleport(vr.hit);
  });
  c.addEventListener('squeezestart', () => { if (xrMode === 'vr') toggleMaket(); });
  scene.add(c);
  return c;
});
function teleport(p) {
  if (!vr.baseRef) return;
  const t = new XRRigidTransform({ x: -p.x, y: -p.y, z: -p.z, w: 1 }, { x: 0, y: 0, z: 0, w: 1 });
  renderer.xr.setReferenceSpace(vr.baseRef.getOffsetReferenceSpace(t));
}
function toggleMaket() {
  vr.maket = !vr.maket;
  if (vr.maket) {
    const cam = renderer.xr.getCamera();
    const cp = cam.getWorldPosition(new V3());
    const fw = new V3(0, 0, -1).applyQuaternion(cam.getWorldQuaternion(new THREE.Quaternion())); fw.y = 0; fw.normalize();
    const size = box.getSize(new V3());
    const s = 0.9 / Math.max(size.x, size.z, 1);
    stage.scale.setScalar(s);
    stage.position.copy(cp).addScaledVector(fw, 0.9); stage.position.y = cp.y - 0.65;
    stage.rotation.set(0, Math.atan2(-fw.x, -fw.z), 0);
  } else { resetStage(); vr.target = 0; }
  stage.updateMatrixWorld(true);
  sunDirty = true;
}
async function startVR() {
  if (!navigator.xr) return xrError(new Error('browser tidak punya WebXR'));
  exitWalk();
  let session;
  try { session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'] }); }
  catch (e) { return xrError(e); }
  xrMode = 'vr'; vr.maket = false; vr.target = S.explode;
  renderer.shadowMap.autoUpdate = true;
  renderer.xr.setReferenceSpaceType('local-floor');
  await renderer.xr.setSession(session);
  vr.baseRef = renderer.xr.getReferenceSpace();
  teleport(new V3(box.getCenter(new V3()).x, 0, box.max.z + 4));
  session.addEventListener('end', onXREnd);
}
function vrFrame(dt) {
  vr.hit = null; vrMarker.visible = false;
  if (Math.abs(S.explode - vr.target) > 0.001) setExplode(S.explode + Math.sign(vr.target - S.explode) * Math.min(Math.abs(vr.target - S.explode), dt * 1.5));
  if (vr.maket) return;
  for (const c of controllers) {
    if (!c.userData.sel) continue;
    const m = new THREE.Matrix4().extractRotation(c.matrixWorld);
    ray.ray.origin.setFromMatrixPosition(c.matrixWorld);
    ray.ray.direction.set(0, 0, -1).applyMatrix4(m); ray.far = 60;
    const h = ray.intersectObjects([holder, ground], true).find((x) => isVisible(x.object) && x.face && x.face.normal.clone().transformDirection(x.object.matrixWorld).y > 0.6);
    if (h) { vr.hit = h.point; vrMarker.position.copy(h.point).add(new V3(0, 0.02, 0)); vrMarker.visible = true; }
  }
}

// --- iPhone: Quick Look via model-viewer ---
let mv = null;
async function prepareQuickLook() {
  if (!model) return;
  const btn = $('iosPrep'); btn.disabled = true; btn.textContent = 'Menyiapkan…';
  try {
    const edgesOn = []; model.traverse((o) => { if (o.userData.isEdge && o.visible) { edgesOn.push(o); o.visible = false; } });
    const glb = await new GLTFExporter().parseAsync(holder, { binary: true, onlyVisible: true });
    edgesOn.forEach((o) => (o.visible = true));
    const url = URL.createObjectURL(new Blob([glb], { type: 'model/gltf-binary' }));
    if (!customElements.get('model-viewer')) await import(MV_URL);
    if (mv) mv.remove();
    mv = document.createElement('model-viewer');
    mv.setAttribute('ar', ''); mv.setAttribute('ar-modes', 'quick-look webxr scene-viewer');
    mv.setAttribute('ar-scale', 'auto'); mv.setAttribute('ar-placement', 'floor');
    mv.setAttribute('loading', 'eager');
    mv.className = 'mv';
    document.body.append(mv);
    await new Promise((res, rej) => { mv.addEventListener('load', res, { once: true }); mv.addEventListener('error', rej, { once: true }); mv.src = url; });
    $('iosOpen').disabled = false;
    btn.textContent = 'Siap';
    toast('Model siap. Tekan "Buka AR iPhone".');
  } catch (e) {
    console.error(e); btn.disabled = false; btn.textContent = 'Siapkan AR iPhone';
    toast('Gagal menyiapkan Quick Look: ' + (e?.message || e), 7000);
  }
}

// ---------- UI wiring ----------
function syncInputs(key, v) { document.querySelectorAll(`[data-bind="${key}"]`).forEach((el) => { if (+el.value !== v * 100) el.value = String(Math.round(v * 100)); }); updateReadouts(); }
function updateReadouts() {
  const size = box.getSize(new V3());
  const fmtCut = (v, len, min) => (v >= 0.999 ? 'tidak dipotong' : (min + len * v).toFixed(2) + ' m');
  document.querySelectorAll('[data-out="explode"]').forEach((e) => (e.textContent = Math.round(S.explode * 100) + '%'));
  document.querySelectorAll('[data-out="cutH"]').forEach((e) => (e.textContent = fmtCut(S.cutH, size.y, 0)));
  document.querySelectorAll('[data-out="cutZ"]').forEach((e) => (e.textContent = fmtCut(S.cutZ, size.z, box.min.z)));
  document.querySelectorAll('[data-out="opacity"]').forEach((e) => (e.textContent = Math.round(S.opacity * 100) + '%'));
  $('hourOut').textContent = `${String(Math.floor(S.hour)).padStart(2, '0')}.${String(Math.round((S.hour % 1) * 60)).padStart(2, '0')}`;
}
function bindRange(key, fn) {
  document.querySelectorAll(`[data-bind="${key}"]`).forEach((el) => el.addEventListener('input', () => { fn(+el.value / 100); syncInputs(key, +el.value / 100); }));
}
bindRange('explode', (v) => setExplode(v));
bindRange('cutH', (v) => (S.cutH = v));
bindRange('cutZ', (v) => (S.cutZ = v));
bindRange('opacity', (v) => { S.opacity = v; applyLook(); });
document.querySelectorAll('[data-style]').forEach((b) => b.addEventListener('click', () => {
  S.style = b.dataset.style; applyLook();
  document.querySelectorAll('[data-style]').forEach((x) => x.classList.toggle('on', x.dataset.style === S.style));
}));
document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
document.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => {
  S.tab = b.dataset.tab;
  document.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('on', x.dataset.tab === S.tab));
  document.querySelectorAll('[data-for]').forEach((s) => (s.hidden = s.dataset.for !== S.tab));
}));
$('hour').addEventListener('input', (e) => { S.hour = +e.target.value; sunDirty = true; updateReadouts(); });
$('month').value = String(S.month);
$('month').addEventListener('change', (e) => { S.month = +e.target.value; sunDirty = true; });
$('lat').addEventListener('change', (e) => { const v = parseFloat(e.target.value); if (!isNaN(v)) { S.lat = Math.max(-66, Math.min(66, v)); sunDirty = true; } });
$('north').addEventListener('input', (e) => { S.north = +e.target.value; $('northOut').textContent = S.north + '°'; sunDirty = true; });
$('gridChk').addEventListener('change', (e) => { S.grid = e.target.checked; grid.visible = S.grid; });
$('units').addEventListener('change', (e) => { S.units = e.target.value; S.unitsForced = true; applyUnits(true); loadNotes(); });
$('edge').addEventListener('change', (e) => (S.edge = e.target.value));
$('arScale').addEventListener('change', (e) => { ar.scale = 1 / Number(e.target.value); if (xrMode === 'table' && ar.placed) composeStage(); });

function setTool(t) {
  S.tool = S.tool === t ? null : t;
  if (pending) { scene.remove(pending.dot); pending = null; }
  $('measureBtn').classList.toggle('on', S.tool === 'measure');
  $('noteBtn').classList.toggle('on', S.tool === 'note');
  if (S.tool === 'measure') toast('Ukur: klik dua titik pada model.');
  if (S.tool === 'note') toast('Catatan: klik titik pada model untuk menaruh catatan.');
}
$('measureBtn').addEventListener('click', () => setTool('measure'));
$('noteBtn').addEventListener('click', () => setTool('note'));
$('clearBtn').addEventListener('click', () => { clearMeasures(); notes.filter((n) => !n.fromModel).forEach((n) => n.el.remove()); notes = notes.filter((n) => n.fromModel); saveNotes(); });
$('noteSave').addEventListener('click', () => {
  const text = $('noteText').value.trim();
  if (text && noteHit) { addNote(anchorFor(noteHit.object, noteHit.point), text, false); saveNotes(); }
  $('noteDlg').hidden = true; noteHit = null;
});
$('noteCancel').addEventListener('click', () => { $('noteDlg').hidden = true; noteHit = null; });
$('noteForm').addEventListener('submit', (e) => { e.preventDefault(); $('noteSave').click(); });

$('openBtn').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', (e) => { if (e.target.files.length) loadFiles(e.target.files); e.target.value = ''; });
$('demoBtn').addEventListener('click', () => { S.unitsForced = false; lastSource = null; lastName = 'rumah-contoh'; setModel(buildDemoHouse(), 'Rumah contoh'); invalidate(); });
$('quality').addEventListener('change', (e) => applyQuality(e.target.value));
$('compressBtn').addEventListener('click', compressModel);
$('saveBtn').addEventListener('click', saveOptimized);
$('shareBtn').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(location.href); toast('Link disalin.' + (modelName !== 'Rumah contoh' && !new URLSearchParams(location.search).get('model') ? ' Catatan: model dari file lokal tidak ikut di link. Simpan di folder models/ lalu pakai ?model=models/nama.glb' : '')); }
  catch { toast('Tidak bisa menyalin. Link: ' + location.href, 8000); }
});
$('arTableBtn').addEventListener('click', () => startAR('table'));
$('arSiteBtn').addEventListener('click', () => startAR('site'));
$('vrBtn').addEventListener('click', startVR);
$('iosPrep').addEventListener('click', prepareQuickLook);
$('iosOpen').addEventListener('click', () => { if (mv?.canActivateAR) mv.activateAR(); else toast('Quick Look tidak tersedia di perangkat atau halaman ini.'); });
$('sheetBtn').addEventListener('click', () => $('panel').classList.toggle('min'));

// AR overlay
const ov = $('arOverlay');
ov.querySelectorAll('.ui').forEach((el) => el.addEventListener('beforexrselect', (e) => e.preventDefault()));
$('arExit').addEventListener('click', () => renderer.xr.getSession()?.end());
$('arReplace').addEventListener('click', rePlace);
$('arRotL').addEventListener('click', () => { ar.rot += Math.PI / 12; composeStage(); });
$('arRotR').addEventListener('click', () => { ar.rot -= Math.PI / 12; composeStage(); });
$('arStep').addEventListener('click', (e) => { ar.step = ar.step === 0.05 ? 0.5 : 0.05; e.target.textContent = ar.step === 0.05 ? 'Langkah 5 cm' : 'Langkah 50 cm'; });
const nudge = (dx, dz, dy, dyaw) => { if (!ar.placed) return; ar.nudge.x += dx * ar.step; ar.nudge.z += dz * ar.step; ar.nudge.y += dy; ar.nudge.yaw += dyaw; composeStage(); };
$('nL').addEventListener('click', () => nudge(-1, 0, 0, 0));
$('nR').addEventListener('click', () => nudge(1, 0, 0, 0));
$('nF').addEventListener('click', () => nudge(0, -1, 0, 0));
$('nB').addEventListener('click', () => nudge(0, 1, 0, 0));
$('nUp').addEventListener('click', () => nudge(0, 0, 0.05, 0));
$('nDn').addEventListener('click', () => nudge(0, 0, -0.05, 0));
$('nRotL').addEventListener('click', () => nudge(0, 0, 0, 0.5 * Math.PI / 180));
$('nRotR').addEventListener('click', () => nudge(0, 0, 0, -0.5 * Math.PI / 180));

// Pointer: klik alat & menoleh di mode jalan
let down = null;
renderer.domElement.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY }; if (walk.on) renderer.domElement.setPointerCapture(e.pointerId); });
renderer.domElement.addEventListener('pointermove', (e) => {
  if (!down || !walk.on) return;
  walk.yaw -= (e.clientX - down.lx) * 0.005; walk.pitch = Math.max(-1.3, Math.min(1.3, walk.pitch - (e.clientY - down.ly) * 0.005));
  down.lx = e.clientX; down.ly = e.clientY;
});
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!down) return;
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6;
  down = null;
  if (moved || !S.tool || !model) return;
  const hit = pick(e);
  if (!hit) return;
  if (S.tool === 'measure') addMeasurePoint(hit); else openNoteDialog(hit);
});
addEventListener('keydown', (e) => {
  if (e.target.closest?.('input,textarea,select')) return;
  const k = e.key.toLowerCase(); walk.keys[k] = true; if (e.shiftKey) walk.keys.shift = true;
  if (k === 'escape') { setTool(null); S.tool = null; $('measureBtn').classList.remove('on'); $('noteBtn').classList.remove('on'); }
});
addEventListener('keyup', (e) => { walk.keys[e.key.toLowerCase()] = false; if (!e.shiftKey) walk.keys.shift = false; });
document.querySelectorAll('[data-pad]').forEach((b) => {
  const [f, s] = b.dataset.pad.split(',').map(Number);
  const on = (ev) => { ev.preventDefault(); walk.pad.f = f; walk.pad.s = s; };
  const off = () => { walk.pad.f = 0; walk.pad.s = 0; };
  b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointerleave', off); b.addEventListener('pointercancel', off);
});
$('lvlUp').addEventListener('click', () => walkLevel(1));
$('lvlDn').addEventListener('click', () => walkLevel(-1));

// Drag & drop
let dragN = 0;
addEventListener('dragenter', (e) => { e.preventDefault(); dragN++; $('drop').hidden = false; });
addEventListener('dragleave', () => { if (--dragN <= 0) { dragN = 0; $('drop').hidden = true; } });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); dragN = 0; $('drop').hidden = true; if (e.dataTransfer?.files?.length) loadFiles(e.dataTransfer.files); });

// Toast & loading
let toastT = 0;
function toast(msg, ms = 4000) { invalidate(); const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms); }
function showLoading(msg) { $('loading').hidden = false; $('loading').textContent = msg; }
function hideLoading() { $('loading').hidden = true; }

function onResize() {
  invalidate();
  if (renderer.xr.isPresenting) return;
  const w = view.clientWidth, h = view.clientHeight;
  renderer.setSize(w, h); camera.aspect = w / Math.max(1, h); camera.updateProjectionMatrix();
}
new ResizeObserver(onResize).observe(view);

// ---------- Loop ----------
const clock = new THREE.Clock();
function render(t, frame) {
  const dt = Math.min(0.05, clock.getDelta());
  if (frame && (xrMode === 'table' || xrMode === 'site')) arFrame(frame);
  if (xrMode === 'vr') vrFrame(dt);
  if (tween) {
    tween.t = Math.min(1, tween.t + dt / 0.7);
    const k = 1 - Math.pow(1 - tween.t, 3);
    camera.position.lerpVectors(tween.p0, tween.p1, k); controls.target.lerpVectors(tween.t0, tween.t1, k);
    if (tween.t >= 1) tween = null;
  }
  if (walk.on) walkStep(dt); else if (!renderer.xr.isPresenting) controls.update();
  const busy = renderer.xr.isPresenting || tween || walk.on || sunDirty || renderer.shadowMap.needsUpdate || performance.now() < activeUntil;
  if (!busy) return;
  stage.updateMatrixWorld(true);
  updateClip();
  if (sunDirty) updateSun();
  updateLabels();
  renderer.render(scene, camera);
}

// ---------- Start ----------
onResize();
setModel(buildDemoHouse(), 'Rumah contoh');
lastName = 'rumah-contoh';
applyQuality('auto');
invalidate(2000);
updateReadouts();
checkXR();
renderer.setAnimationLoop(render);
hideLoading();
const src = new URLSearchParams(location.search).get('model');
if (src) loadFromURL(src);
window.__maket = { scene, parts: () => parts, setExplode, S };
}
