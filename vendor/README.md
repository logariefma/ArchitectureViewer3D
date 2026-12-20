# vendor

`gltf-transform.vendor.js` adalah bundel pustaka pihak ketiga untuk fitur "Kompres model":
glTF-Transform 4.5.1 (core, extensions, functions, lisensi MIT) dan meshoptimizer 1.3.0 (lisensi MIT).
Hanya dimuat saat tombol kompres dipakai.

Cara membuat ulang:

```
npm i @gltf-transform/core@4.5.1 @gltf-transform/functions@4.5.1 @gltf-transform/extensions@4.5.1 meshoptimizer@1.3.0 esbuild
npx esbuild vendor-entry.js --bundle --format=esm --platform=browser --target=es2020 \
  --external:node:fs --external:node:path --minify --legal-comments=eof --outfile=gltf-transform.vendor.js
```
