import { kfcApplicationId } from "../../content/kfc-community";
import {
  discordMessageSchema,
  editionLabels,
  type Edition,
  type MessagePayload,
  type RaidSession,
  type RaidingConfig,
  type RaidingState,
} from "./contracts";
import {
  messageLink,
  safeText,
  sessionDiscordUrl,
  upcomingSessions,
  raidOverviewLimit,
} from "./presentation";
import { signupSummary } from "./signup-summary";
import type { RaidingStore } from "./storage";
import type { RaidingClient } from "./transport";

export function roundupWeek(now: Date, hour: number): string | null {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Berlin",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const field = (name: string): number =>
    Number(parts.find((part) => part.type === name)!.value);
  const day = new Date(
    Date.UTC(field("year"), field("month") - 1, field("day")),
  );
  const sinceMonday = (day.getUTCDay() + 6) % 7;
  if (sinceMonday === 0 && field("hour") < hour) return null;
  day.setUTCDate(day.getUTCDate() - sinceMonday);
  return day.toISOString().slice(0, 10);
}

export function weeklyRoundupPanel(
  game: Edition,
  sessions: readonly RaidSession[],
  config: RaidingConfig,
  state: RaidingState,
  marker: string,
): MessagePayload {
  const target = config.spaces[game].schedule;
  const intro =
    "**Planning your next raid?** Open a raid below, check its rules, then press **Sign up** and choose your character.";
  const outro =
    "Times follow your Discord timezone. **Interested is a reminder, not a character signup.** The live signup has the latest roster and requirements.";
  const visible = sessions.slice(0, raidOverviewLimit);
  const render = (): string => {
    const lines = [intro];
    for (const session of visible)
      lines.push(
        `**[${safeText(session.title, 65)}](${sessionDiscordUrl(session, state.posts)})**\n<t:${Math.floor(Date.parse(session.startsAt) / 1000)}:f> · ${signupSummary(session)}${session.host ? ` · Leader: ${safeText(session.host, 20)}` : ""}`,
      );
    if (sessions.length > visible.length)
      lines.push(
        `${sessions.length - visible.length} more runs are in the live schedule.`,
      );
    return [...lines, outro].join("\n\n");
  };
  let description = render();
  while (description.length > 4096 && visible.length > 1) {
    visible.pop();
    description = render();
  }
  return {
    content: "",
    embeds: [
      {
        title: `${editionLabels[game]} · Raids coming up`,
        description,
        color: game === "forever" ? 0xe7b65b : 0x78bd70,
        footer: { text: marker },
      },
    ],
    components: [
      {
        type: 1,
        components: [
          {
            type: 2,
            style: 5,
            label: "Live raid schedule",
            url: messageLink(target.channelId, target.messageId),
          },
        ],
      },
    ],
    allowed_mentions: { parse: [] },
  };
}

export async function deliverWeeklyRoundups(
  sessions: readonly RaidSession[],
  config: RaidingConfig,
  state: RaidingState,
  store: RaidingStore,
  client: RaidingClient,
  now: Date,
): Promise<void> {
  if (!config.weeklyRoundupEditions.length) return;
  const week = roundupWeek(now, config.digestHour);
  if (!week) return;
  for (const game of new Set(config.weeklyRoundupEditions)) {
    const key = `weekly:${game}:${week}`;
    const receipt = state.digests[key];
    if (receipt?.status === "sent" || receipt?.status === "held") continue;
    const channelId = config.spaces[game].chatId;
    const marker = `KFC weekly raids ${game}:${week}`;
    if (receipt?.status === "creating") {
      const messages = discordMessageSchema
        .array()
        .parse(
          await client.request(`/channels/${channelId}/messages?limit=100`),
        );
      const matches = messages.filter(
        (message): boolean =>
          message.channel_id === channelId &&
          message.author.id === kfcApplicationId &&
          message.author.bot === true &&
          message.embeds.some((embed) => embed.footer?.text === marker),
      );
      state.digests[key] =
        matches.length === 1
          ? { status: "sent", messageId: matches[0].id }
          : { status: "held" };
      await store.save(state);
      await store.journal({
        operation: "weekly-roundup",
        key,
        stage: state.digests[key].status,
      });
      continue;
    }
    const upcoming = upcomingSessions(sessions, game, now, 14).filter(
      (session): boolean =>
        session.eventType === "raid" &&
        Date.parse(session.startsAt) > now.getTime(),
    );
    if (!upcoming.length) continue;

    // Persist intent before the write; an uncertain result is reconciled, never blindly retried.
    state.digests[key] = { status: "creating" };
    await store.save(state);
    await store.journal({
      operation: "weekly-roundup",
      key,
      stage: "creating",
    });
    const message = discordMessageSchema.parse(
      await client.request(
        `/channels/${channelId}/messages`,
        "POST",
        weeklyRoundupPanel(game, upcoming, config, state, marker),
      ),
    );
    if (
      message.author.id !== kfcApplicationId ||
      message.author.bot !== true ||
      message.channel_id !== channelId
    )
      throw new Error(
        "Weekly roundup identity mismatch; reconciliation required.",
      );
    state.digests[key] = { status: "sent", messageId: message.id };
    await store.save(state);
  }
}
