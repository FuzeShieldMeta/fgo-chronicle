import { execFile, type ExecFileException } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { afterAll, beforeAll, expect, it } from "vitest";

const run = promisify(execFile);
const command = [
  "--import",
  "tsx",
  "scripts/review-jp-banner-announcements.ts",
];
const databaseReview = [
  "--database-preview",
  "--identity-map=missing-map.json",
  "--compare=missing-baseline.json",
  "--resolve-servants",
  "--project-na",
];
let preloadDirectory: string;
let guard: string;

beforeAll(async () => {
  preloadDirectory = await mkdtemp(join(tmpdir(), "fgo-cli-guards-"));
  const path = join(preloadDirectory, "guard.mjs");
  await writeFile(
    path,
    `
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
const open = fs.open.bind(fs);
fs.open = async (...args) => {
  if (["missing.json", "missing-map.json", "missing-baseline.json", "missing-anchors.json"].includes(args[0])) {
    process.stderr.write("UNEXPECTED_INPUT_READ\\n");
    throw new Error("Input read before argument validation");
  }
  return open(...args);
};
globalThis.fetch = async () => {
  process.stderr.write("UNEXPECTED_SOURCE_FETCH\\n");
  throw new Error("Source fetch before argument validation");
};
syncBuiltinESMExports();
`,
  );
  guard = pathToFileURL(path).href;
});

afterAll(async () => {
  if (preloadDirectory) await rm(preloadDirectory, { recursive: true });
});

it("loads successfully and documents the explicit publication mode in help", async () => {
  const result = await run(process.execPath, [...command, "--help"], {
    timeout: 5000,
  });
  expect(result.stderr).toBe("");
  expect(result.stdout).toContain("--publication-fields=");
  expect(result.stdout).toContain("--publish-reviewed=");
  expect(result.stdout).toContain("--family-anchors=");
});
it.each(
  [
    ["--database-preview"],
    ["--discover-database"],
    ["--adoption-map=missing.json"],
    ["--accept-adoptions=missing.json"],
    ["--adoption-map=missing.json", "--adoption-map=missing.json"],
    ["--adoption-map=missing.json", "--resolve-servants", ...databaseReview],
    [
      "--adoption-map=missing.json",
      "--resolve-servants",
      "--discover-database",
      "--project-na",
    ],
    ["--discover-database", "--discover-database"],
    [
      "--discover-database",
      "--resolve-servants",
      "--project-na",
      "--compare=missing-baseline.json",
    ],
    ["--discover-database", ...databaseReview],
    ["--actor-id=qa-curator"],
    ["--accept-identities=missing.json"],
    ["--database-preview", "--database-preview"],
    ["--database-preview", "--identity-map=missing.json"],
    ["--publication-fields=NAME"],
    ["--publish-reviewed=missing.json"],
    ["--publication-fields=NAME,NAME"],
    ["--family-anchors=missing-anchors.json"],
    [
      ...databaseReview,
      "--family-anchors=missing-anchors.json",
      "--family-anchors=missing-anchors.json",
    ],
    [
      ...databaseReview,
      "--family-anchors=missing-anchors.json",
      "--publication-fields=SOURCE",
    ],
    [
      ...databaseReview,
      "--family-anchors=missing-anchors.json",
      "--accept-identities=missing.json",
      "--actor-id=qa-curator",
    ],
    [
      ...databaseReview,
      "--family-anchors=missing-anchors.json",
      "--publish-reviewed=missing.json",
      "--publication-fields=NAME",
      "--actor-id=qa-curator",
    ],
    [
      ...databaseReview,
      "--accept-identities=missing.json",
      "--publication-fields=NAME",
      "--actor-id=qa-curator",
    ],
    [
      ...databaseReview,
      "--publication-fields=NAME",
      "--publish-reviewed=missing.json",
    ],
    [
      ...databaseReview,
      "--publish-reviewed=missing.json",
      "--actor-id=qa-curator",
    ],
  ].map((flags) => ({ flags, label: flags.join(" ") })),
)(
  "rejects invalid modes before input reads or source fetches: $label",
  async ({ flags }) => {
    const result = await run(
      process.execPath,
      ["--import", guard, ...command, ...flags],
      {
        timeout: 5000,
        env: {
          ...process.env,
          DATABASE_URL:
            "postgresql://private-marker:private-marker@127.0.0.1:1/unreachable",
        },
      },
    ).then(
      (value) => ({ ...value, code: 0 }),
      (error: ExecFileException & { stdout: string; stderr: string }) => error,
    );
    expect(result.code).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("No data was published.");
    expect(result.stderr).not.toContain("private-marker");
    expect(result.stderr).not.toContain("qa-curator");
    expect(result.stderr).not.toContain("UNEXPECTED_INPUT_READ");
    expect(result.stderr).not.toContain("UNEXPECTED_SOURCE_FETCH");
  },
);
