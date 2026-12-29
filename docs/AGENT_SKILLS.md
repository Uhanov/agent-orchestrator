# Optional Agent Skills integration

The orchestrator can use a reviewed local copy of [Uhanov/agent-skills](https://github.com/Uhanov/agent-skills) in `tools/agent-skills`. The library stays independent. No download, installation, script execution or selection call is required.

- Native project skills in tracked `.agents/skills/<id>/SKILL.md` take precedence for the same ID. The Developer receives a native name and path. Provider-side discovery and loading depend on the client.
- The fallback reads version 1 of `registry/skills.json` and ranks keywords against the goal, task and known paths. It supplies matching entrypoints and up to two relevant linked `references/<name>.md` files per skill. It ignores missing, invalid, oversized or redirected files. Discovery supports tracked files and a checked-out library submodule. Explicit enablement also allows a reviewed local registry installation outside the Git index under the same directory.
- Only Developer receives specialist guidance. Owner instructions, sandbox, role and verification obligations take precedence. No separate library activation step is required. Set `"skills": false` to disable orchestrator selection or `"skills": {"enabled": true, "maxSkills": 2, "maxBytes": 12000}` to customize the default count and byte caps. Native name hints count toward the cap. Provider-managed context is outside this accounting.

The initial summary records selection. Per-call records contain supplied IDs, sources, byte counts, hashes and reference names. An adapter may report `skillsUsed` as an array of IDs in its response envelope. Structured `skill.used` events with an ID are also recognized if emitted by the CLI. Only supplied IDs are credited. Missing confirmation is displayed as unconfirmed. No provider support for these optional signals is assumed.

Keep the local library trusted and stable during runs. Selection does not pin library revisions or prove that instructions influenced the resulting code.
