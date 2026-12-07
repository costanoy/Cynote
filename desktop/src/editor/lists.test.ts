import { EditorSelection, EditorState, type TransactionSpec } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { dateTimeStamp, listMarker, newlineTransaction, toggleListTransaction } from "./lists";

/** A state with `|` marking the cursor (or two `|` around a selection). */
function at(text: string): EditorState {
  const first = text.indexOf("|");
  const second = text.indexOf("|", first + 1);
  const doc = text.replace(/\|/g, "");
  const selection = second === -1 ? EditorSelection.cursor(first) : EditorSelection.range(first, second - 1);
  return EditorState.create({ doc, selection, extensions: EditorState.allowMultipleSelections.of(true) });
}

function show(state: EditorState): string {
  const r = state.selection.main;
  const doc = state.doc.toString();
  return doc.slice(0, r.head) + "|" + doc.slice(r.head);
}

const run = (s: EditorState, spec: TransactionSpec) => s.update(spec).state;
const enter = (text: string) => show(run(at(text), newlineTransaction(at(text))));

describe("listMarker", () => {
  it("knows the three kinds and their indentation", () => {
    expect(listMarker("• pão")).toMatchObject({ kind: "bullets", indent: "", marker: "• " });
    expect(listMarker("\t- leite")).toMatchObject({ kind: "bullets", indent: "\t", marker: "- " });
    expect(listMarker("12) ovos")).toMatchObject({ kind: "numbered", number: 12, delimiter: ")" });
    expect(listMarker("[x] feito")).toMatchObject({ kind: "checkbox", marker: "[x] " });
  });

  it("needs the space after the marker", () => {
    expect(listMarker("-5 graus")).toBeNull();
    expect(listMarker("2.5 litros")).toBeNull();
    expect(listMarker("texto")).toBeNull();
  });
});

describe("Enter on a list", () => {
  it("starts the next item", () => {
    expect(enter("• pão|")).toBe("• pão\n• |");
    expect(enter("- pão|")).toBe("- pão\n- |");
  });

  it("counts on", () => {
    expect(enter("1. um\n2. dois|")).toBe("1. um\n2. dois\n3. |");
    expect(enter("9) nove|")).toBe("9) nove\n10) |");
  });

  it("starts an empty box after a checked one", () => {
    expect(enter("[x] feito|")).toBe("[x] feito\n[ ] |");
  });

  it("keeps the indentation of the item", () => {
    expect(enter("\t• sub|")).toBe("\t• sub\n\t• |");
  });

  it("splits an item in the middle", () => {
    expect(enter("• pão| e leite")).toBe("• pão\n• | e leite");
  });

  it("ends the list on an empty item", () => {
    expect(enter("• pão\n• |")).toBe("• pão\n|");
    expect(enter("\t1. |")).toBe("\t|");
  });

  it("is a plain line break before the marker or off a list", () => {
    expect(enter("|• pão")).toBe("\n|• pão");
    expect(enter("texto|")).toBe("texto\n|");
    expect(enter("\ttexto|")).toBe("\ttexto\n\t|");
  });
});

describe("toggleListTransaction", () => {
  it("turns the line into an item, cursor kept after the marker", () => {
    const s = at("pão|");
    expect(show(run(s, toggleListTransaction(s, "bullets")))).toBe("• pão|");
  });

  it("numbers every selected line, skipping blank ones", () => {
    const s = at("|um\n\ndois\ntrês|");
    expect(run(s, toggleListTransaction(s, "numbered")).doc.toString()).toBe("1. um\n\n2. dois\n3. três");
  });

  it("swaps one kind of list for another", () => {
    const s = at("|• um\n• dois|");
    expect(run(s, toggleListTransaction(s, "checkbox")).doc.toString()).toBe("[ ] um\n[ ] dois");
  });

  it("takes the markers off when every line already has them", () => {
    const s = at("|[ ] um\n\t[x] dois|");
    expect(run(s, toggleListTransaction(s, "checkbox")).doc.toString()).toBe("um\n\tdois");
  });

  it("marks an empty line too", () => {
    const s = at("|");
    expect(show(run(s, toggleListTransaction(s, "checkbox")))).toBe("[ ] |");
  });
});

describe("dateTimeStamp", () => {
  it("is day/month/year, hours:minutes", () => {
    expect(dateTimeStamp(new Date(2026, 11, 7, 9, 5))).toBe("07/12/2026, 09:05");
  });
});
