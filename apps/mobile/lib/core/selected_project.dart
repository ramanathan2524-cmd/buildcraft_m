import 'package:flutter_riverpod/flutter_riverpod.dart';

/// The project currently in focus across the document/quality screens (issues,
/// RFIs, drawings, submittals, NCRs). Shared so switching project in one screen
/// is remembered when navigating to another.
final selectedProjectIdProvider = StateProvider<String?>((ref) => null);
