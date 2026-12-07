import { invoke } from "@tauri-apps/api/core";
import type { TabData } from "./types";
import { safeSketches } from "./sketches";

function isTauri() {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/** Backfills fields added after some notes.json files were already written on disk. */
function migrate(tabs: unknown[], fallbackDeviceId: string): TabData[] {
  return tabs.map((raw) => {
    const t = raw as Partial<TabData> & { txtPath?: string };
    return {
      id: t.id ?? "n" + Date.now(),
      title: t.title ?? "Nova nota",
      body: t.body ?? "",
      favorite: t.favorite ?? false,
      // Older notes.json files stored sketches as bare timestamp numbers -
      // those (and anything that isn't an embedded image) are dropped.
      sketches: safeSketches(t.sketches),
      updatedAt: t.updatedAt ?? Date.now(),
      originDeviceId: t.originDeviceId ?? fallbackDeviceId,
      forkedFrom: t.forkedFrom,
      // `filePath` was named `txtPath` before the .cyte format existed.
      filePath: t.filePath ?? t.txtPath,
      titleIsCustom: t.titleIsCustom,
      shelved: t.shelved === true ? true : undefined,
    };
  });
}

export async function loadNotes(fallbackDeviceId: string): Promise<TabData[] | null> {
  if (!isTauri()) return null;
  try {
    const json = await invoke<string | null>("load_notes");
    if (!json) return null;
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? migrate(parsed, fallbackDeviceId) : null;
  } catch {
    return null;
  }
}

/** Splits what notes.json holds into the open tabs and the shelf, in order. */
export function splitShelf(notes: TabData[]): { tabs: TabData[]; shelf: TabData[] } {
  const tabs: TabData[] = [];
  const shelf: TabData[] = [];
  for (const n of notes) {
    if (n.shelved) {
      const { shelved: _, ...note } = n;
      shelf.push(note);
    } else tabs.push(n);
  }
  return { tabs, shelf };
}

/** Writes the tabs and, after them, the notes on the shelf. */
export async function saveNotes(tabs: TabData[], shelf: TabData[] = []): Promise<void> {
  if (!isTauri()) return;
  const notes = shelf.length > 0 ? [...tabs, ...shelf.map((n) => ({ ...n, shelved: true }))] : tabs;
  try {
    await invoke("save_notes", { json: JSON.stringify(notes) });
  } catch {
    // best-effort; nothing to surface to the user for a background autosave
  }
}
