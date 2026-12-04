import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { visit } from "jsonc-parser";
import { lint } from "markdownlint-cli2/markdownlint/promise";
import { parseSync } from "rolldown/utils";
import { Parser } from "yaml";

function htmlComments(text, report) {
  const tokens =
    /<!--|<(script|style|textarea|title)\b(?:[^>"']|"[^"]*"|'[^']*')*>|<\/?[a-z][\w:-]*(?:\s(?:[^>"']|"[^"]*"|'[^']*')*)?\s*\/?>/gi;
  for (let match = tokens.exec(text); match; match = tokens.exec(text)) {
    if (match[0] === "<!--") {
      report(match.index);
      const end = text.indexOf("-->", tokens.lastIndex);
      tokens.lastIndex = end < 0 ? text.length : end + 3;
    } else if (match[1]) {
      const end = new RegExp(`</${match[1]}\\s*>`, "ig");
      end.lastIndex = tokens.lastIndex;
      tokens.lastIndex = end.exec(text) ? end.lastIndex : text.length;
    }
  }
}

async function markdownComments(text, report) {
  await lint({
    strings: { document: text },
    config: { default: false, noHiddenComments: true },
    noInlineConfig: true,
    frontMatter: null,
    customRules: [
      {
        names: ["noHiddenComments"],
        description: "No hidden comments",
        tags: ["comments"],
        parser: "micromark",
        function(params) {
          function inspect(token) {
            if (token.type === "htmlText" || token.type === "htmlFlow") {
              htmlComments(token.text, (offset) =>
                report(token.startLine + textLine(token.text, offset) - 1),
              );
            } else {
              token.children.forEach(inspect);
            }
          }
          params.parsers.micromark.tokens.forEach(inspect);
        },
      },
    ],
  });
}

function yamlComments(token, report) {
  if (token.type === "comment") {
    report(token.offset);
  } else {
    for (const child of Object.values(token)) {
      if (child && typeof child === "object") {
        yamlComments(child, report);
      }
    }
  }
}

function textLine(text, offset) {
  return text.slice(0, offset).split(/\r\n|[\r\n\u2028\u2029]/u).length;
}

function npmrcComment(line) {
  if (/^\s*[#;]/.test(line)) {
    return true;
  }
  const value = line.slice(line.indexOf("=") + 1).trim();
  if (/^(?:".*"|'.*')$/.test(value)) {
    return false;
  }
  return /(?:^|[^\\])(?:\\\\)*[#;]/.test(value);
}

const lineRules = new Map([
  [".npmrc", npmrcComment],
  [".gitignore", (line) => line.startsWith("#")],
  [".npmignore", (line) => line.startsWith("#")],
  [".editorconfig", (line) => /^\s*[#;]/.test(line)],
  [".node-version", (line) => /^\s*#/.test(line)],
]);

async function check(path) {
  if (/(^|\/)(node_modules|dist|coverage)\//.test(path) || basename(path) === "pnpm-lock.yaml") {
    return;
  }
  const rule = lineRules.get(basename(path));
  if (
    !rule &&
    !/\.(?:[cm]?[jt]sx?|jsonc?|ya?ml|md|markdown|html?)$/i.test(path) &&
    basename(path) !== "llms.txt"
  ) {
    return;
  }
  if (!lstatSync(path, { throwIfNoEntry: false })?.isFile()) {
    return;
  }
  const text = readFileSync(path, "utf8");
  const report = (line) => {
    console.error(`${path}:${line}: comments are not allowed`);
    process.exitCode = 1;
  };
  const atOffset = (offset) => report(textLine(text, offset));
  if (rule) {
    text.split(/\r\n|[\r\n]/).forEach((line, index) => {
      if (rule(line)) {
        report(index + 1);
      }
    });
  } else if (/\.[cm]?[jt]sx?$/i.test(path)) {
    const parsed = parseSync(path, text);
    if (parsed.errors.length) {
      throw new Error(parsed.errors[0].message);
    }
    for (const comment of parsed.comments) {
      if (comment.start !== 0 || !text.startsWith("#!")) {
        atOffset(comment.start);
      }
    }
  } else if (/\.jsonc?$/i.test(path)) {
    visit(text, { onComment: atOffset }, { allowTrailingComma: true });
  } else if (/\.ya?ml$/i.test(path)) {
    for (const token of new Parser().parse(text)) {
      yamlComments(token, atOffset);
    }
  } else if (/\.html?$/i.test(path)) {
    htmlComments(text, atOffset);
  } else {
    await markdownComments(text, report);
  }
}

const paths =
  process.argv.length > 2
    ? process.argv.slice(2)
    : execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], {
        encoding: "utf8",
      })
        .split("\0")
        .filter(Boolean);
for (const path of new Set(paths)) {
  try {
    await check(path);
  } catch (error) {
    console.error(`${path}: ${error.message}`);
    process.exitCode = 1;
  }
}
