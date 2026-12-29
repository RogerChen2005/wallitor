# Wallitor development guidelines

## Reuse existing libraries

- For reusable functionality, check the standard library, framework APIs and project dependencies first. Prefer a maintained library over a hand-written implementation of a common feature.
- When adding a dependency, check its license, Windows support and impact on the shipped app. Enable only the features Wallitor needs.
- Keep Wallitor-specific behavior in the project. If a library cannot meet a concrete requirement, explain the gap in the PR and test the custom behavior.

## Registering CLI commands

Declare commands and arguments with `clap` in [agent/cli.rs](wallitor-gui/src-tauri/src/agent/cli.rs). Use `Action` for offline commands and `Command` for requests handled by the running app. The latter also defines the named pipe message. Implement the handler and add tests for its JSON response and error cases.

Let `clap` generate help and usage. Keep the desktop entry point independent of command names. Check the examples in both READMEs, [the agent guide](docs/agent.md) and [the bundled skill](skills/wallitor/SKILL.md) when the public interface changes.

## Packaging resources

Use the `bundle.resources` map in [installer.conf.json](wallitor-gui/src-tauri/installer.conf.json) for both NSIS and the portable ZIP. Map whole resource directories to preserve nested files. Keep drafts and private files outside those directories. In `skills/wallitor/templates/`, each top-level HTML file or project folder is a runnable example.
