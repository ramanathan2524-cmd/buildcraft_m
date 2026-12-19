import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';
import '../../core/selected_project.dart';
import '../../core/ui/ui.dart';
import '../common/project_picker.dart';
import '../org/org_providers.dart';
import 'projects_provider.dart';

class ProjectSetupScreen extends ConsumerStatefulWidget {
  const ProjectSetupScreen({super.key, required this.invite});
  final bool invite;
  @override
  ConsumerState<ProjectSetupScreen> createState() => _SetupState();
}

class _SetupState extends ConsumerState<ProjectSetupScreen> {
  static const roles = {
    'Worker': 'Field tasks, attendance, drawings and site reports.',
    'SiteEngineer':
        'Includes finance, proposals and leave approvals across the firm.',
    'Client':
        'New client memberships see assigned projects and can sign off handovers.',
  };
  static const types = [
    'architectural',
    'interior',
    'residential',
    'commercial',
    'industrial',
    'infrastructure',
    'renovation'
  ];
  String role = 'Worker', type = 'architectural';
  final input = TextEditingController();
  bool busy = false;
  String? error, token;
  @override
  void dispose() {
    input.dispose();
    super.dispose();
  }

  Future<void> submit(String? projectId) async {
    final value = input.text.trim();
    if (widget.invite
        ? !RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(value)
        : value.length < 2) {
      setState(() => error = widget.invite
          ? 'Enter a valid email.'
          : 'Enter a name of at least two characters.');
      return;
    }
    if (widget.invite && projectId == null) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final api = ref.read(apiClientProvider);
      final response = await api.post<Map<String, dynamic>>(
          widget.invite ? '/invitations' : '/projects',
          body: widget.invite
              ? {'email': value, 'roleKey': role, 'projectId': projectId}
              : {'name': value, 'type': type});
      if (!mounted) return;
      final data = response.data!['data'] as Map<String, dynamic>;
      if (widget.invite) {
        setState(() => token = data['token'] as String);
      } else {
        ref.invalidate(projectsProvider);
        ref.read(selectedProjectIdProvider.notifier).state =
            data['id'] as String;
        Navigator.pop(context);
      }
    } catch (e) {
      if (mounted) {
        setState(() => error =
            e is DioException && e.response?.statusCode == 402
                ? 'Check the project limit on your subscription.'
                : 'Could not save. Check the details and try again.');
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final invite = widget.invite;
    final projectId = ref.watch(selectedProjectIdProvider);
    final permitted =
        canUse(ref, invite ? 'membership:administer' : 'project:create');
    final assigned = invite &&
        (ref
                .watch(projectsProvider)
                .valueOrNull
                ?.any((p) => p.id == projectId) ??
            false);
    return Scaffold(
        appBar:
            WorkspaceBar(section:'Project delivery', title: Text(invite ? 'Invite to project' : 'New project')),
        body: ListView(padding: const EdgeInsets.all(20), children: [
          if (token != null) ...[
            const Icon(Icons.check_circle_outline, size: 48),
            const SizedBox(height: 18),
            Text('Invitation created',
                style: Theme.of(context).textTheme.headlineSmall),
            const SizedBox(height: 12),
            Text(
                'Share this one-time token privately with ${input.text.trim()}. No email was sent. They need to sign in with this address and enter the token.'),
            const SizedBox(height: 16),
            AppCard(child: SelectableText(token!)),
            const SizedBox(height: 16),
            FilledButton(
                onPressed: () => Navigator.pop(context),
                child: const Text('Done')),
          ] else ...[
            if (invite) const ProjectPicker(),
            TextField(
                controller: input,
                enabled: !busy,
                maxLength: invite ? 254 : 200,
                keyboardType:
                    invite ? TextInputType.emailAddress : TextInputType.text,
                decoration: InputDecoration(
                    labelText: invite ? 'Email' : 'Project name',
                    prefixIcon:
                        Icon(invite ? Icons.mail_outline : Icons.apartment))),
            DropdownButtonFormField<String>(
                isExpanded: true,
                initialValue: invite ? role : type,
                decoration: InputDecoration(
                    labelText: invite ? 'Firm role' : 'Project type'),
                items: [
                  for (final k in invite ? roles.keys : types)
                    DropdownMenuItem(
                        value: k,
                        child: Text(k == 'SiteEngineer'
                            ? 'Site Engineer'
                            : k[0].toUpperCase() + k.substring(1)))
                ],
                onChanged: busy
                    ? null
                    : (v) => setState(() {
                          if (invite) {
                            role = v!;
                          } else {
                            type = v!;
                          }
                        })),
            const SizedBox(height: 18),
            if (invite)
              InlineBanner(message: roles[role]!, kind: BannerKind.info),
            if (error != null)
              InlineBanner(message: error!, kind: BannerKind.error),
            const SizedBox(height: 18),
            FilledButton(
                onPressed: busy || !permitted || (invite && !assigned)
                    ? null
                    : () => submit(projectId),
                child: Text(busy
                    ? 'Saving…'
                    : invite
                        ? 'Create invitation'
                        : 'Create project')),
          ]
        ]));
  }
}
