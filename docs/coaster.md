<!-- Part of the Image → 3D Print Toolkit documentation. [← Back to the README](../README.md) -->

# Coaster → 3D (`/coaster`)

An uploaded image becomes a **coaster** with a raised rim. Two modes:

- **Mosaic** (multi-colour) — a solid shaped base in the rim colour, with the
  quantized image raised on top inside the rim (one extruder per colour). The
  palette is auto-detected and editable.
- **Relief** (single filament) — a raised rim with the image engraved in the
  well (bright = high, or invert it). The engraved heights snap to a limited
  number of steps, like the terrain's layer snapping: the heightfield mesher
  splits every wall at every distinct height in the part, so a continuous
  per-pixel relief balloons into millions of triangles and stalls the preview.

- **Shape** — circle, hexagon, octagon, rounded square or square.
- **Controls** — size (width), base thickness, rim width, colour height / relief
  depth, resolution (up to 400 px, so the shaped edge stays below the nozzle),
  and — for mosaic — the number of colours.

Like the badge, every part is manifold. Export as one 3MF (base + one part per
colour) or an STL zip.
