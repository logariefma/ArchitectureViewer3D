// Logika murni (tanpa DOM/WebGL) supaya bisa diuji di Node.
import * as THREE from 'three';

export const UNITS = { m: 1, cm: 0.01, mm: 0.001, in: 0.0254, ft: 0.3048 };

// Tebak satuan dari ukuran terbesar model (glTF standarnya meter).
export function guessUnits(maxDim) {
  if (maxDim > 2000) return 'mm';
  if (maxDim > 400) return 'cm';
  return 'm';
}

// Konvensi nama bagian untuk explode view. Urutan = posisi tumpukan dari bawah.
// Nama harus DIAWALI kata kunci (boleh didahului nomor/tanda), supaya mesh seperti "penutup_atap" tidak ikut terdeteksi.
const P = '^[\\d\\s_.\\-]*';
const RULES = [
  { re: new RegExp(P + '(tapak|site|lahan|landscape|halaman|terrain|kontur|topo)(?![a-z])', 'i'), kind: 'site', label: () => 'Tapak / lahan' },
  { re: new RegExp(P + '(pondasi|fondasi|foundation|basement|sloof|plinth)(?![a-z])', 'i'), kind: 'base', order: 0, label: () => 'Pondasi' },
  { re: new RegExp(P + '(mezanin|mezzanine)(?![a-z])', 'i'), kind: 'floor', order: 15, label: () => 'Mezanin' },
  { re: new RegExp(P + '(?:lantai|floor|level|lvl|storey|story|lt)[\\s_.\\-]*(\\d+)(?!\\d)', 'i'), kind: 'floor', order: (m) => Number(m[1]) * 10, label: (m) => 'Lantai ' + Number(m[1]) },
  { re: new RegExp(P + '(atap|roof|dak|attic)(?![a-z])', 'i'), kind: 'roof', order: 1000, label: () => 'Atap' },
];

export const NOTE_RE = /^(catatan|note|info)[\s_:\-]+(.+)$/i;

function matchRule(name) {
  if (!name || NOTE_RE.test(name)) return null;
  for (const r of RULES) {
    const m = name.match(r.re);
    if (m) return {
      kind: r.kind,
      order: typeof r.order === 'function' ? r.order(m) : (r.order ?? 0),
      label: r.label(m),
    };
  }
  return null;
}

function centerY(node) {
  const b = new THREE.Box3().setFromObject(node);
  return b.isEmpty() ? 0 : (b.min.y + b.max.y) / 2;
}

// Batas semua mesh, kecuali yang ada di bawah node dalam `skip`. Nilai tak hingga/NaN diabaikan.
export function meshBox(root, skip = []) {
  const bb = new THREE.Box3(), tmp = new THREE.Box3();
  root.updateMatrixWorld(true);
  const skipSet = new Set(skip);
  const walk = (o) => {
    if (skipSet.has(o)) return;
    if (o.isMesh && o.geometry?.attributes?.position) {
      tmp.makeEmpty().expandByObject(o, !o.isInstancedMesh && !o.isSkinnedMesh); // presisi: kotak cepat bisa membengkak pada geometri terkuantisasi
      if (!tmp.isEmpty() && [tmp.min.x, tmp.min.y, tmp.min.z, tmp.max.x, tmp.max.y, tmp.max.z].every(Number.isFinite)) bb.union(tmp);
      return; // anak mesh (mis. garis tepi) tidak dihitung
    }
    for (const c of o.children) walk(c);
  };
  walk(root);
  return bb;
}

