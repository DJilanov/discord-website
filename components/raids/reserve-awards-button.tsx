"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Gift } from "lucide-react";
import type { EventView, SignupView } from "@/lib/raids/contracts";
import { participatingStatuses } from "@/lib/raids/contracts";
import { reserveQuota } from "@/lib/raids/loot-policy";
import { lootRole } from "@/lib/raids/signup-builds";
import {
  noReserveAwards,
  reserveAwardValuesSchema,
  type ReserveAwards,
} from "@/lib/raids/reserve-awards";
import { postRaid } from "./client-data";

interface Props {
  event: EventView;
  signup: SignupView;
  disabled: boolean;
}

export function ReserveAwardsButton({
  event,
  signup,
  disabled,
}: Props): React.JSX.Element | null {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [open, setOpen] = useState(false);
  const [awards, setAwards] = useState<ReserveAwards>(
    signup.reserveAwards ?? noReserveAwards,
  );
  const [clearReserves, setClearReserves] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const busy = saving || saved || refreshing;
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);
  useEffect(() => {
    if (saved && !refreshing) dialog.current?.close();
  }, [saved, refreshing]);
  if (
    !event.isOrganizer ||
    !event.catalog ||
    !event.reserveLimit ||
    !participatingStatuses.some((status) => status === signup.status)
  )
    return null;
  const preview = reserveAwardValuesSchema.safeParse(awards);
  const limit = preview.success
    ? reserveQuota(event, lootRole(signup), {
        ...signup,
        reserveAwards: preview.data,
      })
    : null;
  const exceeds = limit !== null && signup.reserves.length > limit;
  async function save(): Promise<void> {
    if (busy || disabled) return;
    setSaving(true);
    setError("");
    try {
      await postRaid(`/api/raids/${event.id}`, {
        operation: "manage",
        input: {
          action: "set_reserve_awards",
          version: event.version,
          signupId: signup.id,
          awards,
          clearReserves,
        },
      });
      setSaved(true);
      startRefresh(() => router.refresh());
    } catch (cause: unknown) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not save SR awards. Try again.",
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className="raid-edit-signup"
        disabled={disabled || busy}
        aria-label={`Manage SR awards for ${signup.character.name}`}
        onClick={() => {
          setAwards(signup.reserveAwards ?? noReserveAwards);
          setClearReserves(false);
          setError("");
          setOpen(true);
        }}
      >
        <Gift size={14} aria-hidden="true" /> SR awards ·{" "}
        {reserveQuota(event, lootRole(signup), signup)}
      </button>
      {open &&
        createPortal(
          <dialog
            ref={dialog}
            className="raid-signup-editor"
            aria-labelledby={heading}
            onClose={() => {
              setOpen(false);
              setSaved(false);
            }}
            onCancel={(input) => {
              if (busy) input.preventDefault();
            }}
          >
            <h2 id={heading}>SR awards · {signup.character.name}</h2>
            <p>
              The role allowance comes from this raid&apos;s loot settings.
              Consumables and extra bonuses are awarded by the leader.
            </p>
            <form
              className="raid-form"
              onSubmit={(input) => {
                input.preventDefault();
                void save();
              }}
            >
              <label className="raid-check">
                <input
                  type="checkbox"
                  checked={
                    awards.consumables ||
                    event.reserveLimits?.autoConsumables === true
                  }
                  disabled={
                    busy || event.reserveLimits?.autoConsumables === true
                  }
                  onChange={(input) =>
                    setAwards({ ...awards, consumables: input.target.checked })
                  }
                />
                Consuming (+1 SR)
              </label>
              {event.reserveLimits?.autoConsumables && (
                <p className="fine-print">
                  This raid automatically grants the consuming bonus to
                  everyone.
                </p>
              )}
              <label className="raid-check">
                <input
                  type="checkbox"
                  checked={signup.isRaidLead || awards.lead}
                  disabled={busy || signup.isRaidLead}
                  onChange={(input) =>
                    setAwards({ ...awards, lead: input.target.checked })
                  }
                />
                Use leader allowance
              </label>
              <label>
                Extra bonus SR
                <input
                  type="number"
                  min={0}
                  max={10}
                  required
                  disabled={busy}
                  value={awards.bonus}
                  onChange={(input) =>
                    setAwards({ ...awards, bonus: Number(input.target.value) })
                  }
                />
              </label>
              <label>
                Bonus reason
                <input
                  maxLength={300}
                  minLength={awards.bonus ? 3 : undefined}
                  required={awards.bonus > 0}
                  disabled={busy}
                  value={awards.note}
                  onChange={(input) =>
                    setAwards({ ...awards, note: input.target.value })
                  }
                />
              </label>
              <p>
                <strong>Total allowance: {limit ?? "—"} SR</strong> ·{" "}
                {signup.reserves.length} currently saved
              </p>
              {limit === null && (
                <p role="alert">Enter an extra bonus from 0 to 10.</p>
              )}
              {exceeds && (
                <label className="raid-check">
                  <input
                    type="checkbox"
                    checked={clearReserves}
                    disabled={busy}
                    onChange={(input) => setClearReserves(input.target.checked)}
                  />
                  Clear this player&apos;s saved reserves to apply the lower
                  allowance
                </label>
              )}
              {error && <p role="alert">{error}</p>}
              <div className="roster-card-actions">
                <button
                  type="submit"
                  className="button primary"
                  disabled={
                    busy ||
                    disabled ||
                    limit === null ||
                    (exceeds && !clearReserves)
                  }
                >
                  {busy ? "Saving…" : "Save SR awards"}
                </button>
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy}
                  onClick={() => dialog.current?.close()}
                >
                  Cancel
                </button>
                {error && (
                  <button
                    type="button"
                    className="button secondary"
                    disabled={busy}
                    onClick={() => {
                      dialog.current?.close();
                      startRefresh(() => router.refresh());
                    }}
                  >
                    Reload roster
                  </button>
                )}
              </div>
            </form>
          </dialog>,
          document.body,
        )}
    </>
  );
}
