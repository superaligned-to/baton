import assert from "node:assert/strict";
import { baton } from "@superaligned/baton";

assert.throws(() => import.meta.resolve("zod"), { code: "ERR_MODULE_NOT_FOUND" });

const flow = baton({ name: "edit-document", secret: "x".repeat(32) });
const read = flow
  .step("read_doc")
  .description("Read a document before editing it.")
  .func(({ doc }) => ({ doc }));
const edits = [];
const edit = flow
  .step("edit_doc", { from: { doc: read.output((result) => result.doc) } })
  .description("Edit the document that was read.")
  .func(({ doc }) => edits.push(doc));

const doc = "notes.md";
const { proof_token } = await read({ doc });

await assert.rejects(edit({ doc }), { name: "BatonError", code: "token_required" });
await assert.rejects(edit({ doc: "other.md", proof_token }), {
  name: "BatonError",
  code: "input_mismatch",
});
assert.deepEqual(edits, []);

await edit({ doc, proof_token });
assert.deepEqual(edits, [doc]);
