import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import {
  resultSnapshotSchema,
  resultFieldsSchema,
} from "../lib/raids/results-contracts";
import { resultCard, clearSummary } from "../lib/raids/results-presentation";
import {
  resultImageBytes,
  resultFormData,
  RESULT_UPLOAD_LIMIT,
} from "../lib/raids/results-images";
import { resultsDiscord } from "../lib/raids/results-discord";
import { nativeMessageSchema } from "../lib/raids/native-contracts";
import { resultSourceFingerprint } from "../lib/raids/results-setup";

test("forum setup ignores overwrite ordering while detecting real permission and identity changes", () => {
  const source = {
    id: "1565932273944231957",
    guild_id: "1411533815356194968",
    type: 15,
    name: "raids",
    position: 1,
    parent_id: "1548517693957869619",
    permission_overwrites: [
      { id: "1411533815356194968", type: 0 as const, allow: "1024", deny: "2048" },
      { id: "1554796912673169428", type: 1 as const, allow: "3072", deny: "0" },
    ],
  };
  assert.equal(
    resultSourceFingerprint(source),
    resultSourceFingerprint({
      ...source,
      permission_overwrites: [...source.permission_overwrites].reverse(),
    }),
  );
  assert.notEqual(
    resultSourceFingerprint(source),
    resultSourceFingerprint({
      ...source,
      permission_overwrites: source.permission_overwrites.map((row) => ({
        ...row,
        deny: "0",
      })),
    }),
  );
  assert.notEqual(
    resultSourceFingerprint(source),
    resultSourceFingerprint({ ...source, parent_id: null }),
  );
});

const snapshot = resultSnapshotSchema.parse({
  outcome: "full_clear",
  completedAt: "2026-12-10T21:00:00Z",
  finalBoss: "Final guardian",
  recap: "A clean run @everyone",
  logsUrl: "https://example.test/logs",
  image: { key: "synthetic.webp", sha256: "a".repeat(64), size: 100 },
  event: {
    title: "Morning raid",
    raidName: "Barrow Deeps",
    game: "forever",
    leader: "DJ",
    assistant: "Vargos",
    capacity: 10,
    startsAt: "2026-12-10T19:00:00Z",
    discordUrl:
      "https://discord.com/channels/1411533815356194968/1565939887604244533/1565939887604244533",
  },
});
test("result cards are bounded, contain proof and original signup links, and never ping", () => {
  const card = nativeMessageSchema.parse(
    resultCard("cmvvvpb12000l5o4styu9a0sl", 2, snapshot),
  );
  assert.deepEqual(card.allowed_mentions.parse, []);
  assert(!JSON.stringify(card).includes("@everyone"));
  assert.match(card.embeds[0].description, /Vargos|organizer/);
  assert.match(card.embeds[0].image!.url, /\/result\/image\?v=2/);
  assert.equal(card.components[0].components.length, 3);
});
test("counts include one delivered full-clear record per run, excluding drafts, corrections and partial runs", () => {
  const row = {
    published: snapshot,
    threadId: "1578872579152805959",
    publishedVersion: 2,
    deliveredVersion: 2,
  };
  assert.deepEqual(
    clearSummary([
      row,
      { ...row, published: { ...snapshot, outcome: "partial" } },
      { ...row, threadId: null },
      { ...row, deliveredVersion: 1 },
      { ...row, published: null },
      { ...row, published: {} },
    ]),
    { total: 1, byRaid: { "Barrow Deeps": 1 } },
  );
});
test("logs reject credential-bearing and non-HTTPS links", () => {
  const fields = resultFieldsSchema.strip().parse(snapshot);
  assert(resultFieldsSchema.safeParse(fields).success);
  for (const logsUrl of [
    "javascript:alert(1)",
    "http://example.test",
    "https://user:pass@example.test",
  ])
    assert(!resultFieldsSchema.safeParse({ ...fields, logsUrl }).success);
});
test("8K screenshots are decoded and scaled without input metadata", async () => {
  const source = await sharp({
    create: { width: 7680, height: 4320, channels: 3, background: "#443322" },
  })
    .png()
    .toBuffer();
  const image = await resultImageBytes(
    new File([new Uint8Array(source)], "kill.png", { type: "image/png" }),
  );
  const meta = await sharp(image).metadata();
  assert.equal(meta.format, "webp");
  assert.equal(meta.width, 2560);
  assert(!meta.exif);
  await assert.rejects(
    resultImageBytes(
      new File(["not a screenshot"], "kill.png", { type: "image/png" }),
    ),
    /decoded/,
  );
});
test("multipart parsing rejects oversized streaming bodies and accepts normal forms", async () => {
  await assert.rejects(
    resultFormData(
      new Request("https://example.test", {
        method: "POST",
        body: new Uint8Array(RESULT_UPLOAD_LIMIT + 16001),
        headers: {
          "content-type": "multipart/form-data; boundary=oversized-test",
        },
      }),
    ),
    /smaller than 20 MB/,
  );
  const form = new FormData();
  form.set("input", "{}");
  assert.equal(
    (
      await resultFormData(
        new Request("https://example.test", { method: "POST", body: form }),
      )
    ).get("input"),
    "{}",
  );
  await assert.rejects(
    resultFormData(
      new Request("https://example.test", {
        method: "POST",
        body: "x",
        headers: { "content-type": "application/json" },
      }),
    ),
    /upload form/,
  );
});
test("Discord result writes reject a changed destination or foreign ownership", async () => {
  const previous = process.env.KFCBOT_TOKEN;
  process.env.KFCBOT_TOKEN = "synthetic-test-token";
  const config = {
    guildId: "1411533815356194968" as const,
    applicationId: "1554796912673169428" as const,
    sourceForumId: "1565932273944231957" as const,
    forumId: "1579000000000000010",
    summaryThreadId: "1579000000000000011",
  };
  try {
    let writes = 0;
    const transport = resultsDiscord(
      config,
      async (_url, init): Promise<Response> => {
        if (init?.method !== "GET") writes++;
        return Response.json({
          id: "1579000000000000012",
          guild_id: config.guildId,
          parent_id: "1579000000000000099",
          owner_id: config.applicationId,
          thread_metadata: { archived: false, locked: false },
        });
      },
    );
    await assert.rejects(
      transport.publish(
        "cmvvvpb12000l5o4styu9a0sl",
        2,
        snapshot,
        "1579000000000000012",
      ),
      /destination changed/,
    );
    assert.equal(writes, 0);
  } finally {
    if (previous === undefined) delete process.env.KFCBOT_TOKEN;
    else process.env.KFCBOT_TOKEN = previous;
  }
});
