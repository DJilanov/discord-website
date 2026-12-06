import { SITE_URL } from "@/lib/config";
import { discordText } from "./discord-format";
import type { NativeMessage } from "./native-contracts";
import {
  resultLabels,
  resultSnapshotSchema,
  type ResultSnapshot,
} from "./results-contracts";

export function resultMarker(eventId: string): string {
  return `Raid result ${eventId}`;
}
export function resultCard(
  eventId: string,
  revision: number,
  result: ResultSnapshot,
): NativeMessage {
  const completed = Math.floor(Date.parse(result.completedAt) / 1000);
  return {
    content: "",
    allowed_mentions: { parse: [] as never[] },
    embeds: [
      {
        title: `${resultLabels[result.outcome]} · ${discordText(result.event.raidName, 100)}`,
        description: [
          `**${discordText(result.event.title, 150)}**`,
          `<t:${completed}:f> · ${result.event.capacity}-player run`,
          `**Leader:** ${discordText(result.event.leader, 80)}${result.event.assistant ? `\n**Assistant:** ${discordText(result.event.assistant, 80)}` : ""}`,
          ...(result.finalBoss
            ? [`**Final boss:** ${discordText(result.finalBoss, 100)}`]
            : []),
          ...(result.recap ? [discordText(result.recap, 1000)] : []),
          result.outcome === "full_clear"
            ? "Full clear confirmed by the raid organizer."
            : "Result corrected by the organizer. This run is not counted as a full clear.",
        ].join("\n\n"),
        color: result.outcome === "full_clear" ? 0x64b38b : 0xd4a84b,
        ...(result.image
          ? {
              image: {
                url: `${SITE_URL}/api/raids/${eventId}/result/image?v=${revision}`,
              },
            }
          : {}),
        footer: { text: resultMarker(eventId) },
      },
    ],
    components: [
      {
        type: 1,
        components: [
          {
            type: 2,
            style: 5,
            label: "Original raid",
            url: result.event.discordUrl,
          },
          {
            type: 2,
            style: 5,
            label: "Upcoming raids",
            url: "https://discord.com/channels/1411533815356194968/1565932272631283853",
          },
          ...(result.logsUrl
            ? [
                {
                  type: 2 as const,
                  style: 5 as const,
                  label: "Combat logs",
                  url: result.logsUrl,
                },
              ]
            : []),
        ],
      },
    ],
  };
}
export interface ClearSummary {
  total: number;
  byRaid: Record<string, number>;
}
export function clearSummary(
  rows: readonly {
    published: unknown;
    threadId: string | null;
    publishedVersion: number;
    deliveredVersion: number;
  }[],
): ClearSummary {
  const counts: ClearSummary = { total: 0, byRaid: {} };
  for (const row of rows) {
    if (
      !row.threadId ||
      row.deliveredVersion !== row.publishedVersion ||
      !row.published ||
      typeof row.published !== "object"
    )
      continue;
    const parsed = resultSnapshotSchema.safeParse(row.published);
    if (!parsed.success) continue;
    const result = parsed.data;
    if (
      result.outcome !== "full_clear" ||
      !result.event?.raidName ||
      !result.image
    )
      continue;
    counts.total++;
    counts.byRaid[result.event.raidName] =
      (counts.byRaid[result.event.raidName] ?? 0) + 1;
  }
  return counts;
}
export function clearSummaryMessage(summary: ClearSummary): NativeMessage {
  return {
    content: "",
    allowed_mentions: { parse: [] as never[] },
    components: [
      {
        type: 1,
        components: [
          {
            type: 2,
            style: 5,
            label: "Join an upcoming raid",
            url: "https://discord.com/channels/1411533815356194968/1565932272631283853",
          },
        ],
      },
    ],
    embeds: [
      {
        title: "KFC · Documented raid clears",
        color: 0xe7b65b,
        description: [
          `**${summary.total} successful ${summary.total === 1 ? "run" : "runs"} documented**`,
          ...Object.entries(summary.byRaid)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([raid, count]) => `**${discordText(raid, 100)}:** ${count}`),
          "Each full clear is confirmed by its organizer, with a final-boss screenshot and a link to the original raid. Each run counts once.",
          ...(summary.total
            ? []
            : [
                "Our first documented clear will appear here after the raid. Older raids are not counted without an entered result and screenshot.",
              ]),
        ].join("\n\n"),
        footer: { text: "KFC raid history · Maintained automatically" },
      },
    ],
  };
}
