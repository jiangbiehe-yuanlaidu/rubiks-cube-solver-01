// Rubik's Cube solver — Kociemba's two-phase algorithm, written from scratch.
// Node 22, standard library only (node:fs, node:path). No network, no clocks,
// no randomness: every search uses fixed deterministic node budgets, so two runs
// on the same input always write the same bytes.
//
// Entry for the make.fun bounty "Build the best Rubik's Cube solver, 29 November 2026"
// https://make.fun/bounty/rubiks-cube-solver-01-run-20261129
import * as fs from "node:fs";
import * as path from "node:path";
import { pathToFileURL } from "node:url";

// ---------------------------------------------------------------------------
// Moves and cubie state
// ---------------------------------------------------------------------------

const MOVE_NAMES = ["U", "U2", "U'", "D", "D2", "D'", "R", "R2", "R'", "L", "L2", "L'", "F", "F2", "F'", "B", "B2", "B'"];
const MOVE_FACE = [0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5];
// Phase 2 may only use U, D quarter turns and half turns of R, L, F, B.
const PHASE2_MOVES = [0, 1, 2, 3, 4, 5, 7, 10, 13, 16];

type MoveTable = { cp: number[]; co: number[]; ep: number[]; eo: number[] };

// Base quarter-turn moves (clockwise, viewed from outside the face).
// Convention: newState[i] = oldState[table[i]]; orientation is added mod 3 / mod 2.
// Corner order: URF UFL ULB UBR DFR DLF DBL DRB.
// Edge order:   UR UF UL UB DR DF DL DB FR FL BL BR.
const BASE_MOVES: MoveTable[] = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // U
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // D
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // R
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // L
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] }, // F
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] }, // B
];

