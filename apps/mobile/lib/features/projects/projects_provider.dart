import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';

class Project {
  Project({required this.id, required this.name});
  final String id;
  final String name;
  factory Project.fromJson(Map<String, dynamic> j) =>
      Project(id: j['id'] as String, name: j['name'] as String);
}

/// The projects the signed-in user is a member of (GET /projects/mine, scoped by
/// project membership — the right view for a field worker, who should see their
/// assignments rather than the whole org portfolio). Needs project:read; returns
/// an empty list on 403 so roles without that permission still get a usable
/// screen.
final projectsProvider = FutureProvider<List<Project>>((ref) async {
  final api = ref.read(apiClientProvider);
  try {
    final res = await api.get<Map<String, dynamic>>('/projects/mine');
    return ((res.data!['data'] as List).cast<Map<String, dynamic>>()).map(Project.fromJson).toList();
  } on DioException catch (e) {
    if (e.response?.statusCode == 403) return <Project>[];
    rethrow;
  }
});
