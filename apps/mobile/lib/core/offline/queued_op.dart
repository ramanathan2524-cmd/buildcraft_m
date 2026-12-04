/// One mutation the app has accepted from the user but may not yet have
/// confirmed with the server. It carries a stable [clientOpId] (a UUID) that is
/// sent as the `Idempotency-Key` on every replay, so re-sending after an
/// ambiguous failure never creates a duplicate — the server dedupes it via
/// `sync_operations`, and `/sync/reconcile` resolves whether it landed.
enum OpState { pending, applied, rejected }

class QueuedOp {
  QueuedOp({
    required this.clientOpId,
    required this.method,
    required this.path,
    required this.resourceType,
    required this.createdAt,
    this.body,
    this.headers,
    this.label,
    this.attempts = 0,
    this.lastError,
    this.state = OpState.pending,
    this.resourceId,
  });

  final String clientOpId;
  final String method; // POST | PATCH | DELETE
  final String path; // e.g. /safety/incidents
  final String resourceType; // UI label family: 'safety', 'issue', 'task'
  final DateTime createdAt;
  final Map<String, dynamic>? body;
  final Map<String, String>? headers;
  final String? label; // human summary for the queue UI, e.g. the title

  int attempts;
  String? lastError;
  OpState state;
  String? resourceId; // server-assigned id, once applied

  QueuedOp copyWith({
    int? attempts,
    String? lastError,
    OpState? state,
    String? resourceId,
  }) =>
      QueuedOp(
        clientOpId: clientOpId,
        method: method,
        path: path,
        resourceType: resourceType,
        createdAt: createdAt,
        body: body,
        headers: headers,
        label: label,
        attempts: attempts ?? this.attempts,
        lastError: lastError ?? this.lastError,
        state: state ?? this.state,
        resourceId: resourceId ?? this.resourceId,
      );

  Map<String, dynamic> toJson() => {
        'clientOpId': clientOpId,
        'method': method,
        'path': path,
        'resourceType': resourceType,
        'createdAt': createdAt.toIso8601String(),
        if (body != null) 'body': body,
        if (headers != null) 'headers': headers,
        if (label != null) 'label': label,
        'attempts': attempts,
        if (lastError != null) 'lastError': lastError,
        'state': state.name,
        if (resourceId != null) 'resourceId': resourceId,
      };

  factory QueuedOp.fromJson(Map<String, dynamic> j) => QueuedOp(
        clientOpId: j['clientOpId'] as String,
        method: j['method'] as String,
        path: j['path'] as String,
        resourceType: j['resourceType'] as String,
        createdAt: DateTime.parse(j['createdAt'] as String),
        body: (j['body'] as Map?)?.cast<String, dynamic>(),
        headers: (j['headers'] as Map?)?.cast<String, String>(),
        label: j['label'] as String?,
        attempts: (j['attempts'] as num?)?.toInt() ?? 0,
        lastError: j['lastError'] as String?,
        state: OpState.values.firstWhere(
          (s) => s.name == j['state'],
          orElse: () => OpState.pending,
        ),
        resourceId: j['resourceId'] as String?,
      );
}
