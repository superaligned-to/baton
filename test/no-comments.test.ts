import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const checker = fileURLToPath(new URL("../scripts/check-comments.mjs", import.meta.url));

const check = (files: Record<string, string>) => {
  const cwd = mkdtempSync(join(tmpdir(), "baton-comments-"));

  try {
    for (const [path, content] of Object.entries(files)) {
      writeFileSync(join(cwd, path), content);
    }

    return spawnSync(process.execPath, [checker, ...Object.keys(files)], { cwd, encoding: "utf8" });
  } finally {
    rmSync(cwd, { force: true, recursive: true });
  }
};

it("reports source, configuration and hidden documentation comments without suppressions", () => {
  const result = check({
    "view.tsx": "/** docs */\n// @ts-expect-error\nconst a = <a>{/* note */}</a>; // end\n",
    "lib.mts": `const x = \`literal \${1 /* note */}\`;`,
    "cfg.yaml": "# start\na: | # header\n  # scalar\nb: 1 # end",
    "cfg.jsonc": '{"k": /* block */ 2} // end',
    ".gitignore": "# note",
    ".editorconfig": "  ; note",
    ".npmrc": "key=value ; note",
    ".node-version": "# note",
    "read me.md": "# Title\n\n<!-- markdownlint-disable -->\n\n<div>\n<!-- nested -->\n</div>",
    "llms.txt": "text <!-- hidden -->",
  });

  expect(result.status).toBe(1);
  for (const [path, count] of Object.entries({
    "view.tsx": 4,
    "lib.mts": 1,
    "cfg.yaml": 3,
    "cfg.jsonc": 2,
    ".gitignore": 1,
    ".editorconfig": 1,
    ".npmrc": 1,
    ".node-version": 1,
    "read me.md": 2,
    "llms.txt": 1,
  })) {
    expect(
      result.stderr.split("\n").filter((line) => line.startsWith(`${path}:`)),
      path,
    ).toHaveLength(count);
  }
});

it("preserves literal delimiters, executable shebangs and documentation examples", () => {
  const result = check({
    "entry.cjs": "#!/usr/bin/env node\nconst r = /[/*]+/; const x = `https://x/path/**/`;",
    "view.jsx": 'const x = <a href="https://e/#f">// /* text */</a>;',
    "cfg.yml": 'key: |\n  # data\nquoted: "a # b"\nurl: https://x/#f',
    "cfg.json": '{"s":"/* text */ // text"}',
    ".gitignore": "\\#name\nname#suffix",
    ".editorconfig": "pattern = a#b;c",
    ".npmrc": 'key="https://x/#f"',
    "readme.md":
      '# Title\n\n`<!-- literal -->`\n\n```html\n<!-- example -->\n```\n\n    <!-- example -->\n\n<span title="<!-- attr -->">ok</span>',
  });

  expect(result.stderr).toBe("");
  expect(result.status).toBe(0);
});
