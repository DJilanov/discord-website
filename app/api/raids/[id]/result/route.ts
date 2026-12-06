import { z } from "zod";
import { requireMember } from "@/lib/member-auth";
import { raidApi } from "@/lib/raids/api";
import {
  getRaidResult,
  saveRaidResult,
  publishRaidResult,
  retryRaidResult,
} from "@/lib/raids/results-service";
import { resultFormData, storeResultImage } from "@/lib/raids/results-images";
import { deleteStored } from "@/lib/storage";
import { db } from "@/lib/db";
import {
  resultDraftSchema,
  resultSnapshotSchema,
} from "@/lib/raids/results-contracts";
import {
  HttpError,
  readJson,
  requireSameOrigin,
  rateLimit,
} from "@/lib/security";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
interface Context {
  params: Promise<{ id: string }>;
}
export async function GET(
  _request: Request,
  context: Context,
): Promise<Response> {
  return raidApi(async () =>
    getRaidResult(await requireMember(), (await context.params).id),
  );
}
export async function POST(
  request: Request,
  context: Context,
): Promise<Response> {
  return raidApi(async () => {
    requireSameOrigin(request);
    const member = await requireMember();
    const { id } = await context.params;
    await rateLimit(`raid-result:${member.id}`, 12, 60);
    await getRaidResult(member, id);
    if (
      request.headers.get("content-type")?.startsWith("multipart/form-data;")
    ) {
      const form = await resultFormData(request);
      if (
        [...form.keys()].some(
          (key) => !["input", "screenshot"].includes(key),
        ) ||
        form.getAll("input").length !== 1 ||
        form.getAll("screenshot").length > 1
      )
        throw new HttpError(400, "Invalid result form fields.");
      const raw = form.get("input");
      if (typeof raw !== "string")
        throw new HttpError(400, "Result fields are missing.");
      let input: unknown;
      try {
        input = JSON.parse(raw);
      } catch {
        throw new HttpError(400, "Result fields could not be read.");
      }
      const file = form.get("screenshot");
      const image =
        file instanceof File && file.size
          ? await storeResultImage(file)
          : undefined;
      try {
        return await saveRaidResult(member, id, input, image);
      } catch (error: unknown) {
        if (image) {
          const current = await db.foreverRaidResult.findUnique({
            where: { eventId: id },
          });
          const draftKey = current
            ? resultDraftSchema.parse(current.draft).image?.key
            : null;
          const publishedKey = current?.published
            ? resultSnapshotSchema.parse(current.published).image?.key
            : null;
          if (image.key !== draftKey && image.key !== publishedKey)
            await deleteStored(image.key);
        }
        throw error;
      }
    }
    const body = z
      .discriminatedUnion("operation", [
        z
          .object({ operation: z.literal("publish"), input: z.unknown() })
          .strict(),
        z.object({ operation: z.literal("retry") }).strict(),
      ])
      .parse(await readJson(request, 4000));
    return body.operation === "publish"
      ? publishRaidResult(member, id, body.input)
      : retryRaidResult(member, id);
  });
}
