import type { ForeverRaidFollowupInvitation } from "@prisma/client";
import { storedCharacterSchema, type EventView } from "./contracts";
import { nativeMessageSchema, type NativeMessage } from "./native-contracts";
import { discordText } from "./discord-format";

export function followupInvitationMessage(
  invitation: ForeverRaidFollowupInvitation,
  event: EventView,
): NativeMessage {
  const character = storedCharacterSchema.parse(invitation.character);
  if (!event.discord?.url) throw new Error("Next raid signup is not published");
  return nativeMessageSchema.parse({
    content: "",
    embeds: [
      {
        title: `Your next raid · ${discordText(event.title, 150)}`,
        description: [
          `You were rostered for the previous run. **${discordText(event.leaderName || "The raid leader", 80)}** invites you back.`,
          `**When:** <t:${Math.floor(Date.parse(event.startsAt) / 1000)}:F>`,
          `**Character:** ${discordText(character.name, 60)} · ${discordText(character.specialization || "", 60)} ${character.className} · ${invitation.role}`,
          `**Raid rules**\n${discordText(event.description, 2400)}`,
          "Join with this character to sign up. The leader selects the final roster. Use Open raid to review details or choose a different character.",
        ].join("\n\n"),
        color: 0x7b9b6b,
      },
    ],
    components: [
      {
        type: 1,
        components: [
          {
            type: 2,
            style: 3,
            label: "Join with this character",
            custom_id: `rnext:${invitation.id}:join`,
          },
          {
            type: 2,
            style: 2,
            label: "No thanks",
            custom_id: `rnext:${invitation.id}:decline`,
          },
          { type: 2, style: 5, label: "Open raid", url: event.discord.url },
        ],
      },
    ],
    allowed_mentions: { parse: [] },
  });
}
