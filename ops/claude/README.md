# Claude Code host integration

This harness uses a separately installed Claude Code CLI. The npm build does
not install the CLI or manage its credentials. The Contabo reference build
used CLI version 2.1.335. Verify the launcher protocol on the target host
before switching versions.

The harness starts the launcher through noninteractive sudo as a dedicated
provider account. The launcher accepts exact session UUIDs, uses an approved
project root and invokes Claude in stream-JSON mode. It calls a separate
transcript helper as the provider account to list and read that account's
Claude sessions. The bundled launcher illustrates the Contabo default path
layout. Review and adapt its fixed paths for another host before installing.

Host configuration inputs, shown as placeholders:

| Setting | Value |
| --- | --- |
| `CLAUDE_PROJECTS_ROOT` | `<absolute dedicated shared projects root>` |
| `CLAUDE_LAUNCHER_PATH` | `<absolute root-owned launcher path>` |
| `CLAUDE_AGENT_USER` | `<dedicated provider service account>` |
| `CLAUDE_MODEL` | `<optional CLI model override>` |
| `CLAUDE_CHAT_REGISTRY` | `<optional private runtime registry path>` |

Use matching project roots and provider accounts in the service and launcher.
The current web picker uses the Contabo default project root; deployments
with a different root must align the picker before using chat creation.
Install the launcher and transcript helper as root-owned, non-writable
executables. Grant the harness account noninteractive permission to invoke
only the launcher as the dedicated provider account. Keep the provider's
authentication and transcripts outside the shared project tree. Use a
dedicated shared group for project and attachment access and set the project
root's setgid bit. Limit who can create or change paths in that tree. Use the
launcher permission mode `default` unless separately reviewed. Do not copy
an existing machine's sudoers rule, system config, CLI installation,
credentials, registry, transcripts or databases.

The Work inbox can display Claude jobs. The reviewed batch dispatcher remains
Codex-only because its admission check uses Codex's provider budget. Existing
exact-chat scopes also apply to Claude history. The Linux installer retains
its guard against replacing the Claude runtime with a build lacking it.

For a smoke check without provider calls, build with Node 24 and run
`node scripts/check-claude-integration.mjs`. Its mocked launcher and simulation mode
use disposable paths and do not authenticate with Claude Code.
