# Maket viewer AR/VR (prototipe)

Website statis untuk presentasi model bangunan ke klien dan untuk menaruh model skala 1:1 di lahan.
Semua file di folder ini cukup di-hosting apa adanya, tanpa build.

## Isi folder

- `index.html` tampilan dan panel kontrol
- `app.js` viewer three.js, WebXR (AR meja, AR lahan 1:1, VR), alat ukur, catatan, potongan, matahari
- `core.js` logika deteksi lantai, posisi matahari, penyelarasan dua titik
- `house.js` rumah contoh 2 lantai
- `optimizer.js` kompres model di browser (memakai `vendor/gltf-transform.vendor.js`)
- `models/` (buat sendiri) tempat file .glb proyek

## Fitur

Mode Presentasi
- Orbit, tampak depan, samping, atas, dan mode jalan kaki setinggi mata (bisa naik tangga, tombol naik/turun lantai)
- Explode view per lantai, sembunyikan/tampilkan lantai
- Potongan horizontal dan potongan dari depan
- Gaya realistis, maket putih, garis; slider transparansi
- Matahari: jam, bulan, lintang, arah utara, dengan bayangan
- Ukur jarak dua titik, catatan bernomor
- AR "taruh di meja" (skala 1:20 sampai 1:200) dengan explode dan potongan langsung di AR
- VR (Quest dll): skala 1:1 dengan teleport (trigger), tombol grip untuk maket di depan Anda, trigger di mode maket untuk explode

Mode Lahan 1:1
- Penempatan cepat (1 tap) atau akurat dengan 2 titik sudut (A kiri, B kanan dari sisi acuan)
- Menampilkan jarak A–B terukur dibanding sisi model (cek skala dan patok)
- Geser 5 cm / 50 cm, putar 0,5°, naik/turun 5 cm
- Transparansi, gaya garis (oranye saat transparan), tampilkan sampai ketinggian tertentu untuk cek progres
- Memakai WebXR anchors bila tersedia agar model tidak mudah bergeser

## Perangkat

| Perangkat | Yang jalan |
|---|---|
| Android + Chrome (HP dengan ARCore) | Semua fitur, termasuk AR meja dan AR lahan |
| Meta Quest browser | VR, dan AR passthrough di Quest 3 |
| iPhone / iPad Safari | Viewer 3D penuh. AR lewat Quick Look (taruh di meja/lantai, ukuran asli), tanpa explode, potongan, dan penyelarasan 2 titik, karena Safari belum mendukung WebXR |
| Laptop / PC | Viewer 3D penuh, tanpa AR |

AR butuh HTTPS dan tidak jalan bila halaman dibuka di dalam iframe/bingkai tanpa izin `xr-spatial-tracking`.

## Hosting (pilih satu)

1. **GitHub Pages**: buat repo, unggah isi folder ini, Settings > Pages > Deploy from branch. Link: `https://namaanda.github.io/repo/`
2. **Netlify / Cloudflare Pages / Vercel**: seret folder ini ke halaman deploy mereka.

Taruh model proyek di `models/` lalu bagikan link ke klien:
`https://situs-anda/?model=models/rumah-pak-budi.glb`

Perhatian: hosting gratis seperti GitHub Pages bersifat publik. Untuk desain klien yang rahasia, pakai hosting dengan password (misalnya Netlify/Cloudflare Access) atau link yang tidak ditebak.

## Konvensi nama di model (supaya explode dan catatan otomatis)

Kelompokkan objek per lantai dan beri nama grup/collection/layer/tag:

| Nama | Arti |
|---|---|
| `TAPAK`, `SITE`, `LAHAN` | lahan/lansekap, tidak ikut explode, otomatis disembunyikan di AR lahan |
| `PONDASI`, `BASEMENT` | paling bawah |
| `LANTAI_1`, `LANTAI_2`, ... (atau `Level_1`, `Floor 2`, `LT2`) | urut sesuai nomor |
| `MEZANIN` | antara lantai 1 dan 2 |
| `ATAP`, `ROOF` | paling atas |
| `ACUAN` atau `FOOTPRINT` | (opsional) persegi denah luar dinding; sudutnya dipakai untuk penyelarasan di lahan. Tanpa ini, dipakai batas lantai terbawah |
| `CATATAN_Teks_catatan` | objek kosong (empty/point); muncul sebagai catatan bernomor di posisi itu, ikut terkirim ke klien |

