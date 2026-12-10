"use client";

import Image from "next/image";
import { useMemo, useState, type CSSProperties } from "react";
import { DragDropProvider, useDroppable } from "@dnd-kit/react";
import { useSortable } from "@dnd-kit/react/sortable";
import {
  Check,
  GripVertical,
  Lightbulb,
  MessageCircle,
  Pencil,
  ShieldAlert,
  Sparkles,
  UserMinus,
  Users,
} from "lucide-react";
import {
  participatingStatuses,
  type EventView,
  type SignupView,
} from "@/lib/raids/contracts";
import {
  analyzeRosterComposition,
  compositionRevisions,
  type PartyCompositionReport,
  type RosterSuggestion,
} from "@/lib/raids/composition";
import type { EventRosterSummary } from "@/lib/raids/event-preview";
import { signupStatusLabel } from "@/lib/raids/event-preview";
import { eventTypeDefinitions } from "@/lib/raids/event-types";
import { classArtwork } from "@/lib/raids/presentation";
import {
  buildRosterParties,
  rosterAssignments,
  sameRosterLayout,
  type RosterAssignment,
  type RosterParty,
} from "@/lib/raids/roster-layout";
import { CharacterPortrait, RoleIcon } from "./character-picker";
import { SignupCharacterEditor } from "./signup-character-editor";
import { ManualAttendanceButton } from "./manual-attendance-button";
import { RemoveRosterButton } from "./remove-roster-button";
import { ReserveAwardsButton } from "./reserve-awards-button";
import { BuildAssignmentButton } from "./build-assignment-button";
import { SignupBuildSummary } from "./signup-build-summary";
import { offeredBuilds } from "@/lib/raids/signup-builds";
import type { RaidRole } from "@/lib/raids/contracts";
import { ReserveGroups } from "./reserve-groups";

import { SlotRequirementControl } from "./slot-requirement-control";
import { requirementAt, requirementMatches, recruitmentNeeds } from "@/lib/raids/slot-requirements";

interface RosterStyle extends CSSProperties {
  "--raid-class-color"?: string;
}

interface EventRosterProps {
  event: EventView;
  roster: EventRosterSummary;
  open: boolean;
  busy: boolean;
  availableRole?: RaidRole | "all";
  onAvailableRoleChange?: (role: RaidRole | "all") => void;
  onAdmit: (
    signupId: string,
    status: "accepted" | "bench",
    partyIndex?: number,
  ) => void;
  onSaveLayout: (assignments: RosterAssignment[]) => Promise<boolean>;
}

type PartyIdMap = Record<string, string[]>;

function partyKey(index: number): string {
  return `party-${index}`;
}

function idsFromParties(parties: readonly RosterParty[]): PartyIdMap {
  return Object.fromEntries(
    parties.map((party) => [
      partyKey(party.index),
      party.signups.map((signup) => signup.id),
    ]),
  );
}

function partiesFromIds(
  ids: PartyIdMap,
  templates: readonly RosterParty[],
  signups: ReadonlyMap<string, SignupView>,
): RosterParty[] {
  return templates.map((party) => ({
    ...party,
    signups: (ids[partyKey(party.index)] ?? [])
      .map((id) => signups.get(id))
      .filter((signup): signup is SignupView => signup !== undefined),
  }));
}

function findParty(ids: PartyIdMap, signupId: string): string | null {
  return Object.keys(ids).find((key) => ids[key]?.includes(signupId)) ?? null;
}

