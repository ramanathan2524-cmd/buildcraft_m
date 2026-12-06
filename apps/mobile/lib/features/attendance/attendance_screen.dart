import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import '../projects/projects_provider.dart';
import 'attendance_repository.dart';

/// Check-in / check-out. GPS capture via a geolocator plugin is a TODO; for now
/// the no-GPS exception path is offered honestly so field staff aren't blocked.
class AttendanceScreen extends ConsumerStatefulWidget {
  const AttendanceScreen({super.key});
  @override
  ConsumerState<AttendanceScreen> createState() => _AttendanceScreenState();
}

class _AttendanceScreenState extends ConsumerState<AttendanceScreen> {
  String? _projectId;
  bool _noGps = true;
  final _reason = TextEditingController();
  String? _message;
  bool _ok = false;
  bool _busy = false;

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  Future<void> _run(Future<Map<String, dynamic>> Function() action, String ok) async {
    setState(() {
      _busy = true;
      _message = null;
    });
    try {
      final r = await action();
      setState(() {
        _ok = true;
        _message = '$ok · status ${r['status']}';
      });
    } catch (e) {
      setState(() {
        _ok = false;
        _message = 'Failed: $e';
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
      appBar: AppBar(title: const Text('Attendance')),
      body: projects.when(
        loading: () => const LoadingState(),
        error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(projectsProvider)),
        data: (list) {
          if (list.isEmpty) {
            return const EmptyState(icon: Icons.work_off, title: 'No projects', message: 'No projects are available for your account yet.');
          }
          _projectId ??= list.first.id;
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
                        initialValue: _projectId,
                        decoration: const InputDecoration(labelText: 'Project', prefixIcon: Icon(Icons.apartment)),
                        items: list.map((p) => DropdownMenuItem(value: p.id, child: Text(p.name))).toList(),
                        onChanged: (v) => setState(() => _projectId = v),
                      ),
                      const SizedBox(height: 8),
                      Container(
                        decoration: BoxDecoration(color: BrandColors.surfaceMuted, borderRadius: BorderRadius.circular(12)),
                        child: SwitchListTile(
                          value: _noGps,
                          onChanged: (v) => setState(() => _noGps = v),
                          title: const Text('No GPS (exception)', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
                          subtitle: const Text('GPS capture is pending — log an exception with a reason', style: TextStyle(fontSize: 12)),
                          contentPadding: const EdgeInsets.symmetric(horizontal: 12),
                        ),
                      ),
                      if (_noGps) ...[
                        const SizedBox(height: 12),
                        TextField(controller: _reason, decoration: const InputDecoration(labelText: 'Reason', prefixIcon: Icon(Icons.edit_note))),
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
                          () => repo.checkIn(
                            projectId: _projectId!,
                            gpsException: _noGps,
                            exceptionReason: _noGps ? (_reason.text.trim().isEmpty ? 'No signal' : _reason.text.trim()) : null,
                          ),
                          'Checked in',
                        ),
                icon: const Icon(Icons.login),
                label: const Text('Check in'),
              ),
              const SizedBox(height: 10),
              OutlinedButton.icon(
                onPressed: _busy ? null : () => _run(() => repo.checkOut(projectId: _projectId!), 'Checked out'),
                icon: const Icon(Icons.logout),
                label: const Text('Check out'),
              ),
              if (_message != null)
                Padding(
                  padding: const EdgeInsets.only(top: 16),
                  child: InlineBanner(message: _message!, kind: _ok ? BannerKind.success : BannerKind.error),
                ),
            ],
          );
        },
      ),
    );
  }
}
