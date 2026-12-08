"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Users } from "lucide-react";
import type { EventView } from "@/lib/raids/contracts";
import type { ReserveGroup } from "@/lib/raids/reserve-groups";
import { postRaid } from "./client-data";
import { CharacterPortrait, RoleIcon } from "./character-picker";
import { BuildAssignmentButton } from "./build-assignment-button";
import { offeredBuilds } from "@/lib/raids/signup-builds";

interface Props {
  event: EventView;
  disabled: boolean;
  editable: boolean;
  onSelect: (signupId: string) => void;
}

export function ReserveGroups({
  event,
  disabled,
  editable,
  onSelect,
}: Props): React.JSX.Element | null {
  const router = useRouter();
  const groups = event.reserveGroups ?? [];
  const bench = event.signups.filter((signup) => signup.status === "bench");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const busy = disabled || saving || saved || refreshing;
  const canEdit = event.isOrganizer && editable;
  const assigned = new Set(groups.flatMap((group) => group.signupIds));

  async function save(next: ReserveGroup[]): Promise<void> {
    if (busy || !canEdit) return;
    setError("");
    setSaving(true);
    try {
      await postRaid(`/api/raids/${event.id}`, {
        operation: "manage",
        input: {
          action: "set_reserve_groups",
          version: event.version,
          groups: next,
        },
      });
      setSaved(true);
      startRefresh(() => router.refresh());
    } catch (cause: unknown) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not update reserve groups. Try again.",
      );
    } finally {
      setSaving(false);
    }
  }

  function assign(signupId: string, groupId: string): void {
    void save(
      groups.map((group) => ({
        ...group,
        signupIds: [
          ...group.signupIds.filter((id) => id !== signupId),
          ...(group.id === groupId ? [signupId] : []),
        ],
      })),
    );
  }

  if (!groups.length && !canEdit) return null;
  return (
    <section className="raid-reserve-groups" aria-label="Reserve groups">
      <div className="raid-confirmed-heading">
        <div>
          <h3>Reserve groups</h3>
          <p className="fine-print">
            Up to five substitutes per group. These players are benched and do
            not count toward the {event.capacity}-player roster.
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            className="button secondary"
            disabled={busy || groups.length >= 20}
            onClick={() =>
              void save([...groups, { id: crypto.randomUUID(), signupIds: [] }])
            }
          >
            <Plus size={16} aria-hidden="true" /> Add reserve group
          </button>
        )}
      </div>
      {error && (
        <p className="raid-notice warning" role="alert">
          {error}
        </p>
      )}
      {!groups.length && (
        <p className="fine-print">
          Create a group, then add players from the bench.
        </p>
      )}
      <div className="raid-party-grid">
        {groups.map((group, index) => {
          const players = group.signupIds.flatMap((id) => {
            const player = bench.find((signup) => signup.id === id);
            return player ? [player] : [];
          });
          return (
            <section
              key={group.id}
              className="raid-party"
              aria-label={`Reserve group ${index + 1}`}
            >
              <header className="raid-party-heading">
                <div>
                  <span>Substitutes</span>
                  <h4>Reserve group {index + 1}</h4>
                </div>
                <strong>{players.length}/5</strong>
              </header>
              <ul className="raid-reserve-player-list">
                {players.map((signup) => (
                  <li key={signup.id}>
                    <CharacterPortrait
                      className={signup.character.className}
                      specialization={signup.character.specialization}
                      compact
                    />
                    <div>
                      <strong>
                        {signup.character.name}
                        {signup.isMine ? " (you)" : ""}
                      </strong>
                      <span>
                        <RoleIcon role={signup.role} />{" "}
                        {signup.character.specialization}{" "}
                        {signup.character.className}
                      </span>
                    </div>
                    {canEdit &&
                      (offeredBuilds(signup).length > 1 ? (
                        <BuildAssignmentButton
                          event={event}
                          signup={signup}
                          disabled={busy}
                        />
                      ) : (
                        <button
                          type="button"
                          className="raid-edit-signup"
                          disabled={busy}
                          aria-label={`Add ${signup.character.name} to roster`}
                          onClick={() => onSelect(signup.id)}
                        >
                          Add to roster
                        </button>
                      ))}
                    {canEdit && (
                      <label>
                        <span className="sr-only">
                          Reserve group for {signup.character.name}
                        </span>
                        <select
                          aria-label={`Reserve group for ${signup.character.name}`}
                          disabled={busy}
                          value={group.id}
                          onChange={(input) =>
                            assign(signup.id, input.currentTarget.value)
                          }
                        >
                          <option value="">Ungrouped bench</option>
                          {groups.map((target, targetIndex) => (
                            <option
                              key={target.id}
                              value={target.id}
                              disabled={
                                target.id !== group.id &&
                                target.signupIds.length >= 5
                              }
                            >
                              Reserve group {targetIndex + 1}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </li>
                ))}
              </ul>
              {!players.length && (
                <p className="fine-print">No substitutes assigned.</p>
              )}
              {canEdit && (
                <div className="raid-reserve-controls">
                  {players.length < 5 && (
                    <label>
                      Add substitute
                      <select
                        aria-label={`Add substitute to reserve group ${index + 1}`}
                        disabled={
                          busy ||
                          !bench.some((signup) => !assigned.has(signup.id))
                        }
                        value=""
                        onChange={(input) => {
                          if (input.currentTarget.value)
                            assign(input.currentTarget.value, group.id);
                        }}
                      >
                        <option value="">Choose a benched player</option>
                        {bench
                          .filter((signup) => !assigned.has(signup.id))
                          .map((signup) => (
                            <option key={signup.id} value={signup.id}>
                              {signup.character.name} · {signup.role}
                            </option>
                          ))}
                      </select>
                    </label>
                  )}
                  <button
                    type="button"
                    className="text-link"
                    disabled={busy}
                    aria-label={`Delete reserve group ${index + 1}`}
                    onClick={() => {
                      if (
                        !group.signupIds.length ||
                        window.confirm(
                          "Delete this reserve group? Its players will stay on the bench.",
                        )
                      )
                        void save(groups.filter((row) => row.id !== group.id));
                    }}
                  >
                    Delete group
                  </button>
                </div>
              )}
            </section>
          );
        })}
      </div>
      {bench.length === 0 && (
        <p className="fine-print">
          <Users size={14} aria-hidden="true" /> Use Bench on a signed-up player
          to make them available as a substitute.
        </p>
      )}
    </section>
  );
}
