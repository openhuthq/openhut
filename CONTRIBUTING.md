# Contributing to OpenHut

Search existing issues first. For a bug, include the smallest example that reproduces it. For a feature, describe what you're trying to do and where you get stuck.

Before posting, remove passwords, tokens, API keys, private messages and personal details from examples, logs and screenshots. For suspected vulnerabilities, follow [the private reporting instructions](SECURITY.md).

## Send a pull request

Keep each change focused. Explain what it fixes, how to try it and which checks you ran. Add a regression test for a bug fix when possible.

For code changes, use Node.js 22.18 or later and run these commands from the repository root.

```sh
npm ci
npm run typecheck
npm test
```
