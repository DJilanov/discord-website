import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup as renderStatic } from "react-dom/server";
import { AppRouterContext, type AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { load } from "cheerio";
import { EventRoster } from "../components/raids/event-roster";
import { summarizeEventRoster } from "../lib/raids/event-preview";
import type { EventView } from "../lib/raids/contracts";

const testRouter: AppRouterInstance = {back:():void=>{},forward:():void=>{},refresh:():void=>{},push:():void=>{},replace:():void=>{},prefetch:():void=>{},bfcacheId:"synthetic-router"};
function renderToStaticMarkup(node: React.ReactNode): string {
  return renderStatic(<AppRouterContext.Provider value={testRouter}>{node}</AppRouterContext.Provider>);
}
function rosterFixture(): EventView {
  return {
    id: "cmv1111111111111111111111",
    game: "forever",
    realm: "",
    eventType: "raid",
    title: "Visibility test",
    raidName: "Hyjal Summit",
    region: "EU",
    faction: "Alliance",
    ruleset: "PvP",
    description: "Test",
    leaderName: "DJ",
    assistantName: "Vargos",
    startsAt: "2035-12-14T10:00:00Z",
    endsAt: "2035-12-14T12:00:00Z",
    signupClosesAt: "2035-12-14T09:45:00Z",
    reservesCloseAt: "2035-12-14T09:45:00Z",
    timeLabel: "Test time",
    signupCloseLabel: "Test deadline",
    reservesCloseLabel: "Test deadline",
    capacity: 20,
    roleCaps: { tank: 2, healer: 4, damage: 14 },
    admission: "open",
    status: "open",
    version: 1,
    reserveLimit: 0,
    allowDuplicates: false,
    hardReserves: [],
    catalog: null,
    isOrganizer: true,
    locked: false,
    discordAvailable: false,
    discord: null,
    signups: [
      {
        id: "signup-one",
        character: {
          game: "forever",
          realm: "",
          name: "Test Druid",
          className: "Druid",
          specialization: "Feral",
          region: "EU",
          faction: "Alliance",
          ruleset: "PvP",
        },
        role: "tank",
        status: "registered",
        isMine: true,
        reserves: [],
      },
    ],
  };
}

test("only organizers can remove selected players and manage reserve groups", (): void => {
  for (const organizer of [true, false]) {
    const event = rosterFixture();
    event.isOrganizer = organizer;
    event.reserveGroups = [{ id: "da85d6ed-b9ed-4db4-b808-1744dcbdc601", signupIds: ["bench-one"] }];
    event.signups[0].status = "accepted";
    event.signups.push({ ...event.signups[0], id: "bench-one", character: { ...event.signups[0].character, name: "Reserve Druid" }, status: "bench" });
    const markup = renderToStaticMarkup(<EventRoster event={event} roster={summarizeEventRoster(event.signups, event.capacity, event.roleCaps, true)} open busy={false} onAdmit={(): void => {}} onSaveLayout={async (): Promise<boolean> => true} />);
    const $ = load(markup);
    assert.equal($('button[aria-label="Remove Test Druid from roster"]').length, organizer ? 1 : 0);
    assert.equal($('button[aria-label="Delete reserve group 1"]').length, organizer ? 1 : 0);
    assert.match($('section[aria-label="Reserve group 1"]').text(), /Reserve Druid/);
    assert.match($('section[aria-label="Reserve groups"]').text(), /do not count toward the 20-player roster/);
    assert.match($(".raid-confirmed-heading").first().text(), /1 \/ 20/);
  }
});

test("closed roster controls cannot remove players or change reserves", (): void => {
  const event = rosterFixture();
  event.signups[0].status = "accepted";
  const markup = renderToStaticMarkup(<EventRoster event={event} roster={summarizeEventRoster(event.signups, event.capacity, event.roleCaps, true)} open={false} busy={false} onAdmit={(): void => {}} onSaveLayout={async (): Promise<boolean> => true} />);
  const $ = load(markup);
  assert.equal($('button[aria-label="Remove Test Druid from roster"]').length, 0);
  assert.equal($("button").filter((_, node) => $(node).text().includes("Add reserve group")).length, 0);
});

test("Open raid signups are visible before empty party slots without being auto-confirmed", (): void => {
  const event = rosterFixture();
  const roster = summarizeEventRoster(
    event.signups,
    event.capacity,
    event.roleCaps,
    true,
  );
  const markup = renderToStaticMarkup(
    <EventRoster
      event={event}
      roster={roster}
      open
      busy={false}
      onAdmit={(): void => {}}
      onSaveLayout={async (): Promise<boolean> => true}
    />,
  );
  const $ = load(markup);
  assert.equal($('section[aria-label="Open signups"]').length, 1);
  assert.match($('section[aria-label="Open signups"]').text(), /Test Druid/);
  assert(
    markup.indexOf('aria-label="Open signups"') <
      markup.indexOf('class="raid-party-grid"'),
  );
  assert.equal(roster.confirmed.length, 0);
  assert.equal(event.signups[0].status, "registered");
});

test("An organizer sees an advisory warning when selected tanks or healers exceed their target", (): void => {
  for (const role of ["tank", "healer"] as const) {
    for (const [selected, warning] of [
      [2, false],
      [3, true],
    ] as const) {
      const event = rosterFixture();
      event.roleCaps[role] = 2;
      event.signups = Array.from({ length: selected }, (_, index) => ({
        ...event.signups[0],
        id: `${role}-${index}`,
        role,
        status: "accepted",
        partyIndex: 0,
        slotIndex: index,
      }));
      const markup = renderToStaticMarkup(
        <EventRoster
          event={event}
          roster={summarizeEventRoster(
            event.signups,
            event.capacity,
            event.roleCaps,
            true,
          )}
          open
          busy={false}
          onAdmit={(): void => {}}
          onSaveLayout={async (): Promise<boolean> => true}
        />,
      );
      const $ = load(markup);
      assert.equal(
        $('.raid-notice.warning[role="status"]').length,
        warning ? 1 : 0,
      );
      if (warning) {
        assert.match(
          $(".raid-notice.warning").text(),
          new RegExp(`3 ${role}s selected · target 2`),
        );
        assert.match(
          $(".raid-notice.warning").text(),
          new RegExp(`Additional ${role}s are allowed`),
        );
      }
    }
  }
});

test("Discord names and profile links appear beside characters in parties and waiting lists", (): void => {
  for (const status of ["registered", "accepted"]) {
    const event = rosterFixture();
    event.signups[0].status = status;
    event.signups[0].discord = {
      id: "353938206640570378",
      displayName: "Mitch",
      username: "mitch_0365",
    };
    const markup = renderToStaticMarkup(
      <EventRoster
        event={event}
        roster={summarizeEventRoster(event.signups, event.capacity, event.roleCaps, true)}
        open
        busy={false}
        onAdmit={(): void => {}}
        onSaveLayout={async (): Promise<boolean> => true}
      />,
    );
    const $ = load(markup);
    const link = $(".raid-discord-identity");
    assert.equal(link.text(), "Mitch");
    assert.equal(link.attr("href"), "https://discord.com/users/353938206640570378");
    assert.equal(link.attr("title"), "Mitch (@mitch_0365)");
    assert.match(link.attr("aria-label") || "", /Test Druid/);
    assert.match(link.attr("rel") || "", /noopener/);
  }
});

test("class-reserved holes are visible without counting a fake player or exposing member controls",()=>{
  for(const owner of [true,false]){
    const event=rosterFixture();event.isOrganizer=owner;event.signups[0]={...event.signups[0],status:"accepted",partyIndex:0,slotIndex:0};
    event.slotRequirements=[{partyIndex:0,slotIndex:1,className:"Shaman",role:null}];
    const summary=summarizeEventRoster(event.signups,event.capacity,event.roleCaps,true);
    const markup=renderToStaticMarkup(<EventRoster event={event} roster={summary} open busy={false} onAdmit={():void=>{}} onSaveLayout={async():Promise<boolean>=>true}/>);
    const $=load(markup);assert.equal($(".raid-party-player").length,1);assert.equal(summary.confirmed.length,1);
    assert.match($(".raid-slot-requirement").text(),/Shaman · any role needed/);
    assert.equal($(".raid-slot-requirement button").length>0,owner);
  }
});

test("reservation buttons address actual positions, including normalized legacy signups",()=>{
 for(const legacy of [false,true]){
  const event=rosterFixture();event.signups[0]={...event.signups[0],status:"accepted",partyIndex:0,slotIndex:3};
  if(legacy)event.signups.push({...event.signups[0],id:"legacy-signup",partyIndex:null,slotIndex:null});
  const summary=summarizeEventRoster(event.signups,event.capacity,event.roleCaps,true);
  const markup=renderToStaticMarkup(<EventRoster event={event} roster={summary} open busy={false} onAdmit={():void=>{}} onSaveLayout={async():Promise<boolean>=>true}/>);
  const $=load(markup);assert.equal($('button[aria-label="Reserve class for Group 1 slot 4"]').length,0);
  assert.equal($(`button[aria-label="Reserve class for Group 1 slot ${legacy?2:1}"]`).length,1);
  assert.equal($(".raid-party-player").length,legacy?2:1);
 }
});
