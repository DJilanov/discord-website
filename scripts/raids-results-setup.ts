import "./env";
import path from "node:path";
import { readFile, writeFile, rename } from "node:fs/promises";
import { z } from "zod";
import { kfcApplicationId, kfcGuildId } from "../content/kfc-community";
import {
  auditChannelSchema,
  auditCredentialsSchema,
} from "../lib/discord-audit";
import { kfcRequest } from "../lib/kfc-community";
import { RaidingStore } from "../lib/kfc-raiding/storage";
import { raidingClient } from "../lib/kfc-raiding/transport";
import { clearSummaryMessage } from "../lib/raids/results-presentation";
import { raidResultsConfig } from "../lib/raids/results-config";
import { resultSourceFingerprint } from "../lib/raids/results-setup";

const root = path.join(process.cwd(), ".data/raid-results");
const stateSchema = z.object({
  forumId: z.string().optional(),
  summaryThreadId: z.string().optional(),
  creatingForum: z.boolean().default(false),
  creatingSummary: z.boolean().default(false),
});
async function main(): Promise<void> {
  const apply = process.argv.includes("--apply");
  if (process.argv.slice(2).some((arg) => arg !== "--apply"))
    throw new Error(
      "Use raids-results-setup.ts [--apply]. The default is a read-only preview.",
    );
  const existing = await raidResultsConfig();
  if (existing) {
    console.log(JSON.stringify({ configured: true, ...existing }));
    return;
  }
  const config = await new RaidingStore(
    path.join(process.cwd(), ".data/kfc-raiding"),
  ).config();
  if (!config || config.spaces.forever.forumId !== "1565932273944231957")
    throw new Error("The approved KFC Forever raid forum is not configured.");
  const token = process.env.KFCBOT_TOKEN || process.env.DISCORD_BOT_TOKEN || "";
  const client = raidingClient(config, token);
  z.object({ id: z.literal(kfcApplicationId), bot: z.literal(true) }).parse(
    await client.request("/users/@me"),
  );
  const source = auditChannelSchema.parse(
    await client.request(`/channels/${config.spaces.forever.forumId}`),
  );
  if (
    source.type !== 15 ||
    source.guild_id !== kfcGuildId ||
    source.parent_id !== config.spaces.forever.categoryId
  )
    throw new Error("Source forum identity changed.");
  const create = 1n << 11n;
  const overwrites = source.permission_overwrites
    .filter((row) => row.id !== kfcApplicationId)
    .map((row) => ({
      ...row,
      allow: String(BigInt(row.allow) & ~create),
      deny: String(BigInt(row.deny) | create),
    }));
  overwrites.push({
    id: kfcApplicationId,
    type: 1,
    allow: String(
      (1n << 10n) | create | (1n << 14n) | (1n << 15n) | (1n << 16n),
    ),
    deny: "0",
  });
  const payload = {
    name: "passed-raids",
    type: 15,
    parent_id: source.parent_id,
    position: source.position + 1,
    topic:
      "KFC Forever raid history · Documented full clears with final-boss screenshots. Open the pinned summary for our total and upcoming raids. Leaders publish results through the raid website; discussions stay with each run.",
    permission_overwrites: overwrites,
    default_sort_order: 1,
    default_forum_layout: 2,
    default_auto_archive_duration: 10080,
    rate_limit_per_user: 30,
    nsfw: source.nsfw ?? false,
    flags: 0,
    available_tags: [
      "Full clear",
      "Partial progress",
      "Barrow Deeps",
      "Hyjal",
      "Onyxia",
    ].map((name) => ({ name, moderated: true })),
  };
  if (!apply) {
    console.log(
      JSON.stringify({
        preview: true,
        sourceForumId: source.id,
        newForum: payload,
        newMessages: 1,
      }),
    );
    return;
  }
  const store = new RaidingStore(root);
  await store.initialize();
  const release = await store.lock();
  const allowed = new Set([source.id]);
  const credentials = auditCredentialsSchema.parse({
    applicationId: kfcApplicationId,
    guildId: kfcGuildId,
    token,
  });
  try {
    let state: z.infer<typeof stateSchema>;
    try {
      state = stateSchema.parse(
        JSON.parse(await readFile(path.join(root, "setup.json"), "utf8")),
      );
    } catch (error: unknown) {
      if (!(
        error instanceof Error &&
        "code" in error &&
        error.code === "ENOENT"
      ))
        throw error;
      state = stateSchema.parse({});
      await writeFile(
        path.join(root, "before.json"),
        JSON.stringify({ source, payload }, null, 2),
        { mode: 0o600, flag: "wx" },
      );
    }
    async function save(): Promise<void> {
      const tmp = path.join(root, `setup.${process.pid}.tmp`);
      await writeFile(tmp, JSON.stringify(state), { mode: 0o600, flag: "wx" });
      await rename(tmp, path.join(root, "setup.json"));
    }
    if (!state.forumId) {
      if (state.creatingForum)
        throw new Error(
          "Forum creation was interrupted. Inspect Discord and bind its existing ID; do not create a duplicate.",
        );
      const channels = z
        .array(auditChannelSchema)
        .parse(await client.request(`/guilds/${kfcGuildId}/channels`));
      if (
        channels.some(
          (channel) =>
            channel.name === payload.name &&
            channel.parent_id === source.parent_id,
        )
      )
        throw new Error(
          "An unbound Passed raids forum exists; review it instead of creating another.",
        );
      state.creatingForum = true;
      await save();
      const created = auditChannelSchema.parse(
        await kfcRequest(
          credentials,
          `/guilds/${kfcGuildId}/channels`,
          "POST",
          payload,
          {
            channelIds: allowed,
            recheck: async (): Promise<void> => {
              const latest = auditChannelSchema.parse(
                await client.request(`/channels/${source.id}`),
              );
              if (
                resultSourceFingerprint(latest) !== resultSourceFingerprint(source)
              )
                throw new Error("Source forum changed during setup.");
            },
          },
        ),
      );
      if (
        created.type !== 15 ||
        created.parent_id !== source.parent_id ||
        created.guild_id !== kfcGuildId
      )
        throw new Error("Created history forum identity mismatch.");
      state.forumId = created.id;
      state.creatingForum = false;
      await save();
    }
    allowed.add(state.forumId);
    client.allowChannel(state.forumId);
    if (!state.summaryThreadId) {
      if (state.creatingSummary)
        throw new Error(
          "Summary creation was interrupted. Inspect its existing post before retrying.",
        );
      state.creatingSummary = true;
      await save();
      const created = z
        .object({
          id: z.string(),
          parent_id: z.literal(state.forumId),
          owner_id: z.literal(kfcApplicationId),
        })
        .parse(
          await kfcRequest(
            credentials,
            `/channels/${state.forumId}/threads`,
            "POST",
            {
              name: "Raid history · Documented clears",
              auto_archive_duration: 10080,
              message: {
                ...clearSummaryMessage({ total: 0, byRaid: {} }),
                flags: 4096,
              },
            },
            { channelIds: allowed },
          ),
        );
      state.summaryThreadId = created.id;
      state.creatingSummary = false;
      await save();
    }
    allowed.add(state.summaryThreadId);
    client.allowChannel(state.summaryThreadId);
    const pinned = z
      .object({
        id: z.literal(state.summaryThreadId),
        parent_id: z.literal(state.forumId),
        flags: z.number(),
      })
      .parse(
        await kfcRequest(
          credentials,
          `/channels/${state.summaryThreadId}`,
          "PATCH",
          { flags: 2 },
          { channelIds: allowed },
        ),
      );
    if (!(pinned.flags & 2)) throw new Error("History summary was not pinned.");
    const forum = z
      .object({
        id: z.literal(state.forumId),
        guild_id: z.literal(kfcGuildId),
        type: z.literal(15),
        default_sort_order: z.literal(1),
        default_forum_layout: z.literal(2),
      })
      .parse(await client.request(`/channels/${state.forumId}`));
    const binding = {
      guildId: kfcGuildId,
      applicationId: kfcApplicationId,
      sourceForumId: source.id,
      forumId: forum.id,
      summaryThreadId: state.summaryThreadId,
    };
    await writeFile(
      path.join(root, "config.json"),
      JSON.stringify(binding, null, 2),
      { mode: 0o600, flag: "wx" },
    );
    console.log(JSON.stringify({ configured: true, ...binding }));
  } finally {
    await release();
  }
}
main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Raid history setup failed",
  );
  process.exitCode = 1;
});
