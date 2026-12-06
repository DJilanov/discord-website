import { requireMember } from "@/lib/member-auth";
import { raidApi } from "@/lib/raids/api";
import {
  createRaidFollowup,
  getRaidFollowup,
  retryRaidFollowupInvitations,
} from "@/lib/raids/followups";
import { readJson, requireSameOrigin, rateLimit } from "@/lib/security";
import { z } from "zod";
import { followupRequestSchema } from "@/lib/raids/followup-contracts";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
interface Context {
  params: Promise<{ id: string }>;
}
const actionSchema = z.discriminatedUnion("operation", [
  z
    .object({ operation: z.literal("create"), input: followupRequestSchema })
    .strict(),
  z.object({ operation: z.literal("retry") }).strict(),
]);

export async function GET(
  _request: Request,
  context: Context,
): Promise<Response> {
  return raidApi(async () =>
    getRaidFollowup(await requireMember(), (await context.params).id),
  );
}

export async function POST(
  request: Request,
  context: Context,
): Promise<Response> {
  return raidApi(async () => {
    requireSameOrigin(request);
    const member = await requireMember();
    await rateLimit(`raids:followup:${member.id}`, 10, 60);
    const body = actionSchema.parse(await readJson(request, 3000));
    const { id } = await context.params;
    return body.operation === "create"
      ? createRaidFollowup(member, id, body.input)
      : retryRaidFollowupInvitations(member, id);
  });
}
