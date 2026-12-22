import 'chat_repository.dart';

const everyone = 'everyone';

/// The "@word" being typed at the cursor. Names may hold a space, so allow two words.
({int start, String query})? activeMention(String text, int cursor) {
  if (cursor < 0 || cursor > text.length) return null;
  final m = RegExp(r'(?:^|\s)@([^\s@]*(?: [^\s@]*)?)$').firstMatch(text.substring(0, cursor));
  if (m == null) return null;
  final word = m.group(1)!;
  return (start: cursor - word.length - 1, query: word.toLowerCase());
}

/// Splits text into plain and tagged parts. The longest name wins, so "@Ravi Kumar" is not read as "@Ravi".
List<({String text, bool tag})> splitMentions(String text, Iterable<String> names) {
  final wanted = names.where((n) => n.isNotEmpty).toSet().toList()..sort((a, b) => b.length - a.length);
  if (wanted.isEmpty) return [(text: text, tag: false)];
  final pattern = RegExp('@(?:${wanted.map(RegExp.escape).join('|')})(?![\\p{L}\\p{N}])', unicode: true);
  final out = <({String text, bool tag})>[];
  var at = 0;
  for (final m in pattern.allMatches(text)) {
    if (m.start > at) out.add((text: text.substring(at, m.start), tag: false));
    out.add((text: m.group(0)!, tag: true));
    at = m.end;
  }
  if (at < text.length) out.add((text: text.substring(at), tag: false));
  return out;
}

/// Which picked people are still tagged in the text (a tag may have been deleted again).
({List<ChatPerson> people, bool all}) taggedIn(String text, List<ChatPerson> picked) {
  final names = {
    for (final p in splitMentions(text, [...picked.map((p) => p.name), everyone]))
      if (p.tag) p.text.substring(1)
  };
  return (people: picked.where((p) => names.contains(p.name)).toList(), all: names.contains(everyone));
}
