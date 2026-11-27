import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';

class SafetyRepository {
  SafetyRepository(this._ref);
  final Ref _ref;

  Future<Map<String, dynamic>> report({
    required String projectId,
    required String title,
    String type = 'incident',
    String? description,
  }) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.post<Map<String, dynamic>>('/safety/incidents', body: {
      'projectId': projectId,
      'type': type,
      'title': title,
      if (description != null) 'description': description,
    });
    return res.data!['data'] as Map<String, dynamic>;
  }

  Future<List<Map<String, dynamic>>> emergencyContacts(String projectId) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/safety/emergency-contacts', query: {'projectId': projectId});
    return (res.data!['data'] as List).cast<Map<String, dynamic>>();
  }
}

final safetyRepositoryProvider = Provider((ref) => SafetyRepository(ref));
