import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { RequestHandlerExtra } from "@modelcontextprotocol/sdk/shared/protocol.js";
import type {
  CallToolResult,
  ServerNotification,
  ServerRequest,
} from "@modelcontextprotocol/sdk/types.js";
import { expectTypeOf } from "vitest";
import { z } from "zod";
import { challenge, baton as plain, type TextResult } from "../src/index.ts";
import { baton } from "../src/zod.ts";

const secret = "dev-only-secret-of-at-least-32-bytes";

const reply = <T extends Record<string, unknown>>(value: T) => ({
  structuredContent: value,
  content: [{ type: "text" as const, text: JSON.stringify(value) }],
});

const flow = baton({ name: "types", secret, mcp: true });

const source = flow
  .step("source")
  .description("Produce a document and count")
  .schema({ doc: z.string() })
  .func(({ doc }) => reply({ doc, count: 1 }));

const count = source.output((result) => {
  expectTypeOf(result.structuredContent).not.toHaveProperty("missing");
  return result.structuredContent.count;
});
expectTypeOf<() => Date>().not.toExtend<Parameters<typeof source.output<Date>>[0]>();

const target = flow
  .step("target", { locked: true, from: { count } })
  .description("Use the count")
  .schema({ count: z.number() })
  .func(async ({ count }) => reply({ doubled: count * 2 }));

const countShape = { count: z.number() };
const doc = source.output((result) => result.structuredContent.doc);
const badField = flow.step("bad-field", { from: { missing: count } });
const badType = flow.step("bad-type", { from: { count: doc } });

expectTypeOf(countShape).not.toExtend<Parameters<typeof badField.schema<typeof countShape>>[0]>();
expectTypeOf(countShape).not.toExtend<Parameters<typeof badType.schema<typeof countShape>>[0]>();

const numeric = flow.step("bad-handler").description("Numeric input").schema(countShape);
const stringHandler = ({ count }: { count: string }) => reply({ count });
expectTypeOf(stringHandler).not.toExtend<Parameters<typeof numeric.func>[0]>();

expectTypeOf(flow.step("no-schema").description("Needs schema").func).toBeNever();
expectTypeOf(flow.step("no-description").schema({}).func).toBeNever();

const bind = () => reply({});
const locked = flow
  .step("no-dependency", { locked: true })
  .description("Needs a prerequisite")
  .schema({});
const emptyFrom = flow
  .step("empty-from", { locked: true, from: {} })
  .description("Empty links")
  .schema({});
const dynamic: { locked: boolean } = { locked: Math.random() > 0.5 };
const maybeLocked = flow.step("dynamic", dynamic).description("Possibly locked").schema({});

expectTypeOf(bind).not.toExtend<Parameters<typeof locked.func>[0]>();
expectTypeOf(bind).not.toExtend<Parameters<typeof emptyFrom.func>[0]>();
expectTypeOf(bind).not.toExtend<Parameters<typeof maybeLocked.func>[0]>();

const manual = flow.step("manual-token");
const tokenShape = { proof_token: z.string() };
expectTypeOf(tokenShape).not.toExtend<Parameters<typeof manual.schema<typeof tokenShape>>[0]>();

const typo = { locked: true, lockd: true } as const;
expectTypeOf<["typo", typeof typo]>().not.toExtend<
  Parameters<typeof flow.step<"typo", typeof typo>>
>();
expectTypeOf<{ ttl: "300" }>().not.toExtend<Parameters<typeof flow.step>[1]>();

const unfinished = flow.step("unfinished");
type Dependencies = Parameters<typeof unfinished.dependsOn>;
expectTypeOf<["source"]>().not.toExtend<Dependencies>();
expectTypeOf<[]>().not.toExtend<Dependencies>();
expectTypeOf<[typeof unfinished]>().not.toExtend<Dependencies>();
expectTypeOf(target).not.toHaveProperty("dependsOn");

const other = baton({ name: "other", secret, mcp: true });
const unrelated = other
  .step("unrelated")
  .description("Other flow")
  .schema({})
  .func(() => reply({ count: 1 }));

expectTypeOf<[typeof unrelated]>().not.toExtend<Dependencies>();
const wrongFlow = { from: { count: unrelated.output((result) => result.structuredContent.count) } };
expectTypeOf(wrongFlow).not.toExtend<Parameters<typeof flow.step>[1]>();

target.func({ count: 1 });
expectTypeOf<{ proof_token: string }>().not.toExtend<Parameters<typeof target.func>[0]>();
expectTypeOf<{ count: string; proof_token: string }>().not.toExtend<
  Parameters<typeof target.func>[0]
>();

const ordered = flow
  .step("ordered", { locked: true })
  .schema({})
  .dependsOn(source)
  .description("Description may follow schema")
  .func(() => reply({ done: true }));

const server = new McpServer({ name: "types", version: "0.1.0" });

server.registerTool(
  ordered.name,
  { description: ordered.description, inputSchema: ordered.schema },
  ordered.func,
);

const inline = flow
  .step("inline")
  .dependsOn(source)
  .description("Bind during registration")
  .schema({ doc: z.string() });

server.registerTool(
  inline.name,
  { description: inline.description, inputSchema: inline.schema },
  inline.func(({ doc }) => reply({ doc })),
);

type Extra = RequestHandlerExtra<ServerRequest, ServerNotification>;

const contextual = flow
  .step("contextual")
  .description("Preserve SDK context")
  .schema({ doc: z.string() })
  .func(({ doc }, extra: Extra) => {
    const session: string | undefined = extra.sessionId;

    return reply({ doc, session: session ?? "none" });
  });

