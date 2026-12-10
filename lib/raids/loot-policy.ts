import type { ReserveLimits, SignupRole } from "./contracts";
import {
  noReserveAwards,
  reserveAwardValuesSchema,
  reserveAwardsSchema,
  type ReserveAwards,
} from "./reserve-awards";

interface ReservePolicy {
  reserveLimit: number;
  reserveLimits?: ReserveLimits | null;
}
interface ReserveRecipient {
  reserveAwards?: unknown;
  isRaidLead?: boolean;
}

export function guildRaidRulesUrl(description: string): string | null {
  const match =
    /https:\/\/discord\.com\/channels\/1411533815356194968\/1411570010534449173\/([1-9]\d{16,19})(?!\d)/.exec(
      description,
    );
  return match?.[0] ?? null;
}

export function reserveQuota(
  event: ReservePolicy,
  role: SignupRole,
  recipient?: ReserveRecipient,
): number {
  if (role === "participant" || event.reserveLimit === 0) return 0;
  const awards =
    recipient?.reserveAwards == null
      ? noReserveAwards
      : reserveAwardValuesSchema.parse(recipient.reserveAwards);
  const roleLimit = event.reserveLimits?.[role] ?? event.reserveLimit;
  const base =
    recipient?.isRaidLead || awards.lead
      ? Math.max(roleLimit, event.reserveLimits?.lead ?? roleLimit)
      : roleLimit;
  return (
    base +
    Number(Boolean(awards.consumables || event.reserveLimits?.autoConsumables)) +
    awards.bonus
  );
}

export function reserveSnapshotMetadata(
  event: ReservePolicy,
  role: SignupRole,
  recipient: ReserveRecipient,
):
  | {
      reserveAllowance: number;
      isRaidLead: boolean;
      reserveAwards: ReserveAwards | null;
    }
  | Record<string, never> {
  if (
    recipient.reserveAwards == null &&
    event.reserveLimits?.lead === undefined &&
    !event.reserveLimits?.autoConsumables
  )
    return {};
  return {
    reserveAllowance: reserveQuota(event, role, recipient),
    isRaidLead: Boolean(recipient.isRaidLead),
    reserveAwards:
      recipient.reserveAwards == null
        ? null
        : reserveAwardsSchema.parse(recipient.reserveAwards),
  };
}

export function reservePolicyLabel(event: ReservePolicy): string {
  const label = event.reserveLimits
    ? `Tanks ${event.reserveLimits.tank} / Healers ${event.reserveLimits.healer} / DPS ${event.reserveLimits.damage}${event.reserveLimits.lead !== undefined ? ` / Lead ${event.reserveLimits.lead}` : ""} SR`
    : `${event.reserveLimit} SR per character`;
  return event.reserveLimits?.autoConsumables
    ? `${label} · +1 consuming SR for everyone`
    : label;
}
