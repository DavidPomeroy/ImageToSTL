# Image → 3D Print Toolkit

**Live site:** https://davidpomeroy.github.io/ImageToSTL/

A small, fully client-side Next.js web app with **nine tools** that all export
slicer-ready, multi-part 3MF / STL for FDM printing. No server, no accounts, no
uploads: every image is processed in your browser, and the built app installs
as a PWA that keeps working offline.

## Tools

- **Image → 3D** (`/`) — turn any image into a **3D-printable plate** (default
  5 mm thick): a flat multi-colour mosaic (2–16 filaments), a HueForge-style
  layered relief, a single-filament lithophane, or a full-colour **CMYK
  lithophane**. Accepts PNG / JPG / WebP and **SVG** (rasterised at print
  resolution). → [docs/image.md](docs/image.md)
- **Text → 3D** (`/text`) — a freestanding **two-colour name sign**: a
  background-colour rim with a raised foreground-colour inner section.
  → [docs/text.md](docs/text.md)
- **Badge → 3D** (`/badge`) — a shaped **name badge / keychain** with raised or
  engraved text and an optional keyring hole. → [docs/badge.md](docs/badge.md)
- **Label → 3D** (`/label`) — flat **labels** with two overlapping, separately
  aligned top/bottom text sets and an editable list (print several at once).
  → [docs/label.md](docs/label.md)
- **Coaster → 3D** (`/coaster`) — an image on a round / hex / octagon / square
  **coaster** with a raised rim. → [docs/coaster.md](docs/coaster.md)
- **Frame → 3D** (`/frame`) — a **picture frame** for a plate from Image → 3D,
  with a rebate and a cavity for an LED strip or board.
  → [docs/frame.md](docs/frame.md)
- **Box → 3D** (`/box`) — a **storage box** whose lid is the plate (separate
  plug lid, print-in-place hinge, or separate hinged lid).
  → [docs/box.md](docs/box.md)
- **Drawers → 3D** (`/drawers`) — a freestanding **chest of drawers**: cabinet
  with side-rail shelves plus dovetail-joined fronts and trays, optionally
  decorated from an image. → [docs/drawers.md](docs/drawers.md)
- **Terrain → 3D** (`/terrain`, experimental) — a heightmap or a map selection
  turned into a solid **3D terrain tile** (OSM buildings optional).
  → [docs/terrain.md](docs/terrain.md)

Everything runs **client-side in the browser**: no server and no image uploads.
Terrain is the only tool that touches the network — it fetches map and elevation
tiles for the location you choose (nothing else leaves your device).

## What's inside

- **One shared toolkit**: the 3D preview, print checks (material, bed fit, mesh
  topology, swap plan, purge), printer profiles and export pipeline are shared
  by every tool. → [docs/preview-and-checks.md](docs/preview-and-checks.md),
  [docs/exporting.md](docs/exporting.md)
- **Settings that survive**: every tool persists its settings, has a validated
  share link, remembers your last uploaded image (IndexedDB), and everything
  builds in a Web Worker with progress and cancellation.
  → [docs/settings-and-builds.md](docs/settings-and-builds.md)
- **Built for real printers**: manifold mesh output, layer-snapped heights,
  validated settings links, offline PWA, CSP, reduced-motion support and
  keyboard-accessible dialogs. → [docs/architecture.md](docs/architecture.md)

## Run it

```bash
npm install
npm run dev        # http://localhost:3000
```

Production (static export):

```bash
npm run build      # next build + offline precache manifest (postbuild)
npx serve out      # http://localhost:3000
```

The GitHub Pages build is the same static export with
`NEXT_PUBLIC_BASE_PATH=/ImageToSTL`; local builds stay at the site root.
`next start` is not used because the app is exported statically.

Every slider in the sidebar doubles as a text field: click a value, type an
exact one and press Enter (or click away) to apply it. The entry is clamped to
the slider's range and snapped to its step, a unit suffix is ignored (`12 mm`
works as well as `12`), and Esc reverts. Dragging the slider handle still works
as before, and the two stay in sync.

## Tests

```bash
npm run lint         # eslint . --max-warnings=0
npm run typecheck    # tsc --noEmit
npm test             # tsx scripts/test-core.ts — 623 core geometry assertions
npm run test:unit    # vitest run — hooks, components, worker runner (jsdom)
npm run test:e2e     # playwright test — route + offline smoke tests (Chromium)
```

CI runs all of them (plus `npm audit --audit-level=high` and a production
build) on every pull request, and the GitHub Pages deploy workflow runs them
before publishing; Dependabot keeps dependencies and actions current.
Details of what each suite covers: [docs/testing.md](docs/testing.md).

## Documentation

| Doc | Contents |
| --- | --- |
| [docs/image.md](docs/image.md) | Image → 3D: pipeline, print modes, shapes & borders, curvature, printing tips |
| [docs/text.md](docs/text.md) | Text → 3D sign |
| [docs/badge.md](docs/badge.md) | Badge → 3D keychain |
| [docs/label.md](docs/label.md) | Label → 3D |
| [docs/coaster.md](docs/coaster.md) | Coaster → 3D |
| [docs/frame.md](docs/frame.md) | Frame → 3D |
| [docs/box.md](docs/box.md) | Box → 3D |
| [docs/drawers.md](docs/drawers.md) | Drawers → 3D |
| [docs/terrain.md](docs/terrain.md) | Terrain → 3D |
| [docs/preview-and-checks.md](docs/preview-and-checks.md) | The shared 3D preview (world colour, orbit, clip, screenshot) and print checks |
| [docs/exporting.md](docs/exporting.md) | 3MF / STL output and Bambu Studio notes |
| [docs/settings-and-builds.md](docs/settings-and-builds.md) | Settings, share links, stored state, worker builds, upload limits, CSP, PWA |
| [docs/testing.md](docs/testing.md) | Lint, typecheck, unit and end-to-end tests |
| [docs/architecture.md](docs/architecture.md) | Module-by-module project layout |

## License

[MIT](LICENSE) © David Pomeroy. The bundled display fonts are under the SIL Open
Font License (`app/fonts/OFL.txt`); map, elevation and building data come from
OpenStreetMap, Nominatim, Overpass and the AWS Terrain Tiles dataset at runtime,
and their attributions apply to anything you generate from them.
