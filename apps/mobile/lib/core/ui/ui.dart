import 'package:flutter/material.dart';
import '../theme.dart';
export 'workspace_bar.dart';

/// Shared, reusable UI primitives so every BuildCraft screen reads as one
/// system: status pills, the branded gradient header, async-state views, empty
/// states and section labels. Pure presentation — no data or routing.

// ── Status colours ──────────────────────────────────────────────────────────

/// Map a free-text status/priority to a semantic colour. Covers the vocab used
/// across tasks, RFIs, tickets, inspections, NCRs, equipment, etc.; anything
/// unknown falls back to a neutral slate so it still renders cleanly.
Color statusColor(String raw) {
  switch (raw.toLowerCase().trim()) {
    case 'done':
    case 'verified':
    case 'answered':
    case 'approved':
    case 'passed':
    case 'pass':
    case 'closed':
    case 'active':
    case 'resolved':
    case 'completed':
    case 'accepted':
    case 'low':
      return BrandColors.success;
    case 'in_progress':
    case 'in progress':
    case 'open':
    case 'submitted':
    case 'issued':
    case 'pending':
    case 'medium':
    case 'draft':
      return BrandColors.info;
    case 'waiting':
    case 'blocked':
    case 'on_hold':
    case 'overdue':
    case 'due_soon':
    case 'due soon':
    case 'high':
    case 'maintenance':
      return BrandColors.warning;
    case 'rejected':
    case 'failed':
    case 'fail':
    case 'cancelled':
    case 'canceled':
    case 'urgent':
    case 'breached':
    case 'escalating':
    case 'retired':
      return BrandColors.danger;
    default:
      return BrandColors.textMuted;
  }
}

/// A compact, colour-coded status chip. Tinted background + solid dot + label.
class StatusPill extends StatelessWidget {
  const StatusPill(this.label, {super.key, this.color, this.icon});
  final String label;
  final Color? color;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final c = color ?? statusColor(label);
    final raw = label.replaceAll('_', ' ').trim();
    final pretty = raw.isEmpty ? 'Unknown' : raw[0].toUpperCase() + raw.substring(1);
    return Container(
      constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width * .43),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(
        color: c.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(999),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (icon != null) ...[
            Icon(icon, size: 13, color: c),
            const SizedBox(width: 5)
          ] else ...[
            Container(width: 7, height: 7, decoration: BoxDecoration(color: c, shape: BoxShape.circle)),
            const SizedBox(width: 6),
          ],
          Flexible(
              child: Text(pretty,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                      color: Color.alphaBlend(Colors.black.withValues(alpha: .17), c),
                      fontWeight: FontWeight.w700,
                      fontSize: 12))),
        ],
      ),
    );
  }
}

// ── Branded gradient header ───────────────────────────────────────────────────

/// A rounded, deep-forest→teal gradient panel. Used as the home header and can
/// back any hero area. Children are laid out in a left-aligned column.
class GradientHeader extends StatelessWidget {
  const GradientHeader({super.key, required this.child, this.padding = const EdgeInsets.fromLTRB(20, 20, 20, 22)});
  final Widget child;
  final EdgeInsets padding;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: padding,
      decoration: BoxDecoration(
        gradient: brandGradient,
        borderRadius: const BorderRadius.vertical(bottom: Radius.circular(28)),
        boxShadow: [
          BoxShadow(
            color: BrandColors.primary.withValues(alpha: 0.25),
            blurRadius: 24,
            offset: const Offset(0, 10),
          ),
        ],
      ),
      child: child,
    );
  }
}

/// The BuildCraft logo mark: a rounded amber-accented tile with a wordmark.
class BrandLogo extends StatelessWidget {
  const BrandLogo({super.key, this.size = 44, this.showWordmark = true, this.onDark = false});
  final double size;
  final bool showWordmark;
  final bool onDark;

