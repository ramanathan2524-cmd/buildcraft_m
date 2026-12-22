import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/theme.dart';
import 'chat_repository.dart';

String clock(Duration d) => '${d.inMinutes}:${(d.inSeconds % 60).toString().padLeft(2, '0')}';
String fileSize(int bytes) =>
    bytes < 1024 * 1024 ? '${(bytes / 1024).ceil()} KB' : '${(bytes / 1024 / 1024).toStringAsFixed(1)} MB';

/// One attachment in a message: photo, voice message or file.
class ChatFileView extends StatelessWidget {
  const ChatFileView(this.file, {super.key});
  final ChatFile file;
  @override
  Widget build(BuildContext context) => switch (file.kind) {
        'audio' => AudioMessage(file),
        'image' when !file.name.toLowerCase().endsWith('.heic') => _Photo(file),
        _ => _FileRow(file),
      };
}

Future<void> openChatFile(BuildContext context, WidgetRef ref, ChatFile file) async {
  final messenger = ScaffoldMessenger.of(context);
  try {
    final url = await ref.read(chatRepositoryProvider).fileUrl(file.id);
    if (!await launchUrl(Uri.parse(url), mode: LaunchMode.externalApplication)) throw StateError('No app');
  } catch (e) {
    messenger.showSnackBar(SnackBar(content: Text(apiReason(e) ?? 'This file could not be opened.')));
  }
}

class _FileRow extends ConsumerWidget {
  const _FileRow(this.file);
  final ChatFile file;
  @override
  Widget build(BuildContext context, WidgetRef ref) => Material(
        color: Colors.white,
        borderRadius: BorderRadius.circular(12),
        child: InkWell(
          borderRadius: BorderRadius.circular(12),
          onTap: () => openChatFile(context, ref, file),
          child: Padding(
            padding: const EdgeInsets.all(10),
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              Icon(file.kind == 'video' ? Icons.movie_outlined : Icons.description_outlined, color: BrandColors.secondary),
              const SizedBox(width: 10),
              Flexible(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(file.name, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w700, color: BrandColors.textPrimary)),
                  Text(fileSize(file.size), style: const TextStyle(fontSize: 12, color: BrandColors.textMuted)),
                ]),
              ),
            ]),
          ),
        ),
      );
}

class _Photo extends ConsumerStatefulWidget {
  const _Photo(this.file);
  final ChatFile file;
  @override
  ConsumerState<_Photo> createState() => _PhotoState();
}

class _PhotoState extends ConsumerState<_Photo> {
  late final Future<String> _url = ref.read(chatRepositoryProvider).fileUrl(widget.file.id);
  @override
  Widget build(BuildContext context) => FutureBuilder(
        future: _url,
        builder: (context, snap) {
          if (snap.hasError) return _FileRow(widget.file);
          return Semantics(
            label: 'Photo ${widget.file.name}',
            button: true,
            child: GestureDetector(
              onTap: () => openChatFile(context, ref, widget.file),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(12),
                child: SizedBox(
                  width: 220,
                  height: 170,
                  child: snap.hasData
                      ? Image.network(snap.data!, fit: BoxFit.cover, cacheWidth: 660, errorBuilder: (_, __, ___) => _FileRow(widget.file))
                      : const ColoredBox(color: BrandColors.surfaceMuted),
                ),
              ),
            ),
          );
        },
      );
}

class AudioMessage extends ConsumerStatefulWidget {
  const AudioMessage(this.file, {super.key});
  final ChatFile file;
  @override
  ConsumerState<AudioMessage> createState() => _AudioMessageState();
}

class _AudioMessageState extends ConsumerState<AudioMessage> {
  AudioPlayer? _player; // created on first play, so a long thread does not open dozens of players
  static AudioPlayer? _playing;
  PlayerState _state = PlayerState.stopped;
  Duration _at = Duration.zero;
  late Duration _length = Duration(milliseconds: widget.file.durationMs ?? 0);
  bool _loading = false;

  @override
  void dispose() {
    if (_playing == _player) _playing = null;
    _player?.dispose();
    super.dispose();
  }

  Future<void> _toggle() async {
    if (_state == PlayerState.playing) return _player!.pause();
    setState(() => _loading = true);
    try {
      if (_playing != null && _playing != _player) await _playing!.pause();
      if (_state == PlayerState.paused) {
        _playing = _player;
        await _player!.resume();
      } else {
        final url = await ref.read(chatRepositoryProvider).fileUrl(widget.file.id);
        if (!mounted) return;
        final player = _player ??= AudioPlayer()
          ..onPlayerStateChanged.listen((s) {
            if (mounted) setState(() => _state = s);
          })
          ..onPositionChanged.listen((d) {
            if (mounted) setState(() => _at = d);
          })
          ..onDurationChanged.listen((d) {
            if (mounted && d > Duration.zero) setState(() => _length = d);
          });
        _playing = player;
        await player.play(UrlSource(url));
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(apiReason(e) ?? 'This audio could not be played.')));
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final playing = _state == PlayerState.playing;
    final started = playing || _state == PlayerState.paused;
    final total = _length.inMilliseconds;
    return Container(
      width: 230,
      padding: const EdgeInsets.only(right: 14),
      decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(999)),
      child: Row(children: [
        IconButton(
          tooltip: playing ? 'Pause' : 'Play voice message',
          onPressed: _loading ? null : _toggle,
          icon: Icon(playing ? Icons.pause_circle_filled : Icons.play_circle_fill, size: 34, color: BrandColors.secondary),
        ),
        Expanded(child: LinearProgressIndicator(value: total == 0 || !started ? 0 : (_at.inMilliseconds / total).clamp(0, 1), backgroundColor: BrandColors.border)),
        const SizedBox(width: 10),
        Text(clock(started ? _at : _length), style: const TextStyle(fontSize: 12, color: BrandColors.textMuted)),
      ]),
    );
  }
}
