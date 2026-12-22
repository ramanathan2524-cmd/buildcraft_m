import 'dart:async';
import 'package:file_selector/file_selector.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';
import 'package:intl/intl.dart';
import 'package:path_provider/path_provider.dart';
import 'package:record/record.dart';
import '../../core/env.dart';
import '../../core/supabase_client.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import 'chat_file_view.dart';
import 'chat_repository.dart';
import 'mentions.dart';

const _maxFiles = 10;
const _maxRecording = Duration(minutes: 10);

/// One channel: messages, tags, files and voice messages.
class ChannelScreen extends ConsumerStatefulWidget {
  const ChannelScreen({super.key, required this.channelId, this.title});
  final String channelId;
  final String? title;

  @override
  ConsumerState<ChannelScreen> createState() => _ChannelScreenState();
}

class _ChannelScreenState extends ConsumerState<ChannelScreen> {
  final _composer = TextEditingController();
  final _focus = FocusNode();
  final _picked = <ChatPerson>[];
  final _files = <ChatFile>[];
  AudioRecorder? _recorder;
  final _elapsed = Stopwatch();
  Timer? _poll, _tick;
  List<Message>? _messages; // newest first
  Set<String> _members = {};
  Object? _error;
  int _uploading = 0;
  bool _sending = false, _recording = false, _loading = false, _loadingOlder = false, _noOlder = false;

  late final ChatRepository _repo = ref.read(chatRepositoryProvider);

  @override
  void initState() {
    super.initState();
    _composer.addListener(() => setState(() {}));
    _load();
    _loadMembers();
    _poll = Timer.periodic(const Duration(seconds: 5), (_) => _load());
  }

  @override
  void dispose() {
    _poll?.cancel();
    _tick?.cancel();
    _recorder?.dispose();
    // Files picked but never sent should not stay in storage.
    for (final f in _files) {
      _repo.discard(f.id).catchError((_) {});
    }
    _composer.dispose();
    _focus.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    if (_loading) return;
    _loading = true;
    try {
      final latest = await _repo.messages(widget.channelId);
      if (!mounted) return;
      final newest = _messages?.firstOrNull?.id;
      final ids = {for (final m in latest) m.id};
      setState(() {
        _messages = [...latest, ...?_messages?.where((m) => !ids.contains(m.id))];
        _error = null;
      });
      if (latest.isNotEmpty && latest.first.id != newest) {
        await _repo.markRead(widget.channelId);
        if (mounted) ref.invalidate(channelsProvider);
      }
    } catch (e) {
      // A failed refresh keeps what is on screen; the next one retries.
      if (mounted && _messages == null) setState(() => _error = e);
    } finally {
      _loading = false;
    }
  }

  Future<void> _loadMembers() async {
    try {
      final ids = await _repo.memberIds(widget.channelId);
      if (mounted) setState(() => _members = ids);
    } catch (_) {/* only used for the "will be added" hint */}
  }

  Future<void> _older() async {
    final list = _messages;
    if (list == null || list.isEmpty || _loadingOlder || _noOlder) return;
    setState(() => _loadingOlder = true);
    try {
      final more = await _repo.messages(widget.channelId, before: list.last.createdAt);
      final ids = {for (final m in _messages!) m.id};
      final fresh = more.where((m) => !ids.contains(m.id)).toList();
      if (mounted) {
        setState(() {
          _messages = [..._messages!, ...fresh];
          _noOlder = fresh.isEmpty;
        });
      }
    } catch (e) {
      _say(apiReason(e) ?? friendlyError(e));
    } finally {
      if (mounted) setState(() => _loadingOlder = false);
    }
  }