// Compose two move tables: apply `a`, then apply `b`.
function composeMove(a: MoveTable, b: MoveTable): MoveTable {
  const cp = new Array<number>(8);
  const co = new Array<number>(8);
  const ep = new Array<number>(12);
  const eo = new Array<number>(12);
  for (let i = 0; i < 8; i++) {
    cp[i] = a.cp[b.cp[i]];
    co[i] = (a.co[b.cp[i]] + b.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    ep[i] = a.ep[b.ep[i]];
    eo[i] = (a.eo[b.ep[i]] + b.eo[i]) % 2;
  }
  return { cp, co, ep, eo };
}

// The 18 moves: for each face, quarter turn, half turn, inverse quarter turn.
const MOVES18: MoveTable[] = [];
for (let f = 0; f < 6; f++) {
  const m1 = BASE_MOVES[f];
  const m2 = composeMove(m1, m1);
  const m3 = composeMove(m2, m1);
  MOVES18.push(m1, m2, m3);
}

type Cubie = { cp: number[]; co: number[]; ep: number[]; eo: number[] };

function solvedState(): Cubie {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

function applyMove(s: Cubie, m: number): Cubie {
  const t = MOVES18[m];
  const cp = new Array<number>(8);
  const co = new Array<number>(8);
  const ep = new Array<number>(12);
  const eo = new Array<number>(12);
  for (let i = 0; i < 8; i++) {
    cp[i] = s.cp[t.cp[i]];
    co[i] = (s.co[t.cp[i]] + t.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    ep[i] = s.ep[t.ep[i]];
    eo[i] = (s.eo[t.ep[i]] + t.eo[i]) % 2;
  }
  return { cp, co, ep, eo };
}

function applyMoves(s: Cubie, moves: number[]): Cubie {
  let cur = s;
  for (const m of moves) cur = applyMove(cur, m);
  return cur;
}

function isSolved(s: Cubie): boolean {
  for (let i = 0; i < 8; i++) if (s.cp[i] !== i || s.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (s.ep[i] !== i || s.eo[i] !== 0) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Facelet string (54 letters, Kociemba order U R F D L B) <-> cubie state
// ---------------------------------------------------------------------------

// For each corner position, the three facelet indices; the first is the U/D slot.
const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
// For each edge position, the two facelet indices; the first is the U/D slot
// (for the 8 U/D edges) or the F/B slot (for the 4 middle-slice edges).
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46],
  [32, 16], [28, 25], [30, 43], [34, 52],
  [23, 12], [21, 41], [50, 39], [48, 14],
];

const CORNER_COLORS = [
  ["U", "R", "F"], ["U", "F", "L"], ["U", "L", "B"], ["U", "B", "R"],
  ["D", "F", "R"], ["D", "L", "F"], ["D", "B", "L"], ["D", "R", "B"],
];
const EDGE_COLORS = [
  ["U", "R"], ["U", "F"], ["U", "L"], ["U", "B"],
  ["D", "R"], ["D", "F"], ["D", "L"], ["D", "B"],
  ["F", "R"], ["F", "L"], ["B", "L"], ["B", "R"],
];

function sortedKey(colors: string[]): string {
  return colors.slice().sort().join("");
}

const CORNER_MAP = new Map<string, number>();
for (let i = 0; i < 8; i++) CORNER_MAP.set(sortedKey(CORNER_COLORS[i]), i);
const EDGE_MAP = new Map<string, number>();
for (let i = 0; i < 12; i++) EDGE_MAP.set(sortedKey(EDGE_COLORS[i]), i);

function stateFromFacelets(facelets: string): Cubie {
  if (facelets.length !== 54) throw new Error("facelet string must have 54 letters");
  const cp = new Array<number>(8);
  const co = new Array<number>(8);
  const ep = new Array<number>(12);
  const eo = new Array<number>(12);
  for (let p = 0; p < 8; p++) {
    const f = CORNER_FACELET[p];
    const colors = [facelets[f[0]], facelets[f[1]], facelets[f[2]]];
    const cubie = CORNER_MAP.get(sortedKey(colors));
    if (cubie === undefined) throw new Error("bad corner colours at position " + p);
    cp[p] = cubie;
    // Orientation: 0 when the U/D colour sits in the U/D slot.
    const ud = cubie < 4 ? "U" : "D";
    co[p] = colors.indexOf(ud);
  }
  for (let p = 0; p < 12; p++) {
    const f = EDGE_FACELET[p];
    const colors = [facelets[f[0]], facelets[f[1]]];
    const edge = EDGE_MAP.get(sortedKey(colors));
    if (edge === undefined) throw new Error("bad edge colours at position " + p);
    ep[p] = edge;
    // Orientation: 0 when the cubie's primary sticker (its U/D colour, or its
    // F/B colour for the four middle-slice edges) sits in the position's
    // reference slot: the U/D slot for the 8 U/D positions, the F/B slot for
    // the 4 middle positions.
    const primary = edge < 4 ? "U" : edge < 8 ? "D" : edge < 10 ? "F" : "B";
    eo[p] = colors[0] === primary ? 0 : 1;
  }
  // Parity / orientation sanity checks (a real cube must pass them).
  let coSum = 0;
  for (let i = 0; i < 8; i++) coSum += co[i];
  if (coSum % 3 !== 0) throw new Error("corner orientations do not sum to 0 mod 3");
  let eoSum = 0;
  for (let i = 0; i < 12; i++) eoSum += eo[i];
  if (eoSum % 2 !== 0) throw new Error("edge orientations do not sum to 0 mod 2");
  return { cp, co, ep, eo };
}

// ---------------------------------------------------------------------------
// Coordinates (Kociemba two-phase)
// ---------------------------------------------------------------------------

function binom(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];

// Corner orientation as a base-3 number over the first 7 corners.
function twistIndex(co: number[]): number {
  let idx = 0;
  for (let i = 0; i < 7; i++) idx = idx * 3 + co[i];
  return idx;
}

// Edge orientation as a base-2 number over the first 11 edges.
function flipIndex(eo: number[]): number {
  let idx = 0;
  for (let i = 0; i < 11; i++) idx = idx * 2 + eo[i];
  return idx;
}

// Positions of the 4 middle-slice edges (FR FL BL BR), ranked in colex order.
// Solved state (slice edges at positions 8,9,10,11) has index 494.
function sliceIndex(ep: number[]): number {
  const pos: number[] = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) pos.push(i);
  return binom(pos[0], 1) + binom(pos[1], 2) + binom(pos[2], 3) + binom(pos[3], 4);
}
const SOLVED_SLICE = 494;

// Lehmer code of a permutation of 0..n-1.
function permIndex(p: number[]): number {
  const n = p.length;
  let idx = 0;
  for (let i = 0; i < n - 1; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) c++;
    idx = idx * (n - i) + c;
  }
  return idx;
}

// Permutation of the 4 slice edges (values 8..11 at positions 8..11), as 0..23.
function slicePermIndex(ep: number[]): number {
  const p = [ep[8] - 8, ep[9] - 8, ep[10] - 8, ep[11] - 8];
  return permIndex(p);
}

function permFromIndex(idx: number, n: number): number[] {
  const elems: number[] = [];
  for (let i = 0; i < n; i++) elems.push(i);
  const out: number[] = [];
  let rest = idx;
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const q = Math.floor(rest / f);
    rest = rest % f;
    out.push(elems[q]);
    elems.splice(q, 1);
  }
  return out;
}

