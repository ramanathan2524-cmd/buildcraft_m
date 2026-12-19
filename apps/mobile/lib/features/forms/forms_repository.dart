import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';

class FormFieldDef {
  FormFieldDef({
    required this.key,
    required this.label,
    required this.type,
    required this.required,
    required this.options,
  });
  final String key;
  final String label;
  final String type;
  final bool required;
  final List<String> options;
  factory FormFieldDef.fromJson(Map<String, dynamic> j) => FormFieldDef(
        key: (j['key'] ?? '') as String,
        label: (j['label'] ?? '') as String,
        type: (j['type'] ?? 'text') as String,
        required: (j['required'] ?? false) as bool,
        options: ((j['options'] ?? const []) as List).map((e) => e.toString()).toList(),
      );
}

class FormTemplate {
  FormTemplate({
    required this.id,
    required this.code,
    required this.title,
    required this.description,
    required this.status,
    required this.fields,
  });
  final String id;
  final String? code;
  final String title;
  final String? description;
  final String status;
  final List<FormFieldDef> fields;
  factory FormTemplate.fromJson(Map<String, dynamic> j) => FormTemplate(
        id: j['id'] as String,
        code: j['code'] as String?,
        title: (j['title'] ?? '') as String,
        description: j['description'] as String?,
        status: (j['status'] ?? 'draft') as String,
        fields: ((j['fields'] ?? const []) as List).cast<Map<String, dynamic>>().map(FormFieldDef.fromJson).toList(),
      );
}

class FormsRepository {
  FormsRepository(this._ref);
  final Ref _ref;

  Future<List<FormTemplate>> list() async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/forms');
    return (res.data!['data'] as List).cast<Map<String, dynamic>>().map(FormTemplate.fromJson).toList();
  }

  Future<FormTemplate> get(String id) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/forms/$id');
    return FormTemplate.fromJson(res.data!['data'] as Map<String, dynamic>);
  }

  Future<void> submit(String id, Map<String, dynamic> data) async {
    final api = _ref.read(apiClientProvider);
    await api.post<Map<String, dynamic>>('/forms/$id/submissions', body: {'data': data});
  }
}

final formsRepositoryProvider = Provider((ref) => FormsRepository(ref));
final formsProvider = FutureProvider<List<FormTemplate>>((ref) async => ref.read(formsRepositoryProvider).list());
final formDetailProvider =
    FutureProvider.family<FormTemplate, String>((ref, id) async => ref.read(formsRepositoryProvider).get(id));
