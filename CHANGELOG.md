# Changelog

## Unreleased

- Accept dots in step and namespace names, such as `source.capture`. Flow names still cannot contain dots. Mermaid output replaces dots in node ids so diagrams stay valid.
- In MCP mode, add `proof_token` and `next` to the handler's `structuredContent` when it returns one, so clients that read `structuredContent` see the proof. The text reply is unchanged.

## 0.2.3 - 2026-12-04

- Listing workflows no longer prevents a workflow from adding more steps.
- Support Node 22.0 and later. Test the packed core and optional Zod adapter on the minimum version.

## 0.2.2 - 2026-12-04

- Shorten the README to the read-before-edit example and move the API reference to its own page.

## 0.2.1 - 2026-12-04

- List a branch target only once in the `next` array when both outcomes lead to the same tool.
- Reject comments during lint and replace the TypeScript suppression directives with type assertions.
- Remove the logo and workflow illustration. The README no longer needs images from GitHub.

## 0.2.0 - 2026-10-28

- Add challenges. `challenge()` locks a tool until the agent calls a tool, completes a flow, or an application check passes. Attach one to a step with `withChallenge()`, or wrap any handler with `.func()`.
- A step with challenges accepts proof from other flows in its `proof_token` array.
- Add the `challenge_required` error code and the `Tool`, `FlowRef`, `Challenge`, `ChallengeConfig` and `Locked` types.
- Support Node 22.9 and later.

## 0.1.0 - 2026-10-23

- Initial release.
