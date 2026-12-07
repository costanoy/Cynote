import 'package:mobile/lists.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

/// Enter typed at `|` in [text], through the formatter as the field would.
String enter(String text) {
  final at = text.indexOf('|');
  final plain = text.replaceAll('|', '');
  final old = TextEditingValue(text: plain, selection: TextSelection.collapsed(offset: at));
  final typed = TextEditingValue(
    text: plain.replaceRange(at, at, '\n'),
    selection: TextSelection.collapsed(offset: at + 1),
  );
  final out = ListContinuationFormatter().formatEditUpdate(old, typed);
  final c = out.selection.baseOffset;
  return '${out.text.substring(0, c)}|${out.text.substring(c)}';
}

void main() {
  test('knows the three kinds of list', () {
    expect(listMarker('• pão')?.kind, ListKind.bullets);
    expect(listMarker('- pão')?.kind, ListKind.bullets);
    expect(listMarker('12) ovos')?.number, 12);
    expect(listMarker('[x] feito')?.kind, ListKind.checkbox);
    expect(listMarker('-5 graus'), isNull);
    expect(listMarker('2.5 litros'), isNull);
  });

  test('Enter starts the next item', () {
    expect(enter('• pão|'), '• pão\n• |');
    expect(enter('1. um\n2. dois|'), '1. um\n2. dois\n3. |');
    expect(enter('[x] feito|'), '[x] feito\n[ ] |');
    expect(enter('\t- sub|'), '\t- sub\n\t- |');
    expect(enter('• pão| e leite'), '• pão\n• | e leite');
  });

  test('Enter on an empty item ends the list', () {
    expect(enter('• pão\n• |'), '• pão\n|');
    expect(enter('\t1. |'), '\t|');
  });

  test('Enter off a list is a plain line break', () {
    expect(enter('texto|'), 'texto\n|');
    expect(enter('|• pão'), '\n|• pão');
  });

  test('anything but a single Enter goes through untouched', () {
    const old = TextEditingValue(text: '• pão', selection: TextSelection.collapsed(offset: 5));
    const pasted = TextEditingValue(text: '• pão\nleite', selection: TextSelection.collapsed(offset: 11));
    expect(ListContinuationFormatter().formatEditUpdate(old, pasted), pasted);
  });
}
