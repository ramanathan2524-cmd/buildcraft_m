import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import 'rfqs_repository.dart';

/// RFQ detail: items, invited vendors, lifecycle actions (send / cancel /
/// award), a record-quotation form, and a side-by-side comparison matrix
/// (items down, vendor quotes across). The cheapest submitted quote is flagged.
class RfqDetailScreen extends ConsumerWidget {
  const RfqDetailScreen({super.key, required this.id});
  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final detail = ref.watch(rfqDetailProvider(id));
    return Scaffold(
      appBar: const WorkspaceBar(section:'Project delivery', title: Text('RFQ')),
      body: detail.when(
        loading: () => const LoadingState(),
        error: (e, _) => ErrorStateView(message: '$e', onRetry: () => ref.invalidate(rfqDetailProvider(id))),
        data: (d) {
          final r = d.rfq;
          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(rfqDetailProvider(id)),
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                DetailHeaderCard(title: '${r.number} · ${r.title}', status: r.status),
                const SizedBox(height: 16),
                Wrap(spacing: 8, runSpacing: 8, children: _actions(context, ref, d)),
                const SizedBox(height: 20),

                const SectionHeader('Items'),
                Card(
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 16),
                    child: Column(
                      children: [
                        for (final it in d.items)
                          Padding(
                            padding: const EdgeInsets.symmetric(vertical: 12),
                            child: Row(
                              children: [
                                Expanded(child: Text(it.description, style: const TextStyle(fontSize: 14))),
                                Text('${it.quantity} ${it.unit}', style: const TextStyle(fontWeight: FontWeight.w700, color: BrandColors.textMuted)),
                              ],
                            ),
                          ),
                      ],
                    ),
                  ),
                ),

                const SizedBox(height: 20),
                SectionHeader('Vendors', trailing: r.status == 'sent'
                    ? TextButton.icon(
                        onPressed: () => _recordQuoteDialog(context, ref, d),
                        icon: const Icon(Icons.request_quote, size: 18),
                        label: const Text('Record quote'),
                      )
                    : null),
                for (final v in d.vendors)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: AppCard(
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                      child: Row(
                        children: [
                          Expanded(child: Text(v.vendorName, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14))),
                          StatusPill(v.status),
                        ],
                      ),
                    ),
                  ),

                if (d.quotations.isNotEmpty) ...[
                  const SizedBox(height: 20),
                  const SectionHeader('Comparison'),
                  Card(child: Padding(padding: const EdgeInsets.all(12), child: _ComparisonTable(detail: d))),
                ],
              ],
            ),
          );
        },
      ),
    );
  }

  List<Widget> _actions(BuildContext context, WidgetRef ref, RfqDetail d) {
    final r = d.rfq;
    switch (r.status) {
      case 'draft':
        return [
          FilledButton(onPressed: () => _run(context, ref, () => ref.read(rfqsRepositoryProvider).send(r)), child: const Text('Send to vendors')),
          OutlinedButton(onPressed: () => _run(context, ref, () => ref.read(rfqsRepositoryProvider).cancel(r)), child: const Text('Cancel')),
        ];
      case 'sent':
        final submitted = d.quotations.where((q) => q.status == 'submitted').toList();
        return [
          if (submitted.isNotEmpty)
            FilledButton(onPressed: () => _awardDialog(context, ref, d), child: const Text('Award')),
          OutlinedButton(onPressed: () => _run(context, ref, () => ref.read(rfqsRepositoryProvider).cancel(r)), child: const Text('Cancel')),
        ];
      case 'awarded':
        final won = d.quotations.where((q) => q.id == r.awardedQuoteId).toList();
        return [Chip(label: Text('Awarded to ${won.isEmpty ? '—' : won.first.vendorName}'))];
      default:
        return [const Chip(label: Text('Cancelled'))];
    }
  }

  Future<void> _run(BuildContext context, WidgetRef ref, Future<void> Function() action) async {
    try {
      await action();
      ref.invalidate(rfqDetailProvider(id));
      ref.invalidate(rfqsProvider);
    } catch (e) {
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
    }
  }

  Future<void> _awardDialog(BuildContext context, WidgetRef ref, RfqDetail d) async {
    final submitted = d.quotations.where((q) => q.status == 'submitted').toList();
    String selected = submitted.first.id;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setState) => AlertDialog(
          title: const Text('Award to'),
          content: DropdownButtonFormField<String>(
            isExpanded: true,
            initialValue: selected,
            items: submitted.map((q) => DropdownMenuItem(value: q.id, child: Text('${q.vendorName} · ${q.total}'))).toList(),
            onChanged: (v) => setState(() => selected = v ?? selected),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Award')),
          ],
        ),
      ),
    );
    if (ok != true || !context.mounted) return;
    await _run(context, ref, () => ref.read(rfqsRepositoryProvider).award(d.rfq, selected));
  }

  Future<void> _recordQuoteDialog(BuildContext context, WidgetRef ref, RfqDetail d) async {
    // Only vendors that have not yet submitted can be quoted.
    final pending = d.vendors.where((v) => v.status != 'quoted').toList();
    if (pending.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('All invited vendors have quoted.')));
      return;
    }
    String vendorId = pending.first.vendorId;
    final lead = TextEditingController();
    final priceControllers = {for (final it in d.items) it.id: TextEditingController()};

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setState) => AlertDialog(
          title: const Text('Record quotation'),
          content: SizedBox(
            width: double.maxFinite,
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  DropdownButtonFormField<String>(
                    isExpanded: true,
                    initialValue: vendorId,
                    decoration: const InputDecoration(labelText: 'Vendor'),
                    items: pending.map((v) => DropdownMenuItem(value: v.vendorId, child: Text(v.vendorName))).toList(),
                    onChanged: (v) => setState(() => vendorId = v ?? vendorId),
                  ),
                  const SizedBox(height: 8),
                  for (final it in d.items)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 4),
                      child: Row(
                        children: [
                          Expanded(flex: 3, child: Text('${it.description}\n${it.quantity} ${it.unit}')),
                          const SizedBox(width: 8),
                          Expanded(
                            flex: 2,
                            child: TextField(
                              controller: priceControllers[it.id],
                              keyboardType: const TextInputType.numberWithOptions(decimal: true),
                              decoration: const InputDecoration(labelText: 'Unit price'),
                            ),
                          ),
                        ],
                      ),
                    ),
                  const SizedBox(height: 8),
                  TextField(controller: lead, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Lead time (days, optional)')),
                ],
              ),
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Submit')),
          ],
        ),
      ),
    );
    if (ok != true) return;
    final lines = <({String rfqItemId, double unitPrice})>[];
    for (final it in d.items) {
      final p = double.tryParse(priceControllers[it.id]!.text.trim());
      if (p == null) {
        if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Enter a unit price for every item.')));
        return;
      }
      lines.add((rfqItemId: it.id, unitPrice: p));
    }
    try {
      await ref.read(rfqsRepositoryProvider).recordQuotation(
            d.rfq.id,
            vendorId: vendorId,
            lines: lines,
            leadTimeDays: int.tryParse(lead.text.trim()),
          );
      ref.invalidate(rfqDetailProvider(id));
    } catch (e) {
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
    }
  }
}

