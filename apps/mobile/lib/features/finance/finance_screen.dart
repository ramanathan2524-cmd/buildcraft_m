import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme.dart';
import '../../core/ui/ui.dart';
import '../common/project_picker.dart';
import 'finance_repository.dart';

/// Read-only project finance: budget-vs-actual per cost code and the expense
/// ledger. Entry/approval stays on the web back office.
class FinanceScreen extends ConsumerWidget {
  const FinanceScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final budget = ref.watch(budgetVsActualProvider);
    final expenses = ref.watch(expensesProvider);

    return Scaffold(
      appBar: AppBar(title: const Text('Finance')),
      body: Column(
        children: [
          const ProjectPicker(),
          Expanded(
            child: RefreshIndicator(
              onRefresh: () async {
                ref.invalidate(budgetVsActualProvider);
                ref.invalidate(expensesProvider);
              },
              child: ListView(
                padding: const EdgeInsets.all(16),
                children: [
                  const SectionHeader('Budget vs actual'),
                  budget.when(
                    loading: () => const Padding(padding: EdgeInsets.all(8), child: LinearProgressIndicator()),
                    error: (e, _) => Text('Could not load budget: $e', style: const TextStyle(color: BrandColors.textMuted)),
                    data: (list) {
                      if (list.isEmpty) return const Text('No cost codes / budget lines.', style: TextStyle(color: BrandColors.textMuted));
                      return Column(children: list.map(_budgetCard).toList());
                    },
                  ),
                  const SizedBox(height: 20),
                  const SectionHeader('Expenses'),
                  expenses.when(
                    loading: () => const Padding(padding: EdgeInsets.all(8), child: LinearProgressIndicator()),
                    error: (e, _) => Text('Could not load expenses: $e', style: const TextStyle(color: BrandColors.textMuted)),
                    data: (list) {
                      if (list.isEmpty) {
                        return const Padding(
                          padding: EdgeInsets.symmetric(vertical: 16),
                          child: EmptyState(icon: Icons.receipt_long, title: 'No expenses', message: 'No expenses recorded for this project.'),
                        );
                      }
                      return Column(
                        children: list
                            .map((e) => Padding(
                                  padding: const EdgeInsets.only(bottom: 10),
                                  child: AppCard(
                                    child: Row(
                                      children: [
                                        Expanded(
                                          child: Column(
                                            crossAxisAlignment: CrossAxisAlignment.start,
                                            children: [
                                              Text(e.description, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
                                              const SizedBox(height: 6),
                                              StatusPill(e.status),
                                            ],
                                          ),
                                        ),
                                        Text(e.amount, style: const TextStyle(fontWeight: FontWeight.w700)),
                                      ],
                                    ),
                                  ),
                                ))
                            .toList(),
                      );
                    },
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _budgetCard(BudgetLine b) {
    final over = b.variance < 0;
    final util = (b.utilisation.clamp(0, 1)).toDouble();
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: AppCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(child: Text('${b.code}  ${b.name}', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700))),
                StatusPill(
                  over ? 'over ${b.variance.abs()}' : '${b.variance} left',
                  color: over ? BrandColors.danger : BrandColors.success,
                ),
              ],
            ),
            const SizedBox(height: 8),
            ClipRRect(
              borderRadius: BorderRadius.circular(8),
              child: LinearProgressIndicator(
                value: util,
                minHeight: 8,
                backgroundColor: BrandColors.surfaceMuted,
                color: over ? BrandColors.danger : BrandColors.secondary,
              ),
            ),
            const SizedBox(height: 6),
            Text('Actual ${b.actual} of ${b.budget}', style: const TextStyle(color: BrandColors.textMuted, fontSize: 12)),
          ],
        ),
      ),
    );
  }
}
