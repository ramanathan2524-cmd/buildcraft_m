import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/selected_project.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import '../building/building_repository.dart' show SavedPlan, savedPlansProvider;
import '../chat/chat_repository.dart' show apiReason;
import '../common/project_picker.dart';
import '../org/org_providers.dart';
import 'permit_screen.dart';
import 'permits_repository.dart';

/// Government approvals for the selected project, in the order they are needed.
class PermitsScreen extends ConsumerStatefulWidget {
  const PermitsScreen({super.key});
  @override
  ConsumerState<PermitsScreen> createState() => _PermitsScreenState();
}

class _PermitsScreenState extends ConsumerState<PermitsScreen> {
  bool _busy = false;
  String? _error;
  String? _planId;

  Future<void> _start(List<SavedPlan> plans) async {
    final projectId = ref.read(selectedProjectIdProvider);
    if (projectId == null) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final wanted = _planId ?? plans.firstOrNull?.id ?? '';
      await ref.read(permitsRepositoryProvider).start(projectId, wanted.isEmpty ? null : wanted);
      ref.invalidate(permitsProvider);
    } catch (e) {
      if (mounted) setState(() => _error = apiReason(e) ?? friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    ref.listen(selectedProjectIdProvider, (_, __) => setState(() => _planId = _error = null));
    final permits = ref.watch(permitsProvider);
    final mayEdit = canUse(ref, 'drawing:create');
    return Scaffold(
      appBar: const WorkspaceBar(section: 'Design & delivery', title: Text('Permits')),
      body: SafeArea(
        child: Column(children: [
          const ProjectPicker(),
          Expanded(
            child: permits.when(
              loading: () => const LoadingState(),
              error: (e, _) => ErrorStateView(message: apiReason(e) ?? friendlyError(e), onRetry: () => ref.invalidate(permitsProvider)),
              data: (all) => all.isEmpty ? _empty(mayEdit) : _list(all, mayEdit),
            ),
          ),
        ]),
      ),
    );
  }

  Widget _empty(bool mayEdit) {
    final plans = canUse(ref, 'estimate:read') ? ref.watch(savedPlansProvider).valueOrNull ?? const <SavedPlan>[] : const <SavedPlan>[];
    final chosen = _planId ?? plans.firstOrNull?.id ?? '';
    return ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 28), children: [
      AppCard(
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          const Text('No permits listed yet', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
          const SizedBox(height: 8),
          Text(!mayEdit
              ? 'Your team has not started this list.'
              : plans.isEmpty
                  ? 'Save a plan under Cost and rules first for a list that fits the design, or start with the general list.'
                  : 'The list is made from the size, height and use of the design.'),
          if (mayEdit) ...[
            const SizedBox(height: 16),
            if (plans.isNotEmpty) ...[
              DropdownButtonFormField<String>(
                key: ValueKey(ref.watch(selectedProjectIdProvider)),
                initialValue: chosen,
                isExpanded: true,
                decoration: const InputDecoration(labelText: 'Design to follow'),
                items: [
                  for (final p in plans) DropdownMenuItem(value: p.id, child: Text(p.name, overflow: TextOverflow.ellipsis)),
                  const DropdownMenuItem(value: '', child: Text('General list, no design')),
                ],
                onChanged: (v) => _planId = v,
              ),
              const SizedBox(height: 12),
            ],
            FilledButton(onPressed: _busy ? null : () => _start(plans), child: const Text('List the permits needed')),
          ],
          if (_error != null) Padding(padding: const EdgeInsets.only(top: 12), child: InlineBanner(message: _error!, kind: BannerKind.error)),
        ]),
      ),
    ]);
  }

  Widget _list(List<Permit> all, bool mayEdit) {
    final needed = all.where((p) => p.status != 'not_needed').toList();
    final granted = needed.where((p) => p.status == 'granted').length;
    final attention = needed.where((p) => p.alertText != null).toList();
    return RefreshIndicator(
      onRefresh: () async => ref.invalidate(permitsProvider),
      child: ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 28), children: [
        Container(
          padding: const EdgeInsets.all(20),
          decoration: BoxDecoration(color: BrandColors.primary, borderRadius: BorderRadius.circular(20)),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('$granted of ${needed.length} granted', style: const TextStyle(color: Colors.white, fontSize: 26, fontWeight: FontWeight.w800)),
            const SizedBox(height: 10),
            ClipRRect(
              borderRadius: BorderRadius.circular(9),
              child: LinearProgressIndicator(
                  value: needed.isEmpty ? 0 : granted / needed.length, minHeight: 8, color: BrandColors.accent, backgroundColor: const Color(0x33FFFFFF)),
            ),
            for (final p in attention.take(3))
              InkWell(
                onTap: () => _open(p, mayEdit),
                child: Padding(padding: const EdgeInsets.only(top: 12), child: Text('${p.title}: ${p.alertText}', style: const TextStyle(color: BrandColors.accent, fontWeight: FontWeight.w600))),
              ),
          ]),
        ),
        for (final s in permitStages.entries)
          if (all.any((p) => p.stage == s.key)) ...[
            Padding(padding: const EdgeInsets.fromLTRB(2, 22, 2, 10), child: Text(s.value, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800))),
            for (final p in all.where((p) => p.stage == s.key))
              Padding(padding: const EdgeInsets.only(bottom: 8), child: AppCard(onTap: () => _open(p, mayEdit), child: _row(p))),
          ],
        const SizedBox(height: 12),
        const Text(
          'This list follows the 2019 Tamil Nadu building rules. Items marked "Check if needed" depend on your building or come from general practice. The authority\'s own list is final.',
          style: TextStyle(fontSize: 13, color: BrandColors.textMuted),
        ),
      ]),
    );
  }

  void _open(Permit p, bool mayEdit) =>
      Navigator.push(context, MaterialPageRoute<void>(builder: (_) => PermitScreen(permit: p, mayEdit: mayEdit)));

  Widget _row(Permit p) {
    final (icon, color) = switch (p.status) {
      'granted' => (Icons.check_circle, BrandColors.success),
      'applied' => (Icons.timelapse, BrandColors.secondary),
      'rejected' => (Icons.error, BrandColors.danger),
      'not_needed' => (Icons.remove_circle_outline, BrandColors.textMuted),
      _ => (Icons.radio_button_unchecked, BrandColors.textMuted),
    };
    final ready = p.documents.where((d) => d.$2).length;
    final note = switch (p.status) {
      'granted' when p.expiresOn != null => 'Granted, valid to ${shortDay(p.expiresOn!)}',
      'applied' when p.appliedOn != null => 'Applied ${shortDay(p.appliedOn!)}',
      'todo' when p.documents.isNotEmpty => '$ready of ${p.documents.length} papers ready',
      final s => permitStatuses[s] ?? s,
    };
    return Row(children: [
      Icon(icon, color: color),
      const SizedBox(width: 12),
      Expanded(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(p.title, style: const TextStyle(fontWeight: FontWeight.w700)),
          Text(note, style: const TextStyle(fontSize: 13, color: BrandColors.textMuted)),
          if (p.alertText != null)
            Text(p.alertText!, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: p.late ? BrandColors.danger : const Color(0xFF8A5A00)))
          else if (!p.certain && p.status == 'todo')
            const Text('Check if needed', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
        ]),
      ),
      const Icon(Icons.chevron_right, color: BrandColors.textMuted),
    ]);
  }
}
