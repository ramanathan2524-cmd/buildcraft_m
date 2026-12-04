import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';

/// A supplier in the organization's vendor directory.
class Vendor {
  Vendor({required this.id, required this.name, required this.status});
  final String id;
  final String name;
  final String status;
  factory Vendor.fromJson(Map<String, dynamic> j) =>
      Vendor(id: j['id'] as String, name: j['name'] as String, status: j['status'] as String? ?? 'active');
}

/// Vendors the user can see (GET /vendors needs vendor:read). Returns an empty
/// list on 403 so a role without that permission still gets a usable screen.
final vendorsProvider = FutureProvider<List<Vendor>>((ref) async {
  final api = ref.read(apiClientProvider);
  try {
    final res = await api.get<Map<String, dynamic>>('/vendors');
    return (res.data!['data'] as List).cast<Map<String, dynamic>>().map(Vendor.fromJson).toList();
  } on DioException catch (e) {
    if (e.response?.statusCode == 403) return <Vendor>[];
    rethrow;
  }
});
