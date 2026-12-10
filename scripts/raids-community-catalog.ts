import { createHash } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { readCommunityRaidLoot } from "./raid-community-source";

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      raid: { type: "string" },
      html: { type: "string" },
      output: { type: "string" },
      report: { type: "string" },
      "captured-at": { type: "string" },
      "wowhead-html": { type: "string" },
    },
  });
  if (
    (values.raid !== "hyjal" && values.raid !== "onyxia") ||
    !values.html ||
    !values.output ||
    !values.report ||
    !values["captured-at"]
  )
    throw new Error(
      "Usage: tsx scripts/raids-community-catalog.ts --raid hyjal|onyxia --html saved.html --captured-at ISO-time --output catalog.json --report review.json",
    );
  const metadata = await stat(values.html);
  if (!metadata.isFile() || metadata.size > 5 * 1024 * 1024)
    throw new Error("Expected a source HTML file smaller than 5 MiB.");
  const html = await readFile(values.html, "utf8");
  const result = readCommunityRaidLoot(
    html,
    values["captured-at"],
    values.raid,
    values["wowhead-html"]
      ? await readFile(values["wowhead-html"], "utf8")
      : undefined,
  );
  const report = {
    sourceUrl: result.bundle.raidSourceUrl,
    sourceSha256: createHash("sha256").update(html).digest("hex"),
    capturedAt: result.bundle.capturedAt,
    checksum: result.checksum,
    items: result.bundle.items.length,
    sourceCounts: result.sourceCounts,
    missingBosses: result.missingBosses,
    coverage: result.bundle.coverage,
    evidence:
      "Community source-reported boss drops; not in-game verified. No tier-token, class restriction, full-tooltip or complete-coverage inference.",
    liveChanges: false,
  };
  await mkdir(path.dirname(values.output), { recursive: true });
  await mkdir(path.dirname(values.report), { recursive: true });
  await writeFile(values.output, JSON.stringify(result.bundle, null, 2) + "\n");
  await writeFile(values.report, JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report));
}
main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Community loot import failed.",
  );
  process.exitCode = 1;
});
