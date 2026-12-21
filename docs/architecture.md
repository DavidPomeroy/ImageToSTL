<!-- Part of the Image → 3D Print Toolkit documentation. [← Back to the README](../README.md) -->

# Project layout

```
app/               Next.js app router pages (/ image tool, /text sign tool,
                   /badge, /coaster, /frame, /box, /drawers, /terrain),
                   layout, styles
components/        Dropzone, Controls, PaletteEditor, Preview2D,
                   Preview3D (Image → 3D, delegates to PreviewGeneric),
                   TextControls (text sign controls), BadgeControls,
                   CoasterControls, FrameControls (picture frame controls),
                   BoxControls (storage box controls),
                   DrawersControls (drawer cabinet controls),
                   TerrainControls (terrain controls),
                   MapPicker (Leaflet location picker), ToolNav (shared tabs),
                   PreviewGeneric (shared multi-part 3D viewer — world-space
                   colour + orbit-around-object controls)
lib/quantize.ts    median cut + farthest-point seeded k-means, pixel mapping
lib/mesh.ts        pixel grid → merged rects → extruded box triangles
                   (arbitrary z0..z1 bands for layered mode)
lib/smoothExtrude.ts  binary mask → smooth extruded part: sub-pixel coverage
                   field, marching-squares contours (level 0.5), RDP +
                   Chaikin smoothing, even-odd scanline caps, side walls
lib/textSign.ts    text sign geometry: glyph raster, drop-cap stroke
                   compensation, automatic letter spacing / background
                   joining, rim + raised masks, two parts
lib/exporters.ts   binary STL writer, multi-part 3MF (JSZip) writer
lib/pipeline.ts    downscale + orchestration glue
lib/shapes.ts      shape outlines (unit-space polygons), silhouette, classifier
lib/slider.ts      slider text entry: parse, format, clamp and step-snap rules
lib/curve.ts       plate bend around a vertical axis (flat → full cylinder)
lib/terrain.ts     heightmap / map elevation → solid terrain (base, sea level,
                   colour bands, base plate)
lib/terrainTiles.ts  AWS/Mapzen terrarium tile fetch + decode + resample
lib/geo.ts         Web-Mercator tile math (bbox ↔ tiles, zoom, ground size)
lib/geocode.ts     place-name search via OpenStreetMap Nominatim
lib/bounds.ts      bounding box + centre of triangle-soup parts
lib/masks.ts       canvas shape masks (badge/coaster) + erode / hole ops
lib/badge.ts       badge geometry: shaped plate + raised/engraved text + keyring hole
lib/coaster.ts     coaster geometry: shaped base + mosaic colours / relief
lib/frame.ts       picture-frame geometry: shaped tray + rebate + LED air gap
lib/framePrefill.ts  Image → 3D → Frame → 3D settings hand-off (sessionStorage)
lib/box.ts         storage-box geometry: shaped container + separate plug/recess lid
lib/hinge.ts       print-in-place pin/knuckle hinge solids (extruded profiles)
lib/boxPrefill.ts  Image → 3D → Box → 3D settings hand-off (sessionStorage)
lib/drawers.ts     drawer-cabinet geometry: open-front cabinet + shelf/roof slabs
                   + separate drawer trays (printed beside), plus the face
                   recesses for an image decoration
lib/decor.ts       image decoration: a design grid → a recess rectangle per face
                   + one inlay part per colour + the base plate (pure)
lib/decorRaster.ts browser side of the decoration: draw the uploaded image,
                   detect its colours, map pixels to a design grid
lib/buildings.ts   OSM building footprints (Overpass) → extruded prisms
lib/stateSchema.ts settings validation primitives (clamp / enum / RGB / lists)
lib/toolSettings.ts per-tool settings schemas, normalizers and defaults
lib/geometryJobs.ts worker job definitions + shared job runner (pure)
lib/geometryRunner.ts main-thread runner: worker lifecycle, progress, cancel,
                   main-thread fallback
lib/uploadGuard.ts upload size / pixel / type limits
lib/loadFont.ts    uploaded font file → FontFace (toast on failure)
lib/filaments.ts   reference library of common filament colours + nearest match
lib/svgInput.ts    SVG intrinsic-size reader (vector input at print resolution)
lib/net.ts         fetch with timeout + caller abort (terrain services)
lib/tileCache.ts   IndexedDB cache for elevation tile PNGs
lib/projectStore.ts IndexedDB store of each tool's last uploaded image
components/useFocusTrap.ts shared dialog focus trap (Modal + settings sheet)
components/ServiceWorkerRegistrar.tsx registers public/sw.js (production)
components/useStoredToolImage.ts restores a tool's last image from IndexedDB
workers/geometry.worker.ts  Web Worker entry: runs geometry jobs + progress
public/sw.js       offline service worker (precaches the exported shell)
public/manifest.webmanifest  web app manifest (icons in public/icons/)
tests/unit/        Vitest + Testing Library tests (jsdom)
tests/e2e/         Playwright route + offline smoke tests (Chromium)
docs/              per-tool and topic documentation (linked from the README)
scripts/           core-logic test, static site server for the e2e tests
                   (serve-out.mjs), icon generator (make-icons.mjs), offline
                   precache manifest (gen-sw-manifest.mjs), shape tracer
                   (trace-shape.ts)
```