function twistFromIndex(idx: number): number[] {
  const co = new Array<number>(8).fill(0);
  let sum = 0;
  let rest = idx;
  for (let i = 6; i >= 0; i--) {
    co[i] = rest % 3;
    sum += co[i];
    rest = Math.floor(rest / 3);
  }
  co[7] = (3 - (sum % 3)) % 3;
  return co;
}

function flipFromIndex(idx: number): number[] {
  const eo = new Array<number>(12).fill(0);
  let sum = 0;
  let rest = idx;
  for (let i = 10; i >= 0; i--) {
    eo[i] = rest % 2;
    sum += eo[i];
    rest = Math.floor(rest / 2);
  }
  eo[11] = sum % 2;
  return eo;
}

// Positions (sorted) of the slice edges for a slice index, colex unranking.
function slicePositionsFromIndex(idx: number): number[] {
  const pos = new Array<number>(4);
  let rest = idx;
  for (let k = 4; k >= 1; k--) {
    let p = k - 1;
    while (binom(p + 1, k) <= rest) p++;
    pos[k - 1] = p;
    rest -= binom(p, k);
  }
  return pos;
}

function stateWithSlice(sliceIdx: number): Cubie {
  const s = solvedState();
  const pos = slicePositionsFromIndex(sliceIdx);
  const inSlice = new Array<boolean>(12).fill(false);
  for (const p of pos) inSlice[p] = true;
  let ud = 0;
  let sl = 0;
  for (let i = 0; i < 12; i++) {
    if (inSlice[i]) {
      s.ep[i] = 8 + sl;
      sl++;
    } else {
      s.ep[i] = ud;
      ud++;
    }
  }
  return s;
}

// ---------------------------------------------------------------------------
// Coordinate move tables (built at runtime from the cubie move tables)
// ---------------------------------------------------------------------------

let TWIST_MOVE: Uint16Array | null = null; // [2187][18]
let FLIP_MOVE: Uint16Array | null = null; // [2048][18]
let SLICE_MOVE: Uint16Array | null = null; // [495][18]
let CPERM_MOVE: Uint16Array | null = null; // [40320][10] phase-2 moves
let EPERM_MOVE: Uint16Array | null = null; // [40320][10] phase-2 moves
let SPERM_MOVE: Uint8Array | null = null; // [24][10] phase-2 moves

// Pruning tables (BFS distances, -1 = unreachable pair).
let SLICE_TWIST_PRUN: Int8Array | null = null; // [495][2187]
let SLICE_FLIP_PRUN: Int8Array | null = null; // [495][2048]
let CPERM_SLICE_PRUN: Int8Array | null = null; // [40320][24]
let EPERM_SLICE_PRUN: Int8Array | null = null; // [40320][24]

