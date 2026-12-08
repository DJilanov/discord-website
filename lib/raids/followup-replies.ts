import { buildOptionsSchema, buildKey } from "./signup-builds";
import type {
  Prisma,
  PrismaClient,
  ForeverRaidNativeWork,
} from "@prisma/client";
import { HttpError } from "@/lib/security";
import { storedCharacterSchema, signupRoles } from "./contracts";
import { z } from "zod";
import { raidService } from "./service";
import { raidDestinationForPost } from "./discord-settings";
import { raidAudienceIncludes } from "./access";
import { followupTermsHash } from "./followup-plan";
import {
  followupInteractionSchema,
  validateFollowupSource,
} from "./followup-interactions";
import { nativeMessageSchema, type NativeMessage } from "./native-contracts";
import { rosterMembership, type MembershipCheck } from "./roster-confirmations";

function reply(
  text: string,
  url?: string | null,
  retryControl?: string,
): NativeMessage {
  const buttons = [
    ...(retryControl
      ? [
          {
            type: 2 as const,
            style: 1 as const,
            label: "Try again",
            custom_id: retryControl,
          },
        ]
      : []),
    ...(url
      ? [{ type: 2 as const, style: 5 as const, label: "Open raid", url }]
      : []),
  ];
  return nativeMessageSchema.parse({
    content: text,
    embeds: [],
    allowed_mentions: { parse: [] },
    components: buttons.length ? [{ type: 1, components: buttons }] : [],
  });
}

