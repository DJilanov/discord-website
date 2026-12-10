"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { LockKeyhole } from "lucide-react";
import type { EventView } from "@/lib/raids/contracts";
import type { HardReserveCategories } from "@/lib/raids/item-detail-contracts";
import {
  categoryItemIds,
  hardReserveCategoryLabels,
  toggleHardReserveCategory,
} from "@/lib/raids/hard-reserve-selection";
import { postRaid } from "./client-data";

interface Props {
  event: EventView;
  disabled: boolean;
  reason?: string;
}

export function HardReserveEditor({
  event,
  disabled,
  reason,
}: Props): React.JSX.Element | null {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<number[]>([]);
  const [search, setSearch] = useState("");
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
  if (!event.isOrganizer || !event.catalog) return null;
  const items = event.catalog.items;
  const reserved = new Set(event.signups.flatMap((signup) => signup.reserves));
  async function save(): Promise<void> {
    if (busy || disabled) return;
    setSaving(true);
    setError("");
    try {
      await postRaid(`/api/raids/${event.id}`, {
        operation: "manage",
        input: {
          action: "set_hard_reserves",
          version: event.version,
          itemIds: selected,
        },
      });
      setSaved(true);
      startRefresh(() => router.refresh());
    } catch (cause: unknown) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not save hard reserves.",
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className="button secondary"
        disabled={disabled || busy}
        title={reason}
        onClick={() => {
          setSelected([...event.hardReserves]);
          setSearch("");
          setError("");
          setOpen(true);
        }}
      >
        <LockKeyhole size={16} aria-hidden="true" /> Manage hard reserves
      </button>
      {reason && <p className="fine-print">{reason}</p>}
      {open &&
        createPortal(
          <dialog
            ref={dialog}
            className="raid-signup-editor raid-hard-reserve-editor"
            aria-labelledby={heading}
            onClose={() => {
              setOpen(false);
              setSaved(false);
            }}
            onCancel={(input) => {
              if (busy) input.preventDefault();
            }}
          >
            <h2 id={heading}>Manage hard reserves</h2>
            <p>
              Hard-reserved items cannot be soft-reserved. Players must review
              the updated loot rules after you save.
            </p>
            <form
              className="raid-form"
              onSubmit={(input) => {
                input.preventDefault();
                void save();
              }}
            >
              <div className="raid-hr-categories">
                {(
                  Object.keys(
                    hardReserveCategoryLabels,
                  ) as (keyof HardReserveCategories)[]
                ).map((category) => {
                  const ids = categoryItemIds(items, category);
                  return (
                    <label className="raid-check" key={category}>
                      <input
                        type="checkbox"
                        checked={
                          ids.length > 0 &&
                          ids.every((id) => selected.includes(id))
                        }
                        disabled={
                          busy ||
                          !ids.length ||
                          items.some((item) => !item.details)
                        }
                        onChange={(input) =>
                          setSelected(
                            toggleHardReserveCategory(
                              items,
                              selected,
                              category,
                              input.target.checked,
                            ),
                          )
                        }
                      />
                      {hardReserveCategoryLabels[category]}
                    </label>
                  );
                })}
              </div>
              <label>
                Search hard-reserve loot
                <input
                  type="search"
                  value={search}
                  disabled={busy}
                  onChange={(input) => setSearch(input.target.value)}
                />
              </label>
              <p className="fine-print">
                {selected.length} hard reserved. Items with saved soft reserves
                require those choices to be removed first.
              </p>
              <div
                className="raid-item-checks"
                role="group"
                aria-label="Hard-reserve items"
              >
                {items
                  .filter((item) =>
                    `${item.name} ${item.lootSource}`
                      .toLowerCase()
                      .includes(search.trim().toLowerCase()),
                  )
                  .map((item) => (
                    <label key={item.itemId} className="raid-check">
                      <input
                        type="checkbox"
                        checked={selected.includes(item.itemId)}
                        disabled={
                          busy ||
                          (!selected.includes(item.itemId) &&
                            reserved.has(item.itemId))
                        }
                        onChange={(input) =>
                          setSelected(
                            input.target.checked
                              ? [...selected, item.itemId]
                              : selected.filter((id) => id !== item.itemId),
                          )
                        }
                      />
                      <span>
                        {item.name}
                        <small>
                          {item.lootSource}
                          {reserved.has(item.itemId)
                            ? " · Already soft-reserved"
                            : ""}
                        </small>
                      </span>
                    </label>
                  ))}
              </div>
              {error && (
                <div role="alert" className="raid-error">
                  {error}
                </div>
              )}
              <div className="raid-signup-editor-actions">
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy}
                  onClick={() => dialog.current?.close()}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="button"
                  disabled={busy || disabled}
                >
                  {busy ? "Saving…" : "Save hard reserves"}
                </button>
              </div>
            </form>
          </dialog>,
          document.body,
        )}
    </>
  );
}
