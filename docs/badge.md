<!-- Part of the Image → 3D Print Toolkit documentation. [← Back to the README](../README.md) -->

# Badge → 3D keychain (`/badge`)

A shaped **name badge / keychain** with raised or engraved text on a plate and
an optional keyring hole. Raised mode is two colours (plate + raised text);
engraved mode recesses the text into the plate and prints in one filament.
Exported as one 3MF or an STL zip.

- **Shape** — rounded rectangle, rectangle, circle, dog tag, hexagon, heart or
  star.
- **Text** — up to a few lines (Enter for a new line), any built-in font or an
  uploaded TTF/OTF, bold / italic. The font is auto-fitted inside the shape's
  margin, with a size multiplier.
- **Keyring hole** — a punched hole (diameter + a gap from the shape's edge). It
  sits at the top centre — except on a wide **dog tag**, where it moves to the
  left end and the text shifts right to clear it. On shapes whose top is concave
  or pointy (**heart**, **star**) the hole is placed at the highest spot inside
  the material where it fits, so it never lands in the notch or the point.
- **Text style** — **raised** extrudes the text on top (plate + text parts, two
  colours); **engraved** carves it into the plate (single plate-colour part,
  engrave depth leaves ≥ 0.4 mm of floor).

Both modes are extruded on a **fine pixel grid** (0.12 mm) with the shared
manifold heightfield mesher, so the stepped edges stay below the nozzle size and
slicers never ask to repair the mesh. Raised: print the plate in the plate
colour and swap (or use a second extruder) for the text. Engraved: single
filament, slice with the engraved side up.
