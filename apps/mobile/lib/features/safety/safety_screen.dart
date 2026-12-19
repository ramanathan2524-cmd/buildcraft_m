import '../../core/selected_project.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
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
  bool _failed = false;
  String? _message;

  static const _types = {'incident': 'Incident', 'near_miss': 'Near miss', 'hazard': 'Hazard'};

  @override
  void dispose() {
    _title.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_projectId == null || _title.text.trim().length < 2) {
      setState(() { _failed=true; _message='Describe what happened before submitting.'; });
      return;
    }
    setState(() {
      _busy = true;
      _message = null;
    });
    try {
      await ref.read(safetyRepositoryProvider).reportQueued(projectId: _projectId!, title: _title.text.trim(), type: _type);
      if (!mounted) return;
      setState(() {
        _failed=false;
        _message = 'Saved to your sync queue. Check the queue for delivery status.';
        _title.clear();
      });
    } catch (e) {
      if (mounted) setState(() { _failed=true; _message='Could not save the report. Try again.'; });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final projects = ref.watch(projectsProvider);
    return Scaffold(
      appBar: const WorkspaceBar(section:'Fieldwork', title: Text('Report Safety')),
      body: projects.when(
        loading: () => const LoadingState(),
        error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(projectsProvider)),
        data: (list) {
          if (list.isEmpty) {
            return const EmptyState(icon: Icons.health_and_safety, title: 'No projects', message: 'No projects are available yet.');
          }
          final selected=ref.watch(selectedProjectIdProvider);
          _projectId=list.where((p)=>p.id==selected).firstOrNull?.id??list.first.id;
          final contacts = ref.watch(_emergencyProvider(_projectId!));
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
                        isExpanded:true, initialValue: _projectId,
                        decoration: const InputDecoration(labelText: 'Project', prefixIcon: Icon(Icons.apartment)),
                        items: list.map((p) => DropdownMenuItem(value: p.id, child: Text(p.name,overflow:TextOverflow.ellipsis))).toList(),
                        onChanged: _busy?null:(v) => ref.read(selectedProjectIdProvider.notifier).state = v,
                      ),
                      const SizedBox(height: 16),
                      const Text('Type', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13, color: BrandColors.textMuted)),
                      const SizedBox(height: 8),
                      Wrap(
                        spacing: 8,
                        children: _types.entries.map((e) {
                          final sel = _type == e.key;
                          return ChoiceChip(
                            label: Text(e.value),
                            selected: sel,
                            onSelected: (_) => setState(() => _type = e.key),
                            selectedColor: BrandColors.secondary,
                            labelStyle: TextStyle(color: sel ? Colors.white : BrandColors.textPrimary, fontWeight: FontWeight.w700),
                            showCheckmark: false,
                          );
                        }).toList(),
                      ),
                      const SizedBox(height: 16),
                      TextField(controller: _title, maxLength:200, maxLines: 3, decoration: const InputDecoration(labelText: 'What happened?', alignLabelWithHint: true)),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 16),
              FilledButton.icon(
                onPressed: _busy ? null : _submit,
                icon: const Icon(Icons.send),
                label: Text(_busy ? 'Reporting…' : 'Report'),
              ),
              if (_message != null) Padding(padding: const EdgeInsets.only(top: 12), child: InlineBanner(message: _message!, kind: _failed?BannerKind.error:BannerKind.info)),
              const SizedBox(height: 24),
              const SectionHeader('Emergency contacts'),
              contacts.when(
                loading: () => const Padding(padding: EdgeInsets.all(8), child: LinearProgressIndicator()),
                error: (e, _) => Text(friendlyError(e), style: const TextStyle(color: BrandColors.textMuted)),
                data: (cs) => cs.isEmpty
                    ? const Text('None configured.', style: TextStyle(color: BrandColors.textMuted))
                    : Column(
                        children: cs
                            .map((c) => Padding(
                                  padding: const EdgeInsets.only(bottom: 8),
                                  child: AppCard(
                                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                                    child: Row(
                                      children: [
                                        Container(
                                          width: 40,
                                          height: 40,
                                          decoration: BoxDecoration(color: BrandColors.danger.withValues(alpha: 0.12), shape: BoxShape.circle),
                                          child: const Icon(Icons.call, color: BrandColors.danger, size: 20),
                                        ),
                                        const SizedBox(width: 12),
                                        Expanded(
                                          child: Column(
                                            crossAxisAlignment: CrossAxisAlignment.start,
                                            children: [
                                              Text('${c['name']}${c['role'] != null ? ' · ${c['role']}' : ''}',
                                                  style: const TextStyle(fontWeight: FontWeight.w700)),
                                              Text('${c['phone']}', style: const TextStyle(color: BrandColors.textMuted, fontSize: 13)),
                                            ],
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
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