  @override
  Widget build(BuildContext context) {
    final mark = Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        color: onDark ? BrandColors.accent : BrandColors.primary,
        borderRadius: BorderRadius.circular(size * 0.28),
      ),
      child: Icon(Icons.architecture, color: onDark ? BrandColors.primary : BrandColors.accent, size: size * 0.6),
    );
    if (!showWordmark) return mark;
    final color = onDark ? Colors.white : BrandColors.primary;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        mark,
        const SizedBox(width: 12),
        Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('BuildCraft',
                style: TextStyle(
                    fontSize: size * 0.5, fontWeight: FontWeight.w800, color: color, letterSpacing: -0.4)),
          ],
        ),
      ],
    );
  }
}

// ── Detail header card ────────────────────────────────────────────────────────

/// The standard header for a detail screen: a card with a title, an optional
/// status pill, a muted subtitle, an optional chip row and any extra content.
class DetailHeaderCard extends StatelessWidget {
  const DetailHeaderCard({
    super.key,
    required this.title,
    this.subtitle,
    this.status,
    this.chips = const [],
    this.child,
  });
  final String title;
  final String? subtitle;
  final String? status;
  final List<Widget> chips;
  final Widget? child;

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(children: [
              Container(
                  width: 26,
                  height: 4,
                  decoration: BoxDecoration(color: BrandColors.accent, borderRadius: BorderRadius.circular(4))),
              const Spacer(),
              if (status != null) StatusPill(status!),
            ]),
            const SizedBox(height: 10),
            Text(title,
                style: Theme.of(context)
                    .textTheme
                    .headlineSmall
                    ?.copyWith(height: 1.19, letterSpacing: -.65, color: BrandColors.primary)),
            if (subtitle != null && subtitle!.isNotEmpty) ...[
              const SizedBox(height: 6),
              Text(subtitle!, style: const TextStyle(color: BrandColors.textMuted, fontSize: 14)),
            ],
            if (chips.isNotEmpty) ...[
              const SizedBox(height: 12),
              Wrap(spacing: 6, runSpacing: 6, children: chips),
            ],
            if (child != null) ...[const SizedBox(height: 14), child!],
          ],
        ),
      ),
    );
  }
}

/// A small label/value row for meta details inside a card.
class MetaRow extends StatelessWidget {
  const MetaRow(this.label, this.value, {super.key});
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 3),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Flexible(
              flex: 2,
              fit: FlexFit.tight,
              child: Text(label,
                  style:
                      const TextStyle(color: BrandColors.textMuted, fontSize: 13, fontWeight: FontWeight.w600))),
          Expanded(
              flex: 3,
              child: Text(value,
                  textAlign: TextAlign.end, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600))),
        ],
      ),
    );
  }
}

// ── Section label ─────────────────────────────────────────────────────────────

class SectionHeader extends StatelessWidget {
  const SectionHeader(this.title, {super.key, this.trailing});
  final String title;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 10, top: 4),
      child: Row(
        children: [
          Expanded(
            child: Text(title.toUpperCase(),
                style: const TextStyle(
                    fontSize: 12, fontWeight: FontWeight.w800, letterSpacing: 0.8, color: BrandColors.textMuted)),
          ),
          if (trailing != null) trailing!,
        ],
      ),
    );
  }
}

// ── A soft, bordered content card ─────────────────────────────────────────────

/// A padded surface panel matching the card theme — for content that isn't a
/// Material [Card] (e.g. tappable rows) but should share the look.
class AppCard extends StatelessWidget {
  const AppCard({super.key, required this.child, this.onTap, this.padding = const EdgeInsets.all(16)});
  final Widget child;
  final VoidCallback? onTap;
  final EdgeInsets padding;

  @override
  Widget build(BuildContext context) {
    return Card(
        clipBehavior: Clip.antiAlias,
        child: InkWell(onTap: onTap, child: Padding(padding: padding, child: child)));
  }
}

// ── Inline banner (success / error / info) ────────────────────────────────────

enum BannerKind { success, error, info, warning }

