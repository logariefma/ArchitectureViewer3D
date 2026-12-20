// Kompres model GLB di browser: hapus data ganda, gabung objek, kurangi detail, kecilkan tekstur, kompres Meshopt.
// Pustaka dimuat dari vendor/ hanya saat dipakai.

// Nama yang tidak boleh digabung, supaya explode, sudut acuan, dan catatan tetap jalan.
const KEEP = /^[\d\s_.\-]*(tapak|site|lahan|landscape|halaman|terrain|kontur|topo|pondasi|fondasi|foundation|basement|sloof|plinth|mezanin|mezzanine|lantai|floor|level|lvl|storey|story|lt|atap|roof|dak|attic|acuan|footprint|reference|catatan|note|info)(?![a-z])/i;

export const DETAIL = {
  none: null,
  medium: { ratio: 0.5, error: 0.001 },
  strong: { ratio: 0.25, error: 0.005 },
};

function stats(doc) {
  let tris = 0, tex = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const p of mesh.listPrimitives()) {
      const idx = p.getIndices(), pos = p.getAttribute('POSITION');
      if (p.getMode() === 4) tris += (idx ? idx.getCount() : pos ? pos.getCount() : 0) / 3;
    }
  }
  for (const t of doc.getRoot().listTextures()) tex += t.getImage()?.byteLength || 0;
  return { meshes: doc.getRoot().listMeshes().length, nodes: doc.getRoot().listNodes().length, tris: Math.round(tris), texBytes: tex, textures: doc.getRoot().listTextures().length };
}

/**
 * @param {Uint8Array} input   isi file .glb
 * @param {object} o
 * @param {number} o.maxTexture  sisi terpanjang tekstur (px), 0 = tidak diubah
 * @param {'none'|'medium'|'strong'} o.detail
 * @param {(bytes:Uint8Array, mime:string, max:number)=>Promise<{data:Uint8Array,mime:string}|null>} [o.resizeImage]
 * @param {(msg:string)=>void} [o.onProgress]
 */
export async function optimizeGLB(input, o = {}) {
  const { maxTexture = 2048, detail = 'medium', resizeImage = null, onProgress = () => {} } = o;
  onProgress('Memuat alat kompres…');
  const G = await import('./vendor/gltf-transform.vendor.js');
  await Promise.all([G.MeshoptDecoder.ready, G.MeshoptEncoder.ready, G.MeshoptSimplifier.ready]);
  const io = new G.WebIO()
    .registerExtensions(G.ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': G.MeshoptDecoder, 'meshopt.encoder': G.MeshoptEncoder });

  onProgress('Membaca model…');
  let doc;
  try { doc = await io.readBinary(input); }
  catch (e) {
    if (/draco/i.test(String(e?.message))) throw new Error('model ini sudah memakai kompresi Draco. Ekspor ulang tanpa Draco, lalu kompres di sini.');
    throw e;
  }
  const before = stats(doc);
  const keep = (node) => !KEEP.test(node.getName() || '');

  onProgress('Menghapus data ganda dan menggabung objek…');
  await doc.transform(
    G.dedup(),
    // Tidak memakai instancing: transform itu memindahkan objek ke akar scene dan merusak grup lantai.
    G.join({ filter: keep, cleanup: false }),
    G.weld(),
    G.prune({ keepLeaves: true, keepAttributes: true }),
  );

  const d = DETAIL[detail];
  if (d) {
    onProgress('Mengurangi detail geometri…');
    await doc.transform(G.simplify({ simplifier: G.MeshoptSimplifier, ratio: d.ratio, error: d.error }));
  }

  if (maxTexture && resizeImage) {
    const list = doc.getRoot().listTextures();
    let i = 0, webp = false;
    for (const t of list) {
      i++;
      onProgress(`Mengecilkan tekstur ${i}/${list.length}…`);
      const img = t.getImage(), mime = t.getMimeType();
      if (!img || !/image\/(png|jpe?g|webp)/.test(mime)) continue;
      try {
        const r = await resizeImage(img, mime, maxTexture);
        if (r && r.data.byteLength < img.byteLength) {
          t.setImage(r.data).setMimeType(r.mime);
          const ext = r.mime === 'image/webp' ? '.webp' : r.mime === 'image/png' ? '.png' : '.jpg';
          if (t.getURI()) t.setURI(t.getURI().replace(/\.[a-z0-9]+$/i, '') + ext);
          if (r.mime === 'image/webp') webp = true;
        }
      } catch (e) { console.warn('Tekstur dilewati', e); }
    }
    if (webp) doc.createExtension(G.EXTTextureWebP).setRequired(true);
  }

  onProgress('Mengompres geometri…');
  await doc.transform(
    G.meshopt({ encoder: G.MeshoptEncoder, level: 'medium', quantizePosition: 16, quantizeNormal: 10, quantizeTexcoord: 14 }),
    G.prune({ keepLeaves: true }),
  );
  const after = stats(doc);
  onProgress('Menyimpan file…');
  const out = await io.writeBinary(doc);
  return { data: out, before, after };
}
