---
status: accepted
---
# Each plugin is a skill; agents hold only the generic tools

## Decision
Owner, 2026-12-07. An agent holds only `list_tools`, `describe_tool`, `call_tool` and `read_skill`. Every other OpenHut tool, ask tools included, lives in its plugin's `openhut-<plugin>` skill, built by the main server when the agent calls `read_skill`, never shipped as files, so it is current after every release, on every computer and in every harness. The skill holds the plugin's static guidance and each tool's name and full description, but no schema. The agent reads the skill, gets the inputs from `describe_tool`, and runs the tool with `call_tool`. SOUL.md keeps only per-agent text plus a skill index (name, one line, tool names). The `speak-like-a-human` skill is gone. `post_message` is no longer a local tool: the server posts to Slack, Telegram and Discord itself.

## Context
Content Warden posted a PR preview on htmlpreview.github.io instead of using `publish_artifact`. Every turn carried about 5,000 characters of plugin guidance and 30 tool definitions, and the guidance for a feature was rarely the part that mattered.

## Why
Guidance loads only when it's needed. Serving skills from the server instead of the runtime image keeps them current and the same for every agent. Connected-app tools were already reached through `call_tool`, so all tools are now found the same way. A tool inside a skill can change without restarting agents.

## Consequences
Each OpenHut call can take one more step (`describe_tool`). A model can skip loading a skill, for example write a card without `openhut-cards`, so skill descriptions say "Load before…" or "Use before…". Plugins declare `skill: { description, guide }`; `test/core/skills.test.ts` fails when a plugin with tools has no skill. Editing a built-in skill means editing its plugin; a server-side override store waits until someone needs edits without a release.
