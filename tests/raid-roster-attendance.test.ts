import assert from "node:assert/strict";
import { test } from "node:test";
import { offerSchema } from "../lib/raids/roster-confirmation-contracts";
import { rosterPlayers } from "../lib/raids/roster-attendance";
import { rosterAnnouncementMessage } from "../lib/raids/roster-announcements";

const character = {
  game: "forever",
  realm: "",
  name: "Windfurrious",
  className: "Shaman",
  specialization: "Restoration",
  region: "EU",
  faction: "Alliance",
  ruleset: "PvP",
};
const offer = offerSchema.parse({
  title: "Raid",
  game: "forever",
  raidName: "Barrow Deeps",
  realm: "",
  character,
  role: "healer",
  partyIndex: 0,
  startsAt: "2035-12-10T19:00:00Z",
  endsAt: "2035-12-10T21:00:00Z",
  organizerId: "organizer",
  organizerDiscordId: "1557000000000000001",
  leader: "DJ",
  description: "Raid rules",
  policyChecksum: "a".repeat(64),
  reserveLimit: 0,
  allowDuplicates: false,
  hardReserves: [],
  discordUrl:
    "https://discord.com/channels/1411533815356194968/1565939887604244533/1565939887604244533",
});
const selected = {
  id: "replacement",
  status: "accepted",
  role: "healer",
  character,
};

test("the public roster follows current selections rather than the old publication", () => {
  const declined = {
    signupId: "old-healer",
    state: "declined",
    offer: { ...offer, character: { ...offer.character, name: "Old healer" } },
    privateReason: "PRIVATE_REASON",
  };
  const players = rosterPlayers(
    [
      selected,
      { ...selected, id: "old-healer", status: "absent" },
      { ...selected, id: "waiting", status: "registered" },
    ],
    [declined],
  );
  assert.equal(players.length, 2);
  assert.deepEqual(players[0], {
    name: "Windfurrious",
    className: "Shaman",
    specialization: "Restoration",
    state: "uninvited",
    selected: true,
  });
  assert.equal(players[1].state, "declined");
  assert.equal(players[1].selected, false);
  assert(!JSON.stringify(players).includes("PRIVATE_REASON"));
});

test("removing a previously confirmed player removes their confirmed seat from the live card", () => {
  const players = rosterPlayers(
    [{ ...selected, status: "bench" }],
    [{ signupId: selected.id, state: "confirmed", offer }],
  );
  assert.equal(players[0].state, "revoked");
  assert.equal(players[0].selected, false);
});

test("current character and role changes need a new reply while party moves preserve confirmation", () => {
  const invitation = { signupId: selected.id, state: "confirmed", offer };
  assert.equal(
    rosterPlayers(
      [selected],
      [{ ...invitation, offer: { ...offer, partyIndex: 4 } }],
    )[0].state,
    "confirmed",
  );
  const edited = {
    ...selected,
    character: { ...character, specialization: "Enhancement" },
  };
  const player = rosterPlayers([edited], [invitation])[0];
  assert.equal(player.specialization, "Enhancement");
  assert.equal(player.state, "changed");
  assert.equal(
    rosterPlayers([{ ...selected, role: "damage" }], [invitation])[0].state,
    "changed",
  );
});

test("historical declines do not inflate the selected count or keep a fully confirmed roster red", () => {
  const players = rosterPlayers(
    [selected],
    [
      { signupId: selected.id, state: "confirmed", offer },
      {
        signupId: "old",
        state: "declined",
        offer: {
          ...offer,
          character: { ...offer.character, name: "Old healer" },
        },
      },
    ],
  );
  const message = rosterAnnouncementMessage(
    {
      eventId: "cmuz20aal0000fu4s0vf3f2wx",
      title: "Raid",
      startsAt: new Date(offer.startsAt),
      deadline: new Date("2035-12-10T18:00:00Z"),
      discordUrl: offer.discordUrl,
      signupClosed: false,
      cancelled: false,
      capacity: 10,
      players,
    },
    "https://example.test",
  );
  assert.match(message.embeds[0].description, /1\/1 confirmed/);
  assert.match(message.embeds[0].description, /10 planned seats/);
  assert.equal(message.embeds[0].color, 0x64b38b);
  assert(
    message.embeds[0].fields!.some((field) =>
      field.name.includes("Declined (1)"),
    ),
  );
});

test("an empty current roster has an explicit state without a misleading zero-over-zero confirmation", () => {
  const message = rosterAnnouncementMessage(
    {
      eventId: "cmuz20aal0000fu4s0vf3f2wx",
      title: "Raid",
      startsAt: new Date(offer.startsAt),
      deadline: new Date("2035-12-10T18:00:00Z"),
      discordUrl: offer.discordUrl,
      signupClosed: false,
      cancelled: false,
      capacity: 10,
      players: [],
    },
    "https://example.test",
  );
  assert.match(message.embeds[0].description, /No players selected/);
  assert(!message.embeds[0].description.includes("0/0"));
});
