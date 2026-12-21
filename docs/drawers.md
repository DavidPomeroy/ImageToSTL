<!-- Part of the Image → 3D Print Toolkit documentation. [← Back to the README](../README.md) -->

# Drawers → 3D (`/drawers`)

A freestanding **chest of drawers** built from a few parameters — the cabinet is
an open-front box (floor + left/right/back walls + roof)
divided by (N − 1) shelves into **1–8 compartments**. Each drawer is **two
printed parts**: a **front panel** and an open-top tray that is **open at the
front too** (the panel closes it). The panel's back carries dovetail **grooves**
that slide onto **tenons cut into the tray's exposed side wall ends**, so the
front can take its own colour and the tray walls can be lightened (see below).
The panels sit **in** the cube's front face, flush with the front plane — the
cabinet's shell is held back by their thickness — and carry the cube's chamfer
there (the front side edges on every panel, the **top/bottom** ends on the
outermost two, and the **front-to-back corner edges**), so a closed chest is a
plain chamfered cube. Any of the six faces can also be **decorated from an
uploaded image** — printed as separate parts that either glue into a matching
recess or sit on the face as a raised applique (see *Decorating it with an
image*).
Fronts and trays are laid out beside the cabinet, and the
page shows **two 3D previews**: that print layout, and the chest **assembled**
(both previews share the one viewer — the assembled one feeds it the parts in the
model's own space, so it stands upright with the drawers pushed home, and its
**Open drawers** button slides the fronts and trays out and back as an animation:
the viewer applies that as a per-frame mesh translation, so nothing is
re-triangulated).

Each **shelf is two side rails**, not a full slab (see *Shelf rail width*), and
the cube prints **on its back** — back face on the bed, opening facing up — so
the floor, roof and rails stand as vertical walls and nothing bridges over the
cavity. The drawers print in their usual flat orientation beside it, so both are
support-free.

- **Width / Depth / Height** — the cabinet's outer size (independent, so it can
  be square or a shallow/wide desktop unit).
- **Drawers** — how many compartments (and drawer trays) to build.
- **Wall / Floor / Roof / Shelf thickness** — the cabinet walls, its base, its
  top and the dividers between compartments.
- **Shelf rail width** — how wide each of a shelf's **two side rails** is. The
  drawer tray rests on the rails and the middle of the compartment stays open,
  so a shelf uses far less filament than a full slab (the reference
  Question-Mark-block drawers do the same).
- **Drawer tray wall / tray floor / front panel thickness** — the tray's own
  walls and floor and the thickness of the front face.
- **Tray side / back walls** — *Solid*, or a **hexagon pattern**: a honeycomb of
  hex holes is punched through the tray's three walls — left, right and back
  (the hole size is a slider; a web is left between the holes) — to use less
  filament. The tray's front is open, so its exposed side-wall ends carry the
  dovetail tenons.
- **Drawer front colour / drawer tray colour** — the fronts and trays print as
  separate parts, so each takes its own filament.
- **Chamfer (cube edges)** — a straight **45° chamfer** on all twelve of the
  cube's outer edges. The **drawer fronts** fill the cube's front slab and carry
  the chamfer there: the front side edges on every panel, the **top/bottom** ends
  on the topmost and bottom panels, and the **front-to-back corner edges** too —
  so a closed chest reads as one clean chamfered cube (the decoration may sit
  proud of a face, as in the reference question-mark block). The shell's own
  front face is the cube's chamfered cross-section, hidden behind the flush
  fronts. The chamfer is clamped to the thinnest of the wall / floor / roof /
  front panel (a warning appears if it had to be reduced). 0&nbsp;mm gives
  the plain square box. The chamfer overhangs at the bed, so print with a brim.
- **Drawer fit clearance** — the gap between a drawer and its opening, per
  enclosed side (0.2–0.4&nbsp;mm suits most FDM printers).
