import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'env.dart';
import 'supabase_client.dart';
import '../features/org/active_org.dart';

/// A thin Dio wrapper for the BuildCraft API. Repositories use this — never the
/// UI widgets directly. Attaches the Supabase access token and the active
/// organization (X-Org-Id) to every request.
class ApiClient {
  ApiClient(this._ref)
      : _dio = Dio(BaseOptions(
          baseUrl: '${Env.apiBaseUrl}/api/v1',
          connectTimeout: const Duration(seconds: 15),
          receiveTimeout: const Duration(seconds: 30),
          headers: {'content-type': 'application/json'},
        )) {
    _dio.interceptors.add(InterceptorsWrapper(onRequest: _onRequest));
  }

  final Ref _ref;
  final Dio _dio;

  Future<void> _onRequest(RequestOptions options, RequestInterceptorHandler handler) async {
    final token = Env.configured ? supabase.auth.currentSession?.accessToken : null;
    if (token != null) options.headers['authorization'] = 'Bearer $token';
    final orgId = _ref.read(activeOrgIdProvider);
    if (orgId != null) options.headers['x-org-id'] = orgId;
    handler.next(options);
  }

  Future<Response<T>> get<T>(String path, {Map<String, dynamic>? query}) =>
      _dio.get<T>(path, queryParameters: query);

  Future<Response<T>> post<T>(String path, {Object? body, Map<String, String>? headers}) =>
      _dio.post<T>(path, data: body, options: Options(headers: headers));

  Future<Response<T>> patch<T>(String path, {Object? body, Map<String, String>? headers}) =>
      _dio.patch<T>(path, data: body, options: Options(headers: headers));

  Future<Response<T>> put<T>(String path, {Object? body, Map<String, String>? headers}) =>
      _dio.put<T>(path, data: body, options: Options(headers: headers));

  Future<Response<T>> delete<T>(String path, {Map<String, String>? headers}) =>
      _dio.delete<T>(path, options: Options(headers: headers));
}

final apiClientProvider = Provider<ApiClient>((ref) => ApiClient(ref));
