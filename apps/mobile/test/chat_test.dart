import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:dio/dio.dart';
import 'package:buildcraft_mobile/core/api_client.dart';
import 'package:buildcraft_mobile/core/theme.dart';
import 'package:buildcraft_mobile/features/chat/channel_screen.dart';
import 'package:buildcraft_mobile/features/chat/chat_repository.dart';
import 'package:buildcraft_mobile/features/chat/mentions.dart';
import 'package:buildcraft_mobile/features/notifications/notifications_repository.dart';

/// Answers like the API and records what was sent.
class FakeApi implements ApiClient {
  final calls = <String>[];
  Object? sent;
  final messages = [
    {'id': '2', 'sender_id': 'u2', 'sender_name': 'Devi', 'body': 'Newest', 'created_at': '2026-12-22T10:02:00Z', 'mentions': [], 'attachments': [
      {'id': 'f', 'kind': 'audio', 'filename': 'Voice.m4a', 'size_bytes': '2048', 'duration_ms': 65000}
    ]},
    {'id': '1', 'sender_id': 'u3', 'sender_name': 'Ravi', 'body': 'Oldest @Devi', 'created_at': '2026-12-22T10:01:00Z', 'mentions': [{'id': 'u2', 'name': 'Devi'}], 'attachments': []},
  ];
  Response<T> _ok<T>(Object data) => Response<T>(requestOptions: RequestOptions(), data: {'data': data} as T);
  @override
  Future<Response<T>> get<T>(String path, {Map<String, dynamic>? query}) async {
    calls.add('GET $path');
    return switch (path) {
      '/chat/people' => _ok([{'id': 'u2', 'name': 'Devi'}, {'id': 'u3', 'name': 'Ravi Kumar'}]),
      '/chat/channels' => _ok([]),
      '/chat/channels/c' => _ok({'members': [{'user_id': 'u2'}]}),
      '/chat/channels/c/messages' => _ok(messages),
      _ => throw StateError('Unexpected GET $path'),
    };
  }
  @override
  Future<Response<T>> post<T>(String path, {Object? body, Map<String, String>? headers}) async {
    calls.add('POST $path');
    if (path == '/chat/channels/c/messages') sent = body;
    return _ok({'notTagged': []});
  }
  @override
  dynamic noSuchMethod(Invocation invocation) => throw UnimplementedError('${invocation.memberName}');
}

void main() {
  test('tags: picker word, longest name, deleted tags', () {
    expect(activeMention('Hi @ra', 6), (start: 3, query: 'ra'));
    expect(activeMention('mail a@b', 8), isNull);
    expect(activeMention('Hi @ra later', 6), (start: 3, query: 'ra'));
    expect(splitMentions('@Ravi Kumar ok @Ravish', ['Ravi', 'Ravi Kumar']).map((p) => p.tag), [true, false]);
    const ravi = ChatPerson(id: '1', name: 'Ravi'), devi = ChatPerson(id: '2', name: 'Devi');
    final t = taggedIn('ok @Devi and @everyone', [ravi, devi]);
    expect(t.people, [devi]);
    expect(t.all, isTrue);
  });

  test('chat file types and limits match the API', () {
    expect(checkedChatType('PLAN.DWG', 25 << 20), 'image/vnd.dwg');
    expect(checkedChatType('v.mp4', 50 << 20), 'video/mp4');
    expect(() => checkedChatType('p.jpg', (15 << 20) + 1), throwsFormatException);
    expect(() => checkedChatType('x.exe', 5), throwsFormatException);
    expect(() => checkedChatType('jpg', 5), throwsFormatException);
    expect(() => checkedChatType('a.pdf', 0), throwsFormatException);
  });

  test('tag notification names the person and chat', () {
    final n = AppNotification.fromJson({'id': '1', 'type': 'chat.mention', 'payload': {'senderName': 'Asha', 'channelName': '#Site', 'preview': 'Pour at 9'}});
    expect(n.title, 'Asha tagged you in #Site: Pour at 9');
  });

  testWidgets('channel shows newest last and sends the tagged person', (t) async {
    t.view.devicePixelRatio = 1;
    t.view.physicalSize = const Size(360, 720);
    addTearDown(t.view.reset);
    final api = FakeApi();
    await t.pumpWidget(ProviderScope(
      overrides: [apiClientProvider.overrideWithValue(api)],
      child: MaterialApp(theme: buildCraftTheme(), home: const ChannelScreen(channelId: 'c', title: 'Site')),
    ));
    await t.pumpAndSettle();
    expect(t.getTopLeft(find.text('Newest', findRichText: true)).dy, greaterThan(t.getTopLeft(find.text('Oldest @Devi', findRichText: true)).dy));
    expect(find.text('1:05'), findsOneWidget);
    expect(api.calls, contains('POST /chat/channels/c/read'));

    await t.tap(find.byTooltip('Tag someone'));
    await t.pumpAndSettle();
    expect(find.text('Everyone in this chat'), findsOneWidget);
    expect(t.testTextInput.isVisible, isTrue);

    await t.enterText(find.byType(TextField), 'Ok @rav');
    await t.pumpAndSettle();
    await t.tap(find.text('Ravi Kumar'));
    await t.pumpAndSettle();
    expect(find.textContaining('will be added to this chat'), findsOneWidget);
    await t.tap(find.byTooltip('Send'));
    await t.pumpAndSettle();
    expect(api.sent, containsPair('mentions', ['u3']));
    expect(api.sent, containsPair('body', 'Ok @Ravi Kumar'));
    expect(t.takeException(), isNull);
    await t.pumpWidget(const SizedBox());
  });
}
