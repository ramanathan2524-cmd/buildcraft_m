import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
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
      setState(() => _message = '$ok (status: ${r['status']})');
    } catch (e) {
      setState(() => _message = 'Failed: $e');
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
      body: Padding(
        padding: const EdgeInsets.all(16),
        child: projects.when(
          loading: () => const Center(child: CircularProgressIndicator()),
          error: (e, _) => Text('Failed to load projects: $e'),
          data: (list) {
            if (list.isEmpty) {
              return const Text('No projects available for your account yet.');
            }
            _projectId ??= list.first.id;
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                DropdownButtonFormField<String>(
                  initialValue: _projectId,
                  decoration: const InputDecoration(labelText: 'Project'),
                  items: list.map((p) => DropdownMenuItem(value: p.id, child: Text(p.name))).toList(),
                  onChanged: (v) => setState(() => _projectId = v),
                ),
                SwitchListTile(
                  value: _noGps,
                  onChanged: (v) => setState(() => _noGps = v),
                  title: const Text('No GPS (exception)'),
                  subtitle: const Text('GPS capture plugin pending; use exception with a reason'),
                ),
                if (_noGps)
                  TextField(controller: _reason, decoration: const InputDecoration(labelText: 'Reason')),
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
                if (_message != null) Padding(padding: const EdgeInsets.only(top: 16), child: Text(_message!)),
              ],
            );
          },
        ),
      ),
    );
  }
}