// Cari bagian bangunan (lantai, atap, dst). Hasil: [{node,label,kind,order,static,idx}]
export function findParts(root) {
  root.updateMatrixWorld(true);
  const found = [];
  const queue = [{ n: root, d: 0 }];
  while (queue.length) {
    const { n, d } = queue.shift();
    const r = n === root ? null : matchRule(n.name);
    if (r) { found.push({ node: n, ...r }); continue; }
    if (d < 5) for (const c of n.children) queue.push({ n: c, d: d + 1 });
  }
  let parts;
  const named = found.filter((p) => p.kind !== 'site');
  let trust = named.length >= 2;
  if (trust) {
    // Pastikan bagian bernama mencakup sebagian besar bangunan; kalau tidak, pakai urutan otomatis.
    const all = meshBox(root, found.filter((p) => p.kind === 'site').map((p) => p.node));
    const nb = new THREE.Box3(); named.forEach((p) => nb.union(meshBox(p.node)));
    const d0 = all.isEmpty() ? 0 : all.getSize(new THREE.Vector3()).length();
    const d1 = nb.isEmpty() ? 0 : nb.getSize(new THREE.Vector3()).length();
    if (d0 > 0 && d1 < d0 * 0.6) trust = false;
  }
  if (trust) {
    parts = found;
    parts.forEach((p) => (p.cy = centerY(p.node)));
    parts.sort((a, b) => (a.kind === 'site') - (b.kind === 'site') || a.order - b.order || a.cy - b.cy);
  } else {
    // Cadangan: turun ke node pertama yang punya >1 anak, urutkan anaknya dari bawah ke atas.
    let n = root;
    while (n.children.length === 1 && n.children[0].children.length) n = n.children[0];
    let kids = n.children.filter((c) => !NOTE_RE.test(c.name || ''));
    if (kids.length > 12) kids = [n]; // terlalu banyak objek lepas: anggap satu bagian
    parts = kids.map((c, i) => {
      const r = matchRule(c.name);
      const label = c === n ? 'Seluruh model' : (r?.label || prettyName(c.name) || 'Bagian ' + (i + 1));
      return { node: c, kind: r?.kind || 'auto', label, order: 0, cy: centerY(c) };
    });
    parts.sort((a, b) => (a.kind === 'site') - (b.kind === 'site') || a.cy - b.cy);
    parts.forEach((p, i) => (p.order = i));
  }
  let i = 0;
  for (const p of parts) {
    p.static = p.kind === 'site';
    p.idx = p.static ? 0 : i++;
  }
  // Label unik
  const seen = {};
  for (const p of parts) { seen[p.label] = (seen[p.label] || 0) + 1; if (seen[p.label] > 1) p.label += ' (' + seen[p.label] + ')'; }
  return parts;
}

export function prettyName(name) {
  return (name || '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
}

// Posisi matahari sederhana. lat derajat, month 1-12, hour waktu matahari lokal, north = rotasi arah utara (derajat, 0 = utara ke arah -Z).
export function sunDirection(lat, month, hour, northDeg = 0) {
  const rad = Math.PI / 180;
  const day = Math.round((month - 1) * 30.4 + 15);
  const decl = 23.44 * Math.sin(rad * (360 / 365) * (284 + day));
  const H = 15 * (hour - 12);
  const sinEl = Math.sin(lat * rad) * Math.sin(decl * rad) + Math.cos(lat * rad) * Math.cos(decl * rad) * Math.cos(H * rad);
  const el = Math.asin(Math.max(-1, Math.min(1, sinEl)));
  const az = Math.atan2(-Math.cos(decl * rad) * Math.sin(H * rad),
    Math.sin(decl * rad) * Math.cos(lat * rad) - Math.cos(decl * rad) * Math.sin(lat * rad) * Math.cos(H * rad));
  const a = az + northDeg * rad; // azimut dari utara, searah jarum jam (timur = +X)
  const dir = new THREE.Vector3(Math.cos(el) * Math.sin(a), Math.sin(el), -Math.cos(el) * Math.cos(a));
  return { dir, elevation: el / rad, azimuth: ((az / rad) + 360) % 360 };
}

// Dua sudut acuan pada sisi bangunan, dilihat dari luar: A = kiri, B = kanan.
export function edgeCorners(box, edge) {
  const { min, max } = box;
  const V = (x, z) => new THREE.Vector3(x, 0, z);
  switch (edge) {
    case 'back': return [V(max.x, min.z), V(min.x, min.z)];
    case 'left': return [V(min.x, min.z), V(min.x, max.z)];
    case 'right': return [V(max.x, max.z), V(max.x, min.z)];
    default: return [V(min.x, max.z), V(max.x, max.z)]; // depan (+Z)
  }
}

// Sudut rotasi Y yang memetakan sumbu +X ke arah A->B (horizontal).
export function yawFromTo(a, b) {
  return Math.atan2(-(b.z - a.z), b.x - a.x);
}

// Transform untuk grup penyelaras: sudut A' ke titik nol, sisi A'B' searah +X.
export function alignTransform(ap, bp) {
  const yaw = yawFromTo(ap, bp);
  const rotY = -yaw;
  const pos = ap.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), rotY).multiplyScalar(-1);
  return { rotY, pos, length: ap.distanceTo(bp) };
}
