import { KNEE_LIGAMENTS, MUSCLE_PHYS, MUSCLES, ORGANS, SEGMENTS } from "./body";
import { JOINTS, STATES, type BodyState } from "./catalog";

export type GraphNode = {
  id: string;
  kind: "segment" | "muscle" | "organ" | "ligament" | "joint" | "state";
  label: string;
};
export type GraphEdge = { from: string; to: string; via: string };

/** MUSCLES ids are sided (`RA_PU_r`). The graph keeps one node per code. */
function muscleCode(id: string): string {
  return id.replace(/_([lr])$/, "");
}

const muscleIds: string[] = [];
for (const line of MUSCLES) {
  const code = muscleCode(line.id);
  if (!muscleIds.includes(code)) muscleIds.push(code);
}

const muscleLabel = new Map(MUSCLE_PHYS.map((row) => [row.id, row.label]));

/**
 * Trunk paths use trunk_model_spec names (`pelvis`, `torso_mid`, `torso_up`).
 * Those strings are SegIds only for `pelvis`. The others match a de Leva row
 * when `SEGMENTS.slot` is `len_` + that name (`len_torso_mid` → `mid`).
 * If a name has no such slot, the muscle is tied to lumbar_flex / thoracic_flex
 * instead of a guessed segment.
 */
const segmentIdBySlot = new Map(SEGMENTS.map((row) => [row.slot, row.id]));

function segmentForTrunk(seg: string): string | undefined {
  return segmentIdBySlot.get(`len_${seg}`);
}

function trunkSegs(code: string): string[] {
  const seen: string[] = [];
  for (const line of MUSCLES) {
    if (muscleCode(line.id) !== code) continue;
    for (const point of line.points) {
      if (!seen.includes(point.seg)) seen.push(point.seg);
    }
  }
  return seen;
}

const jointIds = new Set(JOINTS.map((row) => row.id));

function isPose(kind: BodyState["kind"]): boolean {
  return kind === "pose" || kind === "both";
}

function isCycle(kind: BodyState["kind"]): boolean {
  return kind === "cycle" || kind === "both";
}

export const GRAPH_NODES: GraphNode[] = [
  ...SEGMENTS.map((row) => ({ id: row.id, kind: "segment" as const, label: row.label })),
  ...muscleIds.map((id) => ({ id, kind: "muscle" as const, label: muscleLabel.get(id) ?? id })),
  ...ORGANS.map((row) => ({ id: row.id, kind: "organ" as const, label: row.id })),
  ...KNEE_LIGAMENTS.map((row) => ({ id: row.id, kind: "ligament" as const, label: row.label })),
  { id: "round", kind: "ligament", label: "Кругла зв’язка" },
  ...JOINTS.map((row) => ({ id: row.id, kind: "joint" as const, label: row.label })),
  ...STATES.map((row) => ({ id: row.id, kind: "state" as const, label: row.label })),
  { id: "cycle", kind: "state", label: "Цикл" },
];

const edges: GraphEdge[] = [];

for (const code of muscleIds) {
  const mapped: { seg: string; segmentId: string }[] = [];
  const unmapped: string[] = [];
  for (const seg of trunkSegs(code)) {
    const segmentId = segmentForTrunk(seg);
    if (segmentId) mapped.push({ seg, segmentId });
    else unmapped.push(seg);
  }
  if (unmapped.length > 0) {
    const via = `points.seg ${unmapped.join(", ")} не є id сегмента de Leva`;
    for (const jointId of ["lumbar_flex", "thoracic_flex"]) {
      if (jointIds.has(jointId)) edges.push({ from: code, to: jointId, via });
    }
    continue;
  }
  for (const { seg, segmentId } of mapped) {
    edges.push({
      from: code,
      to: segmentId,
      via: `points.seg ${seg} → ${segmentId} (slot len_${seg})`,
    });
  }
}

for (const ligament of KNEE_LIGAMENTS) {
  for (const jointId of ["knee_flex_l", "knee_flex_r"]) {
    edges.push({ from: ligament.id, to: jointId, via: "KNEE_LIGAMENTS" });
  }
}

for (const state of STATES) {
  if (isPose(state.kind)) {
    for (const jointId of Object.keys(state.pose ?? {})) {
      if (!jointIds.has(jointId)) continue;
      edges.push({ from: state.id, to: jointId, via: "pose" });
    }
  }
  if (isCycle(state.kind)) {
    edges.push({ from: state.id, to: "cycle", via: "cycle" });
  }
}

export const GRAPH_EDGES: GraphEdge[] = edges;

function ukCount(n: number, one: string, few: string, many: string): string {
  const n10 = n % 10;
  const n100 = n % 100;
  const word = n10 === 1 && n100 !== 11 ? one : n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14) ? few : many;
  return `${n} ${word}`;
}

export const GRAPH_SUMMARY = `Граф містить ${ukCount(GRAPH_NODES.length, "вузол", "вузли", "вузлів")} і ${ukCount(GRAPH_EDGES.length, "ребро", "ребра", "ребер")}.`;