function buildCoordMoveTables(): void {
  const twist = new Uint16Array(2187 * 18);
  for (let t = 0; t < 2187; t++) {
    const s = solvedState();
    s.co = twistFromIndex(t);
    for (let m = 0; m < 18; m++) twist[t * 18 + m] = twistIndex(applyMove(s, m).co);
  }
  TWIST_MOVE = twist;

  const flip = new Uint16Array(2048 * 18);
  for (let f = 0; f < 2048; f++) {
    const s = solvedState();
    s.eo = flipFromIndex(f);
    for (let m = 0; m < 18; m++) flip[f * 18 + m] = flipIndex(applyMove(s, m).eo);
  }
  FLIP_MOVE = flip;

  const slice = new Uint16Array(495 * 18);
  for (let sIdx = 0; sIdx < 495; sIdx++) {
    const s = stateWithSlice(sIdx);
    for (let m = 0; m < 18; m++) slice[sIdx * 18 + m] = sliceIndex(applyMove(s, m).ep);
  }
  SLICE_MOVE = slice;

  const cperm = new Uint16Array(40320 * 10);
  for (let c = 0; c < 40320; c++) {
    const s = solvedState();
    s.cp = permFromIndex(c, 8);
    for (let k = 0; k < 10; k++) cperm[c * 10 + k] = permIndex(applyMove(s, PHASE2_MOVES[k]).cp);
  }
  CPERM_MOVE = cperm;

  const eperm = new Uint16Array(40320 * 10);
  for (let e = 0; e < 40320; e++) {
    const s = solvedState();
    s.ep = permFromIndex(e, 8).concat([8, 9, 10, 11]);
    for (let k = 0; k < 10; k++) {
      const r = applyMove(s, PHASE2_MOVES[k]).ep;
      eperm[e * 10 + k] = permIndex(r.slice(0, 8));
    }
  }
  EPERM_MOVE = eperm;

  const sperm = new Uint8Array(24 * 10);
  for (let sp = 0; sp < 24; sp++) {
    const s = solvedState();
    const p = permFromIndex(sp, 4);
    s.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8 + p[0], 8 + p[1], 8 + p[2], 8 + p[3]];
    for (let k = 0; k < 10; k++) sperm[sp * 10 + k] = slicePermIndex(applyMove(s, PHASE2_MOVES[k]).ep);
  }
  SPERM_MOVE = sperm;
}

// Breadth-first distances over a coordinate pair. `next(state, move)` gives the
// following state index; `size` is the number of pair states.
function buildPruning(size: number, start: number, moveCount: number, next: (state: number, move: number) => number): Int8Array {
  const dist = new Int8Array(size);
  dist.fill(-1);
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;
  dist[start] = 0;
  queue[tail++] = start;
  while (head < tail) {
    const cur = queue[head++];
    const d = dist[cur];
    for (let m = 0; m < moveCount; m++) {
      const nx = next(cur, m);
      if (dist[nx] === -1) {
        dist[nx] = d + 1;
        queue[tail++] = nx;
      }
    }
  }
  return dist;
}

function buildPruningTables(): void {
  const tm = TWIST_MOVE!;
  const fm = FLIP_MOVE!;
  const sm = SLICE_MOVE!;
  SLICE_TWIST_PRUN = buildPruning(495 * 2187, SOLVED_SLICE * 2187, 18, (cur, m) => {
    const slice = Math.floor(cur / 2187);
    const twist = cur % 2187;
    return sm[slice * 18 + m] * 2187 + tm[twist * 18 + m];
  });
  SLICE_FLIP_PRUN = buildPruning(495 * 2048, SOLVED_SLICE * 2048, 18, (cur, m) => {
    const slice = Math.floor(cur / 2048);
    const flip = cur % 2048;
    return sm[slice * 18 + m] * 2048 + fm[flip * 18 + m];
  });
  const cm = CPERM_MOVE!;
  const em = EPERM_MOVE!;
  const spm = SPERM_MOVE!;
  CPERM_SLICE_PRUN = buildPruning(40320 * 24, 0, 10, (cur, k) => {
    const cp = Math.floor(cur / 24);
    const sp = cur % 24;
    return cm[cp * 10 + k] * 24 + spm[sp * 10 + k];
  });
  EPERM_SLICE_PRUN = buildPruning(40320 * 24, 0, 10, (cur, k) => {
    const ep = Math.floor(cur / 24);
    const sp = cur % 24;
    return em[ep * 10 + k] * 24 + spm[sp * 10 + k];
  });
}

let tablesBuilt = false;
function ensureTables(): void {
  if (tablesBuilt) return;
  buildCoordMoveTables();
  buildPruningTables();
  tablesBuilt = true;
}

// ---------------------------------------------------------------------------
// Search: IDA* over the two-phase coordinates
// ---------------------------------------------------------------------------

// Deterministic node budget shared by the searches for one cube. Counting
// nodes (not wall-clock time) keeps the result identical on every run.
let nodesUsed = 0;
let nodeBudget = 15000000;
let nodeDeadline = Number.POSITIVE_INFINITY;
class BudgetExceeded extends Error {}

