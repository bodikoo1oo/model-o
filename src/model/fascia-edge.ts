/**
 * Soft edge for a fascial sheet drawn over muscle (display only).
 *
 * The official iliotibial tract (BP3D FJ1423M / FJ1423) is a thin closed
 * shell whose rim is the jagged outline of the 99% polygon reduction; in
 * a flat fascia tone that rim read as a cut-out strip laid on the thigh.
 * Here each vertex gets a colour factor that blends from the fascia tone
 * (1) to the resting muscle tone at the rim, over FASCIA_EDGE_FADE_M, so
 * the sheet thins visually into the muscle it covers. The rim is where
 * the shell turns from one face to the other: the vertex normal lies in
 * the local sheet plane (PCA of the points within RIM_PCA_M), or a sharp
 * dihedral fold.
 */
export const FASCIA_EDGE_FADE_M = 0.01;
/** Face normals across a rim edge point opposite ways (dot below this). */
const RIM_DOT = -0.3;
/** Neighbourhood for the local sheet plane, and |n·plane normal| below which a vertex is on the rim. */
const RIM_PCA_M = 0.012, RIM_NORMAL_DOT = 0.5;

/** Eigenvector of the smallest eigenvalue of a symmetric 3x3 (Jacobi). */
function smallestEigvec(c: number[]): [number, number, number] {
  const a = [[c[0]!, c[1]!, c[2]!], [c[1]!, c[3]!, c[4]!], [c[2]!, c[4]!, c[5]!]];
  const v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 12; sweep++) {
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]] as const) {
      if (Math.abs(a[p]![q]!) < 1e-18) continue;
      const th = (a[q]![q]! - a[p]![p]!) / (2 * a[p]![q]!);
      const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
      const cs = 1 / Math.sqrt(t * t + 1), sn = t * cs;
      for (let k = 0; k < 3; k++) { const x = a[k]![p]!, y = a[k]![q]!; a[k]![p] = cs * x - sn * y; a[k]![q] = sn * x + cs * y; }
      for (let k = 0; k < 3; k++) { const x = a[p]![k]!, y = a[q]![k]!; a[p]![k] = cs * x - sn * y; a[q]![k] = sn * x + cs * y; }
      for (let k = 0; k < 3; k++) { const x = v[k]![p]!, y = v[k]![q]!; v[k]![p] = cs * x - sn * y; v[k]![q] = sn * x + cs * y; }
    }
  }
  let m = 0; for (let k = 1; k < 3; k++) if (a[k]![k]! < a[m]![m]!) m = k;
  return [v[0]![m]!, v[1]![m]!, v[2]![m]!];
}