class InlineBanner extends StatelessWidget {
  const InlineBanner({super.key, required this.message, this.kind = BannerKind.info});
  final String message;
  final BannerKind kind;

  @override
  Widget build(BuildContext context) {
    final (color, icon) = switch (kind) {
      BannerKind.success => (BrandColors.success, Icons.check_circle),
      BannerKind.error => (BrandColors.danger, Icons.error_outline),
      BannerKind.warning => (BrandColors.warning, Icons.warning_amber_rounded),
      BannerKind.info => (BrandColors.info, Icons.info_outline),
    };
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(color: color.withValues(alpha: 0.10), borderRadius: BorderRadius.circular(14)),
      child: Row(
        children: [
          Icon(icon, color: color, size: 20),
          const SizedBox(width: 10),
          Expanded(child: Text(message, style: TextStyle(color: color, fontWeight: FontWeight.w600))),
        ],
      ),
    );
  }
}

// ── Empty / loading / error states ────────────────────────────────────────────

class EmptyState extends StatelessWidget {
  const EmptyState({super.key, required this.icon, required this.title, this.message, this.action});
  final IconData icon;
  final String title;
  final String? message;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.symmetric(horizontal: 28, vertical: 20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 72,
              height: 72,
              decoration: BoxDecoration(
                  color: const Color(0xffDDEDE3),
                  borderRadius: BorderRadius.circular(24),
                  border: Border.all(color: Colors.white, width: 3)),
              child: Icon(icon, size: 34, color: BrandColors.secondary),
            ),
            const SizedBox(height: 16),
            Text(title,
                textAlign: TextAlign.center, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
            if (message != null) ...[
              const SizedBox(height: 6),
              Text(message!, textAlign: TextAlign.center, style: const TextStyle(color: BrandColors.textMuted)),
            ],
            if (action != null) ...[const SizedBox(height: 18), action!],
          ],
        ),
      ),
    );
  }
}

class LoadingState extends StatelessWidget {
  const LoadingState({super.key, this.label});
  final String? label;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          const CircularProgressIndicator(),
          if (label != null) ...[
            const SizedBox(height: 14),
            Text(label!, style: const TextStyle(color: BrandColors.textMuted))
          ],
        ],
      ),
    );
  }
}

class ErrorStateView extends StatelessWidget {
  const ErrorStateView({super.key, required this.message, this.onRetry});
  final String message;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.symmetric(horizontal: 28, vertical: 20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.cloud_off, size: 40, color: BrandColors.textMuted),
            const SizedBox(height: 14),
            const Text('Something went wrong', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
            const SizedBox(height: 6),
            Text(friendlyError(message),
                textAlign: TextAlign.center, style: const TextStyle(color: BrandColors.textMuted)),
            if (onRetry != null) ...[
              const SizedBox(height: 18),
              OutlinedButton.icon(
                  onPressed: onRetry, icon: const Icon(Icons.refresh), label: const Text('Try again')),
            ],
          ],
        ),
      ),
    );
  }
}

String friendlyError(Object error) {
  final message = error.toString();
  if (message.contains('503')) return 'This service is temporarily unavailable. Please try again later.';
  if (message.contains('401')) return 'Your session has expired. Sign in again.';
  if (message.contains('403')) return 'You need permission to open this item.';
  if (message.contains('409')) return 'This record changed. Refresh it before trying again.';
  if (message.contains('402')) return 'This action is unavailable on the current plan.';
  if (message.contains('400')) return 'Check the required fields and try again.';
  if (message.contains('DioException') || message.contains('SocketException')) {
    return 'Could not reach your workspace. Check your connection and try again.';
  }
  return 'We couldn’t complete that request. Please try again.';
}

/// A label on the left, its value on the right.
class DetailRow extends StatelessWidget {
  const DetailRow(this.label, this.value, {super.key});
  final String label, value;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          SizedBox(width: 120, child: Text(label, style: const TextStyle(color: BrandColors.textMuted))),
          Expanded(child: Text(value)),
        ]),
      );
}
