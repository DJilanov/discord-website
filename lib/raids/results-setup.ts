import type { z } from "zod";
import type { auditChannelSchema } from "../discord-audit";

export function resultSourceFingerprint(
  source: z.infer<typeof auditChannelSchema>,
): string {
  return JSON.stringify({
    ...source,
    // Discord does not promise a stable ordering for equivalent overwrites.
    permission_overwrites: [...source.permission_overwrites].sort(
      (left, right): number =>
        left.type - right.type || left.id.localeCompare(right.id),
    ),
  });
}
