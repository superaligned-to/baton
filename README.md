# baton

Baton is a TypeScript library that stops an agent from calling tools out of order. You wrap your existing handlers and declare which calls must finish first. For example, an edit can require a signed token from a read of the same file. Without that token, the edit handler never runs.

## Install

Requires **Node 22+**. Available on [npm](https://www.npmjs.com/package/@superaligned/baton).

```sh
npm install @superaligned/baton
```

Set a signing secret (at least 32 bytes, shared across processes serving the same flow):

```sh
export BATON_SECRET="$(openssl rand -base64 32)"
```

## Quick start

Start with an existing `notes.md` file. After the read handler returns, Baton signs the path and includes a `proof_token` in the reply. Before calling the edit handler, Baton uses `from` to check that the requested path matches the signed path. Neither handler needs MCP or Zod.

```ts
import { readFile, writeFile } from "node:fs/promises";
import { baton } from "@superaligned/baton";

const flow = baton({ name: "edit-document", secret: process.env.BATON_SECRET ?? "" });

const read = flow
  .step("read_doc")
  .description("Read a document before editing it.")
  .func(async ({ doc }: { doc: string }) => ({
    doc,
    text: await readFile(doc, "utf8"),
  }));

const edit = flow
  .step("edit_doc", { from: { doc: read.output((result) => result.doc) } })
  .description("Edit the document that was read.")
  .func(async ({ doc, text }: { doc: string; text: string }) => {
    await writeFile(doc, text);

    return { doc, text };
  });

const opened = await read({ doc: "notes.md" });

await edit({
  doc: "notes.md",
  text: `${opened.result.text}\nUpdated.\n`,
  proof_token: opened.proof_token,
});
```

Calling `edit` without proof, or with a different `doc`, rejects with `BatonError` before `writeFile` runs. The proof binds the path; it does not detect changes to the file between the read and the edit.

## Limits

- Proof records a completed handler call; your handler decides what counts as success and prevents duplicate side effects.
- Tokens can be replayed until expiry; issuing a new token does not revoke old ones.
- Anyone with the token can read its linked values. Keep secrets out of them.
- Proof-based challenges accept any valid unexpired token from any caller; use `.check()` with server-supplied `extra` context for per-caller enforcement.

See the [API reference](https://github.com/superaligned-to/baton/blob/main/docs/reference.md) for branching, MCP tools, challenges, and token refresh.

## Versioning

During `0.x`, breaking changes bump the minor version and compatible fixes bump the patch. From `1.0.0`, releases follow [SemVer](https://semver.org/). See [CHANGELOG.md](https://github.com/superaligned-to/baton/blob/main/CHANGELOG.md).

[MIT license](LICENSE) · [Agent instructions](https://github.com/superaligned-to/baton/blob/main/AGENTS.md) · [Docs index](https://github.com/superaligned-to/baton/blob/main/llms.txt) · [Report a bug](https://github.com/superaligned-to/baton/issues)
