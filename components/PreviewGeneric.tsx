"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { rgbToHex, type RGB } from "@/lib/quantize";
import { saveBlob } from "@/lib/download";
import { emitToast } from "@/lib/toast";
import { usePrintProfile } from "./ProfileProvider";

export interface PreviewPart {
  color: RGB;
  positions: number[];
  /** Object name — shown in the "orbit around" picker. */
  name?: string;
}

/** Default world-space (background) colour: a neutral grey. */
const DEFAULT_WORLD_COLOR = "#808080";
const WORLD_COLOR_KEY = "i2stl.worldColor";

/** True when the user asked the browser/OS to reduce motion. */
function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** A selectable orbit target: index 0 is the whole model, 1..n the parts. */
interface OrbitTarget {
  /** World-space centre of the target. */
  center: THREE.Vector3;
}

interface SceneCtx {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  group: THREE.Group;
  grid: THREE.GridHelper;
  /** Printer-bed outline (centred on the origin, in scene XZ). */
  bed: THREE.LineLoop;
  renderer: THREE.WebGLRenderer;
  /**
   * Clipping plane applied to every part material: normal (0,-1,0), so a
   * constant h keeps world-Y ≤ h — a horizontal "slice" of the preview.
   * Off (whole model) while the constant is a large value.
   */
  clipPlane: THREE.Plane;
  /** Orbit targets: [0] = whole model, then one per (non-empty) part. */
  targets: OrbitTarget[];
}

function disposeGroup(group: THREE.Group) {
  for (const child of [...group.children]) {
    const m = child as THREE.Mesh;
    group.remove(m);
    m.geometry?.dispose();
    (m.material as THREE.Material | undefined)?.dispose();
  }
}