/** RGB multipliers (0-1) per vertex; `edgeHex` / `sheetHex` at the rim. */
export function fasciaEdgeColors(
  pos: ArrayLike<number>, idx: ArrayLike<number>, sheetHex: number, edgeHex: number, fade = FASCIA_EDGE_FADE_M,
): { colors: Float32Array; rimVerts: number } {
  const n = pos.length / 3;
  const ch = (h: number, s: number) => ((h >> s) & 255) / 255;
  const ratio = [16, 8, 0].map((s) => Math.min(1, ch(edgeHex, s) / Math.max(1e-3, ch(sheetHex, s))));
  // weld (seam duplicates) for edge adjacency
  const key = new Map<string, number>(), wid = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(pos[i * 3]! * 1e6)},${Math.round(pos[i * 3 + 1]! * 1e6)},${Math.round(pos[i * 3 + 2]! * 1e6)}`;
    let w = key.get(k); if (w == null) key.set(k, (w = key.size)); wid[i] = w;
  }
  const fn: number[] = [];
  const edges = new Map<string, number[]>();
  for (let t = 0, f = 0; t < idx.length; t += 3, f++) {
    const a = idx[t]!, b = idx[t + 1]!, c = idx[t + 2]!;
    const ux = pos[b * 3]! - pos[a * 3]!, uy = pos[b * 3 + 1]! - pos[a * 3 + 1]!, uz = pos[b * 3 + 2]! - pos[a * 3 + 2]!;
    const vx = pos[c * 3]! - pos[a * 3]!, vy = pos[c * 3 + 1]! - pos[a * 3 + 1]!, vz = pos[c * 3 + 2]! - pos[a * 3 + 2]!;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    fn.push(nx, ny, nz);
    for (const [p, q] of [[a, b], [b, c], [c, a]] as const) {
      const wp = wid[p]!, wq = wid[q]!;
      const k = wp < wq ? `${wp},${wq}` : `${wq},${wp}`;
      let l2 = edges.get(k); if (!l2) edges.set(k, (l2 = [])); l2.push(f);
    }
  }
  const rim = new Uint8Array(key.size);
  for (const [k, fs] of edges) {
    let isRim = fs.length === 1;
    if (fs.length === 2) {
      const [f, g] = fs as [number, number];
      isRim = fn[f * 3]! * fn[g * 3]! + fn[f * 3 + 1]! * fn[g * 3 + 1]! + fn[f * 3 + 2]! * fn[g * 3 + 2]! < RIM_DOT;
    }
    if (!isRim) continue;
    const [a, b] = k.split(",").map(Number) as [number, number];
    rim[a] = 1; rim[b] = 1;
  }
  const wpos = new Float64Array(key.size * 3);
  for (let i = 0; i < n; i++) { const w = wid[i]!; wpos[w * 3] = pos[i * 3]!; wpos[w * 3 + 1] = pos[i * 3 + 1]!; wpos[w * 3 + 2] = pos[i * 3 + 2]!; }
  // welded vertex normals (area-weighted face normals)
  const vn = new Float64Array(key.size * 3);
  for (let t = 0, f = 0; t < idx.length; t += 3, f++) {
    for (let j = 0; j < 3; j++) { const w = wid[idx[t + j]!]!; vn[w * 3] += fn[f * 3]!; vn[w * 3 + 1] += fn[f * 3 + 1]!; vn[w * 3 + 2] += fn[f * 3 + 2]!; }
  }
  {
    const pc = RIM_PCA_M;
    const pg = new Map<string, number[]>();
    for (let w = 0; w < key.size; w++) {
      const g = `${Math.floor(wpos[w * 3]! / pc)},${Math.floor(wpos[w * 3 + 1]! / pc)},${Math.floor(wpos[w * 3 + 2]! / pc)}`;
      let l = pg.get(g); if (!l) pg.set(g, (l = [])); l.push(w);
    }
    for (let w = 0; w < key.size; w++) {
      if (rim[w]) continue;
      const x = wpos[w * 3]!, y = wpos[w * 3 + 1]!, z = wpos[w * 3 + 2]!;
      const gx = Math.floor(x / pc), gy = Math.floor(y / pc), gz = Math.floor(z / pc);
      const nb: number[] = [];
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
        for (const u of pg.get(`${gx + a},${gy + b},${gz + c}`) ?? []) {
          if ((wpos[u * 3]! - x) ** 2 + (wpos[u * 3 + 1]! - y) ** 2 + (wpos[u * 3 + 2]! - z) ** 2 < pc * pc) nb.push(u);
        }
      }
      if (nb.length < 6) continue;
      let mx = 0, my = 0, mz = 0;
      for (const u of nb) { mx += wpos[u * 3]!; my += wpos[u * 3 + 1]!; mz += wpos[u * 3 + 2]!; }
      mx /= nb.length; my /= nb.length; mz /= nb.length;
      const cv = [0, 0, 0, 0, 0, 0];
      for (const u of nb) {
        const dx = wpos[u * 3]! - mx, dy = wpos[u * 3 + 1]! - my, dz = wpos[u * 3 + 2]! - mz;
        cv[0] += dx * dx; cv[1] += dx * dy; cv[2] += dx * dz; cv[3] += dy * dy; cv[4] += dy * dz; cv[5] += dz * dz;
      }
      const pn = smallestEigvec(cv);
      const l = Math.hypot(vn[w * 3]!, vn[w * 3 + 1]!, vn[w * 3 + 2]!) || 1;
      if (Math.abs((vn[w * 3]! * pn[0] + vn[w * 3 + 1]! * pn[1] + vn[w * 3 + 2]! * pn[2]) / l) < RIM_NORMAL_DOT) rim[w] = 1;
    }
  }
  // rim points in a coarse grid; per vertex Euclidean distance to the rim
  const cell = fade;
  const grid = new Map<string, number[]>();
  let rimVerts = 0;
  for (let w = 0; w < key.size; w++) {
    if (!rim[w]) continue;
    rimVerts++;
    const g = `${Math.floor(wpos[w * 3]! / cell)},${Math.floor(wpos[w * 3 + 1]! / cell)},${Math.floor(wpos[w * 3 + 2]! / cell)}`;
    let l = grid.get(g); if (!l) grid.set(g, (l = [])); l.push(w);
  }
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3]!, y = pos[i * 3 + 1]!, z = pos[i * 3 + 2]!;
    const gx = Math.floor(x / cell), gy = Math.floor(y / cell), gz = Math.floor(z / cell);
    let best = fade * fade;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      const l = grid.get(`${gx + a},${gy + b},${gz + c}`); if (!l) continue;
      for (const w of l) {
        const d = (wpos[w * 3]! - x) ** 2 + (wpos[w * 3 + 1]! - y) ** 2 + (wpos[w * 3 + 2]! - z) ** 2;
        if (d < best) best = d;
      }
    }
    const t = Math.min(1, Math.sqrt(best) / fade);
    const s = t * t * (3 - 2 * t);
    for (let k = 0; k < 3; k++) colors[i * 3 + k] = ratio[k]! + (1 - ratio[k]!) * s;
  }
  return { colors, rimVerts };
}
