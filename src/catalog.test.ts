import { describe, expect, it } from "vitest";
import { catalog, registeredWorkflows, registerWorkflow, type WorkflowSource } from "./catalog.ts";
import { baton } from "./index.ts";
import { baton as zodBaton } from "./zod.ts";

const secret = "dev-only-secret-of-at-least-32-bytes";

const reply = (data: Record<string, unknown>) => ({
  structuredContent: data,
  content: [{ type: "text" as const, text: JSON.stringify(data) }],
});

const buildFlows = () => {
  const publish = baton({ name: "publish-document", secret });

  const read = publish
    .step("read")
    .description("Read a document.")
    .func(({ doc }: { doc: string }) => ({ doc, passed: true }));

  const check = publish
    .step("check", { from: { doc: read.output((result) => result.doc) } })
    .description("Check the document.")
    .func(({ doc }: { doc: string }) => ({ doc, passed: true }));

  const save = publish
    .step("save", { from: { doc: check.output((result) => result.doc) } })
    .description("Save the document.")
    .func(({ doc }: { doc: string }) => ({ doc, saved: true }));

  check.branch({
    when: (result) => result.passed,
    pass: save,
    fail: read,
  });

  const release = baton({ name: "release", secret });

  release
    .step("build")
    .description("Build the package.")
    .func(() => ({ built: true }));

  return { publish, release };
};

