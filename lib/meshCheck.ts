// Shared mesh diagnostics, used by the app's print checks and by the test
// harness. Everything here is pure: a flat triangle soup goes in, printable
// facts come out (topology defects, volume, area, bed contact, overhangs).
//
// The legacy per-purpose helpers (`analyzeEdges`, `countFlippedFaces`,
// `countNonManifoldEdges`, `signedVolume`) are kept with their original
// signatures so `scripts/test-core.ts` can import them unchanged. The
// `checkMesh` entry point does a single welded-vertex pass and is what the UI
// uses.

export interface MeshBBox {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export interface MeshCheck {
  triangles: number;
  vertices: number;
  /** Edges shared by exactly one triangle — holes / open boundaries. */
  boundaryEdges: number;
  /** Edges shared by 3, 5+ triangles — genuinely broken topology. */
  nonManifoldEdges: number;
  /** Edges shared by exactly 4 triangles — tolerated diagonal point contacts. */
  saddleEdges: number;
  /** Edges whose directed winding does not pair up (inside-out faces). */
  windingMismatchEdges: number;
  degenerateTriangles: number;
  volumeMm3: number;
  surfaceAreaMm2: number;
  /** Area of downward-facing triangles sitting on the lowest Z plane. */
  bedContactMm2: number;
  /** Area of downward faces steeper than 45° that are not on the bed. */
  overhang45Mm2: number;
  components: number;
  /** Components whose lowest vertex is above the bed (intentional in assemblies). */
  componentsNotOnBed: number;
  bbox: MeshBBox;
  /** True when the model was too large for full topology analysis. */
  truncated: boolean;
}

export interface PartCheck extends MeshCheck {
  name: string;
}

export interface PartsCheck {
  parts: PartCheck[];
  total: MeshCheck;
}

/**
 * Meshes above this triangle count report geometry (volume, bbox, overhangs)
 * but skip the welded edge/component pass, which needs several arrays per
 * vertex. Keeps the UI responsive on terrain / high-resolution exports.
 */
export const MAX_TOPOLOGY_TRIANGLES = 400_000;

const emptyBBox = (): MeshBBox => ({
  minX: Infinity,
  minY: Infinity,
  minZ: Infinity,
  maxX: -Infinity,
  maxY: -Infinity,
  maxZ: -Infinity,
});

function finalizeBBox(b: MeshBBox): MeshBBox {
  if (!Number.isFinite(b.minX)) {
    return { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
  }
  return b;
}

function emptyCheck(): MeshCheck {
  return {
    triangles: 0,
    vertices: 0,
    boundaryEdges: 0,
    nonManifoldEdges: 0,
    saddleEdges: 0,
    windingMismatchEdges: 0,
    degenerateTriangles: 0,
    volumeMm3: 0,
    surfaceAreaMm2: 0,
    bedContactMm2: 0,
    overhang45Mm2: 0,
    components: 0,
    componentsNotOnBed: 0,
    bbox: finalizeBBox(emptyBBox()),
    truncated: false,
  };
}

/**
 * Full diagnostic pass over one part. Vertices are welded on a 1 µm grid
 * (matching the test harness' `toFixed(3)` keys) so coincident sheet/wall
 * vertices count as shared.
 */
export function checkMesh(
  positions: number[] | Float32Array,
  maxTopologyTriangles = MAX_TOPOLOGY_TRIANGLES
): MeshCheck {
  const triCount = Math.floor(positions.length / 9);
  const out = emptyCheck();
  out.triangles = triCount;
  if (triCount === 0) return out;

  const bb = emptyBBox();
  let volume = 0;
  let area = 0;
  let degenerate = 0;

  // Pass 1: bbox, volume, surface area, degenerate triangles.
  for (let t = 0; t < triCount; t++) {
    const o = t * 9;
    const ax = positions[o],
      ay = positions[o + 1],
      az = positions[o + 2];
    const bx = positions[o + 3],
      by = positions[o + 4],
      bz = positions[o + 5];
    const cx = positions[o + 6],
      cy = positions[o + 7],
      cz = positions[o + 8];

    if (ax < bb.minX) bb.minX = ax;
    if (ay < bb.minY) bb.minY = ay;
    if (az < bb.minZ) bb.minZ = az;
    if (ax > bb.maxX) bb.maxX = ax;
    if (ay > bb.maxY) bb.maxY = ay;
    if (az > bb.maxZ) bb.maxZ = az;
    if (bx < bb.minX) bb.minX = bx;
    if (by < bb.minY) bb.minY = by;
    if (bz < bb.minZ) bb.minZ = bz;
    if (bx > bb.maxX) bb.maxX = bx;
    if (by > bb.maxY) bb.maxY = by;
    if (bz > bb.maxZ) bb.maxZ = bz;
    if (cx < bb.minX) bb.minX = cx;
    if (cy < bb.minY) bb.minY = cy;
    if (cz < bb.minZ) bb.minZ = cz;
    if (cx > bb.maxX) bb.maxX = cx;
    if (cy > bb.maxY) bb.maxY = cy;
    if (cz > bb.maxZ) bb.maxZ = cz;

    // Signed volume (positive for outward winding).
    volume +=
      (ax * (by * cz - bz * cy) -
        ay * (bx * cz - bz * cx) +
        az * (bx * cy - by * cx)) /
      6;

    const ux = bx - ax,
      uy = by - ay,
      uz = bz - az;
    const vx = cx - ax,
      vy = cy - ay,
      vz = cz - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    area += len / 2;
    if (len < 1e-12) degenerate++;
  }
  out.bbox = finalizeBBox(bb);
  out.volumeMm3 = volume;
  out.surfaceAreaMm2 = area;
  out.degenerateTriangles = degenerate;

  // Pass 2: bed contact + overhangs (needs the final bbox).
  const bedZ = out.bbox.minZ;
  const overhangCos = Math.cos((45 * Math.PI) / 180);
  for (let t = 0; t < triCount; t++) {
    const o = t * 9;
    const ax = positions[o],
      ay = positions[o + 1],
      az = positions[o + 2];
    const bx = positions[o + 3],
      by = positions[o + 4],
      bz = positions[o + 5];
    const cx = positions[o + 6],
      cy = positions[o + 7],
      cz = positions[o + 8];
    const ux = bx - ax,
      uy = by - ay,
      uz = bz - az;
    const vx = cx - ax,
      vy = cy - ay,
      vz = cz - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-12) continue;
    const triArea = len / 2;
    const down = -nz / len;
    const onBed =
      az <= bedZ + 1e-6 && bz <= bedZ + 1e-6 && cz <= bedZ + 1e-6;
    if (onBed && down > 0.999) {
      out.bedContactMm2 += triArea;
    } else if (down > overhangCos) {
      out.overhang45Mm2 += triArea;
    }
  }

  if (triCount > maxTopologyTriangles) {
    out.truncated = true;
    return out;
  }


  // Welded topology pass. Vertex key = 1 µm integer grid, matching the test
  // harness' toFixed(3) keys but cheaper to hash.
  const idByKey = new Map<string, number>();
  const vx: number[] = [];
  const vy: number[] = [];
  const vz: number[] = [];
  const triV = new Int32Array(triCount * 3);
  for (let t = 0; t < triCount; t++) {
    const o = t * 9;
    for (let k = 0; k < 3; k++) {
      const x = positions[o + k * 3];
      const y = positions[o + k * 3 + 1];
      const z = positions[o + k * 3 + 2];
      const key =
        Math.round(x * 1000) +
        "|" +
        Math.round(y * 1000) +
        "|" +
        Math.round(z * 1000);
      let id = idByKey.get(key);
      if (id === undefined) {
        id = vx.length;
        idByKey.set(key, id);
        vx.push(x);
        vy.push(y);
        vz.push(z);
      }
      triV[t * 3 + k] = id;
    }
  }
  const nVerts = vx.length;
  out.vertices = nVerts;
  if (nVerts === 0) return out;

  const parent = new Int32Array(nVerts);
  const rank = new Uint8Array(nVerts);
  for (let i = 0; i < nVerts; i++) parent[i] = i;
  const find = (i: number): number => {
    let r = i;
    while (parent[r] !== r) r = parent[r];
    while (parent[i] !== r) {
      const next = parent[i];
      parent[i] = r;
      i = next;
    }
    return r;
  };
  const union = (a: number, b: number): void => {
    let ra = find(a);
    let rb = find(b);
    if (ra === rb) return;
    if (rank[ra] < rank[rb]) {
      const tmp = ra;
      ra = rb;
      rb = tmp;
    }
    parent[rb] = ra;
    if (rank[ra] === rank[rb]) rank[ra]++;
  };

  const undirected = new Map<number, number>();
  const directed = new Map<number, number>();
  const edgeKey = (a: number, b: number): number =>
    a < b ? a * nVerts + b : b * nVerts + a;

  for (let t = 0; t < triCount; t++) {
    const a = triV[t * 3];
    const b = triV[t * 3 + 1];
    const c = triV[t * 3 + 2];
    const pairs: [number, number][] = [
      [a, b],
      [b, c],
      [c, a],
    ];
    for (const [p, q] of pairs) {
      const u = edgeKey(p, q);
      undirected.set(u, (undirected.get(u) ?? 0) + 1);
      const d = p * nVerts + q;
      directed.set(d, (directed.get(d) ?? 0) + 1);
      union(p, q);
    }
  }

  for (const [k, count] of undirected) {
    if (count === 1) out.boundaryEdges++;
    else if (count === 4) out.saddleEdges++;
    else if (count !== 2) out.nonManifoldEdges++;
    else {
      const a = Math.floor(k / nVerts);
      const b = k - a * nVerts;
      const fwd = directed.get(a * nVerts + b) ?? 0;
      const rev = directed.get(b * nVerts + a) ?? 0;
      if (fwd !== 1 || rev !== 1) out.windingMismatchEdges++;
    }
  }

  // Connected components (edges already unioned above) and whether each one
  // reaches the bed.
  const compMinZ = new Map<number, number>();
  for (let i = 0; i < nVerts; i++) {
    const r = find(i);
    const z = vz[i];
    const prev = compMinZ.get(r);
    if (prev === undefined || z < prev) compMinZ.set(r, z);
  }
  out.components = compMinZ.size;
  for (const z of compMinZ.values()) {
    if (z > bedZ + 1e-6) out.componentsNotOnBed++;
  }

  return out;
}


/** Check every part and combine the totals (bbox union, summed metrics). */
export function checkParts(
  parts: { name: string; positions: number[] | Float32Array }[]
): PartsCheck {
  const checked: PartCheck[] = [];
  const total = emptyCheck();
  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity,
    maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;
  // Keep the total topology work bounded across all colour parts, not just per
  // part — a 16-colour plate can otherwise multiply the edge maps.
  let budget = MAX_TOPOLOGY_TRIANGLES;

  for (const p of parts) {
    const c = checkMesh(p.positions, budget);
    budget = Math.max(0, budget - c.triangles);
    checked.push({ ...c, name: p.name });
    total.triangles += c.triangles;
    total.vertices += c.vertices;
    total.boundaryEdges += c.boundaryEdges;
    total.nonManifoldEdges += c.nonManifoldEdges;
    total.saddleEdges += c.saddleEdges;
    total.windingMismatchEdges += c.windingMismatchEdges;
    total.degenerateTriangles += c.degenerateTriangles;
    total.volumeMm3 += c.volumeMm3;
    total.surfaceAreaMm2 += c.surfaceAreaMm2;
    total.bedContactMm2 += c.bedContactMm2;
    total.overhang45Mm2 += c.overhang45Mm2;
    total.components += c.components;
    total.componentsNotOnBed += c.componentsNotOnBed;
    total.truncated = total.truncated || c.truncated;
    if (c.triangles > 0) {
      if (c.bbox.minX < minX) minX = c.bbox.minX;
      if (c.bbox.minY < minY) minY = c.bbox.minY;
      if (c.bbox.minZ < minZ) minZ = c.bbox.minZ;
      if (c.bbox.maxX > maxX) maxX = c.bbox.maxX;
      if (c.bbox.maxY > maxY) maxY = c.bbox.maxY;
      if (c.bbox.maxZ > maxZ) maxZ = c.bbox.maxZ;
    }
  }
  total.bbox = finalizeBBox({ minX, minY, minZ, maxX, maxY, maxZ });
  return { parts: checked, total };
}

// ---------------------------------------------------------------------------
// Legacy helpers (kept for scripts/test-core.ts compatibility).

/**
 * Classified edge analysis. Returns:
 *  - holes: boundary edges (shared by 1 triangle) — a real hole in the mesh
 *  - bad: edges shared by 0, 3, 5+ triangles — genuinely broken topology
 *  - saddles: 4-way edges — two diagonal heightfield cells touching along a
 *    point-contact edge; a zero-volume artifact that slicers auto-repair.
 */
export function analyzeEdges(positions: number[]): {
  holes: number;
  bad: number;
  saddles: number;
} {
  const vkey = (i: number) =>
    positions[i].toFixed(3) +
    "," +
    positions[i + 1].toFixed(3) +
    "," +
    positions[i + 2].toFixed(3);
  const edges = new Map<string, number>();
  for (let t = 0; t + 8 < positions.length; t += 9) {
    for (let e = 0; e < 3; e++) {
      const a = vkey(t + [0, 3, 6][e]);
      const b = vkey(t + [0, 3, 6][(e + 1) % 3]);
      const k = a < b ? a + "|" + b : b + "|" + a;
      edges.set(k, (edges.get(k) ?? 0) + 1);
    }
  }
  let holes = 0,
    bad = 0,
    saddles = 0;
  for (const c of edges.values()) {
    if (c === 2) continue;
    if (c === 1) holes++;
    else if (c === 4) saddles++;
    else bad++;
  }
  return { holes, bad, saddles };
}


/**
 * Count directed edges that break consistent outward winding. In a closed,
 * manifold mesh every directed edge (a→b) appears exactly once and its
 * opposite (b→a) exactly once.
 */
export function countFlippedFaces(positions: number[]): number {
  const vkey = (i: number) =>
    positions[i].toFixed(3) +
    "," +
    positions[i + 1].toFixed(3) +
    "," +
    positions[i + 2].toFixed(3);
  const dir = new Map<string, number>();
  for (let t = 0; t + 8 < positions.length; t += 9) {
    const v = [vkey(t), vkey(t + 3), vkey(t + 6)];
    for (let e = 0; e < 3; e++) {
      const k = v[e] + ">" + v[(e + 1) % 3];
      dir.set(k, (dir.get(k) ?? 0) + 1);
    }
  }
  let flipped = 0;
  for (const [k, c] of dir) {
    const i = k.indexOf(">");
    const opp = k.slice(i + 1) + ">" + k.slice(0, i);
    if (c !== 1 || (dir.get(opp) ?? 0) !== 1) flipped++;
  }
  return flipped;
}

/** Count edges shared by other than exactly 2 triangles (non-manifold). */
export function countNonManifoldEdges(positions: number[]): number {
  const { holes, bad, saddles } = analyzeEdges(positions);
  return holes + bad + saddles;
}

/** Signed volume of a triangle soup (positive for outward winding). */
export function signedVolume(positions: number[]): number {
  let v = 0;
  for (let t = 0; t + 8 < positions.length; t += 9) {
    const ax = positions[t],
      ay = positions[t + 1],
      az = positions[t + 2];
    const bx = positions[t + 3],
      by = positions[t + 4],
      bz = positions[t + 5];
    const cx = positions[t + 6],
      cy = positions[t + 7],
      cz = positions[t + 8];
    v +=
      (ax * (by * cz - bz * cy) -
        ay * (bx * cz - bz * cx) +
        az * (bx * cy - by * cx)) /
      6;
  }
  return v;
}

