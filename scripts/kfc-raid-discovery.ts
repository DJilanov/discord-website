import "./env";
import assert from "node:assert/strict";
import { stat } from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { kfcApplicationId, kfcGuildId } from "../content/kfc-community";
import {
  raidForumTopic,
  raidScheduleTopic,
  raidingLayout,
} from "../content/kfc-raiding";
import {
  auditChannelSchema,
  auditCredentialsSchema,
} from "../lib/discord-audit";
import { kfcRequest } from "../lib/kfc-community";
import { sameOverwrites } from "../lib/discord-channel-experience";
import { RaidingStore } from "../lib/kfc-raiding/storage";
import { raidingClient } from "../lib/kfc-raiding/transport";

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { apply: { type: "boolean" } } });
  const store = new RaidingStore(path.join(process.cwd(), ".data/kfc-raiding"));
  if (
    values.apply &&
    process.getuid &&
    (await stat(store.root)).uid !== process.getuid()
  )
    throw new Error(
      "Run this operator as the owner of the raiding state directory.",
    );
  const release = values.apply ? await store.lock() : null;
  try {
    const config = await store.config();
    if (!config) throw new Error("Raiding must be configured first.");
    const credentials = auditCredentialsSchema.parse({
      applicationId: kfcApplicationId,
      guildId: kfcGuildId,
      token: process.env.KFCBOT_TOKEN || process.env.DISCORD_BOT_TOKEN,
    });
    const client = raidingClient(config, credentials.token);
    const identity = await client.request("/users/@me");
    assert(
      identity &&
        typeof identity === "object" &&
        "id" in identity &&
        identity.id === kfcApplicationId,
    );
    const changes = [
      {
        id: config.spaces.forever.schedule.channelId,
        type: 0,
        parent: config.spaces.forever.categoryId,
        patch: {
          name: raidingLayout.forever.scheduleName,
          topic: raidScheduleTopic,
        },
      },
      ...(["forever", "tbc"] as const).map((game) => ({
        id: config.spaces[game].forumId,
        type: 15,
        parent: config.spaces[game].categoryId,
        patch: { topic: raidForumTopic },
      })),
    ];
    const channelIds = new Set(changes.map((change) => change.id));
    for (const change of changes) {
      const route = `/channels/${change.id}`;
      const read = async (): Promise<
        ReturnType<typeof auditChannelSchema.parse>
      > =>
        auditChannelSchema.parse(
          await kfcRequest(credentials, route, "GET", undefined, {
            channelIds,
          }),
        );
      const before = await read();
      assert.equal(before.guild_id, kfcGuildId);
      assert.equal(before.type, change.type);
      assert.equal(before.parent_id, change.parent);
      if (values.apply) {
        if (
          Object.entries(change.patch).some(
            ([key, value]) => before[key as "name" | "topic"] !== value,
          )
        )
          await kfcRequest(credentials, route, "PATCH", change.patch, {
            channelIds,
            recheck: async (): Promise<void> => {
              const current = await read();
              assert(
                sameOverwrites(
                  current.permission_overwrites,
                  before.permission_overwrites,
                ) &&
                  isDeepStrictEqual(
                    { ...current, permission_overwrites: [] },
                    { ...before, permission_overwrites: [] },
                  ),
                "Channel changed during discovery update; retry after reviewing it.",
              );
            },
          });
        const after = await read();
        for (const [key, value] of Object.entries(change.patch))
          assert.equal(after[key as "name" | "topic"], value);
        assert(
          sameOverwrites(
            after.permission_overwrites,
            before.permission_overwrites,
          ),
        );
        assert.equal(after.parent_id, before.parent_id);
        assert.equal(after.position, before.position);
      }
    }
    if (values.apply && !config.weeklyRoundupEditions.includes("forever")) {
      config.weeklyRoundupEditions.push("forever");
      await store.saveConfig(config);
    }
    console.log(
      JSON.stringify(
        {
          applied: !!values.apply,
          changes: changes.map(({ id, patch }) => ({ id, ...patch })),
          weeklyRoundups:
            "Forever only · Mondays after 18:00 Europe/Berlin, with catch-up · next 14 days · no mentions",
        },
        null,
        2,
      ),
    );
  } finally {
    await release?.();
  }
}

main().catch((error: unknown): void => {
  console.error(
    error instanceof Error ? error.message : "Raid discovery update failed.",
  );
  process.exitCode = 1;
});
