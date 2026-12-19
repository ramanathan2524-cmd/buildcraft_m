import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../theme.dart';

/// Keep the section visible even on deeply nested records.
class WorkspaceBar extends StatelessWidget implements PreferredSizeWidget {
  const WorkspaceBar({super.key, required this.section, required this.title, this.actions});
  final String section;
  final Widget title;
  final List<Widget>? actions;
  @override
  Size get preferredSize => const Size.fromHeight(84);

  @override
  Widget build(BuildContext context) {
    final back = Navigator.of(context).canPop();
    return AppBar(
      systemOverlayStyle: SystemUiOverlayStyle.dark,
      backgroundColor: BrandColors.bgLight,
      foregroundColor: BrandColors.primary,
      toolbarHeight: 84,
      titleSpacing: back ? 6 : 20,
      leadingWidth: 64,
      leading: back
          ? Padding(
              padding: const EdgeInsets.only(left: 14),
              child: Center(
                  child: IconButton.filled(
                style: IconButton.styleFrom(
                    backgroundColor: Colors.white,
                    foregroundColor: BrandColors.primary,
                    side: const BorderSide(color: BrandColors.border)),
                tooltip: MaterialLocalizations.of(context).backButtonTooltip,
                icon: const Icon(Icons.arrow_back_rounded, size: 22),
                onPressed: () => Navigator.maybePop(context),
              )))
          : null,
      title: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
        Row(children: [
          Container(width: 14, height: 3, color: BrandColors.accent),
          const SizedBox(width: 7),
          Expanded(
              child: Text(section.toUpperCase(),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                      fontFamily: 'Plus Jakarta Sans',
                      color: BrandColors.secondaryDark,
                      fontSize: 10,
                      letterSpacing: 1.55,
                      fontWeight: FontWeight.w800)))
        ]),
        const SizedBox(height: 4),
        DefaultTextStyle(
            style:
                Theme.of(context).textTheme.titleLarge!.copyWith(color: BrandColors.primary, letterSpacing: -.6),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            child: title),
      ]),
      actions: actions == null ? null : [...actions!, const SizedBox(width: 8)],
    );
  }
}
