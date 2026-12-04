import assert from "node:assert/strict";
import { baton } from "@superaligned/baton/zod";
import { z } from "zod";

const flow = baton({ name: "read-document", secret: "x".repeat(32) });
const read = flow
  .step("read_doc")
  .description("Read a document.")
  .schema({ doc: z.string() })
  .func(({ doc }) => doc);

const args = z.object(read.schema).parse({ doc: "notes.md" });
const reply = await read(args);

assert.equal(reply.result, "notes.md");
assert.equal(read.schema.proof_token.parse(reply.proof_token), reply.proof_token);