- **Drawer vertical gap** — play around a drawer: it keeps the tray clear of its
  shelf (the tray is sized to the compartment minus this) and is the visible seam
  between consecutive front panels (each panel stops half this short of the
  shelf's mid-line, so the fronts almost touch).

### Decorating it with an image

*Decoration (image inlay / applique)* takes an uploaded image and turns it into a
printed decoration: each colour you tick becomes a **separate printed part**, and
every face you tick either gets a **recess** cut into it for the parts to glue
into, or — with a recess depth of 0 — carries the parts as a **raised applique**
glued straight onto the face.

- **Faces to decorate** — Front / Back / Left / Right / Top / Bottom. The design
  covers a face at one physical scale, centred, always a clear cell in from the
  chamfer, and reads exactly as the uploaded image does: its top is the top of
  each face seen from outside, its left the left, on every face. Transparent
  pixels are face material.
- **Fill enclosed outlines** — line art is normally a thin outline drawn on a
  *transparent* background, so the enclosed areas (a question mark's body, a
  rivet's disc) are the real design, not the stroke. This option fills every
  transparent region enclosed by the drawing with the dominant ink colour while
  leaving genuine holes (the counter of a question mark or letter O) open; a
  one-cell gap in a hairline is bridged first. It is auto-enabled when a dropped
  image looks like line art, and auto-disabled for photographs.
- **The front is split across the drawer fronts.** The design is laid over the
  whole front and cut into one band per panel (a clear cell in from each panel's
  own edges), so no part ever crosses a drawer seam or reaches past a panel — the
  fronts can still open independently. Front parts may be **proud**: they sit on
  the outer face, outside the cabinet, so a raised applique cannot catch on a
  shelf.
- **Recess base** — when the recess depth is above zero, the recess is spanned by
  a **base plate** whose holes are exactly the design's outline, so each colour
  drops into a pocket cut to its own shape. Printed in the face's own colour it
  vanishes into the surface and the set glues in flush; untick *print it* to
  leave the recess open, or *face colour* to print the base in a second filament.
  With a recess depth of 0 there is no recess or base plate at all.
- **Inlay colours** — detected from the image (2–8, *Design colours*), editable
  swatches with the pixel count each covers. In a normal image the commonest
  colour is treated as the face; for line art (where the face is transparent) the
  ink is inlay. Swatches that cover no cells are hidden; tick any colour to print
  it instead.
- **Recess depth / Inlay proud of the face / Inlay fit clearance** — how deep the
  picture sinks in, how far the parts stand proud (0 = flush), and the gap around
  each part. The pair also sets the part thickness: recess + proud. For the
  reference question-mark-block look use *recess 0* and *proud* 3.5–4 mm; the
  parts then print as raised applique pieces. The clearance can only be whole
  design cells, so it is rounded to the nearest cell and 0 gives an exact,
  press-fit inlay.
- **Design size / Design resolution** — how much of the face the design covers,
  and the cell grid it is sampled at (48–256 px across its longer side). The
  recess depth is clamped to the thinnest wall / floor / roof / front behind the
  face it is cut into, and a warning says so if it had to be reduced.

When a dropped image is detected as line art, the page switches to the
reference look automatically: *Fill enclosed outlines* on, recess 0, proud
3.5&nbsp;mm, design size 0.9 and the drawer fronts take the cabinet colour. The
ink swatch is left as detected (black here) — click it to match your filament
(white in the reference). Every value stays adjustable, and dropping a
photograph restores the recessed-inlay defaults.

Each face contributes a part per inlaid colour plus its base plate when there is
a recess (named `Back decor 1`, `Back base`, `Front 2 decor 1`, …) — the front's
parts carry the drawer's name so the assembled preview's **Open drawers**
animation moves them with their panel. Everything else (preview, 3MF with one
extruder colour per part, STL/STL-zip export) is unchanged.

**How it is built** — an image decoration is deliberately **all cell-based**.
The recess is a rectangle (the design's bounding box) because earcut drops
*collinear* vertices from hole rings, so a cap triangulated from a pixel outline
could never weld to walls emitted per outline segment — every straight run would
leave a T-junction. The base plate supplies the silhouette: its holes are the
design's own cells, and each colour's part is the same cell prism, so parts,
plate and recess all agree. The parts are built by a plain per-cell prism
(`maskPrism` in `lib/decor.ts`) rather than `buildMaskExtrusion`, whose merged
sheet faces leave the same T-junctions against its per-cell walls around a hole
in a large plate — exactly the plate's shape.

**How it is built** — the line-art fill is a pure grid operation
(`fillEnclosedDesign` in `lib/decor.ts`). It bridges one-cell gaps in the ink,
grows it by one cell (eight-neighbour, so diagonal breaks seal too), floods the
background in from the grid border, and then classifies each enclosed
transparent component by casting one ray to the border and counting the ink runs
it crosses: odd means the region is inside the drawing (fill it), even means it
is a hole (leave it). The filled grid is the same `DecorDesign` the inlay builder
consumes, so the solid question mark and its rivet discs are ordinary cell prisms
and every mesh rule above still applies.

**How it is built** — a heightfield cannot slope an outer face (its side walls
are always vertical) and can only staircase a corner, so the cabinet is built as
**one explicit closed polyhedron**: the shell's 6 faces — bottom, top, left and
right are inset rectangles, and its front face is the cube's chamfered
cross-section (a square with the four corners cut by the chamfer, triangulated
with `earcut`) — plus 12 edge-chamfer rectangles and 8 corner triangles, with the
front cavity cut as a rectangular pocket, with each shelf's
two exact **side-rail** boxes (not a full slab) welded into the same mesh. The
shell is then shifted back by the front panel's thickness, so the panels — not
the cabinet — form the cube's front slab, and the whole cube is rotated so its
back rests on the bed and the opening faces up. Each drawer is an explicit
**front panel** (its front face inset by the chamfer on all four sides, its four
front-to-back corner edges cut by the chamfer too — the top/bottom cuts only on
the outermost drawers, where they'd otherwise leave a square lip — with dovetail
**grooves** in its back, sized to its compartment
**plus half of each dividing shelf** so the panels almost touch and the outermost
ones reach the cube's bottom and top faces) and an explicit **open-top,
open-front tray**: a floor plus three walls, each side wall's exposed front end
cut into the matching dovetail **tenon**. Both grooves and tenons run along Z (the
print's up axis), so every joint face stays vertical and prints support-free; the
panel simply drops onto the tray's wall ends, with the fit clearance. Front and
tray print as **separate parts**, in columns beside the cabinet (a 6&nbsp;mm gap
each) in the flat orientation.
Import as one object
with multiple parts: each part takes one extruder colour. (The mesh-level
geometry tests check every part stays watertight for chamfers 0–3&nbsp;mm across
1–6 drawers, and for both tray-wall styles, that a closed chest is a clean 45°
chamfered cube, and that the flush fronts span the full cube width and carry the
outer end chamfers. Decorated chests are checked too: every inlay part and base
plate is watertight and wound outward, the recess floor really sits the full
depth inside the face with the rest of the face flush, front decor never reaches
past its own panel and follows the requested proud height (including the
recess-0 raised applique, which prints no base plate) across 1–6 drawers, inlays
stay inside their own face's rectangle, and the design reads upright and
unmirrored on **every** face (a marked corner of the image must land on that
face's upper left as seen from outside). A blank image changes nothing, and a
too-deep recess is clamped with a warning.)