  void _say(String text) {
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));
  }

  Future<void> _send() async {
    final text = _composer.text.trim();
    if ((text.isEmpty && _files.isEmpty) || _sending || _uploading > 0 || _recording) return;
    setState(() => _sending = true);
    try {
      final tags = taggedIn(text, _picked);
      final missed = await _repo.post(widget.channelId, text,
          mentions: [for (final p in tags.people) p.id], mentionAll: tags.all, fileIds: [for (final f in _files) f.id]);
      _files.clear();
      _picked.clear();
      _composer.clear();
      if (missed.isNotEmpty) _say('Sent, but ${tags.people.where((p) => missed.contains(p.id)).map((p) => p.name).join(', ')} cannot be added to this chat.');
      await _load();
      await _loadMembers();
    } catch (e) {
      _say(apiReason(e) ?? friendlyError(e));
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  Future<void> _upload(XFile file, {String? type, int? durationMs, String? name}) async {
    if (_files.length + _uploading >= _maxFiles) return _say('You can send up to $_maxFiles files at once.');
    setState(() => _uploading++);
    try {
      final sent = await _repo.upload(widget.channelId, file, contentType: type, durationMs: durationMs, filename: name);
      if (mounted) {
        setState(() => _files.add(sent));
      } else {
        await _repo.discard(sent.id).catchError((_) {});
      }
    } catch (e) {
      _say(apiReason(e) ?? '${name ?? file.name} could not be uploaded. Try again.');
    } finally {
      if (mounted) setState(() => _uploading--);
    }
  }

  Future<void> _attach() async {
    final source = await showModalBottomSheet<String>(
      context: context,
      builder: (context) => SafeArea(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          for (final (id, icon, label) in [
            ('camera', Icons.photo_camera_outlined, 'Take a photo'),
            ('gallery', Icons.photo_library_outlined, 'Choose photos'),
            ('file', Icons.attach_file, 'Choose files'),
          ])
            ListTile(leading: Icon(icon), title: Text(label), onTap: () => Navigator.pop(context, id)),
        ]),
      ),
    );
    if (source == null) return;
    try {
      final List<XFile> files = switch (source) {
        'camera' => [?await ImagePicker().pickImage(source: ImageSource.camera, maxWidth: 2560, imageQuality: 85)],
        'gallery' => await ImagePicker().pickMultiImage(maxWidth: 2560, imageQuality: 85),
        _ => await openFiles(),
      };
      for (final f in files) {
        if (!mounted) return;
        await _upload(f);
      }
    } catch (_) {
      _say('Files could not be opened. Check the app has permission.');
    }
  }

  Future<void> _record() async {
    final recorder = _recorder ??= AudioRecorder();
    try {
      if (!await recorder.hasPermission()) return _say('Allow the microphone in settings to record.');
      final aac = await recorder.isEncoderSupported(AudioEncoder.aacLc);
      final path = kIsWeb ? '' : '${(await getTemporaryDirectory()).path}/voice-${DateTime.now().millisecondsSinceEpoch}.m4a';
      await recorder.start(RecordConfig(encoder: aac ? AudioEncoder.aacLc : AudioEncoder.opus, bitRate: 48000, numChannels: 1), path: path);
      _aac = aac;
      _elapsed
        ..reset()
        ..start();
      _tick = Timer.periodic(const Duration(seconds: 1), (_) {
        if (_elapsed.elapsed >= _maxRecording) {
          _finishRecording();
        } else {
          setState(() {});
        }
      });
      if (mounted) setState(() => _recording = true);
    } catch (_) {
      _say('Recording could not start. Check the microphone.');
    }
  }

  bool _aac = true;

  Future<void> _finishRecording({bool keep = true}) async {
    if (!_recording) return;
    _tick?.cancel();
    _elapsed.stop();
    setState(() => _recording = false);
    try {
      if (!keep) return await _recorder!.cancel();
      final path = await _recorder!.stop();
      if (path == null) return _say('Nothing was recorded.');
      final stamp = DateFormat('d MMM HH.mm').format(DateTime.now());
      await _upload(XFile(path),
          type: _aac ? 'audio/mp4' : 'audio/webm',
          durationMs: _elapsed.elapsedMilliseconds,
          name: 'Voice $stamp.${_aac ? 'm4a' : 'webm'}');
    } catch (_) {
      _say('The recording could not be saved.');
    }
  }

  void _pick(ChatPerson person, int start) {
    final text = _composer.text;
    final cursor = _composer.selection.baseOffset;
    final before = '${text.substring(0, start)}@${person.name} ';
    if (person.id != everyone && !_picked.any((p) => p.id == person.id)) _picked.add(person);
    _composer.value = TextEditingValue(
        text: before + text.substring(cursor), selection: TextSelection.collapsed(offset: before.length));
    _focus.requestFocus();
  }

  void _startTag() {
    _focus.requestFocus();
    final at = _composer.selection.baseOffset < 0 ? _composer.text.length : _composer.selection.baseOffset;
    final head = _composer.text.substring(0, at);
    final add = head.isEmpty || head.endsWith(' ') ? '@' : ' @';
    _composer.value = TextEditingValue(
        text: head + add + _composer.text.substring(at), selection: TextSelection.collapsed(offset: at + add.length));
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: WorkspaceBar(section: 'Team', title: Text(widget.title ?? 'Channel')),
        body: Column(children: [
          Expanded(child: _thread()),
          SafeArea(
            top: false,
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              if (_recording) _recordingBar(),
              // Kept alive while recording, so the draft and keyboard focus survive.
              Offstage(offstage: _recording, child: _composerBar()),
            ]),
          ),
        ]),
      );

  Widget _thread() {
    final list = _messages;
    if (list == null) {
      return _error == null ? const LoadingState() : ErrorStateView(message: friendlyError(_error!), onRetry: _load);
    }
    if (list.isEmpty) {
      return const EmptyState(
          icon: Icons.chat_bubble_outline, title: 'No messages yet', message: 'Type @ to tag someone on your team.');
    }
    final me = Env.configured ? supabase.auth.currentUser?.id : null;
    return ListView.builder(
      reverse: true, // index 0 (the newest message) sits at the bottom
      padding: const EdgeInsets.all(16),
      itemCount: list.length + 1,
      itemBuilder: (context, i) {
        if (i == list.length) {
          return _noOlder || list.length < 50
              ? const SizedBox.shrink()
              : Center(child: TextButton(onPressed: _loadingOlder ? null : _older, child: const Text('Show older messages')));
        }
        return _Bubble(list[i], mine: me != null && list[i].senderId == me);
      },
    );
  }

  Widget _recordingBar() => Padding(
        padding: const EdgeInsets.fromLTRB(16, 8, 12, 12),
        child: Row(children: [
          const Icon(Icons.mic, color: BrandColors.danger),
          const SizedBox(width: 8),
          Expanded(child: Text('Recording ${clock(_elapsed.elapsed)}')),
          TextButton(onPressed: () => _finishRecording(keep: false), child: const Text('Cancel')),
          FilledButton(onPressed: _finishRecording, child: const Text('Done')),
        ]),
      );

  Widget _composerBar() {
    final mention = activeMention(_composer.text, _composer.selection.baseOffset);
    final people = ref.watch(chatPeopleProvider).valueOrNull ?? const <ChatPerson>[];
    final options = mention == null
        ? const <ChatPerson>[]
        : [const ChatPerson(id: everyone, name: everyone), ...people]
            .where((p) => p.name.toLowerCase().contains(mention.query))
            .take(20)
            .toList();
    final joining = _members.isEmpty
        ? const <ChatPerson>[]
        : taggedIn(_composer.text, _picked).people.where((p) => !_members.contains(p.id)).toList();
    final ready = (_composer.text.trim().isNotEmpty || _files.isNotEmpty) && !_sending && _uploading == 0;
    return Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (options.isNotEmpty)
        ConstrainedBox(
          constraints: const BoxConstraints(maxHeight: 200),
          child: Material(
            color: Colors.white,
            elevation: 3,
            child: ListView(shrinkWrap: true, padding: EdgeInsets.zero, children: [
              for (final p in options)
                ListTile(
                  dense: true,
                  title: Text(p.name),
                  subtitle: p.id == everyone
                      ? const Text('Everyone in this chat')
                      : _members.isNotEmpty && !_members.contains(p.id)
                          ? const Text('Not in this chat yet')
                          : null,
                  onTap: () => _pick(p, mention!.start),
                ),
            ]),
          ),
        ),
      if (joining.isNotEmpty)
        Container(
          color: BrandColors.accent.withValues(alpha: 0.2),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
          child: Text('${joining.map((p) => p.name).join(', ')} will be added to this chat and can read earlier messages.',
              style: const TextStyle(fontSize: 13)),
        ),
      if (_files.isNotEmpty || _uploading > 0)
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 8, 12, 0),
          child: Wrap(spacing: 8, runSpacing: 4, children: [
            for (final f in _files)
              InputChip(
                avatar: Icon(f.kind == 'audio' ? Icons.mic : Icons.attach_file, size: 18),
                label: Text(f.durationMs != null ? 'Voice ${clock(Duration(milliseconds: f.durationMs!))}' : f.name),
                onDeleted: _sending
                    ? null
                    : () {
                        setState(() => _files.remove(f));
                        _repo.discard(f.id).catchError((_) {});
                      },
              ),
            if (_uploading > 0) const Chip(label: Text('Uploading…')),
          ]),
        ),
      Padding(
        padding: const EdgeInsets.fromLTRB(4, 6, 8, 10),
        child: Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
          IconButton(tooltip: 'Attach a file', onPressed: _sending ? null : _attach, icon: const Icon(Icons.attach_file)),
          Expanded(
            child: TextField(
              controller: _composer,
              focusNode: _focus,
              minLines: 1,
              maxLines: 4,
              maxLength: 4000,
              buildCounter: (_, {required currentLength, required isFocused, maxLength}) => null,
              decoration: InputDecoration(
                hintText: 'Message',
                border: const OutlineInputBorder(),
                suffixIcon: IconButton(tooltip: 'Tag someone', onPressed: _startTag, icon: const Icon(Icons.alternate_email)),
              ),
            ),
          ),
          IconButton(tooltip: 'Record a voice message', onPressed: _sending ? null : _record, icon: const Icon(Icons.mic_none)),
          IconButton.filled(tooltip: 'Send', onPressed: ready ? _send : null, icon: const Icon(Icons.send)),
        ]),
      ),
    ]);
  }
}

