import type { Prisma, PrismaClient, ForeverRaidResult } from "@prisma/client";
import { db } from "@/lib/db";
import { HttpError } from "@/lib/security";
import { deleteStored } from "@/lib/storage";
import { requireRaidPilot } from "./config";
import { raidAudienceIncludes } from "./access";
import type { MemberIdentity } from "./contracts";
import { jsonChecksum } from "./json";
import { raidResultsConfig, type RaidResultsConfig } from "./results-config";
import { verifyResultImage } from "./results-images";
import {
  resultFieldsSchema,
  resultDraftSchema,
  resultSnapshotSchema,
  resultViewSchema,
  saveResultSchema,
  publishResultSchema,
  type ResultDraft,
  type ResultView,
} from "./results-contracts";

type Client = Prisma.TransactionClient;
async function organizer(
  client: Client,
  member: MemberIdentity,
  id: string,
  lock = false,
) {
  requireRaidPilot(member.discordId);
  if (lock)
    await client.$queryRaw`SELECT "id" FROM "ForeverRaidEvent" WHERE "id" = ${id} FOR UPDATE`;
  const [event, actor] = await Promise.all([
    client.foreverRaidEvent.findUnique({
      where: { id },
      include: { discordPost: true },
    }),
    client.foreverMember.findUnique({ where: { id: member.id } }),
  ]);
  if (
    !event ||
    !actor?.active ||
    actor.discordId !== member.discordId ||
    !raidAudienceIncludes(event, member.discordId)
  )
    throw new HttpError(404, "Raid not found.");
  if (event.organizerId !== member.id)
    throw new HttpError(
      403,
      "Only this raid's organizer can publish its result.",
    );
  if (event.eventType !== "raid" || event.game !== "forever")
    throw new HttpError(
      409,
      "Result publishing is available for Forever raids.",
    );
  return event;
}
function fields(draft: ResultDraft) {
  return {
    ...resultFieldsSchema.strip().parse(draft),
    hasScreenshot: Boolean(draft.image),
  };
}
function view(
  row: ForeverRaidResult | null,
  eventVersion: number,
  configured: boolean,
  guildId?: string,
): ResultView {
  return resultViewSchema.parse({
    version: row?.version ?? 0,
    eventVersion,
    draft: row ? fields(resultDraftSchema.parse(row.draft)) : null,
    published: row?.published
      ? fields(resultSnapshotSchema.parse(row.published))
      : null,
    status: row?.status ?? "draft",
    publishedVersion: row?.publishedVersion ?? 0,
    deliveredVersion: row?.deliveredVersion ?? 0,
    archiveDone: row?.archiveDone ?? false,
    configured,
    discordUrl:
      row?.threadId && guildId
        ? `https://discord.com/channels/${guildId}/${row.threadId}/${row.threadId}`
        : null,
  });
}
export async function getRaidResult(
  member: MemberIdentity,
  id: string,
  database: PrismaClient = db,
  configuration?: RaidResultsConfig,
): Promise<ResultView> {
  const event = await organizer(database, member, id);
  const config = configuration ?? (await raidResultsConfig());
  const row = await database.foreverRaidResult.findUnique({
    where: { eventId: id },
  });
  return view(row, event.version, Boolean(config), config?.guildId);
}
function validateFinish(draft: ResultDraft, startsAt: Date): void {
  const time = Date.parse(draft.completedAt);
  if (
    time > Date.now() + 5000 ||
    (draft.outcome !== "cancelled" && time < startsAt.getTime())
  )
    throw new HttpError(
      400,
      "Completion must be after the raid starts and cannot be in the future.",
    );
  if (draft.outcome === "full_clear" && (!draft.image || !draft.finalBoss))
    throw new HttpError(
      400,
      "A full clear needs the final boss's name and a screenshot.",
    );
}
export async function saveRaidResult(
  member: MemberIdentity,
  id: string,
  raw: unknown,
  image: ResultDraft["image"] | undefined,
  database: PrismaClient = db,
  configuration?: RaidResultsConfig,
): Promise<ResultView> {
  const input = saveResultSchema.parse(raw);
  let discarded: string | null = null;
  await database.$transaction(async (client) => {
    const event = await organizer(client, member, id, true);
    const old = await client.foreverRaidResult.findUnique({
      where: { eventId: id },
    });
    if (
      event.version !== input.eventVersion ||
      (old?.version ?? 0) !== input.resultVersion
    )
      throw new HttpError(
        409,
        "This raid or result changed. Refresh before editing it.",
      );
    const oldDraft = old ? resultDraftSchema.parse(old.draft) : null;
    const published = old?.published
      ? resultSnapshotSchema.parse(old.published)
      : null;
    const draft = resultDraftSchema.parse({
      ...resultFieldsSchema.strip().parse(input),
      image:
        image ?? (input.removeScreenshot ? null : (oldDraft?.image ?? null)),
    });
    validateFinish(draft, event.startsAt);
    if (
      oldDraft?.image &&
      oldDraft.image.key !== draft.image?.key &&
      oldDraft.image.key !== published?.image?.key
    )
      discarded = oldDraft.image.key;
    await client.foreverRaidResult.upsert({
      where: { eventId: id },
      create: { eventId: id, draft },
      update: { draft, version: { increment: 1 } },
    });
  });
  if (discarded)
    await deleteStored(discarded).catch(() => {
      console.error(
        "Unused raid result draft screenshot could not be removed.",
      );
    });
  return getRaidResult(member, id, database, configuration);
}

