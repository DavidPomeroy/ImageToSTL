<!-- Part of the Image → 3D Print Toolkit documentation. [← Back to the README](../README.md) -->

# Label → 3D (`/label`)

A flat **rectangle / square label** with an editable list of label entries, so
several labels print side by side in one job. Each label carries **two
overlapping text sets** — a top row and a bottom row, plus an optional second
set drawn in the same rows with its own alignment — raised on the plate (two
colours) or engraved into it (one colour).

## Settings

| Control | Range | Meaning |
| --- | --- | --- |
| Text style | Raised / Engraved | Raised text is extruded on top of the plate (two colours); engraved text is recessed into it — prints in one filament |
| Label width | 20–200 mm | Label size, X |
| Label height | 10–200 mm | Label size, Y |
| Label thickness | 1–8 mm | Plate thickness |
| Text thickness / Engrave depth | 0.2–4 mm (raised) / up to plate − 0.4 mm (engraved) | Height of the raised text or depth of the engraving |
| Text margin (left / right) | 1–15 mm | Inset of the text rows from the left and right edges |
| Text margin (top / bottom) | 1–15 mm | Inset of the top and bottom rows from the edges |
| Label colour / Text colour | swatch | Filaments (text colour only shown for raised text) |

## Each label

- **Text set 1** — top text and bottom text rows (optional; leave one empty).
- **Text set 2** — a second set in the same rows with its own **Left / Centre /
  Right** alignment for each row, so e.g. a bold title and a right-aligned
  number can share a row.
- **Font** (the same list as the text sign, or an uploaded font file) with
  **bold** / **italic**, **text size** (`0.3–5×`), **single font size**
  (shrink every row together instead of sizing each row independently) and a
  per-row alignment picker.
- **+ Add label** appends an entry, copying the font/size settings of the last
  one (text starts blank). **Remove label** deletes it (the last entry cannot
  be removed). Lines within a row wrap / newlines split as usual.

## Layout & export

Labels are laid out in a near-square grid with a **2 mm gap** between them and
exported as two parts when the text is raised — **Labels** (all plates) and
**Text** (all raised text) — or a single **Labels** part when engraved. The
2D preview shows the whole grid, the 3D preview the assembled plates, and the
print check reports material, bed fit and mesh defects as usual.

The settings and the label list both persist, can be shared as a link
(`?label=…&labels=…`) and are validated on load: at most 64 labels, each text
row capped at 200 characters, numeric fields clamped to their slider ranges.
