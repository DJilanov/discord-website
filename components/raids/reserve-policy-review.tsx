"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { EventView } from "@/lib/raids/contracts";
import { guildRaidRulesUrl, reservePolicyLabel } from "@/lib/raids/loot-policy";
import { postRaid } from "./client-data";

export function ReservePolicyReview({
  event,
}: {
  event: EventView;
}): React.JSX.Element {
  const router = useRouter();
  const heading = useId();
  const [accepted, setAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [error, setError] = useState("");
  const busy = submitting || refreshing;
  const rulesUrl = guildRaidRulesUrl(event.description);

  async function acknowledge(): Promise<void> {
    if (!accepted || busy || !event.policyChecksum) return;
    setSubmitting(true);
    setError("");
    try {
      await postRaid(`/api/raids/${event.id}`, {
        operation: "acknowledge",
        acknowledge: true,
        policyChecksum: event.policyChecksum,
      });
      startRefresh(() => router.refresh());
    } catch (cause: unknown) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not accept the loot rules. Try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      className="raid-notice raid-policy-review"
      aria-labelledby={heading}
    >
      <h2 id={heading}>Review loot rules to choose your items</h2>
      <p>
        The raid&apos;s loot rules were updated. Accept them here to unlock the
        item buttons. Your signup and saved reserves stay unchanged.
      </p>
      <p>
        <strong>{reservePolicyLabel(event)}</strong> ·{" "}
        {event.allowDuplicates
          ? "Duplicate reserves allowed"
          : "Unique items only"}
      </p>
      <p>
        <strong>Hard reserves:</strong>{" "}
        {event.hardReserves.length
          ? event.hardReserves
              .map(
                (id) =>
                  event.catalog?.items.find((item) => item.itemId === id)
                    ?.name ?? `Item ${id}`,
              )
              .join(", ")
          : "No items listed"}
        .
      </p>
      {rulesUrl && (
        <p>
          <a
            className="text-link"
            href={rulesUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Read the guild loot rules
          </a>
        </p>
      )}
      {event.description && (
        <details>
          <summary>Full raid details and loot rules</summary>
          <p className="raid-policy-description">{event.description}</p>
        </details>
      )}
      <form
        className="raid-form"
        onSubmit={(input) => {
          input.preventDefault();
          void acknowledge();
        }}
      >
        <label className="raid-check">
          <input
            type="checkbox"
            required
            checked={accepted}
            disabled={busy}
            onChange={(input) => setAccepted(input.target.checked)}
          />
          I have read and accept these loot rules.
        </label>
        {error && <p role="alert">{error}</p>}
        <div className="roster-card-actions">
          <button
            type="submit"
            className="button primary"
            disabled={!accepted || busy || !event.policyChecksum}
          >
            {busy ? "Accepting…" : "Accept rules and choose loot"}
          </button>
          {error && (
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() => startRefresh(() => router.refresh())}
            >
              Reload current rules
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