server.registerTool(
  contextual.name,
  { description: contextual.description, inputSchema: contextual.schema },
  contextual.func,
);

target.branch({
  when: (result) => {
    expectTypeOf(result.structuredContent).not.toHaveProperty("absent");
    return result.structuredContent.doubled > 0;
  },
  pass: ordered,
  fail: source,
});

type Branch = Parameters<typeof target.branch>[0];
expectTypeOf<"ordered">().not.toExtend<Branch["pass"]>();
expectTypeOf<{ when: () => true; pass: typeof ordered }>().not.toExtend<Branch>();
expectTypeOf(unrelated).not.toExtend<Branch["pass"]>();

const core = plain({ name: "plain", secret });

const start = core
  .step("start")
  .description("Start")
  .func((args: { doc: string }) => ({ doc: args.doc, count: 1 }));

const finish = core
  .step("finish", {
    from: { count: start.output((result) => result.count) },
  })
  .description("Finish")
  .func((args: { count: number }) => args.count * 2);

const badInput = core
  .step("plain-bad-input", { from: { count: start.output((result) => result.doc) } })
  .description("Wrong input");
const missingInput = core
  .step("plain-missing-input", { from: { missing: start.output((result) => result.count) } })
  .description("Missing input");
const numericHandler = (args: { count: number }) => args.count;
type CountArgs = Parameters<typeof numericHandler>[0];

expectTypeOf(numericHandler).not.toExtend<
  Parameters<typeof badInput.func<CountArgs, number, []>>[0]
>();
expectTypeOf(numericHandler).not.toExtend<
  Parameters<typeof missingInput.func<CountArgs, number, []>>[0]
>();

const plainToken = core.step("plain-token").description("Reserved field");
const tokenHandler = (args: { proof_token: string }) => args.proof_token;
expectTypeOf(tokenHandler).not.toExtend<
  Parameters<typeof plainToken.func<{ proof_token: string }, string, []>>[0]
>();

const mcpCore = plain({ name: "mcp-core", secret, mcp: true });
const badResult = mcpCore.step("bad-result").description("Needs an MCP result");
expectTypeOf<() => string>().not.toExtend<Parameters<typeof badResult.func>[0]>();
expectTypeOf(plain).parameter(0).not.toHaveProperty("subject");

async function inferredOutput() {
  const result = await target.func({ count: 1, proof_token: ["one", "two"] });
  const compatible: CallToolResult = result;

  if ("structuredContent" in result && result.structuredContent !== undefined) {
    expectTypeOf(result.structuredContent.doubled).toBeNumber();
  }

  const plainResult = await finish.func({ count: 1, proof_token: "one" });
  const number: number = plainResult.result;

  return { compatible, number };
}

export { inferredOutput };

interface ArtifactPayload {
  readonly label: string;
  readonly ids: readonly number[];
}

const payload: ArtifactPayload = { label: "artifact", ids: [1, 2] };

const payloadSource = flow
  .step("payload-source")
  .description("Produce a typed payload")
  .schema({})
  .func(() => reply({ payload }));

const payloadRef = payloadSource.output((result) => result.structuredContent.payload);

const readonlyRef = source.output(() => ["a", "b"] as const);

flow
  .step("payload-target", { from: { payload: payloadRef } })
  .description("Consume serialized payload")
  .schema({ payload: z.object({ label: z.string(), ids: z.array(z.number()) }) })
  .func(({ payload }) => reply({ label: payload.label }));

void readonlyRef;

const transformed = flow.step("transformed-link", { from: { count } });
const wireShape = { count: z.string().transform(Number) };
expectTypeOf(wireShape).not.toExtend<Parameters<typeof transformed.schema<typeof wireShape>>[0]>();

const sdkHandler = ({ doc }: { doc: string }): CallToolResult => reply({ doc });

const sdkStep = flow
  .step("sdk-typed")
  .description("Wrap an existing SDK handler")
  .schema({ doc: z.string() })
  .func(sdkHandler);

server.registerTool(
  sdkStep.name,
  { description: sdkStep.description, inputSchema: sdkStep.schema },
  sdkStep.func,
);

const sdkResult: Promise<CallToolResult> = sdkStep.func({ doc: "README.md" });

void sdkResult;

const proofLock = challenge({ name: "proof-lock" }).call(source);

const proofGated: (args: { doc: string }, extra: Extra) => Promise<string> = proofLock.func(
  async (_args: { doc: string }, extra: Extra) => String(extra.requestId),
);

const ctxLock = challenge({ name: "ctx-lock", description: "wait" }).check(
  async (_args: object, ctx: { agentId: string }) => ctx.agentId !== "",
);

ctxLock.func(async (_args: object, ctx: { agentId: string }) => ctx.agentId);

const wrongContext = async (_args: object, ctx: { other: number }) => ctx.other;
expectTypeOf(ctxLock.func).not.toExtend<(handler: typeof wrongContext) => unknown>();

const mcpLocked: Promise<CallToolResult | TextResult> = challenge({
  name: "mcp-lock",
  description: "wait",
  mcp: true,
})
  .check(() => true)
  .func(async () => reply({ ok: true }))({});

const plainLocked: Promise<string> = challenge({ name: "plain-lock", description: "wait" })
  .check(() => true)
  .func(async () => "ok")({});

flow.step("challenged").withChallenge(proofLock).description("Locked step");

expectTypeOf<[typeof flow]>().not.toExtend<Parameters<typeof proofLock.follow>>();

void proofGated;
void mcpLocked;
void plainLocked;