function rosterIdentity(
  signup: SignupView,
  event: EventView,
): React.JSX.Element {
  return (
    <div className="raid-roster-identity">
      <CharacterPortrait
        className={signup.character.className}
        specialization={signup.character.specialization}
        compact
      />
      <div>
        <strong
          style={{ color: classArtwork[signup.character.className].color }}
        >
          {signup.character.name}
          {signup.isMine ? " (you)" : ""}
        </strong>
        {signup.discord && (
          <a
            className="raid-discord-identity"
            href={`https://discord.com/users/${signup.discord.id}`}
            target="_blank"
            rel="noopener noreferrer"
            title={signup.discord.username ? `${signup.discord.displayName || "Discord"} (@${signup.discord.username})` : "Open Discord profile"}
            aria-label={`Open ${signup.character.name}'s Discord profile${signup.discord.username ? ` (@${signup.discord.username})` : ""}`}
          >
            <MessageCircle size={12} aria-hidden="true" />
            <span className="raid-discord-name">{signup.discord.displayName || signup.discord.username || "Discord profile"}</span>
          </a>
        )}
        <span className="raid-player-spec">
          {signup.character.specialization
            ? `${signup.character.specialization} · `
            : ""}
          {signup.character.className}
        </span>
        <span className="raid-role-label">
          <RoleIcon role={signup.role} />
          {signup.role === "participant" ? "Participant" : signup.role === "damage" ? "DPS" : signup.role}
        </span>
        <SignupBuildSummary signup={signup} />
        {signup.needsAcknowledgement && (
          <small className="raid-policy-pending">
            {signup.imported
              ? "Imported signup · rules need review"
              : "Updated rules need review"}
          </small>
        )}
        {signup.note && (
          <details className="raid-imported-note">
            <summary>Signup note</summary>
            <p>{signup.note}</p>
          </details>
        )}
        {event.catalog && (
          <small>
            {signup.reserves
              .map(
                (id) =>
                  event.catalog?.items.find((item) => item.itemId === id)?.name,
              )
              .filter(Boolean)
              .join(", ") || "No soft reserves"}
          </small>
        )}
      </div>
    </div>
  );
}

function EditSignupButton({ signup, busy, onEdit }: {
  signup: SignupView;
  busy: boolean;
  onEdit: (signup: SignupView) => void;
}): React.JSX.Element {
  return (
    <button type="button" className="raid-edit-signup"
      aria-label={`Edit ${signup.character.name}'s class and spec`}
      disabled={busy} onClick={() => onEdit(signup)}>
      <Pencil size={12} aria-hidden="true" /> Class / spec
    </button>
  );
}

function SortableRosterEntry({
  signup,
  event,
  party,
  parties,
  editable,
  disabled,
  canAdmit,
  busy,
  onMove,
  onBench,
  onEditSignup,
}: {
  signup: SignupView;
  event: EventView;
  party: RosterParty;
  parties: readonly RosterParty[];
  editable: boolean;
  disabled: boolean;
  canAdmit: boolean;
  busy: boolean;
  onMove: (signupId: string, partyIndex: number) => void;
  onBench: (signupId: string) => void;
  onEditSignup: (signup: SignupView) => void;
}): React.JSX.Element {
  const { ref, handleRef, isDragSource } = useSortable({
    id: signup.id,
    index: party.signups.findIndex((candidate) => candidate.id === signup.id),
    group: partyKey(party.index),
    type: "roster-signup",
    disabled: !editable || disabled,
  });

  return (
    <li
      ref={ref}
      className={`raid-party-player${editable ? " is-editable" : ""}${isDragSource ? " is-dragging" : ""}`}
      style={
        {
          "--raid-class-color": classArtwork[signup.character.className].color,
        } as RosterStyle
      }
    >
      {editable && (
        <button
          ref={handleRef}
          type="button"
          className="raid-drag-handle"
          aria-label={`Move ${signup.character.name}`}
          title="Drag to move or reorder"
          disabled={busy}
        >
          <GripVertical size={18} />
        </button>
      )}
      <div className="raid-party-player-main">
        {rosterIdentity(signup, event)}
      </div>
      {editable && (
        <div className="raid-party-player-controls">
          {canAdmit && <EditSignupButton signup={signup} busy={busy} onEdit={onEditSignup} />}
          {canAdmit && <BuildAssignmentButton event={event} signup={signup} disabled={busy} />}
          <label>
            <span className="sr-only">Move {signup.character.name}</span>
            <select
              className="raid-move-select"
              value={party.index}
              disabled={busy}
              onChange={(change) =>
                onMove(signup.id, Number(change.currentTarget.value))
              }
              aria-label={`Move ${signup.character.name} to group`}
            >
              {parties.map((candidate) => (
                <option
                  key={candidate.index}
                  value={candidate.index}
                  disabled={
                    candidate.index !== party.index &&
                    candidate.signups.length >= candidate.capacity
                  }
                >
                  Group {candidate.index + 1}
                </option>
              ))}
            </select>
          </label>
          {canAdmit && (
            <button
              className="button secondary raid-bench-button"
              type="button"
              disabled={busy}
              title="Move to bench"
              aria-label={`Bench ${signup.character.name}`}
              onClick={() => onBench(signup.id)}
            >
              <UserMinus size={16} /> Bench
            </button>
          )}
          {canAdmit && <RemoveRosterButton event={event} signup={signup} disabled={busy} />}
          {canAdmit && <ReserveAwardsButton event={event} signup={signup} disabled={busy} />}
        </div>
      )}
      {requirementAt(event.slotRequirements ?? [],{partyIndex:party.index,slotIndex:signup.slotIndex ?? 0}) && <SlotRequirementControl event={event} position={{partyIndex:party.index,slotIndex:signup.slotIndex ?? 0}} disabled={busy} editable={canAdmit} filled />}
      {canAdmit && event.isOrganizer && event.rosterPublished && !["confirmed", "manual", "declined", "revoked", "changed"].includes(signup.attendanceReply ?? "pending") && (
        <ManualAttendanceButton event={event} signup={signup} disabled={busy} />
      )}
    </li>
  );
}

