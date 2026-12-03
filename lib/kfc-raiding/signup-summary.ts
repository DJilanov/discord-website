import type { RaidSession } from "./contracts";

export function signupSummary(session: RaidSession): string {
  if (session.confirmed === null || session.registered === null)
    return session.status === "locked" ? "Roster locked" : "View signup";

  const total =
    session.confirmed +
    session.registered +
    (session.pending ?? 0) +
    (session.bench ?? 0);
  const parts = [total ? `${total} signed up` : "No signups yet"];
  if (session.status === "locked") parts.push("roster locked");
  else if (total && session.confirmed === 0)
    parts.push("roster selection pending");

  if (session.confirmed > 0) {
    const selected =
      session.capacity === null
        ? `${session.confirmed} selected`
        : `${session.confirmed}/${session.capacity} selected`;
    parts.push(
      session.capacity !== null && session.confirmed >= session.capacity
        ? `roster full (${selected})`
        : selected,
    );
  } else if (total === 0 && session.capacity !== null) {
    parts.push(`${session.capacity}-player raid`);
  }
  if (session.bench) parts.push(`${session.bench} on bench`);
  return parts.join(" · ");
}