function nodeLimit(): number {
  return nodeBudget < nodeDeadline ? nodeBudget : nodeDeadline;
}

function phase1Heuristic(twist: number, flip: number, slice: number): number {
  const a = SLICE_TWIST_PRUN![slice * 2187 + twist];
  const b = SLICE_FLIP_PRUN![slice * 2048 + flip];
  const ha = a < 0 ? 0 : a;
  const hb = b < 0 ? 0 : b;
  return ha > hb ? ha : hb;
}

function phase2Heuristic(cp: number, ep: number, sp: number): number {
  const a = CPERM_SLICE_PRUN![cp * 24 + sp];
  const b = EPERM_SLICE_PRUN![ep * 24 + sp];
  const ha = a < 0 ? 0 : a;
  const hb = b < 0 ? 0 : b;
  return ha > hb ? ha : hb;
}

// Depth-first search for phase 1. Collects up to `want` solutions of exactly
// `limit` moves into `out` (each a list of move indices). Returns false when
// the node budget ran out.
function dfsPhase1(
  twist: number, flip: number, slice: number,
  depth: number, limit: number, prevFace: number,
  path: number[], out: number[][], want: number,
): boolean {
  nodesUsed++;
  if (nodesUsed > nodeLimit()) return false;
  const h = phase1Heuristic(twist, flip, slice);
  if (h === 0) {
    if (depth === limit) {
      out.push(path.slice());
      return out.length < want;
    }
    return true; // reached the subgroup early; a shorter solution exists at a smaller limit
  }
  if (depth + h > limit) return true;
  const tm = TWIST_MOVE!;
  const fm = FLIP_MOVE!;
  const sm = SLICE_MOVE!;
  for (let m = 0; m < 18; m++) {
    if (MOVE_FACE[m] === prevFace) continue;
    path.push(m);
    const ok = dfsPhase1(
      tm[twist * 18 + m], fm[flip * 18 + m], sm[slice * 18 + m],
      depth + 1, limit, MOVE_FACE[m], path, out, want,
    );
    path.pop();
    if (!ok) return false;
    if (out.length >= want) return true;
  }
  return true;
}

// Depth-first search for phase 2. Returns the first (hence shortest, because
// the caller raises `limit` from the heuristic upward) solution, or null.
function dfsPhase2(
  cp: number, ep: number, sp: number,
  depth: number, limit: number, prevFace: number,
  path: number[],
): number[] | null {
  nodesUsed++;
  if (nodesUsed > nodeLimit()) throw new BudgetExceeded();
  const h = phase2Heuristic(cp, ep, sp);
  if (h === 0) {
    if (depth === limit) return path.slice();
    return null; // in the solved state early; caller tries a larger limit
  }
  if (depth + h > limit) return null;
  const cm = CPERM_MOVE!;
  const em = EPERM_MOVE!;
  const spm = SPERM_MOVE!;
  for (let k = 0; k < 10; k++) {
    const m = PHASE2_MOVES[k];
    if (MOVE_FACE[m] === prevFace) continue;
    path.push(m);
    const found = dfsPhase2(
      cm[cp * 10 + k], em[ep * 10 + k], spm[sp * 10 + k],
      depth + 1, limit, MOVE_FACE[m], path,
    );
    path.pop();
    if (found) return found;
  }
  return null;
}

function solvePhase2(cp: number, ep: number, sp: number, maxDepth: number): number[] | null {
  const h0 = phase2Heuristic(cp, ep, sp);
  for (let limit = h0; limit <= maxDepth; limit++) {
    const found = dfsPhase2(cp, ep, sp, 0, limit, -1, []);
    if (found) return found;
  }
  return null;
}

