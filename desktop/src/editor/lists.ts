import { EditorSelection, type ChangeSpec, type EditorState, type TransactionSpec } from "@codemirror/state";
import { indentOf, touchedLines } from "./helpers";

/*
 * Plain-text lists, the same three the phone offers: bullets ("• ", and the
 * "- " or "* " people type by hand), numbers ("1. " or "1) ") and check boxes
 * ("[ ] ", "[x] "). Enter carries the list on to the next line; Enter on an
 * empty item ends it. Pure functions on the editor state, tested without a
 * browser; mobile/lib/lists.dart does the same on the phone.
 */

export type ListKind = "bullets" | "numbered" | "checkbox";

export interface ListMarker {
  kind: ListKind;
  /** Whitespace before the marker. */
  indent: string;
  /** The marker itself, trailing space included ("• ", "12. ", "[x] "). */
  marker: string;
  /** For numbered items: the number and what follows it ("." or ")"). */
  number?: number;
  delimiter?: string;
}

const LIST_RE = /^([ \t]*)(?:([•\-*]) |(\d{1,9})([.)]) |\[([ xX])\] )/;

/** The list marker a line starts with, if any. */
export function listMarker(text: string): ListMarker | null {
  const m = LIST_RE.exec(text);
  if (!m) return null;
  const indent = m[1];
  const marker = m[0].slice(indent.length);
  if (m[2] !== undefined) return { kind: "bullets", indent, marker };
  if (m[3] !== undefined) return { kind: "numbered", indent, marker, number: Number(m[3]), delimiter: m[4] };
  return { kind: "checkbox", indent, marker };
}

/** The marker the next item starts with: the next number, an empty box. */
export function nextMarker(m: ListMarker): string {
  if (m.kind === "numbered") return `${(m.number ?? 0) + 1}${m.delimiter ?? "."} `;
  if (m.kind === "checkbox") return "[ ] ";
  return m.marker;
}

/** Enter: a line break at every cursor. On a list item it starts the next
 * item, keeping the indentation; on an empty item it ends the list instead,
 * clearing the marker and staying on that line. Anywhere else the new line
 * keeps the current line's indentation, as VS Code does. */
export function newlineTransaction(state: EditorState): TransactionSpec {
  const spec = state.changeByRange((range) => {
    const line = state.doc.lineAt(range.from);
    const m = listMarker(line.text);
    const afterMarker = m ? line.from + m.indent.length + m.marker.length : -1;
    if (m && range.from >= afterMarker) {
      const rest = line.text.slice(afterMarker - line.from);
      if (range.empty && rest.trim() === "" && range.from === line.to) {
        // An empty item: the list ends here.
        const from = line.from + m.indent.length;
        return {
          changes: { from, to: line.to },
          range: EditorSelection.cursor(from),
        };
      }
      const insert = "\n" + m.indent + nextMarker(m);
      return {
        changes: { from: range.from, to: range.to, insert },
        range: EditorSelection.cursor(range.from + insert.length),
      };
    }
    const insert = "\n" + indentOf(line.text, range.from - line.from);
    return {
      changes: { from: range.from, to: range.to, insert },
      range: EditorSelection.cursor(range.from + insert.length),
    };
  });
  return { ...spec, scrollIntoView: true, userEvent: "input" };
}

const MARKER_FOR: Record<Exclude<ListKind, "numbered">, string> = { bullets: "• ", checkbox: "[ ] " };

/** Turns the lines under the cursors into a list of `kind`, or back into
 * plain lines when every one of them already is one. Numbers count from 1
 * down the lines touched; blank lines in a selection are left alone. */
export function toggleListTransaction(state: EditorState, kind: ListKind): TransactionSpec {
  const lines = touchedLines(state);
  const targets = lines.filter((l) => l.text.trim() !== "" || lines.length === 1);
  const allAlready = targets.length > 0 && targets.every((l) => listMarker(l.text)?.kind === kind);
  const specs: ChangeSpec[] = [];
  let n = 0;
  for (const l of targets) {
    const m = listMarker(l.text);
    const indent = m ? m.indent : indentOf(l.text);
    const from = l.from + indent.length;
    const to = m ? from + m.marker.length : from;
    if (allAlready) {
      specs.push({ from, to });
      continue;
    }
    n += 1;
    const insert = kind === "numbered" ? `${n}. ` : MARKER_FOR[kind];
    if (m?.marker === insert) continue;
    specs.push({ from, to, insert });
  }
  const changes = state.changes(specs);
  return {
    changes,
    selection: state.selection.map(changes, 1),
    scrollIntoView: true,
    userEvent: "input.list",
  };
}

const two = (n: number) => String(n).padStart(2, "0");

/** "07/12/2026, 14:05", the same stamp the phone inserts. */
export function dateTimeStamp(now = new Date()): string {
  return `${two(now.getDate())}/${two(now.getMonth() + 1)}/${now.getFullYear()}, ${two(now.getHours())}:${two(now.getMinutes())}`;
}

/** The current date and time at every cursor, replacing any selection. */
export function insertDateTimeTransaction(state: EditorState, now = new Date()): TransactionSpec {
  return { ...state.replaceSelection(dateTimeStamp(now)), scrollIntoView: true, userEvent: "input" };
}
