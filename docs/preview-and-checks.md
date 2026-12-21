<!-- Part of the Image → 3D Print Toolkit documentation. [← Back to the README](../README.md) -->

# 3D preview

Every tool's 3D preview is the same shared viewer (`components/PreviewGeneric.tsx`;
the Image → 3D page's `Preview3D` just feeds it the processed meshes). Its
top-left toolbar lets you:

- **World** — set the **world-space (background) colour**. The default is a
  neutral grey, and your choice is remembered across tools (stored in
  `localStorage`).
- **Orbit** — when the model has **more than one object** (a box and its lid, a
  cabinet and its drawers, a frame and its lip, terrain and its frame/buildings,
  a multi-colour plate), pick which object — or the whole **world space** — the
  camera orbits around. Choosing an object re-centres the view on it, keeping the
  current angle and zoom. Single-object previews show no picker.
- **Clip** — a horizontal slice through the model: drag the slider to a
  percentage of the model height and everything above it is hidden, so you can
  look inside a box, cabinet or plate (0% = off, the whole model; the cut shows
  the inside of the walls, not a capped section).
- **Save PNG** — downloads the current view (with the world colour, clipping and
  camera as shown) as `preview.png`.

Drag to orbit and scroll to zoom as before; **Reset view** refits the camera.
Under `prefers-reduced-motion: reduce` the preview starts without auto-rotation
and the drawer slide animation jumps straight to its end state.

# Print check & printer profile

Every tool now ends with a **Print check** panel:

- **Material estimate** — volume → grams and 1.75 mm filament length for the
  selected material.
- **Bed fit** — the combined footprint and height against the active printer.
- **Mesh checks** — open/boundary edges, non-manifold edges, winding mismatches
  and zero-area triangles, per part.
- **Swap plan** — the z height and layer number of every filament change
  (layered and base/skin mosaic plates), with a copy button.
- **Purge estimate** — a rough colour-change count for mosaic plates, using the
  profile's flush volume.
- **Print card** — downloads a plain-text summary with the settings, material,
  swaps and any warnings.

The **printer pill** in the top-right of the navigation sets the profile: bed
size, nozzle, layer height, material, filament slots, fit clearance and flush
volume. Presets cover Bambu Lab X1/P1S/A1, Prusa MK4/XL, Ender 3 and Voron; any
value can be customised. The profile is stored in `localStorage` and carries
across all nine tools. It also feeds the nozzle-size warning on the Image → 3D
page and the exported 3MF metadata.

Material and purge numbers are **estimates** — confirm time and flush in your
slicer. Mesh checks are exact for models up to 400k triangles; larger models
still report volume, size and bed fit, but skip the welded-edge pass.
