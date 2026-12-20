// Rumah contoh 2 lantai, dibangun prosedural. Satuan meter, depan menghadap +Z.
// Grup diberi nama sesuai konvensi: TAPAK, PONDASI, LANTAI_1, LANTAI_2, ATAP.
import * as THREE from 'three';

const M = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...o });

export function buildDemoHouse() {
  const mat = {
    plaster: M(0xf2efe9, { roughness: 0.9 }),
    accent: M(0x3b3f45, { roughness: 0.7 }),
    concrete: M(0xb9b6ae),
    floor: M(0xd9cbb3, { roughness: 0.6 }),
    wood: M(0x9a6b45, { roughness: 0.55 }),
    roof: M(0x4a4d52, { roughness: 0.6 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x9cc3da, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.32, depthWrite: false }),
    frame: M(0x2a2c30, { roughness: 0.4, metalness: 0.4 }),
    fabric: M(0x6d7f8c, { roughness: 1 }),
    bed: M(0xe6e2da, { roughness: 1 }),
    grass: M(0x7d9a5b, { roughness: 1 }),
    paving: M(0xa8a49c, { roughness: 0.95 }),
    leaf: M(0x4f7a3a, { roughness: 1 }),
    trunk: M(0x6b4c33, { roughness: 1 }),
  };

  const box = (g, w, h, d, m, x, y, z, name) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(x, y + h / 2, z);
    mesh.castShadow = mesh.receiveShadow = true;
    if (name) mesh.name = name;
    g.add(mesh);
    return mesh;
  };

  // Dinding sejajar sumbu X (axis 'x') atau Z (axis 'z'), dengan bukaan jendela/pintu.
  const wall = (g, axis, a0, a1, c, y0, h, t, openings = [], m = mat.plaster) => {
    const seg = (s0, s1, yb, hh, mm) => {
      const len = s1 - s0; if (len <= 0.001 || hh <= 0.001) return;
      const mid = (s0 + s1) / 2;
      if (axis === 'x') box(g, len, hh, t, mm, mid, yb, c); else box(g, t, hh, len, mm, c, yb, mid);
    };
    let cur = a0;
    const ops = [...openings].sort((p, q) => p.from - q.from);
    for (const o of ops) {
      seg(cur, o.from, y0, h, m);
      seg(o.from, o.to, y0, o.bottom, m);
      seg(o.from, o.to, y0 + o.top, h - o.top, m);
      if (o.glass) {
        const gl = o.to - o.from, gh = o.top - o.bottom, mid = (o.from + o.to) / 2;
        if (axis === 'x') box(g, gl, gh, 0.02, mat.glass, mid, y0 + o.bottom, c, 'kaca');
        else box(g, 0.02, gh, gl, mat.glass, c, y0 + o.bottom, mid, 'kaca');
      }
      cur = o.to;
    }
    seg(cur, a1, y0, h, m);
  };

  const house = new THREE.Group(); house.name = 'Rumah_Contoh';
  const W = 10, D = 8, x0 = -5, x1 = 5, z0 = -4, z1 = 4, T = 0.15;
  const L1 = 0.3, H1 = 3.2, SL = 0.25, L2 = L1 + H1 + SL, H2 = 3.0;

  // TAPAK
  const site = new THREE.Group(); site.name = 'TAPAK';
  box(site, 24, 0.02, 20, mat.grass, 0, -0.03, 1);
  box(site, 3.4, 0.03, 7, mat.paving, 3.2, -0.03, 7.5, 'carport');
  box(site, 1.4, 0.03, 7, mat.paving, -1.2, -0.03, 7.5, 'jalan_setapak');
  const tree = (x, z, s) => {
    const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.12 * s, 0.16 * s, 2.2 * s, 8), mat.trunk);
    tr.position.set(x, 1.1 * s, z); tr.castShadow = true; site.add(tr);
    const cr = new THREE.Mesh(new THREE.IcosahedronGeometry(1.4 * s, 1), mat.leaf);
    cr.position.set(x, 2.9 * s, z); cr.castShadow = true; site.add(cr);
  };
  tree(-8, 6.5, 1.1); tree(8.5, -3, 0.9); tree(-8.5, -5, 1);
  for (let x = -12; x <= 12; x += 1.5) box(site, 0.08, 1.1, 0.08, mat.frame, x, 0, 11, 'pagar');
  box(site, 24, 0.06, 0.06, mat.frame, 0, 1.05, 11, 'pagar');
  house.add(site);

  // PONDASI
  const base = new THREE.Group(); base.name = 'PONDASI';
  box(base, W + 0.4, L1, D + 0.4, mat.concrete, 0, 0, 0, 'plat_lantai_dasar');
  box(base, 6, L1 - 0.15, 1.6, mat.concrete, -1, 0, z1 + 1, 'teras');
  house.add(base);

  // LANTAI_1
  const f1 = new THREE.Group(); f1.name = 'LANTAI_1';
  box(f1, W - 0.1, 0.02, D - 0.1, mat.floor, 0, L1, 0, 'lantai_kayu');
  wall(f1, 'x', x0, x1, z1 - T / 2, L1, H1, T, [
    { from: -2.4, to: -1.4, bottom: 0, top: 2.3, glass: false },     // pintu utama
    { from: -1.0, to: 1.6, bottom: 0.5, top: 2.6, glass: true },     // jendela ruang tamu
    { from: 2.4, to: 4.4, bottom: 0.9, top: 2.3, glass: true },
  ], mat.plaster);
  box(f1, 1.0, 2.3, 0.05, mat.wood, -1.9, L1, z1 - 0.02, 'daun_pintu');
  wall(f1, 'x', x0, x1, z0 + T / 2, L1, H1, T, [
    { from: -3.0, to: 0.5, bottom: 0, top: 2.6, glass: true },        // pintu kaca ke taman belakang
    { from: 2.0, to: 3.6, bottom: 1.1, top: 2.3, glass: true },
  ]);
  wall(f1, 'z', z0, z1, x0 + T / 2, L1, H1, T, [{ from: -0.5, to: 1.5, bottom: 0.9, top: 2.4, glass: true }]);
  wall(f1, 'z', z0, z1, x1 - T / 2, L1, H1, T, [{ from: -2.6, to: -1.2, bottom: 1.0, top: 2.3, glass: true }]);
  // Partisi: kamar tamu + kamar mandi di kanan belakang
  wall(f1, 'z', z0, 0.4, 1.8, L1, H1, 0.1, [{ from: -0.6, to: 0.3, bottom: 0, top: 2.2 }]);
  wall(f1, 'x', 1.8, x1, 0.4, L1, H1, 0.1, [{ from: 2.2, to: 3.0, bottom: 0, top: 2.2 }]);
  // Perabot
  box(f1, 2.2, 0.45, 0.9, mat.fabric, 0.2, L1, 2.6, 'sofa');
  box(f1, 2.2, 0.4, 0.2, mat.fabric, 0.2, L1 + 0.45, 3.0, 'sandaran_sofa');
  box(f1, 1.1, 0.4, 0.6, mat.wood, 0.2, L1, 1.3, 'meja_tamu');
  box(f1, 1.8, 0.75, 0.9, mat.wood, -1.6, L1, -2.4, 'meja_makan');
  box(f1, 3.0, 0.9, 0.6, mat.accent, -2.2, L1, z0 + 0.45, 'kitchen_set');
  box(f1, 1.6, 0.45, 2.0, mat.bed, 3.4, L1, -2.4, 'kasur_tamu');
  // Tangga ke lantai 2 (di sisi kiri, naik ke arah belakang)
  const steps = 17, rise = (L2 - L1) / steps, run = 0.27;
  for (let i = 0; i < steps; i++) box(f1, 1.0, rise, run, mat.wood, -4.35, L1 + i * rise, 1.9 - i * run, 'anak_tangga');
  house.add(f1);

  // LANTAI_2
  const f2 = new THREE.Group(); f2.name = 'LANTAI_2';
  const sy = L1 + H1;
  // Plat lantai dengan lubang tangga (x -4.85..-3.85, z -2.7..2.05)
  box(f2, 0.15, SL, D, mat.concrete, -4.925, sy, 0);
  box(f2, 8.85, SL, D, mat.concrete, 0.575, sy, 0);
  box(f2, 1.0, SL, 1.3, mat.concrete, -4.35, sy, -3.35);
  box(f2, 1.0, SL, 1.95, mat.concrete, -4.35, sy, 3.025);
  box(f2, 6, SL, 1.4, mat.concrete, -2, sy, z1 + 0.7, 'plat_balkon');
  box(f2, W - 0.1, 0.02, D - 0.1, mat.floor, 0, L2, 0, 'lantai_kayu_2');
  // Railing kaca balkon
  box(f2, 6, 1.0, 0.03, mat.glass, -2, L2, z1 + 1.38, 'railing_kaca');
  box(f2, 6, 0.05, 0.06, mat.frame, -2, L2 + 1.0, z1 + 1.38, 'railing_atas');
  wall(f2, 'x', x0, x1, z1 - T / 2, L2, H2, T, [
    { from: -4.4, to: 0.4, bottom: 0, top: 2.5, glass: true },        // pintu kaca ke balkon
    { from: 2.0, to: 4.0, bottom: 0.9, top: 2.3, glass: true },
  ]);
  wall(f2, 'x', x0, x1, z0 + T / 2, L2, H2, T, [
    { from: -2.5, to: -0.5, bottom: 0.9, top: 2.3, glass: true },
    { from: 1.5, to: 3.5, bottom: 0.9, top: 2.3, glass: true },
  ]);
  wall(f2, 'z', z0, z1, x0 + T / 2, L2, H2, T, [{ from: -2.4, to: 1.8, bottom: 1.6, top: 2.5, glass: true }]);
  wall(f2, 'z', z0, z1, x1 - T / 2, L2, H2, T, [{ from: -1.0, to: 1.0, bottom: 0.9, top: 2.3, glass: true }]);
  // Partisi kamar
  wall(f2, 'z', z0, z1, 1.2, L2, H2, 0.1, [{ from: -1.2, to: -0.3, bottom: 0, top: 2.2 }]);
  wall(f2, 'x', 1.2, x1, 0, L2, H2, 0.1, [{ from: 1.6, to: 2.4, bottom: 0, top: 2.2 }]);
  box(f2, 1.8, 0.5, 2.1, mat.bed, -1.4, L2, -2.3, 'kasur_utama');
  box(f2, 2.0, 1.0, 0.1, mat.wood, -1.4, L2, -3.8, 'headboard');
  box(f2, 1.2, 0.5, 2.0, mat.bed, 3.6, L2, -2.4, 'kasur_anak');
  box(f2, 1.4, 0.75, 0.6, mat.wood, 3.7, L2, 2.4, 'meja_belajar');
  house.add(f2);

  // ATAP — pelana dengan bubungan sejajar X
  const roof = new THREE.Group(); roof.name = 'ATAP';
  const ry = L2 + H2, over = 0.6, half = D / 2 + over, pitch = 28 * Math.PI / 180;
  const rise2 = (D / 2) * Math.tan(pitch), slope = half / Math.cos(pitch);
  box(roof, W + 0.3, 0.2, D + 0.3, mat.plaster, 0, ry, 0, 'ring_balok');
  for (const s of [1, -1]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(W + 2 * over, 0.12, slope), mat.roof);
    p.position.set(0, ry + 0.2 + rise2 - (half * Math.tan(pitch)) / 2 + 0.06, s * half / 2);
    p.rotation.x = s * pitch;
    p.castShadow = p.receiveShadow = true; p.name = 'penutup_atap';
    roof.add(p);
  }
  const tri = new THREE.Shape();
  tri.moveTo(-D / 2, 0); tri.lineTo(D / 2, 0); tri.lineTo(0, rise2); tri.closePath();
  for (const x of [x0, x1 - 0.15]) {
    const g = new THREE.Mesh(new THREE.ExtrudeGeometry(tri, { depth: 0.15, bevelEnabled: false }), mat.plaster);
    g.rotation.y = Math.PI / 2; g.position.set(x, ry + 0.2, 0);
    g.castShadow = g.receiveShadow = true; g.name = 'dinding_gevel';
    roof.add(g);
  }
  house.add(roof);

  // Catatan contoh (konvensi: node kosong bernama CATATAN_...)
  const note = (parent, x, y, z, text) => {
    const o = new THREE.Object3D(); o.name = 'CATATAN_' + text.replace(/ /g, '_'); o.position.set(x, y, z); parent.add(o);
  };
  note(f1, 0.2, L1 + 1.6, 2.0, 'Ruang keluarga, jendela besar menghadap taman depan');
  note(f1, -4.35, L1 + 2.2, -0.5, 'Tangga kayu, 17 anak tangga');
  note(f2, -2, L2 + 1.4, z1 + 0.8, 'Balkon kamar utama, railing kaca');
  note(roof, 0, ry + 1.6, 0, 'Atap pelana kemiringan 28 derajat');

  return house;
}
