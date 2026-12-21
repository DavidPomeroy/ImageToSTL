<!-- Part of the Image → 3D Print Toolkit documentation. [← Back to the README](../README.md) -->

# Box → 3D (`/box`)

A **storage box** whose lid is a plate made on the Image → 3D page. The box
follows the plate's outline — the **full rectangle** and the **standard shapes**
(square, triangle, hexagon, circle, heart, star, diamond, cross) — with a floor
and perimeter walls, and a separate **lid** printed beside it.

Enter the plate's settings (width, height, thickness and — for a standard shape
— the shape size) plus the box geometry. Or press **Copy settings to Box → 3D**
on the Image → 3D page: it carries the plate's outline and size over and opens
this tool pre-filled. (Shapes the box cannot build — Custom and the seasonal
categories — fall back to the full rectangle.)

- **Box depth** — the interior cavity depth, from the floor top to the opening.
- **Wall thickness** — the box walls and floor (a single, uniform thickness).
- **Lid** — *Open box* (no lid), *Separate lid*, *Hinged lid*, or *Hinged lid
  (separate parts)*. The separate lid lands on the box rim (the plate footprint
  is larger than the opening, so it cannot drop in) and carries a **plug** on
  its underside that registers into the opening.
- **Lid overhang / Fit clearance / Plug depth** — how far the plate overhangs
  the opening, the lid-to-box fit gap, and how deep the plug enters.
- **Plug chamfer** — a straight **45° chamfer** on the plug's leading
  (bed-facing) edge, sized in mm (0 gives a square plug). It eases the plug into
  the opening and keeps the edge self-supporting (≤45&nbsp;°) when the lid is
  printed plug-down, so the plug needs no support; the rest of the plug wall
  stays vertical and the top stays full width, so it still fits. Clamped to the
  plug depth (a 45° chamfer is no taller than the plug).
- **Hinged lid** — a **print-in-place pin hinge** runs along the shape's flat
  **top** edge: a round pin (part of the box, along that edge, never wider than
  the box) passes through C-shaped knuckles on the lid with a **hinge
  clearance** (0.2–0.35&nbsp;mm suits most FDM printers); the lid prints
  **standing open at 90°**, in line with the wall, so it is self-supporting.
  Break the hinge free with a gentle wiggle after printing. Outlines with a flat
  top edge (rectangle, square, hexagon, diamond, cross) take the hinge; a
  pointed top (triangle, star, circle, heart) falls back to a separate lid.
  (Planned, later: hinging those on a flat side/bottom edge instead.)
- **Hinged lid (separate parts)** — the same pin-and-knuckle hinge, but the lid
  prints **flat beside the box** (like a separate lid) instead of standing open,
  so it needs **no support**. The box carries the round pin, lifted on a short
  mount just outside its flat top edge; **slide the lid's knuckles onto the pin
  from one end** to assemble — no breaking free, no flex. The wrap keeps the lid
  captive, and it hinges open. Same flat-top-edge rule as the print-in-place
  hinge; pointed tops fall back to a separate lid.

The lid is a **picture-frame-style recess**: the plate drops into a shallow
pocket in the lid's top, so the lid holds it. A separate lid is built from the
same manifold heightfield as the box, then shifted beside it (a 10&nbsp;mm gap)
so the two parts print flat, side by side, in one job — no overlapping geometry,
so the lid lifts off. The print-in-place hinged lid is the same heightfield,
opened 90° about the hinge, with the pin and knuckles added as extra solids (the
pin overlaps the wall, the knuckles overlap the lid, so a slicer unions each to
its leaf while the pin clearance keeps the two free). The separate hinged lid is
that same heightfield printed **flat**, with knuckles added in place; the pin is
lifted onto an L-shaped mount on the box's top edge so both halves still print
flat and slot together. Exports as one 3MF or STL (two parts when the lid is
on); print the plate from the Image → 3D tool separately and seat it in the lid.
