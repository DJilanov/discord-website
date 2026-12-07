"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import type { EventView, SignupView } from "@/lib/raids/contracts";
import { postRaid } from "./client-data";

interface Props {
  event: EventView;
  signup: SignupView;
  disabled: boolean;
}

export function RemoveRosterButton({
  event,
  signup,
  disabled,
}: Props): React.JSX.Element | null {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [open, setOpen] = useState(false);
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

  if (!event.isOrganizer || !["accepted", "bench"].includes(signup.status))
    return null;

  async function remove(): Promise<void> {
    if (busy || disabled) return;
    setError("");
    setSaving(true);
    try {
      await postRaid(`/api/raids/${event.id}`, {
        operation: "manage",
        input: {
          action: "remove_from_roster",
          version: event.version,
          signupId: signup.id,
        },
      });
      setSaved(true);
      startRefresh(() => router.refresh());
    } catch (cause: unknown) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not remove this player. Try again.",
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
        aria-label={`Remove ${signup.character.name} from roster`}
        onClick={() => {
          setError("");
          setOpen(true);
        }}
      >
        <X size={14} aria-hidden="true" /> Remove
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
            <h2 id={heading}>Remove {signup.character.name} from roster?</h2>
            <p>
              Their place will be freed. They will stay in{" "}
              {event.admission === "open" ? "Signed up" : "Awaiting approval"},
              so you can select them again later.
            </p>
            {event.rosterPublished && (
              <p>
                The published Discord roster and their attendance invitation
                will update automatically.
              </p>
            )}
            {error && <p role="alert">{error}</p>}
            <div className="roster-card-actions">
              <button
                type="button"
                className="button primary"
                disabled={busy || disabled}
                onClick={() => void remove()}
              >
                {busy ? "Removing…" : "Remove from roster"}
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
          </dialog>,
          document.body,
        )}
    </>
  );
}
