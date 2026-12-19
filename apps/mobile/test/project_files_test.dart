import 'package:flutter_test/flutter_test.dart';
import 'package:buildcraft_mobile/features/media/project_files.dart';

void main() {
  test('mobile file types and byte limits match the API', () {
    expect(checkedFileType('PLAN.PDF', 25 * 1024 * 1024), 'application/pdf');
    expect(checkedFileType('Photo.JpG', 15 * 1024 * 1024), 'image/jpeg');
    expect(() => checkedFileType('plan.pdf', 25 * 1024 * 1024 + 1),
        throwsFormatException);
    expect(() => checkedFileType('photo.png', 15 * 1024 * 1024 + 1),
        throwsFormatException);
    expect(() => checkedFileType('model.dwg', 12), throwsFormatException);
    expect(() => checkedFileType('photo.png', 0), throwsFormatException);
  });
}