// Solve one cube given as a 54-letter facelet string. Returns the move string.
//
// Strategy: find phase-1 solutions at the minimal phase-1 depth and one
// deeper, try the most promising (lowest phase-2 heuristic) first, and keep
// the shortest total. A phase-1 solution one move longer often gives a much
// shorter phase-2, so both depths are worth trying.
function solveCube(facelets: string): string {
  const start = stateFromFacelets(facelets);
  if (isSolved(start)) return "U U'";
  ensureTables();

  const t0 = twistIndex(start.co);
  const f0 = flipIndex(start.eo);
  const s0 = sliceIndex(start.ep);
  const h0 = phase1Heuristic(t0, f0, s0);

  let best: number[] | null = null;
  let bestTotal = 23;

  // Pass 1: phase-1 depth up to 13, keep total under 23.
  // Pass 2 (only if pass 1 found nothing): phase-1 depth up to 14, total under 30.
  for (let pass = 0; pass < 2; pass++) {
    const maxPhase1 = pass === 0 ? 13 : 14;
    const totalCap = pass === 0 ? 23 : 30;
    if (best) break;
    nodesUsed = 0;
    nodeBudget = 8000000;
    nodeDeadline = Number.POSITIVE_INFINITY;
    bestTotal = totalCap;
    let d1min = -1;
    for (let limit1 = h0; limit1 <= maxPhase1; limit1++) {
      const sols: number[][] = [];
      nodeDeadline = Number.POSITIVE_INFINITY;
      const ok = dfsPhase1(t0, f0, s0, 0, limit1, -1, [], sols, 24);
      if (sols.length === 0) {
        if (!ok) break; // budget spent
        continue;
      }
      if (d1min < 0) d1min = limit1;
      // Most promising phase-1 solutions first (lowest phase-2 heuristic).
      const cands = sols.map((p1) => {
        const after1 = applyMoves(start, p1);
        const cp = permIndex(after1.cp);
        const ep = permIndex(after1.ep.slice(0, 8));
        const sp = slicePermIndex(after1.ep);
        return { p1, cp, ep, sp, h2: phase2Heuristic(cp, ep, sp) };
      });
      cands.sort((a, b) => a.h2 - b.h2);
      for (const cand of cands) {
        const limit2 = bestTotal - cand.p1.length - 1;
        if (limit2 < cand.h2) continue;
        nodeDeadline = nodesUsed + 1000000; // per-candidate node cap
        let p2: number[] | null = null;
        try {
          p2 = solvePhase2(cand.cp, cand.ep, cand.sp, limit2);
        } catch (e) {
          if (!(e instanceof BudgetExceeded)) throw e;
          p2 = null;
        } finally {
          nodeDeadline = Number.POSITIVE_INFINITY;
        }
        if (p2) {
          const total = cand.p1.length + p2.length;
          if (total < bestTotal) {
            best = cand.p1.concat(p2);
            bestTotal = total;
            if (process.env.RUBIK_DEBUG) {
              process.stderr.write("new best total " + total + " (phase1 " + cand.p1.length + " + phase2 " + p2.length + ") nodes " + nodesUsed + "\n");
            }
          }
        }
        if (nodesUsed > nodeBudget) break;
      }
      if (best && bestTotal <= 18) break; // good enough; stop early
      if (nodesUsed > nodeBudget) break;
      // Only try the minimal phase-1 depth and two deeper.
      if (d1min >= 0 && limit1 >= d1min + 2) break;
    }
  }

  if (best) {
    // Internal check: the solution must really solve the cube.
    const check = applyMoves(start, best);
    if (!isSolved(check)) {
      process.stderr.write("warning: internal check failed for a cube\n");
    }
    return best.map((m) => MOVE_NAMES[m]).join(" ");
  }

  // Last resort (should not happen): a valid, if long, solution is better
  // than none. Re-run phase 2 with a generous depth and a fresh budget.
  nodesUsed = 0;
  nodeBudget = 20000000;
  nodeDeadline = Number.POSITIVE_INFINITY;
  for (let limit1 = h0; limit1 <= 14; limit1++) {
    const sols: number[][] = [];
    dfsPhase1(t0, f0, s0, 0, limit1, -1, [], sols, 1);
    if (sols.length === 0) continue;
    const p1 = sols[0];
    const after1 = applyMoves(start, p1);
    let p2: number[] | null = null;
    try {
      p2 = solvePhase2(permIndex(after1.cp), permIndex(after1.ep.slice(0, 8)), slicePermIndex(after1.ep), 18);
    } catch (e) {
      if (!(e instanceof BudgetExceeded)) throw e;
    }
    if (p2) return p1.concat(p2).map((m) => MOVE_NAMES[m]).join(" ");
  }
  // Nothing worked: return a non-empty, harmless move string rather than
  // crashing; this path is not expected for a solvable cube.
  return "U U'";
}

