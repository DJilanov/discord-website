"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  useTransition,
  type FormEvent,
} from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { LockKeyhole } from "lucide-react";
import type { EventView } from "@/lib/raids/contracts";
import { classes } from "@/lib/raids/specializations";
import {
  requirementAt,
  requirementLabel,
  slotRequirementSchema,
  type SeatPosition,
} from "@/lib/raids/slot-requirements";
import { postRaid } from "./client-data";

interface Props {
  event: EventView;
  position: SeatPosition;
  disabled: boolean;
  editable: boolean;
  filled?: boolean;
}
export function SlotRequirementControl({
  event,
  position,
  disabled,
  editable,
  filled = false,
}: Props): React.JSX.Element {
  const requirements = event.slotRequirements ?? [];
  const requirement = requirementAt(requirements, position);
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [className, setClassName] = useState<string>(
    requirement?.className ?? "Shaman",
  );
  const [role, setRole] = useState<string>(requirement?.role ?? "");
  const [target, setTarget] = useState(
    position.partyIndex * 5 + position.slotIndex,
  );
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [error, setError] = useState("");
  const busy = saving || saved || refreshing;
  const canEdit = event.isOrganizer && editable;
  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal();
  }, [open]);
  useEffect(() => {
    if (saved && !refreshing) dialog.current?.close();
  }, [saved, refreshing]);

  async function save(remove: boolean): Promise<void> {
    if (busy || disabled || !canEdit) return;
    setSaving(true);
    setError("");
    try {
      const rows = requirements.filter(
        (row) =>
          row.partyIndex !== position.partyIndex ||
          row.slotIndex !== position.slotIndex,
      );
      if (!remove)
        rows.push(
          slotRequirementSchema.parse({
            partyIndex: Math.floor(target / 5),
            slotIndex: target % 5,
            className,
            role: role || null,
          }),
        );
      await postRaid(`/api/raids/${event.id}`, {
        operation: "manage",
        input: {
          action: "set_slot_requirements",
          version: event.version,
          requirements: rows,
        },
      });
      setSaved(true);
      startRefresh(() => router.refresh());
    } catch (cause: unknown) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not save this class reservation.",
      );
    } finally {
      setSaving(false);
    }
  }
  function submit(input: FormEvent<HTMLFormElement>): void {
    input.preventDefault();
    void save(false);
  }
  return (
    <div
      className={`raid-slot-requirement${requirement ? " is-reserved" : ""}`}
    >
      {requirement && <LockKeyhole size={15} aria-hidden="true" />}
      <span>
        {requirement
          ? `${filled ? "Reserved for " : ""}${requirementLabel(requirement)}${filled ? "" : " needed"}`
          : "Open slot"}
      </span>
      {canEdit && (
        <button
          type="button"
          className="text-link"
          disabled={disabled || busy}
          aria-label={`${requirement ? "Edit class reservation" : "Reserve class"} for Group ${position.partyIndex + 1} slot ${position.slotIndex + 1}`}
          onClick={() => {
            setClassName(requirement?.className ?? "Shaman");
            setRole(requirement?.role ?? "");
            setTarget(position.partyIndex * 5 + position.slotIndex);
            setError("");
            setOpen(true);
          }}
        >
          {requirement ? "Edit reservation" : "Reserve class"}
        </button>
      )}
      {canEdit &&
        open &&
        createPortal(
          <dialog
            ref={dialog}
            onClose={() => setOpen(false)}
            className="raid-signup-editor"
            aria-labelledby={heading}
            onCancel={(input) => {
              if (busy) input.preventDefault();
            }}
          >
            <h2 id={heading}>
              {requirement ? "Edit class reservation" : "Reserve a roster slot"}
            </h2>
            <p>
              Keep this place for a needed class. Other players can still sign
              up; the leader selects who joins the roster.
            </p>
            <form className="raid-form" onSubmit={submit}>
              <label>
                Required class
                <select
                  aria-label="Required class"
                  value={className}
                  disabled={busy}
                  onChange={(input) => setClassName(input.currentTarget.value)}
                >
                  {classes.map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </select>
              </label>
              <label>
                Required role
                <select
                  aria-label="Required role"
                  value={role}
                  disabled={busy}
                  onChange={(input) => setRole(input.currentTarget.value)}
                >
                  <option value="">Any role / spec</option>
                  <option value="tank">Tank</option>
                  <option value="healer">Healer</option>
                  <option value="damage">DPS</option>
                </select>
              </label>
              <label>
                Roster slot
                <select
                  aria-label="Roster slot"
                  value={target}
                  disabled={busy}
                  onChange={(input) =>
                    setTarget(Number(input.currentTarget.value))
                  }
                >
                  {Array.from({ length: event.capacity }, (_, index) => {
                    const own =
                      index === position.partyIndex * 5 + position.slotIndex;
                    const occupied = event.signups.some(
                      (row) =>
                        row.status === "accepted" &&
                        row.partyIndex === Math.floor(index / 5) &&
                        row.slotIndex === index % 5,
                    );
                    const reserved = requirementAt(requirements, {
                      partyIndex: Math.floor(index / 5),
                      slotIndex: index % 5,
                    });
                    return (
                      <option
                        key={index}
                        value={index}
                        disabled={!own && (occupied || Boolean(reserved))}
                      >
                        Group {Math.floor(index / 5) + 1} · Slot{" "}
                        {(index % 5) + 1}
                        {occupied
                          ? " · occupied"
                          : reserved
                            ? " · reserved"
                            : ""}
                      </option>
                    );
                  })}
                </select>
              </label>
              {error && <p role="alert">{error}</p>}
              <div className="raid-slot-requirement-actions">
                <button
                  type="submit"
                  className="button primary"
                  disabled={busy || disabled}
                >
                  {busy ? "Saving…" : "Save reservation"}
                </button>
                {requirement && (
                  <button
                    type="button"
                    className="button secondary"
                    disabled={busy || disabled}
                    onClick={() => void save(true)}
                  >
                    Remove reservation
                  </button>
                )}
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
    </div>
  );
}
