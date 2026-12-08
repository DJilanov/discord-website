"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Layers } from "lucide-react";
import type { EventView, SignupView } from "@/lib/raids/contracts";
import {
  assignedBuild,
  buildFromKey,
  buildKey,
  buildLabel,
  lootBuild,
  offeredBuilds,
  type CombatBuild,
} from "@/lib/raids/signup-builds";
import { postRaid } from "./client-data";

interface Props {
  event: EventView;
  signup: SignupView;
  disabled: boolean;
  suggested?: CombatBuild;
  partyIndex?: number;
}

export function BuildAssignmentButton({
  event,
  signup,
  disabled,
  suggested,
  partyIndex,
}: Props): React.JSX.Element | null {
  const offers = offeredBuilds(signup);
  const current = assignedBuild(signup);
  const initial = suggested ?? current ?? offers[0];
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [open, setOpen] = useState(false);
  const [selection, setSelection] = useState(initial ? buildKey(initial) : "");
  const [exception, setException] = useState(Boolean(signup.lootOverride));
  const [lootSelection, setLootSelection] = useState(
    signup.lootOverride
      ? buildKey(signup.lootOverride)
      : offers[0]
        ? buildKey(offers[0])
        : "",
  );
  const [reason, setReason] = useState(signup.lootOverride?.reason ?? "");
  const [clearReserves, setClearReserves] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const busy = saving || saved || refreshing;
  const nextLoot = exception ? lootSelection : selection;
  const oldLoot = lootBuild(signup);
  const needsClear =
    signup.reserves.length > 0 &&
    nextLoot !== (oldLoot ? buildKey(oldLoot) : "");
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);
  useEffect(() => {
    if (saved && !refreshing) dialog.current?.close();
  }, [saved, refreshing]);
  if (!event.isOrganizer || !offers.length) return null;

  async function save(): Promise<void> {
    if (
      busy ||
      disabled ||
      (needsClear && !clearReserves) ||
      (exception && reason.trim().length < 3)
    )
      return;
    setSaving(true);
    setError("");
    try {
      await postRaid(`/api/raids/${event.id}`, {
        operation: "manage",
        input: {
          action: "admit",
          version: event.version,
          signupId: signup.id,
          status: "accepted",
          build: buildFromKey(selection),
          lootOverride: exception
            ? { ...buildFromKey(lootSelection), reason: reason.trim() }
            : null,
          clearReserves,
          ...(partyIndex === undefined ? {} : { partyIndex }),
        },
      });
      setSaved(true);
      startRefresh(() => router.refresh());
    } catch (cause: unknown) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not save this assignment.",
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
        aria-label={`Choose ${signup.character.name}'s raid spec and loot`}
        onClick={() => {
          setSelection(buildKey(initial!));
          setException(Boolean(signup.lootOverride));
          setLootSelection(
            signup.lootOverride
              ? buildKey(signup.lootOverride)
              : buildKey(offers[0]),
          );
          setReason(signup.lootOverride?.reason ?? "");
          setClearReserves(false);
          setError("");
          setOpen(true);
        }}
      >
        <Layers size={14} aria-hidden="true" />
        {signup.status === "accepted" ? "Role / loot" : "Select role"}
      </button>
      {open &&
        createPortal(
          <dialog
            ref={dialog}
            className="raid-signup-editor"
            aria-labelledby={heading}
            onClose={() => setOpen(false)}
            onCancel={(input) => {
              if (busy) input.preventDefault();
            }}
          >
            <h2 id={heading}>
              Select {signup.character.name}&apos;s raid build
            </h2>
            <p>
              One player, one place. Choose a build they offered. A published
              assignment change requires a fresh attendance confirmation.
            </p>
            <form
              className="raid-form"
              onSubmit={(input) => {
                input.preventDefault();
                void save();
              }}
            >
              <label>
                Assigned raid spec
                <select
                  aria-label="Assigned raid spec"
                  value={selection}
                  disabled={busy}
                  onChange={(input) => {
                    setSelection(input.currentTarget.value);
                    setClearReserves(false);
                  }}
                >
                  {offers.map((build, index) => (
                    <option key={buildKey(build)} value={buildKey(build)}>
                      {buildLabel(build)} ·{" "}
                      {index === 0 ? "Preferred MS" : "Off-spec"}
                    </option>
                  ))}
                </select>
              </label>
              <label className="raid-check">
                <input
                  type="checkbox"
                  checked={exception}
                  disabled={busy || offers.length < 2}
                  onChange={(input) => {
                    setException(input.currentTarget.checked);
                    setClearReserves(false);
                  }}
                />
                Agree a different MS loot spec
              </label>
              {exception ? (
                <>
                  <label>
                    MS loot spec
                    <select
                      aria-label="MS loot spec"
                      value={lootSelection}
                      disabled={busy}
                      onChange={(input) => {
                        setLootSelection(input.currentTarget.value);
                        setClearReserves(false);
                      }}
                    >
                      {offers.map((build) => (
                        <option key={buildKey(build)} value={buildKey(build)}>
                          {buildLabel(build)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Loot agreement
                    <textarea
                      required
                      minLength={3}
                      maxLength={500}
                      disabled={busy}
                      value={reason}
                      onChange={(input) => setReason(input.currentTarget.value)}
                      placeholder="Record the exception agreed with the player"
                    />
                  </label>
                </>
              ) : (
                <p className="fine-print">
                  MS loot: {buildLabel(buildFromKey(selection))} · assigned raid
                  spec.
                </p>
              )}
              {needsClear && (
                <label className="raid-check">
                  <input
                    type="checkbox"
                    checked={clearReserves}
                    disabled={busy}
                    onChange={(input) =>
                      setClearReserves(input.currentTarget.checked)
                    }
                  />
                  Clear this player&apos;s {signup.reserves.length} soft
                  reserve(s). They must choose again for the new MS loot spec.
                </label>
              )}
              {error && <p role="alert">{error}</p>}
              <div className="roster-card-actions">
                <button
                  className="button primary"
                  disabled={
                    busy ||
                    (needsClear && !clearReserves) ||
                    (exception && reason.trim().length < 3)
                  }
                >
                  {busy
                    ? "Saving…"
                    : signup.status === "accepted"
                      ? "Save assignment"
                      : "Add to roster"}
                </button>
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy}
                  onClick={() => dialog.current?.close()}
                >
                  Cancel
                </button>
              </div>
            </form>
          </dialog>,
          document.body,
        )}
    </>
  );
}
