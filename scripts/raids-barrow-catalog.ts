import { createHash } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { readBarrowLootGuide } from "./raid-forever-source";

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      html: { type: "string" },
      output: { type: "string" },
      report: { type: "string" },
      "captured-at": { type: "string" },
    },
  });
  if (
    !values.html ||
    !values.output ||
    !values.report ||
    !values["captured-at"]
  )
    throw new Error(
      "Usage: tsx scripts/raids-barrow-catalog.ts --html saved-guide.html --captured-at ISO-time --output catalog.json --report review.json",
    );
  const info = await stat(values.html);
  if (!info.isFile() || info.size > 5 * 1024 * 1024)
    throw new Error("Expected a source HTML file smaller than 5 MiB.");
  const html = await readFile(values.html, "utf8");
  const result = readBarrowLootGuide(html, values["captured-at"]);
  await mkdir(path.dirname(values.output), { recursive: true });
  await mkdir(path.dirname(values.report), { recursive: true });
  await writeFile(values.output, JSON.stringify(result.bundle, null, 2) + "\n");
  const report = {
    checksum: result.checksum,
    sourceSha256: createHash("sha256").update(html).digest("hex"),
    sourceUrl: result.bundle.raidSourceUrl,
    capturedAt: result.bundle.capturedAt,
    items: result.bundle.items.length,
    coverage: result.bundle.coverage,
    sourceCounts: result.sourceCounts,
    missingBosses: result.missingBosses,
    classRestrictions:
      "The guide declares no explicit item class restrictions; class lists remain permissive. Gear proficiency and spec relevance are not inferred.",
    excluded:
      "Key fragments, quest results, crafted items, and tier/vendor relationships outside the explicit boss/trash loot section.",
    liveChanges: false,
  };
  await writeFile(values.report, JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report));
}
main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Barrow loot import failed.",
  );
  process.exitCode = 1;
});
