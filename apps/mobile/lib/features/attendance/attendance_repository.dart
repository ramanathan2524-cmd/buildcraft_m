import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';

class AttendanceRepository {
  AttendanceRepository(this._ref);
  final Ref _ref;

  Future<Map<String, dynamic>> checkIn({
    required String projectId,
    String? siteId,
    double? lat,
    double? lng,
    bool gpsException = false,
    String? exceptionReason,
  }) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.post<Map<String, dynamic>>('/attendance/check-in', body: {
      'projectId': projectId,
      if (siteId != null) 'siteId': siteId,
      if (lat != null) 'lat': lat,
      if (lng != null) 'lng': lng,
      if (gpsException) 'gpsException': true,
      if (exceptionReason != null) 'exceptionReason': exceptionReason,
    });
    return res.data!['data'] as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> checkOut({required String projectId, double? lat, double? lng}) async {
    final api = _ref.read(apiClientProvider);
    final res = await api.post<Map<String, dynamic>>('/attendance/check-out', body: {
      'projectId': projectId,
      if (lat != null) 'lat': lat,
      if (lng != null) 'lng': lng,
    });
    return res.data!['data'] as Map<String, dynamic>;
  }

  Future<List<Map<String, dynamic>>> mine() async {
    final api = _ref.read(apiClientProvider);
    final res = await api.get<Map<String, dynamic>>('/attendance/me');
    return (res.data!['data'] as List).cast<Map<String, dynamic>>();
  }
}

final attendanceRepositoryProvider = Provider((ref) => AttendanceRepository(ref));
