"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  useTransition,
  type FormEvent,
} from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import type { EventView, SignupView } from "@/lib/raids/contracts";
import { confirmationDashboardSchema } from "@/lib/raids/roster-confirmation-contracts";
import { postRaid } from "./client-data";

interface Props {
  event: EventView;
  signup: SignupView;
  disabled: boolean;
}

export function ManualAttendanceButton({
  event,
  signup,
  disabled,
}: Props): React.JSX.Element {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [saved, setSaved] = useState(false);
  const busy = saving || saved || refreshing;
  useEffect(() => {
    if (saved && !refreshing) dialog.current?.close();
  }, [saved, refreshing]);

  async function submit(input: FormEvent<HTMLFormElement>): Promise<void> {
    input.preventDefault();
    if (busy || disabled || reason.trim().length < 3) return;
    setSaving(true);
    setError("");
    try {
      const path = `/api/raids/${event.id}/confirmations`;
      const response = await fetch(path, { cache: "no-store" });
      if (!response.ok)
        throw new Error(
          "Could not load this player's invitation. Refresh the raid and try again.",
        );
      const dashboard = confirmationDashboardSchema.parse(
        await response.json(),
      );
      const invitation = dashboard.invitations.find(
        (row) => row.signupId === signup.id,
      );
      if (!invitation)
        throw new Error(
          "This player has no attendance invitation yet. Publish the roster first, then try again.",
        );
      await postRaid(path, {
        operation: "manual",
        invitationId: invitation.id,
        reason: reason.trim(),
      });
      setSaved(true);
      startRefresh(() => router.refresh());
    } catch (cause: unknown) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not confirm attendance. Try again.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="raid-edit-signup raid-manual-attendance"
        disabled={disabled || busy}
        aria-label={`Confirm ${signup.character.name} manually`}
        onClick={() => {
          setError("");
          dialog.current?.showModal();
        }}
      >
        <Check size={14} aria-hidden="true" /> Confirm manually
      </button>
      <dialog
        ref={dialog}
        className="raid-signup-editor"
        aria-labelledby={heading}
        onCancel={(input) => {
          if (busy) input.preventDefault();
        }}
      >
        <h2 id={heading}>Confirm {signup.character.name} manually</h2>
        <p>
          Record how you checked their availability. This is saved as a leader
          confirmation, separately from the player&apos;s own reply.
        </p>
        <form className="raid-form" onSubmit={submit}>
          <label>
            How did you verify attendance?
            <textarea
              value={reason}
              onChange={(input) => setReason(input.currentTarget.value)}
              required
              minLength={3}
              maxLength={500}
              disabled={busy}
              placeholder="For example: confirmed with the player in voice"
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <div className="roster-card-actions">
            <button
              type="submit"
              className="button primary"
              disabled={busy || reason.trim().length < 3}
            >
              {busy ? "Saving…" : "Confirm attendance"}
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
      </dialog>
    </>
  );
}