class _Bubble extends StatelessWidget {
  const _Bubble(this.m, {required this.mine});
  final Message m;
  final bool mine;

  @override
  Widget build(BuildContext context) {
    final sent = DateTime.tryParse(m.createdAt)?.toLocal();
    final colour = mine ? Colors.white : BrandColors.textPrimary;
    final names = [...m.tagged.map((p) => p.name), if (m.mentionAll) everyone];
    return Align(
      alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
      child: Container(
        margin: const EdgeInsets.only(bottom: 10),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width * 0.8),
        decoration: BoxDecoration(color: mine ? BrandColors.secondaryDark : BrandColors.surfaceMuted, borderRadius: BorderRadius.circular(16)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          if (!mine && m.senderName.isNotEmpty)
            Text(m.senderName, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: BrandColors.secondaryDark)),
          if (m.body.isNotEmpty)
            Text.rich(
              TextSpan(children: [
                for (final p in splitMentions(m.body, names))
                  TextSpan(text: p.text, style: p.tag ? TextStyle(fontWeight: FontWeight.w800, color: mine ? BrandColors.accent : BrandColors.secondaryDark) : null),
              ]),
              style: TextStyle(color: colour, fontSize: 15),
            ),
          for (final f in m.files) Padding(padding: const EdgeInsets.only(top: 8), child: ChatFileView(f)),
          if (sent != null)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(DateFormat.MMMd().add_jm().format(sent), style: TextStyle(fontSize: 11, color: mine ? Colors.white70 : BrandColors.textMuted)),
            ),
        ]),
      ),
    );
  }
}
