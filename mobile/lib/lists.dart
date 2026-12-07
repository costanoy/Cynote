import 'package:flutter/services.dart';

/// Plain-text lists, as on the computer (desktop/src/editor/lists.ts):
/// bullets ("• ", or "- " and "* " typed by hand), numbers ("1. ", "1) ") and
/// check boxes ("[ ] ", "[x] "). Enter carries the list on to the next line;
/// Enter on an empty item ends it.

enum ListKind { bullets, numbered, checkbox }

class ListMarker {
  final ListKind kind;

  /// Whitespace before the marker.
  final String indent;

  /// The marker itself, trailing space included ("• ", "12. ", "[x] ").
  final String marker;
  final int? number;
  final String? delimiter;

  const ListMarker(this.kind, this.indent, this.marker, {this.number, this.delimiter});

  /// The marker the next item starts with: the next number, an empty box.
  String get next => switch (kind) {
    ListKind.numbered => '${(number ?? 0) + 1}${delimiter ?? '.'} ',
    ListKind.checkbox => '[ ] ',
    ListKind.bullets => marker,
  };
}

final _listRe = RegExp(r'^([ \t]*)(?:([•\-*]) |(\d{1,9})([.)]) |\[([ xX])\] )');

/// The list marker a line starts with, if any.
ListMarker? listMarker(String line) {
  final m = _listRe.firstMatch(line);
  if (m == null) return null;
  final indent = m.group(1)!;
  final marker = m.group(0)!.substring(indent.length);
  if (m.group(2) != null) return ListMarker(ListKind.bullets, indent, marker);
  if (m.group(3) != null) {
    return ListMarker(ListKind.numbered, indent, marker, number: int.parse(m.group(3)!), delimiter: m.group(4));
  }
  return ListMarker(ListKind.checkbox, indent, marker);
}

/// What the field holds after Enter at [selection] in [text], or null when
/// the cursor is not on a list item (a plain line break then).
TextEditingValue? listEnter(String text, TextSelection selection) {
  if (!selection.isValid) return null;
  final start = selection.start;
  final lineStart = start == 0 ? 0 : text.lastIndexOf('\n', start - 1) + 1;
  var lineEnd = text.indexOf('\n', start);
  if (lineEnd < 0) lineEnd = text.length;
  final line = text.substring(lineStart, lineEnd);
  final m = listMarker(line);
  if (m == null) return null;
  final afterMarker = lineStart + m.indent.length + m.marker.length;
  if (start < afterMarker) return null;

  final rest = text.substring(afterMarker, lineEnd);
  if (selection.isCollapsed && rest.trim().isEmpty && start == lineEnd) {
    // An empty item: the list ends here.
    final from = lineStart + m.indent.length;
    return TextEditingValue(
      text: text.substring(0, from) + text.substring(lineEnd),
      selection: TextSelection.collapsed(offset: from),
    );
  }
  final insert = '\n${m.indent}${m.next}';
  return TextEditingValue(
    text: text.substring(0, start) + insert + text.substring(selection.end),
    selection: TextSelection.collapsed(offset: start + insert.length),
  );
}

/// Lets Enter continue (or end) a list in the note's body field.
class ListContinuationFormatter extends TextInputFormatter {
  @override
  TextEditingValue formatEditUpdate(TextEditingValue oldValue, TextEditingValue newValue) {
    final sel = oldValue.selection;
    if (!sel.isValid) return newValue;
    // Only a single Enter replacing the selection: typed text, pastes and
    // the keyboard's own corrections go through untouched.
    final enterOnly = oldValue.text.replaceRange(sel.start, sel.end, '\n');
    if (newValue.text != enterOnly) return newValue;
    if (!newValue.selection.isCollapsed || newValue.selection.baseOffset != sel.start + 1) return newValue;
    return listEnter(oldValue.text, sel) ?? newValue;
  }
}
