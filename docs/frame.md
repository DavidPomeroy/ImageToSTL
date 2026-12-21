<!-- Part of the Image → 3D Print Toolkit documentation. [← Back to the README](../README.md) -->

# Frame → 3D (`/frame`)

A **picture frame** for a plate made on the Image → 3D page — sized so the plate
drops straight in. The frame follows the plate's outline: the **full rectangle**
and the **standard shapes** (square, triangle, hexagon, circle, heart, star,
diamond, cross).

Enter the plate's settings (width, height, thickness and — for a standard shape
— the shape size) plus the frame geometry. Or press **Copy settings to
Frame → 3D** on the Image → 3D page: it carries the plate's outline, size,
thickness and curvature over and opens this tool pre-filled. (Shapes the frame
cannot build — Custom and the seasonal categories — fall back to the full
rectangle.)

- **Rebate only** — the plate sits in a recess and is held by friction or tape
  (no overhangs). This is the default.
- **Front lip (slide-in)** — a rim that holds the plate's front edge. A closed
  ring would trap a rigid plate, so the lip is **open across the plate's top
  edge**: the plate drops in from the top, tucks behind the side/bottom lip and
  rests on the ledge (keep that edge up). An optional **top-stop tab** is a thin
  centred snap fit over the opening (leave it off for thick/rigid plates). The
  lip overhangs, so bridge/support it or print the frame front-down; it is a
  second part in the same colour.
- **Air gap** — a cavity behind the plate sized for an **LED strip or board**
  (8–15&nbsp;mm suits most). The back is either **open** (rear access), a
  **solid panel** with a bored **wire hole**, or a panel with an **LED channel**
  groove just inside the ledge.
- **Curvature** — match the Image → 3D *Curvature* setting and the frame bends
  around the same axis (a partial arc up to a full lamp-shade cylinder), so its
  rebate follows the curved plate. The side border is capped automatically so a
  near-360° frame never wraps past a full turn and overlaps itself.

The frame body is a single manifold heightfield — the perimeter wall, the rebate
ledge that supports the plate and the cavity floor are one per-cell height above
the bed, so the whole body is one part with no coincident internal faces. The
outline is derived from the plate silhouette with a signed distance field, so the
border width is uniform all round and the rebate follows the true outline
instead of a scaled copy. For a curved frame the mesh is built flat and then bent
with the plate's own transform (`lib/curve.ts`: inner radius `R = width / theta`,
image facing outward), so the rebate lands exactly where the curved plate does.
Exports as one 3MF or STL (two parts when the front lip is on). Shape corners can
leave the same tolerated 4-way "saddle" point contacts as the flat plate —
slicers auto-repair them.