class _ComparisonTable extends StatelessWidget {
  const _ComparisonTable({required this.detail});
  final RfqDetail detail;

  @override
  Widget build(BuildContext context) {
    final quotes = detail.quotations;
    // Index of the cheapest submitted quote, for a subtle highlight.
    int? bestIdx;
    double best = double.infinity;
    for (var i = 0; i < quotes.length; i++) {
      final t = double.tryParse(quotes[i].total);
      if (quotes[i].status == 'submitted' && t != null && t < best) {
        best = t;
        bestIdx = i;
      }
    }
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: DataTable(
        columns: [
          const DataColumn(label: Text('Item')),
          for (var i = 0; i < quotes.length; i++)
            DataColumn(
              label: Text(
                quotes[i].vendorName + (i == bestIdx ? ' ★' : ''),
                style: TextStyle(fontWeight: i == bestIdx ? FontWeight.bold : FontWeight.normal),
              ),
            ),
        ],
        rows: [
          for (final it in detail.items)
            DataRow(cells: [
              DataCell(Text(it.description)),
              for (final q in quotes) DataCell(Text(detail.priceFor(q.id, it.id) ?? '—')),
            ]),
          DataRow(cells: [
            const DataCell(Text('Total', style: TextStyle(fontWeight: FontWeight.bold))),
            for (var i = 0; i < quotes.length; i++)
              DataCell(Text(
                quotes[i].total + (quotes[i].status == 'withdrawn' ? ' (withdrawn)' : ''),
                style: TextStyle(fontWeight: i == bestIdx ? FontWeight.bold : FontWeight.normal),
              )),
          ]),
        ],
      ),
    );
  }
}