/** Persisted world colour (grey by default). */
function readStoredWorldColor(): string {
  if (typeof window === "undefined") return DEFAULT_WORLD_COLOR;
  try {
    const v = window.localStorage.getItem(WORLD_COLOR_KEY);
    if (v && /^#[0-9a-fA-F]{6}$/.test(v)) return v;
  } catch {
    /* localStorage can throw (private mode); fall back to the default */
  }
  return DEFAULT_WORLD_COLOR;
}

/**
 * Move the orbit pivot to `index` (0 = whole model, 1..n = parts), carrying the
 * camera with it so the view keeps its angle and distance and just re-centres on
 * the chosen object. No-op until the model has been built.
 */
function aimAt(ctx: SceneCtx, index: number) {
  const i = Math.min(Math.max(index, 0), ctx.targets.length - 1);
  const target = ctx.targets[i];
  if (!target) return;
  const offset = ctx.camera.position.clone().sub(ctx.controls.target);
  ctx.controls.target.copy(target.center);
  ctx.camera.position.copy(target.center).add(offset);
  ctx.controls.update();
}

/**
 * Generic 3D preview for any list of colored triangle-soup parts.
 *
 * Geometry is rebuilt only when the model actually changes (mirroring
 * Preview3D) — never on a timer — so large meshes (e.g. terrain) don't churn
 * hundreds of thousands of floats and their normals several times a second.
 *
 * A small overlay toolbar lets the viewer set the world-space (background)
 * colour and, when more than one object is shown, pick which object (or the
 * whole world) the camera orbits around.
 */
export default function PreviewGeneric({
  parts,
  bboxMm,
  centerMm,
  fitNonce,
  motion,
}: {
  parts: PreviewPart[];
  bboxMm: { x: number; y: number; z: number };
  centerMm: { x: number; y: number };
  fitNonce: number;
  /**
   * Optional eased slide of matching meshes (e.g. drawers pulling out of a
   * cabinet). Stepped by the render loop and applied as a mesh translation — the
   * geometry is never rebuilt for it, so an animation costs nothing per frame.
   */
  motion?: {
    /** Which meshes move, by `part.name`. */
    match: (name: string) => boolean;
    /** Translation of a fully-open mesh, in the parts' own space (mm). */
    offset: [number, number, number];
    /** Target state; toggling animates from wherever the slide is now. */
    open: boolean;
    /** Duration of the eased move (ms). */
    durationMs?: number;
  };
}) {
  const { profile } = usePrintProfile();
  const containerRef = useRef<HTMLDivElement>(null);
  const ctxRef = useRef<SceneCtx | null>(null);
  const fittedFor = useRef(-1);
  /** Largest model dimension from the last build, for "Reset view". */
  const fitDims = useRef<{ maxDim: number } | null>(null);
  /** Latest fitView (for keyboard shortcuts) and pointer-over state. */
  const fitViewRef = useRef<(() => void) | null>(null);
  const hovered = useRef(false);
  const orbitRef = useRef(0);
  /** Live slide state: `t` is linear 0..1 progress, eased when applied. */
  const slideRef = useRef<{
    open: boolean;
    offset: [number, number, number];
    durationMs: number;
    match: (name: string) => boolean;
    t: number;
  } | null>(null);
  const [worldColor, setWorldColor] = useState<string>(() => readStoredWorldColor());
  /** True when WebGL is unavailable — show a fallback instead of crashing. */
  const [glError, setGlError] = useState(false);
  /** 0 = whole model ("world space"); 1..n = the part at that index. */
  const [orbit, setOrbit] = useState(0);
  /** Auto-rotate: off under prefers-reduced-motion; stops on the first drag;
   *  the Spin button resumes it. */
  const [spin, setSpin] = useState(() => !prefersReducedMotion());
  /** True while the OS/browser asks for reduced motion (drawer slide skipped). */
  const [reduceMotion, setReduceMotion] = useState(() => prefersReducedMotion());
  /** Preview slice height as a percentage of the model height (0 = off). */
  const [clipPct, setClipPct] = useState(0);
  /** World-Y extent of the current model (its printed height). */
  const heightRef = useRef(0);

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return;
    }
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => {
      setReduceMotion(mq.matches);
      if (mq.matches) setSpin(false);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // only parts with geometry can be orbited around
  const objects = useMemo(
    () => parts.filter((p) => p.positions && p.positions.length > 0),
    [parts]
  );

  // one-time scene setup
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const renderer = (() => {
      try {
        return new THREE.WebGLRenderer({ antialias: true, alpha: true });
      } catch {
        setGlError(true);
        return null;
      }
    })();
    if (!renderer) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    // Per-material clipping planes (the "Clip" preview slider).
    renderer.localClippingEnabled = true;
    const clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e6);
    renderer.domElement.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      setGlError(true);
    });
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(readStoredWorldColor());
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 10000);
    camera.position.set(140, 110, 170);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 1.1;
    controls.addEventListener("start", () => {
      controls.autoRotate = false;
      setSpin(false);
    });

    scene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 1.15));
    const key = new THREE.DirectionalLight(0xffffff, 1.7);
    key.position.set(90, 160, 120);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xffffff, 0.45);
    fill.position.set(-110, -60, -90);
    scene.add(fill);

    const grid = new THREE.GridHelper(400, 40, 0x3f3f46, 0x27272a);
    grid.position.y = -0.02;
    scene.add(grid);

    // Printer-bed outline, replaced whenever the profile's bed size changes.
    const bedGeom = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-110, 0, -110),
      new THREE.Vector3(110, 0, -110),
      new THREE.Vector3(110, 0, 110),
      new THREE.Vector3(-110, 0, 110),
    ]);
    const bed = new THREE.LineLoop(
      bedGeom,
      new THREE.LineBasicMaterial({
        color: 0x71717a,
        transparent: true,
        opacity: 0.85,
      })
    );
    bed.position.y = 0.01;
    scene.add(bed);

    const group = new THREE.Group();
    group.rotation.x = -Math.PI / 2;
    scene.add(group);

    let raf = 0;
    let last = performance.now();
    /** Advance the slide and place the moving meshes (no geometry work). */
    const stepSlide = (dt: number) => {
      const s = slideRef.current;
      if (!s) return;
      const target = s.open ? 1 : 0;
      if (s.t !== target) {
        const step = s.durationMs <= 0 ? 1 : dt / s.durationMs;
        s.t =
          s.t < target
            ? Math.min(target, s.t + step)
            : Math.max(target, s.t - step);
      }
      const e = s.t * s.t * (3 - 2 * s.t); // smoothstep: soft start and stop
      for (const obj of group.children) {
        if ((obj as THREE.Mesh).isMesh && s.match(obj.name)) {
          obj.position.set(s.offset[0] * e, s.offset[1] * e, s.offset[2] * e);
        }
      }
    };
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const now = performance.now();
      stepSlide(Math.min(50, now - last)); // clamp after a backgrounded tab
      last = now;
      controls.update();
      renderer.render(scene, camera);
    };
    loop();

    const resize = () => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(container);
    resize();

    ctxRef.current = { scene, camera, controls, group, grid, bed, renderer, clipPlane, targets: [] };

    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf);
      controls.dispose();
      disposeGroup(group);
      const live = ctxRef.current;
      if (live) {
        live.grid.geometry.dispose();
        (live.grid.material as THREE.Material).dispose();
        live.bed.geometry.dispose();
        (live.bed.material as THREE.Material).dispose();
      }
      renderer.dispose();
      renderer.domElement.remove();
      ctxRef.current = null;
    };
  }, []);

  // Printer bed: resize the reference grid and move the bed outline when the
  // profile changes (centred on the origin, since the model is centred too).
  useEffect(() => {
    const ctx = ctxRef.current;
    if (!ctx) return;
    const size = Math.max(
      50,
      Math.ceil(Math.max(profile.bedXmm, profile.bedYmm) / 10) * 10
    );
    const prevScale = ctx.grid.scale.clone();
    ctx.scene.remove(ctx.grid);
    ctx.grid.geometry.dispose();
    (ctx.grid.material as THREE.Material).dispose();
    const grid = new THREE.GridHelper(
      size,
      Math.max(4, Math.round(size / 10)),
      0x3f3f46,
      0x27272a
    );
    grid.position.y = -0.02;
    grid.scale.copy(prevScale);
    ctx.scene.add(grid);
    ctx.grid = grid;

    const hx = profile.bedXmm / 2;
    const hz = profile.bedYmm / 2;
    ctx.bed.geometry.dispose();
    ctx.bed.geometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-hx, 0, -hz),
      new THREE.Vector3(hx, 0, -hz),
      new THREE.Vector3(hx, 0, hz),
      new THREE.Vector3(-hx, 0, hz),
    ]);
    ctx.bed.position.y = 0.01;
  }, [profile.bedXmm, profile.bedYmm]);

  // world-space (background) colour — persist so it carries between tools
  useEffect(() => {
    const ctx = ctxRef.current;
    if (ctx) ctx.scene.background = new THREE.Color(worldColor);
    try {
      window.localStorage.setItem(WORLD_COLOR_KEY, worldColor);
    } catch {
      /* ignore */
    }
  }, [worldColor]);

  // auto-rotate toggle (the render loop reads controls.autoRotate)
  useEffect(() => {
    const ctx = ctxRef.current;
    if (ctx) ctx.controls.autoRotate = spin;
  }, [spin]);

  // keep the slide target up to date — the render loop applies it, so toggling
  // it never rebuilds geometry
  useEffect(() => {
    if (!motion) {
      slideRef.current = null;
      const group = ctxRef.current?.group;
      if (group) for (const obj of group.children) obj.position.set(0, 0, 0);
      return;
    }
    slideRef.current = {
      open: motion.open,
      offset: motion.offset,
      // Reduced motion: jump straight to the end state, no easing.
      durationMs: reduceMotion ? 0 : Math.max(1, motion.durationMs ?? 900),
      match: motion.match,
      // keep whatever progress is already on screen, so a mid-flight toggle
      // carries on from where it is; a fresh slide starts closed
      t: reduceMotion ? (motion.open ? 1 : 0) : (slideRef.current?.t ?? 0),
    };
  }, [motion, reduceMotion]);

  // rebuild geometry only when the model changes
  useEffect(() => {
    const ctx = ctxRef.current;
    if (!ctx) return;
    const { group, camera, controls } = ctx;

    disposeGroup(group);

    // Orbit targets: the whole model, then each part's centre. The model is
    // Z-up; the group maps (x, y, z) -> (x - cx, z, -y + cy) after its -90° X
    // rotation, so the world-space centre carries the same transform.
    const targets: OrbitTarget[] = [
      { center: new THREE.Vector3(0, bboxMm.z / 2, 0) },
    ];
    for (const part of objects) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute(
        "position",
        new THREE.BufferAttribute(new Float32Array(part.positions), 3)
      );
      geo.computeVertexNormals();
      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(rgbToHex(part.color)),
        roughness: 0.8,
        metalness: 0.02,
        // One shared plane; driven by the "Clip" slider (constant 1e6 = off).
        clippingPlanes: [ctx.clipPlane],
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = part.name ?? "";
      group.add(mesh);
      geo.computeBoundingBox();
      const c = geo.boundingBox!.getCenter(new THREE.Vector3());
      targets.push({
        center: new THREE.Vector3(c.x - centerMm.x, c.z, -c.y + centerMm.y),
      });
    }
    ctx.targets = targets;

    group.position.set(-centerMm.x, 0, centerMm.y);
    const maxDim = Math.max(bboxMm.x, bboxMm.y, bboxMm.z, 10);
    fitDims.current = { maxDim };
    heightRef.current = Math.max(bboxMm.z, 0.1);
    ctx.grid.scale.setScalar(maxDim / 200);

    // drop the selection if the model now has fewer objects
    if (orbitRef.current > targets.length - 1) {
      orbitRef.current = 0;
      setOrbit(0);
    }

    // fit the camera only on first load / "reset view"
    if (fittedFor.current !== fitNonce) {
      fittedFor.current = fitNonce;
      orbitRef.current = 0;
      setOrbit(0);
      const dist = (maxDim / (2 * Math.tan((camera.fov * Math.PI) / 360))) * 1.45;
      camera.position.set(dist * 0.72, dist * 0.6, dist * 0.85);
      camera.near = Math.max(0.1, dist / 200);
      camera.far = dist * 20;
      camera.updateProjectionMatrix();
      controls.target.copy(targets[0].center);
      controls.update();
    } else {
      // keep the pivot on the current selection across rebuilds
      aimAt(ctx, orbitRef.current);
    }
  }, [objects, bboxMm, centerMm, fitNonce]);

  // "Clip" slider: keep the slice plane at the chosen fraction of the model's
  // height (0% = off, constant far above the model). The render loop draws
  // every frame, so only the constant needs updating.
  useEffect(() => {
    const ctx = ctxRef.current;
    if (!ctx) return;
    ctx.clipPlane.constant =
      clipPct <= 0 ? 1e6 : (clipPct / 100) * heightRef.current + 0.001;
  }, [clipPct, bboxMm.z]);

  // Download the current view as a PNG (rendered fresh so the canvas buffer
  // is populated even without preserveDrawingBuffer).
  const saveScreenshot = useCallback(() => {
    const ctx = ctxRef.current;
    if (!ctx) return;
    const canvas = ctx.renderer.domElement;
    ctx.renderer.render(ctx.scene, ctx.camera);
    canvas.toBlob((blob) => {
      if (blob) saveBlob(blob, "preview.png");
      else emitToast("Couldn’t save the preview image");
    }, "image/png");
  }, []);

  // Frame the whole model again — same framing as the automatic fit on load
  // or when the parent bumps `fitNonce`.
  const fitView = useCallback(() => {
    const ctx = ctxRef.current;
    const dims = fitDims.current;
    if (!ctx || !dims) return;
    const { camera, controls, targets } = ctx;
    orbitRef.current = 0;
    setOrbit(0);
    const dist =
      (dims.maxDim / (2 * Math.tan((camera.fov * Math.PI) / 360))) * 1.45;
    camera.position.set(dist * 0.72, dist * 0.6, dist * 0.85);
    camera.near = Math.max(0.1, dist / 200);
    camera.far = dist * 20;
    camera.updateProjectionMatrix();
    const center = targets[0]?.center;
    if (center) controls.target.copy(center);
    controls.update();
  }, []);

  fitViewRef.current = fitView;

  // Keyboard shortcuts while the pointer is over this preview:
  // R resets the view, S toggles auto-rotate. Ignored while typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!hovered.current || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.tagName === "INPUT" ||
          t.tagName === "TEXTAREA" ||
          t.tagName === "SELECT" ||
          t.isContentEditable)
      ) {
        return;
      }
      const k = e.key.toLowerCase();
      if (k === "r") {
        e.preventDefault();
        fitViewRef.current?.();
      } else if (k === "s") {
        e.preventDefault();
        setSpin((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // re-centre when the user picks a different orbit target
  useEffect(() => {
    orbitRef.current = orbit;
    const ctx = ctxRef.current;
    if (ctx) aimAt(ctx, orbit);
  }, [orbit]);

  if (glError) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 rounded-2xl border border-zinc-800 bg-zinc-950 p-6 text-center text-sm text-zinc-500">
        <p className="font-medium text-zinc-300">3D preview unavailable</p>
        <p className="max-w-sm">
          This browser could not create a WebGL context. The 2D preview, print
          check and exports still work.
        </p>
      </div>
    );
  }

  return (
    <div
      className="relative h-full w-full"
      onPointerEnter={() => (hovered.current = true)}
      onPointerLeave={() => (hovered.current = false)}
    >
      <div ref={containerRef} className="h-full w-full" />
      <div className="absolute left-2 top-2 flex items-center gap-3 rounded-lg border border-zinc-700/70 bg-zinc-900/85 px-2.5 py-1.5 text-xs text-zinc-300 shadow-lg backdrop-blur">
        <label
          className="flex items-center gap-1.5"
          title="World-space (background) colour"
        >
          <span className="text-zinc-400">World</span>
          <input
            type="color"
            value={worldColor}
            onChange={(e) => setWorldColor(e.target.value)}
            aria-label="World-space colour"
            className="h-5 w-6 cursor-pointer rounded border border-zinc-600 bg-transparent p-0"
          />
        </label>
        <button
          type="button"
          onClick={fitView}
          title="Frame the model (reset the camera)"
          className="rounded border border-zinc-700 px-1.5 py-0.5 text-xs text-zinc-400 transition-colors hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60"
        >
          Reset view
        </button>
        <button
          type="button"
          aria-pressed={spin}
          onClick={() => setSpin((v) => !v)}
          title="Auto-rotate the view"
          className={`rounded border px-1.5 py-0.5 text-xs transition-colors ${
            spin
              ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
              : "border-zinc-700 text-zinc-400 hover:text-zinc-200"
          }`}
        >
          Spin
        </button>
        <label
          className="flex items-center gap-1.5"
          title="Slice the preview at a height — 0% shows the whole model"
        >
          <span className="text-zinc-400">Clip</span>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={clipPct}
            onChange={(e) => setClipPct(Number(e.target.value))}
            aria-label="Clip height (%)"
            className="w-16 accent-emerald-500"
          />
          <span className="w-8 tabular-nums text-zinc-500">
            {clipPct > 0 ? `${clipPct}%` : "off"}
          </span>
        </label>
        <button
          type="button"
          onClick={saveScreenshot}
          title="Download the current view as a PNG image"
          className="rounded border border-zinc-700 px-1.5 py-0.5 text-xs text-zinc-400 transition-colors hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60"
        >
          Save PNG
        </button>
        {objects.length > 1 && (
          <label className="flex items-center gap-1.5" title="Orbit around">
            <span className="text-zinc-400">Orbit</span>
            <select
              value={orbit}
              onChange={(e) => setOrbit(Number(e.target.value))}
              aria-label="Orbit around"
              className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-xs text-zinc-200"
            >
              <option value={0}>World space</option>
              {objects.map((p, i) => (
                <option key={i} value={i + 1}>
                  {p.name ?? `Object ${i + 1}`}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
    </div>
  );
}