export async function processFollowupInteraction(
  work: ForeverRaidNativeWork,
  database: PrismaClient,
  membership: MembershipCheck = rosterMembership,
): Promise<NativeMessage> {
  const input = followupInteractionSchema.parse(work.input);
  if (input.id !== work.id || input.user.id !== work.actorId)
    throw new Error("Next raid interaction identity mismatch");
  let url: string | null = null;
  let validated = false;
  let response: NativeMessage;
  try {
    const invite = await validateFollowupSource(input, database);
    validated = true;
    const followup = await database.foreverRaidFollowup.findUniqueOrThrow({
      where: { id: invite.followupId },
    });
    if (!followup.targetEventId)
      throw new HttpError(
        409,
        "The next raid is still being prepared. Try again shortly.",
      );
    const [target, member] = await Promise.all([
      database.foreverRaidEvent.findUniqueOrThrow({
        where: { id: followup.targetEventId },
        include: { discordPost: true },
      }),
      database.foreverMember.findUnique({ where: { id: invite.memberId } }),
    ]);
    const post = target.discordPost;
    if (
      !member?.active ||
      member.discordId !== work.actorId ||
      !post?.approvedAt ||
      !post.messageId ||
      !raidDestinationForPost(post) ||
      !raidAudienceIncludes(target, work.actorId)
    )
      throw new HttpError(
        403,
        "This raid invitation is no longer available to this account.",
      );
    url = `https://discord.com/channels/${post.guildId}/${post.channelId}/${post.messageId}`;
    const access = await membership(work.actorId, post.guildId);
    if (access !== "member")
      throw new HttpError(
        access === "not_member" ? 403 : 503,
        access === "not_member"
          ? "Join the raid's Discord server before signing up."
          : "Discord membership could not be checked. Try this invitation again shortly.",
      );
    if (work.response) return nativeMessageSchema.parse(work.response);
    response = await database.$transaction(
      async (client): Promise<NativeMessage> => {
        await client.$queryRaw`SELECT "id" FROM "ForeverRaidNativeWork" WHERE "id" = ${work.id} FOR UPDATE`;
        const currentWork =
          await client.foreverRaidNativeWork.findUniqueOrThrow({
            where: { id: work.id },
          });
        if (
          currentWork.leaseId !== work.leaseId ||
          currentWork.expiresAt <= new Date()
        )
          throw new Error("Next raid interaction lease expired");
        if (currentWork.response)
          return nativeMessageSchema.parse(currentWork.response);
        await client.$queryRaw`SELECT "id" FROM "ForeverRaidFollowupInvitation" WHERE "id" = ${invite.id} FOR UPDATE`;
        const current = await validateFollowupSource(input, client);
        let message: NativeMessage;
        if (current.state === "signed_up")
          message = reply(
            "This invitation has already been accepted. Open the raid to check or change your signup.",
            url,
          );
        else if (current.state === "declined")
          message = reply(
            "This invitation was dismissed. You can still open the raid and sign up while places are available.",
            url,
          );
        else if (input.data.custom_id.endsWith(":decline")) {
          await client.foreverRaidFollowupInvitation.update({
            where: { id: current.id },
            data: { state: "declined", repliedAt: new Date() },
          });
          message = reply(
            "Invitation dismissed. Any signup you already made is unchanged; manage it from the raid if needed.",
            url,
          );
        } else {
          await client.$queryRaw`SELECT "id" FROM "ForeverRaidEvent" WHERE "id" = ${target.id} FOR UPDATE`;
          const service = raidService(database, client);
          const event = await service.get(member, target.id);
          if (
            event.status !== "open" ||
            Date.parse(event.signupClosesAt) <= Date.now()
          )
            throw new HttpError(
              409,
              "Signups have closed. Contact the raid leader if you can still attend.",
            );
          if (followupTermsHash(event) !== current.termsHash)
            throw new HttpError(
              409,
              "The raid details changed after this invitation. Open the raid to review them and sign up.",
            );
          const existing = event.signups.find(
            (signup) =>
              signup.isMine &&
              ["accepted", "registered", "pending", "bench"].includes(
                signup.status,
              ),
          );
          if (!existing) {
            const character = storedCharacterSchema.parse(current.character);
            if (!character.specialization)
              throw new HttpError(
                409,
                "Choose your character's specialization in the raid before signing up.",
              );
            const profile = await client.foreverCharacter.findFirstOrThrow({ where: { id: current.characterId, memberId: member.id } });
            const preferences = profile.buildOptions === null ? null : buildOptionsSchema.parse(profile.buildOptions);
            const preferred = current.role === "participant" ? null : { specialization: character.specialization, role: z.enum(["tank", "healer", "damage"]).parse(current.role) };
            await service.signup(member, event.id, {
              characterId: current.characterId,
              specialization: character.specialization,
              role: z.enum(signupRoles).parse(current.role),
              acknowledge: true,
              policyChecksum: event.policyChecksum,
              ...(preferences && preferred ? { buildOptions: { preferred, alternatives: [preferences.preferred, ...preferences.alternatives].filter((build) => buildKey(build) !== buildKey(preferred)) } } : {}),
            });
          }
          await client.foreverRaidFollowupInvitation.update({
            where: { id: current.id },
            data: { state: "signed_up", repliedAt: new Date() },
          });
          message = reply(
            existing
              ? "You are already signed up. Your existing character and role were kept."
              : "You're signed up with your previous character and role. The leader selects the final roster.",
            url,
          );
        }
        await client.foreverRaidNativeWork.update({
          where: { id: work.id },
          data: {
            response: message as unknown as Prisma.InputJsonValue,
            status: "responding",
          },
        });
        return message;
      },
      { timeout: 15000, maxWait: 2000 },
    );
  } catch (error: unknown) {
    if (error instanceof HttpError)
      response = reply(
        error.message,
        url,
        validated && error.status >= 500 ? input.data.custom_id : undefined,
      );
    else if (error instanceof z.ZodError)
      response = reply(
        "Your saved character needs review. Open the raid to choose your character and role.",
        url,
      );
    else throw error;
    await database.foreverRaidNativeWork.updateMany({
      where: { id: work.id, leaseId: work.leaseId },
      data: {
        response: response as unknown as Prisma.InputJsonValue,
        status: "responding",
      },
    });
  }
  return response;
}
