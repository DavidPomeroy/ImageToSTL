<!-- Part of the Image → 3D Print Toolkit documentation. [← Back to the README](../README.md) -->

# Tests

```bash
npm run lint         # eslint . --max-warnings=0
npm run typecheck    # tsc --noEmit
npm test             # tsx scripts/test-core.ts — core geometry assertions
npm run test:unit    # vitest run — hooks, components and worker runner (jsdom)
npm run test:e2e     # playwright test — route smoke tests in Chromium
```

The GitHub Pages deploy workflow runs all of them before every build, and a CI
workflow (`.github/workflows/ci.yml`) runs them on every pull request together
with `npm audit --audit-level=high` and a production build; Dependabot keeps
the dependencies and actions current.

`npm run test:unit` (Vitest + Testing Library + jsdom) covers `useStoredState`
(URL vs. localStorage precedence, normalization, versioned/legacy links,
reset), the geometry worker runner (job dispatch, progress relay, error
handling, cancellation + fresh-worker restart, main-thread fallback), the job
layer (progress monotonicity, structured-cloneable results), the upload guards,
the Dropzone component, the fetch timeout/abort helper (`lib/net.ts`), the
focus trap (Tab wrapping, Escape, focus restore), the filament colour library
(exact matches, hue separation, symmetry) and the SVG intrinsic-size reader
(attributes, units, viewBox fallback, unusable documents).

`npm run test:e2e` (Playwright, Chromium) loads the exported site via
`scripts/serve-out.mjs`, blocks every non-localhost request, and checks that
each of the nine routes renders its heading and navigation, that each tool
builds its default model (the Image, Terrain, Frame, Box and Drawers tests also
assert the build ran in a Web Worker), that an SVG upload is redrawn on the
print grid, that the 3D preview downloads a `preview.png` screenshot, that the
production build ships the CSP
meta and a valid web app manifest, and that no uncaught error is logged.
`tests/e2e/offline.spec.ts` installs the service worker, switches the browser
offline and verifies that the app shell reloads, another tool opens (cached
route, chunks and fonts) and the sample plate still builds.

Covers quantization quality (k-means must recover 4 known clusters), rect
merging, geometry bounds, wall orientation (outward-facing walls, signed volume
against the fine-cell reference, directed-edge consistency), binary STL layout,
and 3MF zip/XML structure. It also walks every picker shape: the outline must be
a simple polygon (no crossing or doubled-back edges) and must enclose no
background pixels — an arc swept the wrong way folds back through the shape's
interior and the even-odd fill carves it out as a hole, which is exactly the
class of bug this check exists to catch. The slider text-entry rules are
covered too: a typed value is clamped to the slider's range, snapped to its
own step grid (the maximum stays reachable), and the display → parse round
trip is exercised for every value on every slider, so editing one field can
never silently move a setting. The terrain tool is covered as well: Web-Mercator
round trips, tile-range / zoom selection, terrarium encode ↔ decode, bilinear
resampling, and manifold terrain meshes (single colour, sea level, colour bands
that tile the single-colour solid, opt-in stepped plateaus and the base plate).
The badge and coaster builders are checked too: their
parts must come out manifold (plate + raised text; base + one part per colour;
and the single-filament relief coaster). The picture-frame builder is covered as
well: the tray must stay watertight for every supported shape, its footprint must
equal the plate plus the border, the air gap behind the plate must match the
setting, the wire hole must bore the back panel, the slide-in lip must leave the
top edge open (with the tab reaching it when the stop is on), and a bent
(curved) frame's vertices must stay inside the plate's radial band with the
rebate at the plate's bend radius. Settings validation is covered too: each
tool's normalizer is exercised with out-of-range numbers, unknown enum values,
malformed colours, oversized label lists and non-object payloads, the versioned
share-link envelope round-trips (with older unversioned links still decoding),
and every tool's default settings are checked to pass their own schema
unchanged.