function EffectCoverage({
  report,
}: {
  report: PartyCompositionReport;
}): React.JSX.Element {
  if (!report.effects.length)
    return (
      <p className="raid-party-no-effects">
        No tracked party support effects yet.
      </p>
    );

  return (
    <ul className="raid-party-effects" aria-label="Party support effects">
      {report.effects.map((effect) => {
        const warning = effect.conflict
          ? "Overlapping effect"
          : effect.duplicate && effect.rule.scope !== "raid"
            ? "Duplicate provider"
            : effect.rule.state === "provisional"
              ? "Verify in Forever"
              : effect.rule.state === "conditional"
                ? "Talent or setup required"
                : "Available";
        return (
          <li
            key={effect.rule.id}
            className={`raid-effect ${effect.rule.state}${effect.conflict || (effect.duplicate && effect.rule.scope !== "raid") ? " warning" : ""}`}
            title={`${effect.rule.description} ${effect.rule.requirement}.`}
          >
            <Image
              src={effect.rule.icon}
              alt=""
              width={30}
              height={30}
              unoptimized
            />
            <span>
              <strong>{effect.rule.name}</strong>
              <small>
                {effect.rule.scope === "raid" ? "Raid-wide · " : "Party · "}
                {warning} · {effect.beneficiaryCount} benefit
              </small>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function PartyColumn({
  party,
  event,
  report,
  allParties,
  editable,
  canAdmit,
  busy,
  onMove,
  onBench,
  onEditSignup,
}: {
  party: RosterParty;
  event: EventView;
  report: PartyCompositionReport;
  allParties: readonly RosterParty[];
  editable: boolean;
  canAdmit: boolean;
  busy: boolean;
  onMove: (signupId: string, partyIndex: number) => void;
  onBench: (signupId: string) => void;
  onEditSignup: (signup: SignupView) => void;
}): React.JSX.Element {
  const { ref, isDropTarget } = useDroppable({
    id: partyKey(party.index),
    type: "roster-party",
    accept: "roster-signup",
    disabled: !editable || busy || party.signups.length >= party.capacity,
  });
  const storedPositions =
    party.signups.every(
      (signup) =>
        signup.partyIndex === party.index &&
        typeof signup.slotIndex === "number" &&
        signup.slotIndex >= 0 &&
        signup.slotIndex < party.capacity,
    ) &&
    new Set(party.signups.map((signup) => signup.slotIndex)).size ===
      party.signups.length;
  const positions = storedPositions
    ? party.signups.map((signup) => ({
        signupId: signup.id,
        partyIndex: party.index,
        slotIndex: signup.slotIndex!,
      }))
    : rosterAssignments([party], event.slotRequirements ?? []);
  const cells = Array.from({ length: party.capacity }, (_, slotIndex) => {
    const assignment = positions.find((row) => row.slotIndex === slotIndex);
    const signup = assignment
      ? party.signups.find((row) => row.id === assignment.signupId)
      : undefined;
    return { slotIndex, signup };
  });

  return (
    <section
      ref={ref}
      className={`raid-party${isDropTarget ? " is-drop-target" : ""}`}
      aria-label={`Group ${party.index + 1}`}
    >
      <header className="raid-party-heading">
        <div>
          <span>Party</span>
          <h4>Group {party.index + 1}</h4>
        </div>
        <strong>
          {party.signups.length}/{party.capacity}
        </strong>
      </header>
      <ol className="raid-party-list">
        {cells.map(({ slotIndex, signup }) =>
          signup ? (
            <SortableRosterEntry
              key={signup.id}
              signup={{ ...signup, partyIndex: party.index, slotIndex }}
              event={event}
              party={party}
              parties={allParties}
              editable={editable}
              disabled={busy}
              canAdmit={canAdmit}
              busy={busy}
              onMove={onMove}
              onBench={onBench}
              onEditSignup={onEditSignup}
            />
          ) : (
            <li
              aria-label={
                requirementAt(event.slotRequirements ?? [], {
                  partyIndex: party.index,
                  slotIndex,
                })
                  ? `Reserved ${requirementAt(event.slotRequirements ?? [], { partyIndex: party.index, slotIndex })!.className} slot`
                  : "Open party slot"
              }
              className={`raid-party-empty${(event.isOrganizer && canAdmit) || requirementAt(event.slotRequirements ?? [], { partyIndex: party.index, slotIndex }) ? " has-reservation-control" : ""}`}
              key={`empty-${slotIndex}`}
            >
              {(event.isOrganizer && canAdmit) ||
              requirementAt(event.slotRequirements ?? [], {
                partyIndex: party.index,
                slotIndex,
              }) ? (
                <SlotRequirementControl
                  event={event}
                  position={{ partyIndex: party.index, slotIndex }}
                  disabled={busy}
                  editable={canAdmit}
                />
              ) : (
                <>
                  <Users size={16} />
                  <span>Open party slot</span>
                </>
              )}
            </li>
          ),
        )}
      </ol>
      <div className="raid-party-support">
        <h5>Party effects</h5>
        <EffectCoverage report={report} />
      </div>
    </section>
  );
}

function CandidateSuggestion({
  event,
  suggestion,
  busy,
  onAccept,
}: {
  event: EventView;
  suggestion: RosterSuggestion;
  busy: boolean;
  onAccept: (signupId: string, partyIndex: number) => void;
}): React.JSX.Element {
  const signupId = suggestion.signupId;
  const candidate = event.signups.find((signup) => signup.id === signupId);
  return (
    <li>
      <CharacterPortrait
        className={suggestion.className}
        specialization={suggestion.specialization}
      />
      <div>
        <strong>
          {suggestion.characterName ??
            `${suggestion.specialization} ${suggestion.className}`}
        </strong>
        <span>
          <RoleIcon role={suggestion.role} />
          {suggestion.role} · Group {suggestion.partyIndex + 1}
        </span>
        <small>{suggestion.reasons.join(" · ")}</small>
      </div>
      {signupId &&
        (candidate && offeredBuilds(candidate).length > 1 ? (
          <BuildAssignmentButton
            event={event}
            signup={candidate}
            disabled={busy}
            suggested={{
              specialization: suggestion.specialization,
              role: suggestion.role,
            }}
            partyIndex={suggestion.partyIndex}
          />
        ) : (
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={() => onAccept(signupId, suggestion.partyIndex)}
          >
            <Check size={15} />
            Add
          </button>
        ))}
    </li>
  );
}

function WaitingEntry({
  event,
  signup,
  open,
  busy,
  onAdmit,
  onEditSignup,
}: {
  event: EventView;
  signup: SignupView;
  open: boolean;
  busy: boolean;
  onAdmit: EventRosterProps["onAdmit"];
  onEditSignup: (signup: SignupView) => void;
}): React.JSX.Element {
  return (
    <li
      style={
        {
          "--raid-class-color": classArtwork[signup.character.className].color,
        } as RosterStyle
      }
    >
      {rosterIdentity(signup, event)}
      <div className="raid-roster-actions">
        {event.isOrganizer && open && (
          <EditSignupButton signup={signup} busy={busy} onEdit={onEditSignup} />
        )}
        {event.isOrganizer && open && (
          <RemoveRosterButton event={event} signup={signup} disabled={busy} />
        )}
        {event.isOrganizer && open && <ReserveAwardsButton event={event} signup={signup} disabled={busy} />}
        {event.isOrganizer &&
          open &&
          ["registered", "pending"].includes(signup.status) && (
            <button
              type="button"
              className="raid-edit-signup"
              disabled={busy}
              aria-label={`Bench ${signup.character.name}`}
              onClick={() => onAdmit(signup.id, "bench")}
            >
              <UserMinus size={14} aria-hidden="true" /> Bench
            </button>
          )}
        <span className={`raid-badge ${signup.status}`}>
          {signupStatusLabel(signup.status)}
        </span>
        {event.isOrganizer &&
          open &&
          participatingStatuses.some((status) => status === signup.status) &&
          (offeredBuilds(signup).length > 1 ? (
            <BuildAssignmentButton
              event={event}
              signup={signup}
              disabled={busy}
            />
          ) : (
            <button
              className="icon-button"
              type="button"
              disabled={busy}
              title={
                signup.status === "accepted" ? "Move to bench" : "Add to roster"
              }
              aria-label={`${signup.status === "accepted" ? "Bench" : "Accept"} ${signup.character.name}`}
              onClick={() =>
                onAdmit(
                  signup.id,
                  signup.status === "accepted" ? "bench" : "accepted",
                )
              }
            >
              {signup.status === "accepted" ? (
                <UserMinus size={16} />
              ) : (
                <Check size={16} />
              )}
            </button>
          ))}
      </div>
    </li>
  );
}

function ParticipantRoster({
  event,
  roster,
  open,
  busy,
  onAdmit,
  onEditSignup,
}: Omit<EventRosterProps, "onSaveLayout"> & {
  onEditSignup: (signup: SignupView) => void;
}): React.JSX.Element {
  const openPool = event.admission === "open" && event.status === "open";
  const displayed = openPool
    ? event.signups.filter((signup) =>
        ["accepted", "registered"].includes(signup.status),
      )
    : roster.confirmed;
  return (
    <div className="raid-visual-roster raid-roster-compact">
      <div className="raid-confirmed-heading">
        <h3>{openPool ? "Signed up" : "Selected"}</h3>
        <span>
          {displayed.length} / {event.capacity}
        </span>
      </div>
      {openPool && (
        <p className="fine-print">
          {roster.registered.length
            ? `${roster.registered.length} awaiting roster selection.`
            : roster.confirmed.length
              ? `${roster.confirmed.length} selected.`
              : "Roster selection pending."}
        </p>
      )}
      <ul className="raid-roster">
        {displayed.map((signup) => (
          <WaitingEntry
            key={signup.id}
            event={event}
            signup={signup}
            open={open}
            busy={busy}
            onAdmit={onAdmit}
            onEditSignup={onEditSignup}
          />
        ))}
      </ul>
      {!event.signups.length && (
        <p className="muted raid-no-signups">No signups yet.</p>
      )}
      {[
        ...(!openPool
          ? [
              {
                label: "Signed up",
                ariaLabel: "Open signups",
                signups: roster.registered,
              },
              {
                label: "Awaiting approval",
                ariaLabel: "Pending signups",
                signups: roster.pending,
              },
              { label: "Bench", ariaLabel: "Bench", signups: roster.bench },
            ]
          : []),
        {
          label: "Tentative",
          ariaLabel: "Tentative",
          signups: roster.tentative,
        },
        { label: "Absent", ariaLabel: "Absent", signups: roster.absent },
      ].map(
        (section) =>
          section.signups.length > 0 && (
            <section
              className="raid-roster-waiting"
              aria-label={section.ariaLabel}
              key={section.label}
            >
              <h3>
                {section.label} <span>{section.signups.length}</span>
              </h3>
              <ul className="raid-roster">
                {section.signups.map((signup) => (
                  <WaitingEntry
                    key={signup.id}
                    event={event}
                    signup={signup}
                    open={open}
                    busy={busy}
                    onAdmit={onAdmit}
                    onEditSignup={onEditSignup}
                  />
                ))}
              </ul>
            </section>
          ),
      )}
    </div>
  );
}

export function EventRoster({
  event,
  roster,
  open,
  busy,
  onAdmit,
  onSaveLayout,
  availableRole = "all",
  onAvailableRoleChange,
}: EventRosterProps): React.JSX.Element {
  const combat = eventTypeDefinitions[event.eventType].combatRoles;
  const templates = useMemo(
    () => buildRosterParties(event.signups, event.capacity, event.slotRequirements),
    [event.capacity, event.signups, event.slotRequirements],
  );
  const signupMap = useMemo(
    () => new Map([...event.signups, ...templates.flatMap((party) => party.signups)].map((signup) => [signup.id, signup])),
    [event.signups, templates],
  );
  const [partyIds, setPartyIds] = useState<PartyIdMap>(() =>
    idsFromParties(templates),
  );
  const [saving, setSaving] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const [layoutError, setLayoutError] = useState("");
  const [editingSignup, setEditingSignup] = useState<SignupView | null>(null);
  const editor =
    event.isOrganizer && open && editingSignup ? (
      <SignupCharacterEditor
        event={event}
        signup={editingSignup}
        onClose={() => setEditingSignup(null)}
      />
    ) : null;

  const parties = useMemo(
    () => partiesFromIds(partyIds, templates, signupMap),
    [partyIds, signupMap, templates],
  );
  const analysis = useMemo(
    () =>
      analyzeRosterComposition(
        event.game,
        parties,
        event.roleCaps,
        event.signups,
        event.slotRequirements,
      ),
    [event.game, event.roleCaps, event.signups, event.slotRequirements, parties],
  );
  const arrangeAllowed = event.isOrganizer && event.status === "open";
  const exceededTargets = (["tank", "healer"] as const).flatMap((role) => {
    const selected = roster.confirmed.filter((signup) => signup.role === role).length;
    return selected > event.roleCaps[role] ? [{ role, selected }] : [];
  });

  async function persist(next: RosterParty[], message: string): Promise<void> {
    setLayoutError("");
    if (sameRosterLayout(templates, next)) {
      setPartyIds(idsFromParties(templates));
      return;
    }
    const assignments = rosterAssignments(next,event.slotRequirements);
    for (const assignment of assignments) {
      const requirement=requirementAt(event.slotRequirements ?? [],assignment);
      const signup=signupMap.get(assignment.signupId)!;
      if (requirement && !requirementMatches(requirement,{className:signup.character.className,role:signup.role})) {
        setLayoutError(`Group ${assignment.partyIndex+1} has a slot reserved for ${requirement.className}. Move a matching player or change the reservation first.`);
        setPartyIds(idsFromParties(templates));return;
      }
    }
    setPartyIds(idsFromParties(next));
    setSaving(true);
    const saved = await onSaveLayout(assignments);
    setSaving(false);
    if (saved) setAnnouncement(message);
    else setPartyIds(idsFromParties(templates));
  }

  function moveToParty(signupId: string, partyIndex: number): void {
    const sourceKey = findParty(partyIds, signupId);
    const targetKey = partyKey(partyIndex);
    if (!sourceKey || sourceKey === targetKey) return;
    const target = templates.find((party) => party.index === partyIndex);
    if (!target || (partyIds[targetKey]?.length ?? 0) >= target.capacity)
      return;
    const next: PartyIdMap = Object.fromEntries(
      Object.entries(partyIds).map(([key, ids]) => [key, [...ids]]),
    );
    next[sourceKey] = next[sourceKey].filter((id) => id !== signupId);
    next[targetKey] = [...next[targetKey], signupId];
    const nextParties = partiesFromIds(next, templates, signupMap);
    void persist(
      nextParties,
      `${signupMap.get(signupId)?.character.name ?? "Player"} moved to Group ${partyIndex + 1}.`,
    );
  }

  if (!combat)
    return (
      <>
        <ParticipantRoster
          event={event}
          roster={roster}
          open={open}
          busy={busy}
          onAdmit={onAdmit}
          onEditSignup={setEditingSignup}
        />
        {editor}
      </>
    );

  const waitingSections = [
    {
      label: "Signed up",
      ariaLabel: "Open signups",
      hint: "Roster not selected yet.",
      signups: roster.registered,
    },
    {
      label: "Awaiting approval",
      ariaLabel: "Pending signups",
      hint: "",
      signups: roster.pending,
    },
    { label: "Bench", ariaLabel: "Bench", hint: "", signups: roster.bench },
    {
      label: "Tentative",
      ariaLabel: "Tentative",
      hint: "Not counted in the selected roster.",
      signups: roster.tentative,
    },
    {
      label: "Absent",
      ariaLabel: "Absent",
      hint: "Not attending; can sign up again while signups are open.",
      signups: roster.absent,
    },
  ];

  const filteredWaiting = waitingSections.map((section) => ({ ...section, signups: availableRole === "all" ? section.signups : section.signups.filter((signup) => offeredBuilds(signup).some((build) => build.role === availableRole)) }));
  const waitingLists = filteredWaiting.map(
    (section) =>
      section.signups.length > 0 && (
        <section
          className="raid-roster-waiting"
          aria-label={section.ariaLabel}
          key={section.label}
        >
          <h3>
            {section.label} <span>{section.signups.length}</span>
          </h3>
          {section.hint && <p className="fine-print">{section.hint}</p>}
          <ul className="raid-roster">
            {section.signups.map((signup) => (
              <WaitingEntry
                key={signup.id}
                event={event}
                signup={signup}
                open={open}
                busy={busy || saving}
                onAdmit={onAdmit}
                onEditSignup={setEditingSignup}
              />
            ))}
          </ul>
        </section>
      ),
  );

  return (
    <div className="raid-visual-roster raid-party-roster">
      {recruitmentNeeds(event.slotRequirements ?? [],event.signups) && <p className="raid-notice" role="status"><strong>Recruiting:</strong> {recruitmentNeeds(event.slotRequirements ?? [],event.signups)}. These places are reserved; other players can still sign up.</p>}
      {event.isOrganizer && exceededTargets.map(({ role, selected }) => (
        <p key={role} className="raid-notice warning" role="status">
          {selected} {role}s selected · target {event.roleCaps[role]}.
          Additional {role}s are allowed within the {event.capacity}-player raid limit.
        </p>
      ))}
      {event.isOrganizer && <label className="raid-build-filter">Available role<select aria-label="Available role" value={availableRole} onChange={(input) => onAvailableRoleChange?.(input.currentTarget.value as RaidRole | "all")}><option value="all">All available players</option><option value="tank">Can tank · MS or OS</option><option value="healer">Can heal · MS or OS</option><option value="damage">Can DPS · MS or OS</option></select></label>}
      {availableRole !== "all" && !filteredWaiting.some((section) => section.signups.length) && <p className="fine-print" role="status">No waiting players offer this role.</p>}
      {event.admission === "open" && waitingLists[0]}
      {editor}
      <div className="raid-confirmed-heading">
        <div>
          <h3>Raid parties</h3>
          <p className="fine-print">
            Five players per party · support labels distinguish party and raid
            scope
          </p>
        </div>
        <span>
          {roster.confirmed.length} / {event.capacity}
        </span>
      </div>
      {event.isOrganizer && (
        <div className="raid-party-toolbar">
          <p>
            {arrangeAllowed
              ? "Drag players between parties or use each player’s group selector."
              : "Party layout is read-only because the event is locked or cancelled."}
          </p>
          {arrangeAllowed && analysis.arrangementImproves && (
            <button
              type="button"
              className="button secondary"
              disabled={busy || saving}
              onClick={() =>
                void persist(
                  analysis.optimizedParties,
                  "Suggested party arrangement applied.",
                )
              }
            >
              <Sparkles size={16} />
              Apply suggested layout
            </button>
          )}
        </div>
      )}
      <DragDropProvider
        onDragOver={(dragEvent) => {
          // React owns the party rows; DOM-only sorting breaks later renders.
          dragEvent.preventDefault();
        }}
        onDragEnd={(dragEvent) => {
          if (dragEvent.canceled || !arrangeAllowed || busy || saving) {
            return;
          }
          const signupId = String(dragEvent.operation.source?.id ?? "");
          const targetId = String(dragEvent.operation.target?.id ?? "");
          const sourceKey = findParty(partyIds, signupId);
          const targetKey = targetId.startsWith("party-")
            ? targetId
            : findParty(partyIds, targetId);
          if (!sourceKey || !targetKey) {
            return;
          }
          if (sourceKey === targetKey && targetId === signupId) return;
          const next: PartyIdMap = Object.fromEntries(
            Object.entries(partyIds).map(([key, ids]) => [key, [...ids]]),
          );
          const source = next[sourceKey];
          const target = next[targetKey];
          const sourceIndex = source.indexOf(signupId);
          const targetParty = templates.find(
            (party) => partyKey(party.index) === targetKey,
          );
          if (
            sourceIndex < 0 ||
            !targetParty ||
            (sourceKey !== targetKey && target.length >= targetParty.capacity)
          ) {
            return;
          }
          const targetIndex = target.indexOf(targetId);
          source.splice(sourceIndex, 1);
          target.splice(
            targetIndex < 0 ? target.length : targetIndex,
            0,
            signupId,
          );
          const nextParties = partiesFromIds(next, templates, signupMap);
          void persist(
            nextParties,
            `${signupMap.get(signupId)?.character.name ?? "Player"} moved to Group ${targetParty.index + 1}.`,
          );
        }}
      >
        <div className="raid-party-grid">
          {parties.map((party) => (
            <PartyColumn
              key={party.index}
              party={party}
              event={event}
              report={analysis.parties[party.index]}
              allParties={parties}
              editable={arrangeAllowed}
              canAdmit={open}
              busy={busy || saving}
              onMove={moveToParty}
              onBench={(signupId) => onAdmit(signupId, "bench")}
              onEditSignup={setEditingSignup}
            />
          ))}
        </div>
      </DragDropProvider>
      {layoutError && <p className="raid-notice warning" role="alert">{layoutError}</p>}
      <ReserveGroups key={event.version} event={event} disabled={busy || saving} editable={open} onSelect={(signupId) => onAdmit(signupId, "accepted")} />
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>

      {event.game === "forever" && [10, 20, 40].includes(event.capacity) && (
        <section
          className="raid-composition-advice"
          aria-label="Full raid composition planner"
        >
          <h3>Plan the whole raid</h3>
          <p>
            Compare 10-, 20- and 40-player lineups, shared buffs, spec counts
            and Sunder assignments. This opens an anonymous planning draft; it
            does not change this roster or send invitations.
          </p>
          <a
            className="button"
            href={`https://kfcguild.online/tools/forever/raid-composition?size=${event.capacity}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Open {event.capacity}-player composition planner
          </a>
        </section>
      )}

      {(analysis.availableCandidates.length > 0 ||
        analysis.recruitment.length > 0) && (
        <section
          className="raid-composition-advice"
          aria-label="Roster suggestions"
        >
          <div className="raid-composition-advice-heading">
            <Lightbulb size={20} />
            <div>
              <h3>Roster suggestions</h3>
              <p>
                Role gaps first, then planned raid-wide and party support. These
                are coverage hints, not DPS rankings.
              </p>
            </div>
          </div>
          {analysis.availableCandidates.length > 0 && (
            <div>
              <h4>Best available signups</h4>
              <ul className="raid-suggestion-list">
                {analysis.availableCandidates.map((suggestion) => (
                  <CandidateSuggestion
                    key={suggestion.signupId}
                    event={event}
                    suggestion={suggestion}
                    busy={busy || saving}
                    onAccept={(signupId, partyIndex) =>
                      onAdmit(signupId, "accepted", partyIndex)
                    }
                  />
                ))}
              </ul>
            </div>
          )}
          <div>
            <h4>Recruit next</h4>
            <ul className="raid-suggestion-list">
              {analysis.recruitment.map((suggestion) => (
                <CandidateSuggestion
                  key={`${suggestion.className}-${suggestion.specialization}-${suggestion.role}`}
                  event={event}
                  suggestion={suggestion}
                  busy={busy || saving}
                  onAccept={() => undefined}
                />
              ))}
            </ul>
          </div>
          <p className="raid-composition-evidence">
            <ShieldAlert size={16} />
            “Talent or setup required” effects are capabilities, not confirmed
            loadouts. Forever effects marked “Verify” use provisional client
            data. Rules: {compositionRevisions[event.game ?? "forever"]}.
          </p>
        </section>
      )}

      {!event.signups.length && (
        <p className="muted raid-no-signups">No signups yet.</p>
      )}
      {waitingLists.filter(
        (_, index) => event.admission !== "open" || index !== 0,
      )}
    </div>
  );
}
