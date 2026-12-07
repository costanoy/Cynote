import { describe, expect, it } from "vitest";
import type { TabData } from "../types";
import { applyToTabs, toLocalNotes } from "./applyToTabs";
import { noteHash } from "./reconcile";

const note = (id: string, body: string, extra: Partial<TabData> = {}): TabData => ({
  id,
  title: id,
  body,
  favorite: false,
  sketches: [],
  updatedAt: 1,
  originDeviceId: "pc",
  ...extra,
});
const seenOf = (...notes: TabData[]) => Object.fromEntries(notes.map((n) => [n.id, noteHash(n.title, n.body, false)]));
const blank = () => note("blank", "");
const upsert = (id: string, body: string) => ({ id, title: id, body, u: 2, writer: "phone" });

describe("applyToTabs", () => {
  it("opens notes new to this device as tabs", () => {
    const a = note("a", "x");
    const r = applyToTabs([a], { upserts: [upsert("b", "novo")], removals: [], seen: seenOf(a) }, blank);
    expect(r.tabs.map((t) => t.id)).toEqual(["a", "b"]);
    expect(r.shelved).toBe(0);
  });

  it("puts them on the shelf on a device's first sync", () => {
    const a = note("a", "x");
    const plan = { upserts: [upsert("b", "1"), upsert("c", "2")], removals: [], seen: seenOf(a) };
    const r = applyToTabs([a], plan, blank, [], { shelveNew: true });
    expect(r.tabs).toEqual([a]);
    expect(r.shelf.map((t) => t.id)).toEqual(["b", "c"]);
    expect(r.shelved).toBe(2);
  });

  it("updates and removes notes on the shelf without touching the tabs", () => {
    const a = note("a", "x");
    const b = note("b", "velho");
    const c = note("c", "some");
    const tabs = [a];
    const plan = { upserts: [upsert("b", "novo")], removals: [{ id: "c", deletedAt: 3 }], seen: seenOf(a, b, c) };
    const r = applyToTabs(tabs, plan, blank, [b, c]);
    expect(r.tabs).toBe(tabs);
    expect(r.shelf.map((t) => [t.id, t.body])).toEqual([["b", "novo"]]);
    expect(r.removed).toEqual([]);
    expect(r.skipped).toEqual([]);
  });

  it("follows a note taken off the shelf meanwhile, never opening it twice", () => {
    const a = note("a", "x");
    const b = note("b", "velho");
    const plan = { upserts: [upsert("b", "novo")], removals: [], seen: seenOf(a, b) };
    const r = applyToTabs([a, b], plan, blank, [], { shelveNew: true });
    expect(r.tabs.map((t) => [t.id, t.body])).toEqual([["a", "x"], ["b", "novo"]]);
    expect(r.shelf).toEqual([]);
  });

  it("skips a note edited since reconcile read it", () => {
    const b = note("b", "editado agora");
    const plan = { upserts: [upsert("b", "da nuvem")], removals: [], seen: { b: noteHash("b", "antes", false) } };
    const r = applyToTabs([note("a", "x")], plan, blank, [b]);
    expect(r.skipped).toEqual(["b"]);
    expect(r.shelf[0].body).toBe("editado agora");
  });

  it("keeps the same arrays when nothing changed", () => {
    const tabs = [note("a", "x")];
    const shelf = [note("b", "y")];
    const r = applyToTabs(tabs, { upserts: [], removals: [], seen: seenOf(...tabs, ...shelf) }, blank, shelf);
    expect(r.tabs).toBe(tabs);
    expect(r.shelf).toBe(shelf);
  });

  it("leaves a blank tab when the last one is deleted elsewhere", () => {
    const a = note("a", "x");
    const r = applyToTabs([a], { upserts: [], removals: [{ id: "a", deletedAt: 3 }], seen: seenOf(a) }, blank);
    expect(r.tabs.map((t) => t.id)).toEqual(["blank"]);
    expect(r.removed).toEqual([a]);
  });

  it("syncs the shelf along with the tabs", () => {
    expect(toLocalNotes([note("a", "x")], [note("b", "y")]).map((n) => n.id)).toEqual(["a", "b"]);
  });
});
