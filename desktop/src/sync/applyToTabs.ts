// Applies what reconcile decided to this device's notes: the open tabs and the
// shelf (notes kept here without a tab, listed under "Outras notas"). Pure: the
// hook hands it both lists and takes the result back.

import type { TabData } from "../types";
import { shiftSketchAnchors } from "../sketches";
import { noteHash, type LocalNote } from "./reconcile";
import type { ApplyPlan } from "./engine";

export type ApplyResult = {
  tabs: TabData[];
  /** The shelf after the plan; the same array when nothing on it changed. */
  shelf: TabData[];
  /** Ids left alone because the note changed (or went away) since reconcile saw it. */
  skipped: string[];
  /** Tabs that were closed because the note was deleted on another device. */
  removed: TabData[];
  /** How many notes new to this device went to the shelf. */
  shelved: number;
};

export type ApplyOptions = {
  /** Notes new to this device go to the shelf instead of opening as tabs: the
   * first sync of a new device would otherwise open every note there is. */
  shelveNew?: boolean;
};

export function toLocalNotes(tabs: TabData[], shelf: TabData[] = []): LocalNote[] {
  return [...tabs, ...shelf].map((t) => ({ id: t.id, title: t.title, body: t.body, u: t.updatedAt }));
}

const textHash = (t: TabData) => noteHash(t.title, t.body, false);

type Patch = (note: TabData) => TabData | null;

export function applyToTabs(
  tabs: TabData[],
  plan: Pick<ApplyPlan, "upserts" | "removals" | "seen">,
  makeBlank: () => TabData,
  shelf: TabData[] = [],
  options: ApplyOptions = {},
): ApplyResult {
  const tabIndex = new Map(tabs.map((t, i) => [t.id, i]));
  const shelfIndex = new Map(shelf.map((t, i) => [t.id, i]));
  const tabPatches = new Map<number, Patch>();
  const shelfPatches = new Map<number, Patch>();
  const skipped: string[] = [];
  const removed: TabData[] = [];
  const addedTabs: TabData[] = [];
  const addedShelf: TabData[] = [];

  /** The change applies only to the text reconcile saw; anything newer is left for the next cycle. */
  const patch = (id: string, change: Patch): boolean => {
    const seenHash = plan.seen[id];
    const ti = tabIndex.get(id);
    const si = ti === undefined ? shelfIndex.get(id) : undefined;
    const at = ti ?? si;
    if (at === undefined) return false;
    const note = ti !== undefined ? tabs[ti] : shelf[si!];
    if (seenHash === undefined || textHash(note) !== seenHash) {
      skipped.push(id);
      return true;
    }
    (ti !== undefined ? tabPatches : shelfPatches).set(at, change);
    return true;
  };

  for (const up of plan.upserts) {
    const found = patch(up.id, (note) => ({
      ...note,
      title: up.title,
      body: up.body,
      updatedAt: up.u,
      sketches: shiftSketchAnchors(note.sketches, note.body, up.body),
    }));
    if (found) continue;
    // Reconcile saw this note here, and now it is gone: it was closed meanwhile.
    if (plan.seen[up.id] !== undefined) {
      skipped.push(up.id);
      continue;
    }
    const note: TabData = {
      id: up.id,
      title: up.title,
      body: up.body,
      favorite: false,
      sketches: [],
      updatedAt: up.u,
      originDeviceId: up.writer,
      titleIsCustom: true,
    };
    (options.shelveNew ? addedShelf : addedTabs).push(note);
  }

  for (const r of plan.removals) {
    patch(r.id, () => null); // already gone: nothing to do
  }

  const run = (list: TabData[], patches: Map<number, Patch>, onDrop?: (t: TabData) => void) => {
    if (patches.size === 0) return list;
    const out: TabData[] = [];
    list.forEach((t, i) => {
      const change = patches.get(i);
      if (!change) return void out.push(t);
      const next = change(t);
      if (next) out.push(next);
      else onDrop?.(t);
    });
    return out;
  };

  let nextTabs = run(tabs, tabPatches, (t) => removed.push(t));
  if (addedTabs.length > 0) nextTabs = [...nextTabs, ...addedTabs];
  if (nextTabs.length === 0) nextTabs = [makeBlank()];
  let nextShelf = run(shelf, shelfPatches);
  if (addedShelf.length > 0) nextShelf = [...nextShelf, ...addedShelf];

  return {
    tabs: tabPatches.size > 0 || addedTabs.length > 0 ? nextTabs : tabs,
    shelf: nextShelf,
    skipped,
    removed,
    shelved: addedShelf.length,
  };
}
