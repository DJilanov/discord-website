import { buildLabel, lootBuild } from "./signup-builds";
import { storedCharacterSchema } from "./contracts";
import { jsonChecksum } from "./json";
import { offerSchema } from "./roster-confirmation-contracts";

export interface RosterPlayer {
  name: string;
  className: string;
  specialization: string | null;
  state: string;
  selected: boolean;
  lootSpec?: string;
}
interface AttendanceSignup {
  id: string;
  status: string;
  role: string;
  character: unknown;
  lootOverride?: unknown;
}
interface AttendanceInvitation {
  signupId: string;
  state: string;
  offer: unknown;
}

export function rosterPlayers(
  signups: readonly AttendanceSignup[],
  invitations: readonly AttendanceInvitation[],
): RosterPlayer[] {
  const selected = signups.filter((signup) => signup.status === "accepted");
  const players = selected.map((signup): RosterPlayer => {
    const character = storedCharacterSchema.parse(signup.character);
    const invitation = invitations.find((row) => row.signupId === signup.id);
    const offer = invitation ? offerSchema.parse(invitation.offer) : null;
    let state =
      invitation?.state === "revoked"
        ? "uninvited"
        : (invitation?.state ?? "uninvited");
    if (
      offer &&
      (jsonChecksum(offer.character) !== jsonChecksum(character) ||
        offer.role !== signup.role)
    )
      state = "changed";
    return {
      name: character.name,
      className: character.className,
      specialization: character.specialization ?? null,
      state,
      selected: true,
      ...(signup.lootOverride != null ? { lootSpec: buildLabel(lootBuild({ ...signup, character })!) } : {}),
    };
  });
  for (const invitation of invitations) {
    if (selected.some((signup) => signup.id === invitation.signupId)) continue;
    const offer = offerSchema.parse(invitation.offer);
    players.push({
      name: offer.character.name,
      className: offer.character.className,
      specialization: offer.character.specialization ?? null,
      state: invitation.state === "declined" ? "declined" : "revoked",
      selected: false,
    });
  }
  return players;
}
