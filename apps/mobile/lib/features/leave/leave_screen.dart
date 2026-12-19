import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import 'leave_repository.dart';

/// Self-service leave: balances, my requests, and a request form. Approvals are
/// handled by managers on the web/approvals inbox.
class LeaveScreen extends ConsumerWidget {
  const LeaveScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final mine = ref.watch(myLeaveProvider);
    final balance = ref.watch(leaveBalanceProvider);

    return Scaffold(
      appBar: const WorkspaceBar(section:'Team', title: Text('Leave')),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => _requestDialog(context, ref),
        icon: const Icon(Icons.add),
        label: const Text('Request'),
      ),
      body: RefreshIndicator(
        onRefresh: () async {
          ref.invalidate(myLeaveProvider);
          ref.invalidate(leaveBalanceProvider);
        },
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            const SectionHeader('Balance'),
            balance.when(
              loading: () => const Padding(padding: EdgeInsets.all(8), child: LinearProgressIndicator()),
              error: (e, _) => Text('Could not load balance: $e', style: const TextStyle(color: BrandColors.textMuted)),
              data: (list) {
                if (list.isEmpty) {
                  return const Text('No quota-based leave types.', style: TextStyle(color: BrandColors.textMuted));
                }
                return Column(
                  children: list
                      .map((b) => AppCard(
                            padding: const EdgeInsets.all(14),
                            child: Row(
                              children: [
                                Expanded(child: Text(b.name, style: const TextStyle(fontWeight: FontWeight.w700))),
                                Text('${b.remaining} / ${b.quota} left',
                                    style: const TextStyle(color: BrandColors.secondary, fontWeight: FontWeight.w700)),
                              ],
                            ),
                          ))
                      .toList(),
                );
              },
            ),
            const SizedBox(height: 20),
            const SectionHeader('My requests'),
            mine.when(
              loading: () => const LoadingState(),
              error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(myLeaveProvider)),
              data: (list) {
                if (list.isEmpty) {
                  return const Padding(
                    padding: EdgeInsets.symmetric(vertical: 24),
                    child: EmptyState(icon: Icons.beach_access, title: 'No leave requests', message: 'Tap Request to apply for leave.'),
                  );
                }
                return Column(
                  children: list.map((r) {
                    final canCancel = r.status == 'pending' || r.status == 'approved';
                    return Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: AppCard(
                        child: Row(
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text('${r.startDate} → ${r.endDate}',
                                      style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
                                  const SizedBox(height: 6),
                                  Wrap(spacing: 6, children: [
                                    StatusPill(r.status),
                                    StatusPill('${r.workingDays} day(s)', color: BrandColors.info, icon: Icons.event),
                                    if (r.halfDay) const StatusPill('half day', color: BrandColors.warning, icon: Icons.schedule),
                                  ]),
                                ],
                              ),
                            ),
                            if (canCancel)
                              IconButton(
                                tooltip: 'Cancel',
                                onPressed: () => _cancel(context, ref, r),
                                icon: const Icon(Icons.cancel_outlined, color: BrandColors.danger),
                              ),
                          ],
                        ),
                      ),
                    );
                  }).toList(),
                );
              },
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _cancel(BuildContext context, WidgetRef ref, LeaveRequest r) async {
    try {
      await ref.read(leaveRepositoryProvider).cancel(r);
      ref.invalidate(myLeaveProvider);
      ref.invalidate(leaveBalanceProvider);
    } catch (e) {
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
    }
  }

  Future<void> _requestDialog(BuildContext context, WidgetRef ref) async {
    final types = await ref.read(leaveTypesProvider.future).catchError((_) => <LeaveType>[]);
    if (!context.mounted) return;
    if (types.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('No leave types configured yet.')));
      return;
    }
    String typeId = types.first.id;
    DateTime? start;
    DateTime? end;
    var halfDay = false;
    final reason = TextEditingController();

    String fmt(DateTime? d) => d == null ? 'Pick' : d.toIso8601String().substring(0, 10);

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setState) => AlertDialog(
          title: const Text('Request leave'),
          content: SingleChildScrollView(
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              DropdownButtonFormField<String>(
                isExpanded: true,
                initialValue: typeId,
                decoration: const InputDecoration(labelText: 'Type'),
                items: types.map((t) => DropdownMenuItem(value: t.id, child: Text(t.name))).toList(),
                onChanged: (v) => setState(() => typeId = v ?? typeId),
              ),
              const SizedBox(height: 8),
              Row(children: [
                Expanded(
                  child: OutlinedButton(
                    onPressed: () async {
                      final d = await showDatePicker(
                        context: ctx,
                        initialDate: start ?? DateTime.now(),
                        firstDate: DateTime.now().subtract(const Duration(days: 30)),
                        lastDate: DateTime.now().add(const Duration(days: 365)),
                      );
                      if (d != null) setState(() => start = d);
                    },
                    child: Text('From: ${fmt(start)}'),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: OutlinedButton(
                    onPressed: () async {
                      final d = await showDatePicker(
                        context: ctx,
                        initialDate: end ?? start ?? DateTime.now(),
                        firstDate: DateTime.now().subtract(const Duration(days: 30)),
                        lastDate: DateTime.now().add(const Duration(days: 365)),
                      );
                      if (d != null) setState(() => end = d);
                    },
                    child: Text('To: ${fmt(end)}'),
                  ),
                ),
              ]),
              SwitchListTile(
                value: halfDay,
                onChanged: (v) => setState(() => halfDay = v),
                title: const Text('Half day'),
                contentPadding: EdgeInsets.zero,
              ),
              TextField(controller: reason, decoration: const InputDecoration(labelText: 'Reason (optional)')),
            ]),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Submit')),
          ],
        ),
      ),
    );

    if (ok != true || start == null || end == null) return;
    try {
      await ref.read(leaveRepositoryProvider).request(
            leaveTypeId: typeId,
            startDate: start!.toIso8601String().substring(0, 10),
            endDate: end!.toIso8601String().substring(0, 10),
            halfDay: halfDay,
            reason: reason.text.trim(),
          );
      ref.invalidate(myLeaveProvider);
      ref.invalidate(leaveBalanceProvider);
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Leave requested')));
      }
    } catch (e) {
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
    }
  }
}
