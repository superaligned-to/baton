# Baton reference

## API

### Flow options

| Option | Default | Use |
| --- | --- | --- |
| `name` | Required | Flow identity carried in tokens |
| `secret` | Required | HMAC key of at least 32 bytes |
| `mcp` | `false` | Return MCP results and text refusals |
| `namespace` | None | Prefix meta-tool names (`baton_<namespace>_*`). May contain dots |
| `grace` | `86400`s | Refresh window after token expiry |

Define all steps and branches before calling tools. Steps without prerequisites start a run; rerunning an earlier step clears downstream evidence. Parallel branches share a starting token and rejoin by passing a `proof_token` array.

### Step options

| Option | Default | Use |
| --- | --- | --- |
| `from` | None | Declare prerequisites and bind inputs to `step.output(selector)` |
| `ttl` | `900`s | Evidence lifetime |
| `locked` | `true` with prerequisites | Refuse calls without valid evidence (`false` returns a `warning` instead) |

- `.dependsOn(first, ...others)` requires prerequisite steps without binding inputs.
- `.branch({ when, pass, fail })` routes the next permitted call from the handler result.
- Plain replies contain `result`, `proof_token`, and `next`. Refusals throw `BatonError` with a `code`.

## MCP

Set `mcp: true` to return MCP results with proof and `Next:` guidance. When the handler result has `structuredContent`, Baton also adds `proof_token` and `next` to it. Step names may contain dots (`source.capture`); flow names may not. Use `@superaligned/baton` if your server owns its JSON Schemas (add an optional `proof_token: string | string[]` field and register `flow.status`, `flow.list`, `flow.refresh` manually), or `@superaligned/baton/zod` for automatic Zod 4 schema wiring and `flow.metaTools()`:

```ts
import { writeFile } from "node:fs/promises";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { baton } from "@superaligned/baton/zod";
import { z } from "zod";

export function registerDocumentTools(server: McpServer) {
  const flow = baton({
    name: "publish-document",
    secret: process.env.BATON_SECRET ?? "",
    mcp: true,
  });

  const check = flow
    .step("check_doc")
    .description("Check that the document starts with a Markdown heading.")
    .schema({ text: z.string() })
    .func(({ text }) => ({
      content: [{ type: "text" as const, text: "Document checked." }],
      structuredContent: { text, passed: text.startsWith("# ") },
    }));

  const publish = flow
    .step("publish_doc", {
      from: { text: check.output((result) => result.structuredContent.text) },
    })
    .description("Publish the exact text that passed its check.")
    .schema({ text: z.string() })
    .func(async ({ text }) => {
      await writeFile("published.md", text);

      return { content: [{ type: "text" as const, text: "Document published." }] };
    });

  check.branch({
    when: (result) => result.structuredContent.passed,
    pass: publish,
    fail: check,
  });

  for (const tool of [check, publish, ...flow.metaTools()]) {
    server.registerTool(
      tool.name,
      { description: tool.description, inputSchema: tool.schema },
      tool.func,
    );
  }
}
```

An `isError: true` handler result produces no completion evidence; refusals return `isError: true` with `code: message` text.

### Meta tools and workflow catalog

| Core | MCP tool | Returns |
| --- | --- | --- |
| `flow.status` | `baton_status` | Completions, evidence, next inputs, remaining lifetime |
| `flow.list` | `baton_list` | Tool graph and entry tools (requires token) |
| `flow.refresh` | `baton_refresh` | Renewed token within `grace` |
| `flow.graph` | `baton_workflows` | Registered workflows or one graph as JSON / Mermaid (no token) |

## Challenges

A challenge locks a step (`.withChallenge(c)`) or plain handler (`c.func(fn)`) until the agent calls a tool, completes another flow, or satisfies an async `.check()` predicate. Baton stays stateless: tokens from other flows are passed in the same `proof_token` array and verified against their originating flow.

```ts
import { baton, challenge } from "@superaligned/baton";

const handbook = baton({ name: "handbook", secret: process.env.BATON_SECRET ?? "", mcp: true });
const readRules = handbook
  .step("read_rules")
  .description("Read the writing rules.")
  .func(async () => ({ content: [{ type: "text" as const, text: "Write plainly." }] }));

const rulesRead = challenge({ name: "read-rules", mcp: true }).call(readRules);
const freezeOver = challenge({
  name: "release-freeze",
  description: "wait until the release freeze ends",
  mcp: true,
}).check(async () => !isFrozen());

const publish = publishing
  .step("publish_doc", { from: { text: check.output((r) => r.structuredContent.text) } })
  .withChallenge(rulesRead)
  .withChallenge(freezeOver)
  .func(publishHandler);
```

| Call | Use |
| --- | --- |
| `challenge({ name, description?, mcp? })` | Start a challenge (`description` overrides refusal wording) |
| `.call(tool)` | Require calling `tool` (solved by its proof token, or by `.check()`) |
| `.follow(flow, end)` | Require completing `flow` through step `end` |
| `.check(fn)` | Async `(args, extra) => boolean` predicate run on every call |
| `.func(fn)` | Lock a plain handler; `.lets(name)` reports tools allowed while locked |
| `step.withChallenge(c)` | Lock a step before its own proof checks (must target a different flow) |

## Calling gated tools

1. Call an entry tool and pass its `proof_token` unchanged to the tool named in `Next:`.
2. For parallel branches or cross-flow challenges, pass all relevant tokens together as a `proof_token` array.
3. On `challenge_required`, satisfy the refusal instruction and retry. Call `baton_status` only if `Next:` is insufficient.
