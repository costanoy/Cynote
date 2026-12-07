import { isInkKey } from "./ink";
import type { NoteSketch, SketchAnchor, SketchOp } from "./types";

const EMBEDDED_IMAGE = /^data:image\/(png|jpeg|webp|gif);base64,/i;

// A drawing arriving in a file or through sync is only numbers and a palette
// name, but there's no reason to let one be big enough to stall the app.
const MAX_OPS = 4000;
const MAX_NUMBERS_PER_STROKE = 3 * 20000;
const MAX_NUMBERS = 3 * 200000;

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/**
 * Drawings made in Cynote are always embedded images. Anything else - a web
 * address arriving through sync, or inside a .cyte file someone sent - is
 * dropped: showing it would make the app fetch it, telling whoever picked
 * that address your IP and when you opened the note.
 */
export function safeSketches(list: unknown): NoteSketch[] {
  if (!Array.isArray(list)) return [];
  const num = (v: unknown, fallback: number) => (isNum(v) ? v : fallback);
  const out: NoteSketch[] = [];
  for (const raw of list) {
    if (typeof raw !== "object" || raw === null) continue;
    const s = raw as Record<string, unknown>;
    if (typeof s.dataUrl !== "string" || !EMBEDDED_IMAGE.test(s.dataUrl)) continue;
    const sketch: NoteSketch = {
      id: typeof s.id === "string" ? s.id : "s" + out.length + "-" + Date.now(),
      dataUrl: s.dataUrl,
      x: num(s.x, 0),
      y: num(s.y, 0),
      width: num(s.width, 160),
      height: num(s.height, 120),
    };
    const anchor = safeAnchor(s.anchor);
    if (anchor) sketch.anchor = anchor;
    const strokes = safeOps(s.strokes);
    if (strokes && strokes.length > 0) {
      sketch.strokes = strokes;
      sketch.naturalWidth = isNum(s.naturalWidth) && s.naturalWidth > 0 ? s.naturalWidth : sketch.width;
    }
    out.push(sketch);
  }
  return out;
}

function safeAnchor(v: unknown): SketchAnchor | undefined {
  if (typeof v !== "object" || v === null) return undefined;
  const a = v as Record<string, unknown>;
  if (!isNum(a.line) || !Number.isInteger(a.line) || a.line < 0 || a.line > 1e7 || !isNum(a.dy)) return undefined;
  const anchor: SketchAnchor = { line: a.line, dy: a.dy };
  if (isNum(a.col) && Number.isInteger(a.col) && a.col >= 0 && a.col <= 1e7 && isNum(a.dx) && isNum(a.rowDy)) {
    anchor.col = a.col;
    anchor.dx = a.dx;
    anchor.rowDy = a.rowDy;
  }
  return anchor;
}

function safeOps(list: unknown): SketchOp[] | undefined {
  if (!Array.isArray(list)) return undefined;
  const out: SketchOp[] = [];
  let budget = MAX_NUMBERS;
  for (const raw of list.slice(0, MAX_OPS)) {
    if (typeof raw !== "object" || raw === null) continue;
    const o = raw as Record<string, unknown>;
    if (o.tool === "image") {
      if (typeof o.src !== "string" || !EMBEDDED_IMAGE.test(o.src)) continue;
      if (!isNum(o.x) || !isNum(o.y) || !isNum(o.w) || !isNum(o.h) || o.w <= 0 || o.h <= 0) continue;
      out.push({ tool: "image", src: o.src, x: o.x, y: o.y, w: o.w, h: o.h });
      continue;
    }
    if (o.tool !== "pen" && o.tool !== "marker" && o.tool !== "eraser") continue;
    if (!isInkKey(o.color) || !isNum(o.size) || o.size <= 0 || o.size > 400) continue;
    const points = o.points;
    if (!Array.isArray(points) || points.length < 3 || points.length % 3 !== 0) continue;
    if (points.length > MAX_NUMBERS_PER_STROKE || points.length > budget || !points.every(isNum)) continue;
    budget -= points.length;
    out.push({ tool: o.tool, color: o.color, size: o.size, points: points.slice() });
  }
  return out;
}

