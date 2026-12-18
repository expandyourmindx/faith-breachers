# Vendored Dependencies

All runtime dependencies are vendored locally in `/vendor` (no CDN imports).

## Three.js
- **Version:** `0.187.0`
- **Source:** https://unpkg.com/three@0.187.0/ (upstream: https://github.com/mrdoob/three.js)
- **License:** MIT
- **Files:**
  - `vendor/three/three.module.js` — https://unpkg.com/three@0.187.0/build/three.module.js
  - `vendor/three/three.core.js` — https://unpkg.com/three@0.187.0/build/three.core.js
  - `vendor/three/addons/controls/OrbitControls.js` — https://unpkg.com/three@0.187.0/examples/jsm/controls/OrbitControls.js
  - `vendor/three/addons/controls/TransformControls.js` — https://unpkg.com/three@0.187.0/examples/jsm/controls/TransformControls.js
  - `vendor/three/addons/loaders/GLTFLoader.js` — https://unpkg.com/three@0.187.0/examples/jsm/loaders/GLTFLoader.js
  - `vendor/three/addons/utils/BufferGeometryUtils.js` — https://unpkg.com/three@0.187.0/examples/jsm/utils/BufferGeometryUtils.js
  - `vendor/three/addons/utils/SkeletonUtils.js` — https://unpkg.com/three@0.187.0/examples/jsm/utils/SkeletonUtils.js

## lil-gui
- **Version:** `0.21.0`
- **Source:** https://unpkg.com/lil-gui@0.21.0/ (upstream: https://github.com/georgealways/lil-gui)
- **License:** MIT
- **Files:**
  - `vendor/lil-gui/lil-gui.esm.js` — https://unpkg.com/lil-gui@0.21.0/dist/lil-gui.esm.js

## Planned Additions
- **PeerJS** will be vendored here at build step 13.