describe("workflow catalog", () => {
  it("lists every workflow and reads one graph without a proof token", () => {
    const flows = buildFlows();
    const workflows = catalog([flows.publish, flows.release]);

    expect(workflows.name).toBe("baton_workflows");
    expect(workflows.list()).toEqual({
      workflows: [
        { name: "publish-document", entries: ["read"], step_count: 3 },
        { name: "release", entries: ["build"], step_count: 1 },
      ],
    });

    const graph = workflows.graph("publish-document");

    expect(flows.publish.name).toBe("publish-document");
    expect(flows.publish.graph()).toEqual(graph);
    expect(graph.entries).toEqual(["read"]);
    expect(graph.steps.map((step) => step.tool)).toEqual(["read", "check", "save"]);
    expect(graph.steps[1]).toMatchObject({
      tool: "check",
      dependencies: ["read"],
      next: ["save", "read"],
      branch: { pass: "save", fail: "read" },
    });
    expect(graph.steps[0]?.branch).toBeNull();
  });

  it("lists a shared branch target only once in the graph's next tools", () => {
    const flow = baton({ name: "shared-target", secret });
    const start = flow
      .step("start")
      .description("Start")
      .func(() => true);

    const finish = flow
      .step("finish")
      .dependsOn(start)
      .description("Finish")
      .func(() => "done");

    start.branch({ when: (result) => result, pass: finish, fail: finish });

    expect(catalog([flow]).graph(flow.name).steps[0]).toMatchObject({
      next: ["finish"],
      branch: { pass: "finish", fail: "finish" },
    });
  });

  it("renders JSON and Mermaid representations", () => {
    const flows = buildFlows();
    const workflows = catalog([flows.publish, flows.release], { name: "baton_docs_workflows" });

    expect(workflows.name).toBe("baton_docs_workflows");
    expect(workflows.describe()).toEqual(workflows.list());
    expect(workflows.describe({ workflow: "release" })).toMatchObject({ flow: "release" });

    expect(workflows.describe({ workflow: "publish-document", format: "mermaid" })).toBe(
      [
        "flowchart LR",
        '  n_read(["read"])',
        '  n_check{"check"}',
        '  n_save["save"]',
        "",
        "  n_read --> n_check",
        "  n_check -- pass --> n_save",
        "  n_check -- fail --> n_read",
      ].join("\n"),
    );

    const combined = workflows.describe({ format: "mermaid" });

    expect(combined).toContain("flowchart LR");
    expect(combined).toContain('subgraph workflow_0["publish-document"]');
    expect(combined).toContain('subgraph workflow_1["release"]');
    expect(combined).toContain('    workflow_1_build(["build"])');
    expect(combined).toContain("  end");
    expect(workflows.describe({ workflow: "release", format: "mermaid" })).toBe(
      ["flowchart LR", '  n_build(["build"])'].join("\n"),
    );
  });

  it("keeps Mermaid node ids valid for dotted step names", () => {
    const flow = baton({ name: "dotted", secret });
    const first = flow
      .step("a.one")
      .description("One")
      .func(() => ({}));

    flow
      .step("a.two")
      .dependsOn(first)
      .description("Two")
      .func(() => ({}));

    expect(catalog([flow]).describe({ workflow: "dotted", format: "mermaid" })).toContain(
      "n_a__one --> n_a__two",
    );
  });

  it("returns text and structured content from the MCP tool", async () => {
    const flows = buildFlows();
    const tool = catalog([flows.publish, flows.release]).tool();

    expect(tool.name).toBe("baton_workflows");
    expect(tool.description).toContain("no proof_token");

    const listed = await tool.func({});

    expect(listed.isError).toBeUndefined();
    expect(JSON.parse(listed.content[0]?.text ?? "")).toMatchObject({
      workflows: [{ name: "publish-document" }, { name: "release" }],
    });
    expect(listed.structuredContent).toMatchObject({ workflows: expect.any(Array) });

    const diagram = await tool.func({ workflow: "publish-document", format: "mermaid" });

    expect(diagram.structuredContent).toBeUndefined();
    expect(diagram.content[0]?.text).toContain("flowchart LR");

    const graph = await tool.func({ workflow: "release", format: "json" });

    expect(JSON.parse(graph.content[0]?.text ?? "")).toMatchObject({ flow: "release" });

    const missing = await tool.func({ workflow: "absent" });

    expect(missing.isError).toBe(true);
    expect(missing.content[0]?.text).toContain("unknown workflow absent");
  });

  it("adds the workflow catalog to metaTools", async () => {
    buildFlows();

    const flow = zodBaton({ name: "meta", secret, mcp: true });

    flow
      .step("start")
      .description("Start the flow.")
      .schema({})
      .func(() => reply({ started: true }));

    const tools = flow.metaTools();
    const names = tools.map((tool) => tool.name);

    expect(names).toEqual(["baton_status", "baton_list", "baton_refresh", "baton_workflows"]);

    const tool = tools.find((item) => item.name === "baton_workflows");

    if (tool === undefined) {
      throw new Error("Expected a workflow catalog tool.");
    }

    expect(tool.schema.workflow?.unwrap().safeParse("publish-document").success).toBe(true);
    expect(tool.schema.format?.unwrap().safeParse("mermaid").success).toBe(true);
    expect(tool.schema.format?.unwrap().safeParse("yaml").success).toBe(false);

    const listed = await tool.func({});

    expect(JSON.parse(listed.content[0]?.text ?? "")).toMatchObject({
      workflows: expect.arrayContaining([
        expect.objectContaining({ name: "publish-document" }),
        expect.objectContaining({ name: "release" }),
        expect.objectContaining({ name: "meta" }),
      ]),
    });

    const diagram = await tool.func({ workflow: "meta", format: "mermaid" });

    expect(diagram.content[0]?.text).toContain("flowchart LR");
  });

  it("lets a workflow add steps after another tool lists the catalog", async () => {
    const building = baton({ name: "building", secret });
    const first = building
      .step("first")
      .description("First")
      .func(() => true);
    const host = zodBaton({ name: "host", secret, mcp: true });
    const tool = host.metaTools().find((item) => item.name === "baton_workflows");

    expect((await tool?.func({}))?.structuredContent?.workflows).toContainEqual({
      name: "building",
      entries: ["first"],
      step_count: 1,
    });
    building
      .step("second")
      .dependsOn(first)
      .description("Second")
      .func(() => true);
    expect(building.graph().steps.map((step) => step.tool)).toEqual(["first", "second"]);
  });

  it("skips registered workflows that cannot produce a graph", () => {
    buildFlows();
    registerWorkflow({
      name: "partial",
      graph: () => {
        throw new TypeError("unfinished");
      },
    });

    const names = registeredWorkflows().map((source) => source.name);

    expect(names).toContain("publish-document");
    expect(names).not.toContain("partial");
  });

  it("refuses invalid configuration and arguments", async () => {
    const flows = buildFlows();

    expect(() => catalog([])).toThrow(/at least one workflow/);
    expect(() => catalog([flows.release], { name: "not a tool" })).toThrow(/catalog names/);
    expect(() => catalog([flows.release, flows.release])).toThrow(/already in this catalog/);

    const workflows = catalog([flows.release]);

    expect(() => workflows.graph("absent")).toThrow(/unknown workflow absent/);
    expect(() => workflows.describe({ workflow: "absent" })).toThrow(/unknown workflow absent/);
    expect(() => workflows.describe({ format: "yaml" as never })).toThrow(/json or mermaid/);

    const invalid = await workflows.tool().func({ format: "yaml" as never });

    expect(invalid.isError).toBe(true);
    expect(invalid.content[0]?.text).toContain("format must be json or mermaid");

    const broken: WorkflowSource = {
      name: "broken",
      graph: () => {
        throw new Error("graph failed");
      },
    };

    await expect(catalog([broken]).tool().func({})).rejects.toThrow("graph failed");
  });
});
