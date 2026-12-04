import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../projects/projects_provider.dart';
import 'safety_repository.dart';

/// Report a safety incident / near-miss / hazard. Any site member can report
/// (spec §15.8). Emergency contacts are always shown.
class SafetyScreen extends ConsumerStatefulWidget {
  const SafetyScreen({super.key});
  @override
  ConsumerState<SafetyScreen> createState() => _SafetyScreenState();
}

class _SafetyScreenState extends ConsumerState<SafetyScreen> {
  String? _projectId;
  String _type = 'incident';
  final _title = TextEditingController();
  bool _busy = false;
  String? _message;

  @override
  void dispose() {
    _title.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_projectId == null || _title.text.trim().length < 2) return;
    setState(() {
      _busy = true;
      _message = null;
    });
    try {
      await ref.read(safetyRepositoryProvider).reportQueued(projectId: _projectId!, title: _title.text.trim(), type: _type);
      setState(() {
        _message = 'Reported. It will sync when you have a connection.';
        _title.clear();
      });
    } catch (e) {
      setState(() => _message = 'Failed: $e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final projects = ref.watch(projectsProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Report Safety')),
      body: projects.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(child: Text('Failed: $e')),
        data: (list) {
          if (list.isEmpty) return const Padding(padding: EdgeInsets.all(16), child: Text('No projects available yet.'));
          _projectId ??= list.first.id;
          final contacts = ref.watch(_emergencyProvider(_projectId!));
          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              DropdownButtonFormField<String>(
                initialValue: _projectId,
                decoration: const InputDecoration(labelText: 'Project'),
                items: list.map((p) => DropdownMenuItem(value: p.id, child: Text(p.name))).toList(),
                onChanged: (v) => setState(() => _projectId = v),
              ),
              const SizedBox(height: 12),
              DropdownButtonFormField<String>(
                initialValue: _type,
                decoration: const InputDecoration(labelText: 'Type'),
                items: const [
                  DropdownMenuItem(value: 'incident', child: Text('Incident')),
                  DropdownMenuItem(value: 'near_miss', child: Text('Near miss')),
                  DropdownMenuItem(value: 'hazard', child: Text('Hazard')),
                ],
                onChanged: (v) => setState(() => _type = v ?? 'incident'),
              ),
              const SizedBox(height: 12),
              TextField(controller: _title, decoration: const InputDecoration(labelText: 'What happened?')),
              const SizedBox(height: 16),
              FilledButton(onPressed: _busy ? null : _submit, child: Text(_busy ? 'Reporting…' : 'Report')),
              if (_message != null) Padding(padding: const EdgeInsets.only(top: 12), child: Text(_message!)),
              const Divider(height: 32),
              const Text('Emergency contacts', style: TextStyle(fontWeight: FontWeight.w700)),
              contacts.when(
                loading: () => const Padding(padding: EdgeInsets.all(8), child: LinearProgressIndicator()),
                error: (e, _) => Text('$e'),
                data: (cs) => cs.isEmpty
                    ? const Text('None configured.')
                    : Column(
                        children: cs
                            .map((c) => ListTile(
                                  dense: true,
                                  title: Text('${c['name']} ${c['role'] != null ? '(${c['role']})' : ''}'),
                                  subtitle: Text('${c['phone']}'),
                                  trailing: const Icon(Icons.call),
                                ))
                            .toList(),
                      ),
              ),
            ],
          );
        },
      ),
    );
  }
}

final _emergencyProvider = FutureProvider.family<List<Map<String, dynamic>>, String>((ref, projectId) {
  return ref.read(safetyRepositoryProvider).emergencyContacts(projectId);
});