const lineCount = (text: string) => {
  let n = 1;
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) n++;
  return n;
};

/** Where each line of `text` starts. */
function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) starts.push(i + 1);
  return starts;
}

/** The line (0-based) holding offset `pos`. */
function lineOfOffset(starts: number[], pos: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= pos) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Follows offsets in `oldBody` into `newBody` across one changed stretch:
 * text typed before an offset pushes it along, and an offset inside text
 * that was replaced stays within what replaced it. */
function offsetMapper(oldBody: string, newBody: string): (pos: number) => number {
  const shortest = Math.min(oldBody.length, newBody.length);
  let start = 0;
  while (start < shortest && oldBody.charCodeAt(start) === newBody.charCodeAt(start)) start++;
  let tail = 0;
  while (
    tail < shortest - start &&
    oldBody.charCodeAt(oldBody.length - 1 - tail) === newBody.charCodeAt(newBody.length - 1 - tail)
  )
    tail++;
  const oldEnd = oldBody.length - tail;
  const newEnd = newBody.length - tail;
  return (pos) => (pos < start ? pos : pos >= oldEnd ? pos + (newEnd - oldEnd) : Math.min(pos, newEnd));
}

/** Drawings made on the text follow their character through the edit. */
function shiftOnText(sketches: NoteSketch[], oldBody: string, newBody: string): NoteSketch[] {
  const map = offsetMapper(oldBody, newBody);
  const oldStarts = lineStarts(oldBody);
  const newStarts = lineStarts(newBody);
  let changed = false;
  const next = sketches.map((s) => {
    const a = s.anchor;
    if (!a || a.col === undefined) return s;
    const line = Math.min(a.line, oldStarts.length - 1);
    const lineEnd = line + 1 < oldStarts.length ? oldStarts[line + 1] - 1 : oldBody.length;
    const pos = map(Math.min(oldStarts[line] + a.col, lineEnd));
    const newLine = lineOfOffset(newStarts, pos);
    const col = pos - newStarts[newLine];
    if (newLine === a.line && col === a.col) return s;
    changed = true;
    return { ...s, anchor: { ...a, line: newLine, col } };
  });
  return changed ? next : sketches;
}

/**
 * Keeps drawings on their lines when the text changes from `oldBody` to
 * `newBody`: lines added or removed above a drawing move it along, and one
 * whose own line was removed settles where the removal happened. A drawing
 * made on the text keeps to its character instead.
 */
export function shiftSketchAnchors<T extends NoteSketch[] | undefined>(sketches: T, oldBody: string, newBody: string): T {
  if (!sketches || !sketches.some((s) => s.anchor) || oldBody === newBody) return sketches;
  const onText = sketches.some((s) => s.anchor?.col !== undefined);
  const byLine = sketches.some((s) => s.anchor && s.anchor.col === undefined);
  const shifted = onText ? shiftOnText(sketches, oldBody, newBody) : sketches;
  if (!byLine || lineCount(oldBody) === lineCount(newBody)) return shifted as T;
  const a = oldBody.split("\n");
  const b = newBody.split("\n");
  const shortest = Math.min(a.length, b.length);
  let start = 0;
  while (start < shortest && a[start] === b[start]) start++;
  let tail = 0;
  while (tail < shortest - start && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const oldEnd = a.length - tail;
  const newEnd = b.length - tail;

  let changed = false;
  const next = shifted.map((s) => {
    if (!s.anchor || s.anchor.col !== undefined) return s;
    const line = s.anchor.line;
    let moved = line;
    if (line >= oldEnd) moved = line + (newEnd - oldEnd);
    else if (line >= start) moved = Math.min(line, Math.max(start, newEnd - 1));
    moved = Math.max(0, Math.min(b.length - 1, moved));
    if (moved === line) return s;
    changed = true;
    return { ...s, anchor: { ...s.anchor, line: moved } };
  });
  return (changed ? next : shifted) as T;
}