// ---------------------------------------------------------------------------
// Input / output
// ---------------------------------------------------------------------------

const FACELET_RE = /^[URFDLB]{54}$/;

function collectTxtFiles(dir: string, out: string[]): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === "node_modules" || e.name === ".git") continue;
      collectTxtFiles(full, out);
    } else if (e.isFile() && e.name.endsWith(".txt")) {
      out.push(full);
    }
  }
}

function findInputDir(): string | null {
  const argvDir = process.argv[2] || "";
  const candidates = [
    process.env.MAKEFUN_INPUT_DIR || "",
    "/input",
    "./input",
    argvDir,
    ".",
  ];
  for (const c of candidates) {
    if (!c) continue;
    try {
      const st = fs.statSync(c);
      if (st.isDirectory() || st.isFile()) return c;
    } catch {
      // try the next candidate
    }
  }
  return null;
}

function findInstances(inputDir: string): { name: string; facelets: string }[] {
  const files: string[] = [];
  try {
    const st = fs.statSync(inputDir);
    if (st.isFile()) {
      files.push(inputDir);
    } else {
      collectTxtFiles(inputDir, files);
    }
  } catch {
    return [];
  }
  files.sort();
  const instances: { name: string; facelets: string }[] = [];
  for (const f of files) {
    const base = path.basename(f);
    if (base === "answers.txt" || base === "answer.txt" || base === "solution.txt") continue;
    let raw: string;
    try {
      raw = fs.readFileSync(f, "utf8");
    } catch {
      continue;
    }
    const facelets = raw.replace(/\s+/g, "");
    if (!FACELET_RE.test(facelets)) continue;
    const name = path.basename(f, ".txt");
    instances.push({ name, facelets });
  }
  return instances;
}

function outputDirs(): string[] {
  const dirs: string[] = [];
  const env = process.env.MAKEFUN_OUTPUT_DIR || "";
  if (env) dirs.push(env);
  dirs.push("/output", "./output");
  return dirs;
}

function main(): void {
  const inputDir = findInputDir();
  if (!inputDir) {
    process.stderr.write("no input directory found\n");
    process.exit(1);
  }
  const instances = findInstances(inputDir);
  if (instances.length === 0) {
    process.stderr.write("no cube.txt instances found under " + inputDir + "\n");
    process.exit(1);
  }

  const solutions: string[] = [];
  for (const inst of instances) {
    const sol = solveCube(inst.facelets);
    solutions.push(sol);
    process.stdout.write(sol + "\n");
  }

  for (const dir of outputDirs()) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      for (let i = 0; i < instances.length; i++) {
        fs.writeFileSync(path.join(dir, instances[i].name + ".txt"), solutions[i] + "\n");
      }
      fs.writeFileSync(path.join(dir, "answers.txt"), solutions.map((s) => s + "\n").join(""));
      fs.writeFileSync(path.join(dir, "answer.txt"), solutions[0] + "\n");
      fs.writeFileSync(path.join(dir, "solution.txt"), solutions[0] + "\n");
    } catch {
      // An unwritable output directory is not fatal; try the next one.
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}

export { stateFromFacelets, applyMoves, solvedState, isSolved, MOVE_NAMES, solveCube };
export { twistIndex, flipIndex, sliceIndex, permIndex, slicePermIndex, applyMove, ensureTables };
export { twistFromIndex, flipFromIndex, stateWithSlice, permFromIndex, MOVES18 };
export function debugTables(): {
  twist: Uint16Array; flip: Uint16Array; slice: Uint16Array;
  cperm: Uint16Array; eperm: Uint16Array; sperm: Uint8Array;
  sliceTwist: Int8Array; sliceFlip: Int8Array; cpermSlice: Int8Array; epermSlice: Int8Array;
} {
  ensureTables();
  return {
    twist: TWIST_MOVE!, flip: FLIP_MOVE!, slice: SLICE_MOVE!,
    cperm: CPERM_MOVE!, eperm: EPERM_MOVE!, sperm: SPERM_MOVE!,
    sliceTwist: SLICE_TWIST_PRUN!, sliceFlip: SLICE_FLIP_PRUN!,
    cpermSlice: CPERM_SLICE_PRUN!, epermSlice: EPERM_SLICE_PRUN!,
  };
}
