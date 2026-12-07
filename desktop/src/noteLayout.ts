import type { EditorView } from "@codemirror/view";
import { getActiveView } from "./editor/bridge";
import type { NoteSketch } from "./types";

/*
 * Where things are in the open note, for laying drawings over it.
 *
 * The note-body row (".note-body-row") is the frame of reference. Layout is
 * read from the live editor (see editor/bridge.ts), not from DOM selectors:
 * where the text starts, how tall a line is, where each logical line begins.
 * Geometry is stored against a base line pitch and scaled with the current
 * one, and a drawing's place comes from the line it hangs from - or, for one
 * drawn on the text, from the character under it - so it follows the text
 * when lines are added or removed above it, when the window rewraps the
 * text, or when it's zoomed.
 */

/** Where text started at the base size, from the page's left edge - what
 * older versions measured x from. */
export const BASE_TEXT_LEFT = 38;
/** The page's top padding: older versions measured y from above it. */
const ROW_TOP = 16;
/** The line pitch the stored coordinates were authored against (the old
 * 15px text at a 1.65 line height). */
export const BASE_PITCH = 24.75;
const FALLBACK_PITCH = 24;

export interface NoteLayout {
  row: HTMLElement;
  scroller: HTMLElement;
  view: EditorView;
  /** px from the row's left edge to where the text starts. */
  textLeft: number;
  /** The current line pitch relative to the base one. */
  factor: number;
}

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function readNoteLayout(): NoteLayout | null {
  const view = getActiveView();
  if (!view) return null;
  const scroller = view.dom.closest<HTMLElement>(".content-wrap");
  const row = view.dom.closest<HTMLElement>(".note-body-row");
  if (!scroller || !row) return null;
  return layoutOf(scroller, row, view);
}

/** The line pitch in px: the --pitch App sets on the scroller. */
function pitchOf(scroller: HTMLElement, view: EditorView): number {
  const fromVar = parseFloat(getComputedStyle(scroller).getPropertyValue("--pitch"));
  if (fromVar > 0) return fromVar;
  const lineHeight = parseFloat(getComputedStyle(view.contentDOM).lineHeight);
  return lineHeight > 0 ? lineHeight : FALLBACK_PITCH;
}

export function layoutOf(scroller: HTMLElement, row: HTMLElement, view: EditorView): NoteLayout {
  const factor = pitchOf(scroller, view) / BASE_PITCH;
  const content = view.contentDOM.getBoundingClientRect();
  const line = view.contentDOM.querySelector<HTMLElement>(".cm-line");
  const padding = line ? parseFloat(getComputedStyle(line).paddingLeft) || 0 : 0;
  const textLeft = content.left - row.getBoundingClientRect().left + padding;
  return { row, scroller, view, textLeft, factor };
}

function lineCount(layout: NoteLayout): number {
  return layout.view.state.doc.lines;
}

/** Top of logical line `line` (0-based), px from the row's top. */
export function lineTop(layout: NoteLayout, line: number): number {
  const { view, row } = layout;
  const n = Math.max(1, Math.min(lineCount(layout), line + 1));
  const block = view.lineBlockAt(view.state.doc.line(n).from);
  return view.documentTop + block.top - row.getBoundingClientRect().top;
}

/** The logical line (0-based) at `y`, px from the row's top: the last line
 * whose top is at or above it. */
export function lineAt(layout: NoteLayout, y: number): number {
  const { view, row } = layout;
  const height = y + row.getBoundingClientRect().top - view.documentTop;
  const block = view.lineBlockAtHeight(height);
  return view.state.doc.lineAt(block.from).number - 1;
}

/** Where character `col` of logical line `line` (0-based) starts, px from the
 * row's top-left: its left edge and the top of the screen row it wrapped
 * onto. Null when the editor hasn't laid that line out (far off screen in a
 * long note; it is measured again as it comes into view). */
function charAt(layout: NoteLayout, line: number, col: number): { left: number; top: number } | null {
  const { view, row } = layout;
  const doc = view.state.doc;
  if (line < 0 || line >= doc.lines) return null;
  const l = doc.line(line + 1);
  try {
    const c = view.coordsAtPos(l.from + Math.min(col, l.length), 1);
    if (!c) return null;
    const box = row.getBoundingClientRect();
    return { left: c.left - box.left, top: c.top - box.top };
  } catch {
    return null; // asked mid-update: the measure after it puts things right
  }
}

/** Where a drawing sits in the row right now. */
export function sketchRect(s: NoteSketch, layout: NoteLayout): Rect {
  const f = layout.factor;
  const width = s.width * f;
  const height = s.height * f;
  const a = s.anchor;
  if (a && a.col !== undefined && a.dx !== undefined && a.rowDy !== undefined) {
    const c = charAt(layout, a.line, a.col);
    if (c) return { left: c.left + a.dx * f, top: c.top + a.rowDy * f, width, height };
  }
  const top = a ? lineTop(layout, a.line) + a.dy * f : (s.y - ROW_TOP) * f;
  return { left: layout.textLeft + (s.x - BASE_TEXT_LEFT) * f, top, width, height };
}

const tenth = (v: number) => Math.round(v * 10) / 10;

/** The character under the middle of `rect`, when there is text there: a word
 * circled, underlined or crossed out. Drawings off to the side of the text
 * (in the margin, past a line's end) have none. */
function textUnder(layout: NoteLayout, rect: Rect): { line: number; col: number; left: number; top: number } | null {
  const { view, row } = layout;
  const box = row.getBoundingClientRect();
  const x = box.left + rect.left + rect.width / 2;
  const y = box.top + rect.top + rect.height / 2;
  try {
    const pos = view.posAtCoords({ x, y }, false);
    const c = view.coordsAtPos(pos, 1);
    if (!c) return null;
    const reach = view.defaultCharacterWidth * 2;
    const slack = view.defaultLineHeight / 2;
    if (Math.abs(c.left - x) > reach || y < c.top - slack || y > c.bottom + slack) return null;
    const l = view.state.doc.lineAt(pos);
    return { line: l.number - 1, col: pos - l.from, left: c.left - box.left, top: c.top - box.top };
  } catch {
    return null;
  }
}

/** What to store for a drawing at `rect` in the row. It hangs from the line
 * across its middle - a circle drawn around a word starts a little above the
 * word's line, but is centered on it - and, when it was drawn on the text,
 * from the character under its middle, so it stays on that word when the
 * window's width rewraps the line. */
export function placeAt(layout: NoteLayout, rect: Rect): Pick<NoteSketch, "x" | "y" | "anchor"> {
  const f = layout.factor;
  const at = textUnder(layout, rect);
  const line = at ? at.line : lineAt(layout, rect.top + rect.height / 2);
  const placed: Pick<NoteSketch, "x" | "y" | "anchor"> = {
    x: tenth(BASE_TEXT_LEFT + (rect.left - layout.textLeft) / f),
    y: tenth(ROW_TOP + rect.top / f),
    anchor: { line, dy: tenth((rect.top - lineTop(layout, line)) / f) },
  };
  if (at) {
    placed.anchor!.col = at.col;
    placed.anchor!.dx = tenth((rect.left - at.left) / f);
    placed.anchor!.rowDy = tenth((rect.top - at.top) / f);
  }
  return placed;
}
