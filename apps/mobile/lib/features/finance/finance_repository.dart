import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';
import '../../core/selected_project.dart';

class BudgetLine {
  BudgetLine({required this.code, required this.name, required this.budget, required this.actual});
  final String code;
  final String name;
  final num budget;
  final num actual;
  num get variance => budget - actual;
  double get utilisation => budget == 0 ? (actual > 0 ? 1 : 0) : (actual / budget).toDouble();
  factory BudgetLine.fromJson(Map<String, dynamic> j) => BudgetLine(
        code: (j['code'] ?? '') as String,
        name: (j['name'] ?? '') as String,
        budget: num.tryParse('${j['budget']}') ?? 0,
        actual: num.tryParse('${j['actual']}') ?? 0,
      );
}

class Expense {
  Expense({required this.number, required this.description, required this.amount, required this.status});
  final String? number;
  final String description;
  final String amount;
  final String status;
  factory Expense.fromJson(Map<String, dynamic> j) => Expense(
        number: j['number']?.toString(),
        description: (j['description'] ?? '') as String,
        amount: j['amount']?.toString() ?? '',
        status: (j['status'] ?? 'draft') as String,
      );
}

class FinanceRepository {
  FinanceRepository(this._ref);
  final Ref _ref;

  Future<List<BudgetLine>> budgetVsActual(String projectId) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/finance/budget-vs-actual', query: {'projectId': projectId});
    return (res.data!['data'] as List).cast<Map<String, dynamic>>().map(BudgetLine.fromJson).toList();
  }

  Future<List<Expense>> expenses(String projectId) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/finance/expenses', query: {'projectId': projectId});
    return (res.data!['data'] as List).cast<Map<String, dynamic>>().map(Expense.fromJson).toList();
  }
}

final financeRepositoryProvider = Provider((ref) => FinanceRepository(ref));

final budgetVsActualProvider = FutureProvider<List<BudgetLine>>((ref) async {
  final projectId = ref.watch(selectedProjectIdProvider);
  if (projectId == null) return <BudgetLine>[];
  return ref.read(financeRepositoryProvider).budgetVsActual(projectId);
});

final expensesProvider = FutureProvider<List<Expense>>((ref) async {
  final projectId = ref.watch(selectedProjectIdProvider);
  if (projectId == null) return <Expense>[];
  return ref.read(financeRepositoryProvider).expenses(projectId);
});
