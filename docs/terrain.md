<!-- Part of the Image → 3D Print Toolkit documentation. [← Back to the README](../README.md) -->

# Terrain → 3D (`/terrain`) — experimental, may not work as expected

> **Experimental:** this tool may not work as expected. It depends on
> third-party network services (map tiles, elevation tiles, geocoding,
> building footprints) that can be slow or unavailable.

The third page turns elevation into a solid, printable tile. Two sources feed the
same geometry:

- **Upload heightmap** — any PNG / JPG / WebP; brightness becomes height (dark
  low, bright high, or invert it). *Auto-level* stretches the map to its real
  min/max.
- **Pick from map** — a Leaflet map (OpenStreetMap) with a selection box. The map
  **defaults to your current location** (browser geolocation, once) and has a
  **search box** (Nominatim geocoding) plus a "use my location" button to jump
  anywhere; clicking the map moves the box. The real elevation for the selected
  area is downloaded from the **AWS Open Data "Terrain Tiles"** dataset
  (`terrarium` PNGs — keyless and CORS-enabled, so it runs in the browser). The
  size sliders set the area in metres.

**How it is built** — the image is downscaled to the print grid; every cell is a
column from z = 0 (a solid base) up to `base + elevation`, snapped to whole
print layers. The mesh is the shared manifold heightfield (`lib/mesh.ts`), so
there are no non-manifold edges and slicers never offer to repair it. The
**live preview is meshed at a capped resolution** (128 px) and the
**full-resolution model is only built when you download**, so dragging sliders
stays smooth while exports keep every detail.

| Control | Range | Meaning |
| --- | --- | --- |
| Resolution | 40–320 px | grid across the longer ground side (export size; the live preview is capped at 128 px) |
| Print width | 40–300 mm | printed width; height follows the selection's aspect |
| Max relief height | 2–80 mm | crest height above the base |
| Base thickness | 0.5–6 mm | solid base under the relief |
| Print layer height | 0.08–0.3 mm | relief steps snap to whole layers (slice with the same height). Also keeps the mesh small and the preview fast |
| Sea level | 0–90 % | flatten everything below this to a "water" plane |
| Invert / Auto-level | toggles | upload source only |
| Colour bands | 1–6 | 1 = single colour; >1 splits the relief into horizontal colour bands by height (detail kept — see *Colour bands* below) |
| Stepped contour plateaus | toggle (multi-colour) | flatten each band to its ceiling for a terraced contour-map look instead of keeping the detail inside each band |
| Base plate | toggle | a solid plate of the base thickness extends `border width` beyond the relief; the relief is built on top of it |
| OSM buildings | toggle | fetch real building footprints (Overpass) and extrude them onto the terrain as a coloured part; metres-per-level, height multiplier and colour |

Exports the same **3MF / STL zip** as the other tools (see *Export* above).

**Colour bands** — with more than one colour the relief keeps its full detail:
each column is split *horizontally* at the band heights (`base + j/bands ×
relief`, snapped to print layers), so the parts stack in Z and their union is
exactly the single-colour solid. The colour boundaries land at the same
elevation fractions the relief uses, so the colour map seen from above is a
hypsometric ramp (low → high), the sides show horizontal strata, and each band
lives in its own z range — give each band its own extruder, or print with one
extruder and swap filament at the band heights. **Stepped contour plateaus**
opts into the older terraced look, where every band is flattened to its ceiling
(only `bands` surface heights, so the relief inside a band is lost).

**OpenStreetMap buildings** — with the toggle on, the tool queries the Overpass
API for the building footprints in the selected area and extrudes each into a
simple prism that sits on the terrain surface (flat base at the lowest ground
under the footprint, so it never floats). Heights come from the `height` tag, or
are estimated from `building:levels` × the metres-per-level setting (many OSM
buildings have no height, so treat them as approximate). It's a separate
coloured part, so it prints on its own extruder; the footprint count is capped
(zoom in for large areas).

**Vertical exaggeration** is shown for map terrain — the printed relief compared
with the ground's true scale (e.g. `1.8×`) — so it is obvious the model is not to
scale.

**Attribution** — map tiles © OpenStreetMap contributors; place search via
Nominatim (© OpenStreetMap contributors); building footprints via the Overpass
API (© OpenStreetMap contributors, ODbL); elevation from Mapzen / AWS Terrain
Tiles (SRTM, 3DEP and others). Attribution is required and is shown on the page.
Tiles are fetched only for the selected area (no prefetching), per the
OpenStreetMap tile usage policy.

**Privacy** — unlike the image and text tools, the terrain tool talks to the
network: it fetches map tiles from OpenStreetMap, elevation from AWS, building
footprints from Overpass, and — when you use the search box — the place-name
query from Nominatim. Nothing asks for your location unless you click the map's
◎ (use my location) button, which makes the browser prompt; the page never
requests geolocation on load. Elevation tiles are cached in IndexedDB, so
revisiting a place needs no download; only a 404 is treated as open water — a
failed download is reported (and the tile warns when only part of the data
arrived) instead of silently flattening the terrain. Map lookups fall back to a
second Overpass mirror when the main instance is busy, every request has a
timeout and is aborted when you move the selection, and the imagery sources the
elevation tiles report are shown with the map info.
