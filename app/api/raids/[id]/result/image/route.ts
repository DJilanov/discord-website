import { db } from "@/lib/db";
import { getMember } from "@/lib/member-auth";
import { readStored } from "@/lib/storage";
import {
  resultDraftSchema,
  resultSnapshotSchema,
} from "@/lib/raids/results-contracts";
import { getRaidResult } from "@/lib/raids/results-service";
import { privateHeaders } from "@/lib/raids/api";
import { apiError } from "@/lib/api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await context.params;
    const url = new URL(request.url);
    const row = await db.foreverRaidResult.findUnique({
      where: { eventId: id },
    });
    if (!row) return new Response(null, { status: 404 });
    const draft = url.searchParams.get("draft") === "1";
    if (draft) {
      const member = await getMember();
      if (!member)
        return new Response(null, { status: 401, headers: privateHeaders });
      await getRaidResult(member, id);
    } else if (!row.publishedAt || !row.published)
      return new Response(null, { status: 404 });
    let payload: unknown = row.published;
    if (!draft && Number(url.searchParams.get("v")) !== row.publishedVersion) {
      const version = Number(url.searchParams.get("v"));
      if (!Number.isSafeInteger(version) || version < 1)
        return new Response(null, { status: 404 });
      const history = await db.foreverRaidAudit.findFirst({
        where: {
          eventId: id,
          action: "result_published",
          details: { path: ["resultVersion"], equals: version },
        },
        select: { details: true },
      });
      payload =
        history?.details &&
        typeof history.details === "object" &&
        !Array.isArray(history.details)
          ? history.details.after
          : null;
      if (!payload) return new Response(null, { status: 404 });
    }
    const result = draft
      ? resultDraftSchema.parse(row.draft)
      : resultSnapshotSchema.parse(payload);
    if (!draft && result.outcome !== "full_clear" && !row.threadId)
      return new Response(null, { status: 404 });
    if (!result.image) return new Response(null, { status: 404 });
    const bytes = await readStored(result.image.key);
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": "image/webp",
        "X-Content-Type-Options": "nosniff",
        "X-Robots-Tag": "noindex",
        "Cache-Control": draft ? "private, no-store" : "public, max-age=300",
        "Content-Length": String(bytes.length),
      },
    });
  } catch (error: unknown) {
    return apiError(error);
  }
}