Tanpa nama tersebut, viewer mengurutkan grup teratas dari bawah ke atas.

Satuan glTF adalah meter. Bila model terlihat raksasa atau mini, ganti "Satuan file" di panel.
Arah depan bangunan = sumbu +Z glTF (di Blender: -Y). Sisi acuan di mode lahan bisa diganti ke belakang, kiri, kanan.

## Ekspor dari software

- **SketchUp**: pasang ekstensi glTF exporter dari Extension Warehouse, ekspor .glb. Beri nama Group/Tag sesuai konvensi.
- **Rhino 7/8**: File > Export Selected > .glb. Nama layer/blok jadi nama node.
- **Blender**: File > Export > glTF 2.0 (.glb), centang +Y Up dan Apply Modifiers. Collection jadi grup.
- **Revit / ArchiCAD**: bila tidak ada ekspor glTF bawaan atau plugin, ekspor FBX/OBJ/IFC lalu buka di Blender dan ekspor .glb.

Format yang bisa dibuka: .glb (disarankan), .gltf (pilih semua file pendukungnya sekaligus), .fbx, .obj.
Bila model tidak tampil: cek pesan di panel (jumlah objek, ukuran, satuan). Viewer otomatis memusatkan model, menebak satuan, dan menampilkan sisi belakang permukaan (normal terbalik dari SketchUp).

## Model berat (lebih dari 30 MB)

Di viewer (panel Model):
- **Gabung objek saat membuka**: objek dengan material sama di tiap lantai digabung, jumlah draw call turun drastis.
- **Kualitas tampilan**: Ringan (tanpa bayangan, resolusi 1x) untuk HP lama; Otomatis memilih sesuai perangkat dan jumlah segitiga.
- **Kompres model ini**: hapus data ganda, gabung objek, kurangi detail (Sedang/Kuat), kecilkan tekstur ke 1024/2048 px (WebP), lalu mampatkan geometri (Meshopt). Grup lantai dan catatan tetap utuh. Lalu **Simpan .glb ringan** dan unggah ke `models/` untuk klien.
  Kompres file besar sebaiknya di laptop (Chrome), karena HP bisa kehabisan memori.

Sebelum ekspor dari software:
- Hapus objek tak terlihat (furnitur detail, vegetasi 3D berat, tulangan, baut); ganti pohon 3D dengan versi ringan.
- Blender: modifier **Decimate** untuk objek organik; ekspor glTF dengan **Compression** (Draco) atau pakai hasil Meshopt dari viewer ini.
- Tekstur cukup 1024–2048 px; foto 4K/8K sangat memperberat file.
- Online: gltf.report (seret file, pilih script optimize, unduh hasil). CLI: `npx @gltf-transform/cli optimize input.glb output.glb --compress meshopt --texture-compress webp --texture-size 2048`.

Tips ukuran: usahakan di bawah 30–50 MB untuk HP. Kurangi poligon (furnitur, vegetasi), kecilkan tekstur ke 1–2K. Kompresi Draco didukung di versi hosting.

## Batasan AR lahan 1:1

- Pelacakan HP bisa bergeser (drift) beberapa cm sampai puluhan cm saat berjalan jauh; selaraskan ulang dari titik dekat.
- GPS HP tidak cukup akurat (meter) untuk menaruh bangunan, karena itu dipakai 2 titik sudut fisik (patok).
- Lahan yang sangat terang, rata tanpa tekstur, atau rumput tinggi menyulitkan deteksi permukaan.
- Bangunan besar (> 30–40 m) sulit dilihat utuh; cek per sisi.
- Untuk cek progres resmi tetap perlu alat ukur (meteran, total station); AR untuk cek visual cepat.

## Ide berikutnya

- Penyelarasan 3 titik dengan ketinggian (lahan miring)
- Simpan posisi lahan (anchor tersimpan / marker QR di patok)
- Bandingkan dengan foto progres (overlay foto)
- Halaman proyek berisi beberapa model dan password
- Varian material/warna fasad yang bisa dipilih klien
