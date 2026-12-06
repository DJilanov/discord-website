import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { kfcGuildId, kfcApplicationId } from "@/content/kfc-community";
import {
  resultSnapshotSchema,
  hasConfirmedRaidClear,
} from "@/lib/raids/results-contracts";
import type { RaidingConfig } from "./contracts";

export async function completeManagedRaidEvents(
  database: Pick<PrismaClient, "foreverRaidEvent">,
  config: RaidingConfig,
  request: typeof fetch = fetch,
): Promise<void> {
  const bound = Object.keys(config.managedNativeEvents);
  if (!bound.length) return;
  const eventsWithResults = await database.foreverRaidEvent.findMany({
    where: {
      id: { in: bound },
      status: "finished",
      result: { is: { publishedAt: { not: null } } },
    },
    select: { id: true, result: { select: { published: true } } },
  });
  const results = eventsWithResults.flatMap((event) =>
    event.result?.published
      ? [{ eventId: event.id, published: event.result.published }]
      : [],
  );
  if (!results.length) return;
  const token = process.env.KFCBOT_TOKEN || process.env.DISCORD_BOT_TOKEN;
  if (!token) throw new Error("Calendar completion credentials unavailable.");
  async function call(
    route: string,
    method = "GET",
    body?: unknown,
  ): Promise<unknown> {
    const response = await request(`https://discord.com/api/v10${route}`, {
      method,
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: `Bot ${token}`,
        "Content-Type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok)
      throw new Error(`Calendar completion HTTP ${response.status}`);
    return response.json();
  }
  z.object({ id: z.literal(kfcApplicationId), bot: z.literal(true) }).parse(
    await call("/users/@me"),
  );
  const nativeSchema = z.object({
    id: z.string(),
    guild_id: z.literal(kfcGuildId),
    creator_id: z.literal(kfcApplicationId),
    status: z.number(),
    entity_metadata: z.object({ location: z.string() }).nullable(),
  });
  const events = z
    .array(z.unknown())
    .parse(await call(`/guilds/${kfcGuildId}/scheduled-events`))
    .flatMap((raw) => {
      const event = nativeSchema.safeParse(raw);
      return event.success ? [event.data] : [];
    });
  for (const result of results) {
    if (!hasConfirmedRaidClear(result.published)) continue;
    const event = events.find(
      (row) => row.id === config.managedNativeEvents[result.eventId],
    );
    if (!event || ![1, 2].includes(event.status)) continue;
    const snapshot = resultSnapshotSchema.parse(result.published);
    if (event.entity_metadata?.location !== snapshot.event.discordUrl)
      throw new Error(
        "Completed calendar event location changed; review its binding.",
      );
    const route = `/guilds/${kfcGuildId}/scheduled-events/${event.id}`;
    const terminal =
      snapshot.outcome === "cancelled" && event.status === 1 ? 4 : 3;
    if (event.status === 1 && terminal === 3)
      await call(route, "PATCH", { status: 2 });
    const updated = z
      .object({
        id: z.literal(event.id),
        guild_id: z.literal(kfcGuildId),
        status: z.literal(terminal),
      })
      .parse(await call(route, "PATCH", { status: terminal }));
    if (updated.status !== terminal)
      throw new Error("Calendar completion readback mismatch.");
  }
}
