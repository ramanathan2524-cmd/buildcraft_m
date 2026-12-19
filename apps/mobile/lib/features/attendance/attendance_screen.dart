import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import '../projects/projects_provider.dart';
import 'attendance_repository.dart';

import 'package:geolocator/geolocator.dart';
import 'package:dio/dio.dart';
import '../../core/selected_project.dart';

final checkInLocationProvider =
    Provider<Future<(double, double)> Function()>((_) => () async {
          if (!await Geolocator.isLocationServiceEnabled()) {
            throw StateError('disabled');
          }
          var permission = await Geolocator.checkPermission();
          if (permission == LocationPermission.denied) {
            permission = await Geolocator.requestPermission();
          }
          if (permission != LocationPermission.always &&
              permission != LocationPermission.whileInUse) {
            throw StateError('permission');
          }
          final p = await Geolocator.getCurrentPosition(
              locationSettings:
                  const LocationSettings(timeLimit: Duration(seconds: 15)));
          return (p.latitude, p.longitude);
        });

class AttendanceScreen extends ConsumerStatefulWidget {
  const AttendanceScreen({super.key});
  @override
  ConsumerState<AttendanceScreen> createState() => _AttendanceScreenState();
}

class _AttendanceScreenState extends ConsumerState<AttendanceScreen> {
  String? _projectId;
  bool _noGps = false;
  final _reason = TextEditingController();
  String? _message;
  bool _ok = false;
  bool _busy = false;

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  Future<void> _run(
      Future<Map<String, dynamic>> Function() action, String ok) async {
    setState(() {
      _busy = true;
      _message = null;
    });
    try {
      await action();
      if (!mounted) return;
      setState(() {
        _ok = true;
        _message = ok;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _ok = false;
        _message = e is DioException
            ? (e.response?.statusCode == 409
                ? 'Already checked in. Check out before starting another shift.'
                : 'Could not record attendance. Check your connection and shift status.')
            : e is FormatException
                ? e.message
                : 'Location unavailable. Enable location access or choose the exception and explain why.';
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final projects = ref.watch(projectsProvider);
    final repo = ref.read(attendanceRepositoryProvider);

    return Scaffold(
      appBar: const WorkspaceBar(section:'Fieldwork', title: Text('Attendance')),
      body: projects.when(
        loading: () => const LoadingState(),
        error: (e, _) => ErrorStateView(
            message: '$e', onRetry: () => ref.invalidate(projectsProvider)),
        data: (list) {
          if (list.isEmpty) {
            return const EmptyState(
                icon: Icons.work_off,
                title: 'No projects',
                message: 'No projects are available for your account yet.');
          }
          final selected = ref.watch(selectedProjectIdProvider);
          _projectId ??= list.where((p) => p.id == selected).firstOrNull?.id ??
              list.first.id;
          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      DropdownButtonFormField<String>(
                        isExpanded: true,
                        initialValue: _projectId,
                        decoration: const InputDecoration(
                            labelText: 'Project',
                            prefixIcon: Icon(Icons.apartment)),
                        items: list
                            .map((p) => DropdownMenuItem(
                                value: p.id, child: Text(p.name, overflow: TextOverflow.ellipsis)))
                            .toList(),
                        onChanged: _busy
                            ? null
                            : (v) {
                                ref
                                    .read(selectedProjectIdProvider.notifier)
                                    .state = v;
                                setState(() {
                                  _projectId = v;
                                  _message = null;
                                });
                              },
                      ),
                      const SizedBox(height: 8),
                      Material(
                        color: BrandColors.surfaceMuted,
                        borderRadius: BorderRadius.circular(12),
                        child: SwitchListTile(
                          value: _noGps,
                          onChanged:
                              _busy ? null : (v) => setState(() => _noGps = v),
                          title: const Text('No GPS (exception)',
                              style: TextStyle(
                                  fontWeight: FontWeight.w700, fontSize: 14)),
                          subtitle: const Text(
                              'Check-in shares your location once. Turn this on to provide a reason instead.',
                              style: TextStyle(fontSize: 12)),
                          contentPadding:
                              const EdgeInsets.symmetric(horizontal: 12),
                        ),
                      ),
                      if (_noGps) ...[
                        const SizedBox(height: 12),
                        TextField(
                            controller: _reason,
                            maxLength: 300,
                            decoration: const InputDecoration(
                                labelText: 'Reason',
                                prefixIcon: Icon(Icons.edit_note))),
                      ],
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 16),
              FilledButton.icon(
                onPressed: _busy
                    ? null
                    : () => _run(
                          () async {
                            final reason = _reason.text.trim();
                            if (_noGps && reason.length < 3) {
                              throw const FormatException(
                                  'Enter a reason of at least 3 characters.');
                            }
                            final point = _noGps
                                ? null
                                : await ref.read(checkInLocationProvider)();
                            if (!mounted) throw StateError('cancelled');
                            return repo.checkIn(
                                projectId: _projectId!,
                                lat: point?.$1,
                                lng: point?.$2,
                                gpsException: _noGps,
                                exceptionReason: _noGps ? reason : null);
                          },
                          'Checked in',
                        ),
                icon: const Icon(Icons.login),
                label: const Text('Check in'),
              ),
              const SizedBox(height: 10),
              OutlinedButton.icon(
                onPressed: _busy
                    ? null
                    : () => _run(() => repo.checkOut(projectId: _projectId!),
                        'Checked out'),
                icon: const Icon(Icons.logout),
                label: const Text('Check out'),
              ),
              if (_message != null)
                Padding(
                  padding: const EdgeInsets.only(top: 16),
                  child: InlineBanner(
                      message: _message!,
                      kind: _ok ? BannerKind.success : BannerKind.error),
                ),
            ],
          );
        },
      ),
    );
  }
}
