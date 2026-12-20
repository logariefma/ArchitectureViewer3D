// Pustaka pihak ketiga untuk kompres model (glTF-Transform 4.5.1 + meshoptimizer 1.3.0), dibundel jadi satu file.
export { WebIO, Document } from '@gltf-transform/core';
export { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
export { dedup, prune, weld, simplify, instance, join, meshopt } from '@gltf-transform/functions';
export { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