export async function retryRaidResult(
  member: MemberIdentity,
  id: string,
  database: PrismaClient = db,
  configuration?: RaidResultsConfig,
): Promise<ResultView> {
  await database.$transaction(async (client) => {
    await organizer(client, member, id, true);
    const row = await client.foreverRaidResult.findUnique({
      where: { eventId: id },
    });
    if (!row?.published || !["blocked", "uncertain"].includes(row.status))
      throw new HttpError(409, "There is no held result delivery to retry.");
    await client.foreverRaidResult.update({
      where: { eventId: id },
      data: {
        status:
          row.status === "uncertain" || row.lastError === "uncertain_create"
            ? "uncertain"
            : "pending",
        nextAttemptAt: new Date(),
        leaseId: null,
        leaseUntil: null,
      },
    });
  });
  return getRaidResult(member, id, database, configuration);
}
export async function publishRaidResult(
  member: MemberIdentity,
  id: string,
  raw: unknown,
  database: PrismaClient = db,
  configuration?: RaidResultsConfig,
  checkImage: typeof verifyResultImage = verifyResultImage,
): Promise<ResultView> {
  const input = publishResultSchema.parse(raw);
  const config = configuration ?? (await raidResultsConfig());
  if (!config)
    throw new HttpError(503, "The Passed raids forum is not configured yet.");
  await database.$transaction(async (client) => {
    const event = await organizer(client, member, id, true);
    await client.$queryRaw`SELECT "eventId" FROM "ForeverRaidResult" WHERE "eventId" = ${id} FOR UPDATE`;
    const row = await client.foreverRaidResult.findUnique({
      where: { eventId: id },
    });
    if (!row) throw new HttpError(409, "Preview the result before publishing.");
    const hash = jsonChecksum({
      eventId: id,
      resultVersion: input.resultVersion,
    });
    if (row.requestKey === input.requestKey) {
      if (row.requestHash !== hash)
        throw new HttpError(
          409,
          "This publish request was already used for a different revision.",
        );
      return;
    }
    if (
      event.version !== input.eventVersion ||
      row.version !== input.resultVersion
    )
      throw new HttpError(
        409,
        "This raid or result changed. Preview it again before publishing.",
      );
    if (
      row.status === "delivering" ||
      (row.status === "uncertain" && !row.threadId)
    )
      throw new HttpError(
        409,
        "Discord delivery is being reconciled. Wait before publishing another revision.",
      );
    const draft = resultDraftSchema.parse(row.draft);
    validateFinish(draft, event.startsAt);
    if (draft.outcome === "full_clear" && draft.image)
      await checkImage(draft.image);
    const post = event.discordPost;
    if (
      !post?.messageId ||
      post.guildId !== config.guildId ||
      post.visibility !== "community" ||
      !post.approvedAt
    )
      throw new HttpError(
        409,
        "Publish an approved KFC raid signup before recording its result.",
      );
    const snapshot = resultSnapshotSchema.parse({
      ...draft,
      event: {
        title: event.title,
        raidName: event.raidName,
        game: event.game,
        leader: event.leaderName || member.displayName,
        assistant: event.assistantName,
        capacity: event.capacity,
        startsAt: event.startsAt.toISOString(),
        discordUrl: `https://discord.com/channels/${post.guildId}/${post.channelId}/${post.messageId}`,
      },
    });
    const nextVersion = row.version + 1;
    await client.foreverRaidResult.update({
      where: { eventId: id },
      data: {
        published: snapshot,
        publishedAt: new Date(),
        publishedBy: member.id,
        version: nextVersion,
        publishedVersion: nextVersion,
        requestKey: input.requestKey,
        requestHash: hash,
        status: "pending",
        lastError: null,
        nextAttemptAt: new Date(),
        archiveDone: draft.outcome === "full_clear" ? false : row.archiveDone,
        leaseId: null,
        leaseUntil: null,
      },
    });
    await client.foreverRaidEvent.update({
      where: { id },
      data: {
        status:
          draft.outcome === "full_clear"
            ? "finished"
            : ["finished", "cancelled"].includes(event.status)
              ? "locked"
              : event.status,
        version: { increment: 1 },
      },
    });
    await client.foreverRaidDiscordPost.update({
      where: { eventId: id },
      data: {
        desiredVersion: event.version + 1,
        status: "pending",
        nextAttemptAt: new Date(),
      },
    });
    if (draft.outcome === "full_clear")
      await client.foreverRaidNotification.updateMany({
        where: {
          invitationId: {
            in: (
              await client.foreverRaidRosterInvitation.findMany({
                where: { eventId: id },
                select: { id: true },
              })
            ).map((invite) => invite.id),
          },
          status: { in: ["pending", "blocked", "failed"] },
        },
        data: { status: "cancelled", leaseId: null, leaseUntil: null },
      });
    await client.foreverRaidAudit.create({
      data: {
        eventId: id,
        actorId: member.id,
        action: "result_published",
        details: {
          before: row.published ?? null,
          after: snapshot,
          resultVersion: nextVersion,
        },
      },
    });
  });
  return getRaidResult(member, id, database, configuration);
}
