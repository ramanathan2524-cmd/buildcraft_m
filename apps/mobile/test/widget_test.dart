import 'package:flutter_test/flutter_test.dart';
import 'package:buildcraft_mobile/core/theme.dart';

// Full widget/integration tests boot BuildCraftApp with Supabase config via
// --dart-define and run on a Flutter runner in CI. This smoke test keeps the
// test target compiling. Run: flutter test
void main() {
  test('brand theme builds with BuildCraft colors', () {
    final theme = buildCraftTheme();
    expect(theme.useMaterial3, isTrue);
    expect(theme.scaffoldBackgroundColor, BrandColors.bgLight);
  });
}
