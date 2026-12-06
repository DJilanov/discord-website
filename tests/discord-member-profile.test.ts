import assert from "node:assert/strict";
import { test } from "node:test";
import { createDiscordProfileReader } from "../lib/discord-member-profile";

const id = "353938206640570378";
const guildId = "1411533815356194968";
const user = { id, username: "example_user", global_name: "Global Name" };

test("guild nickname wins over global display name and successful reads are cached", async () => {
  let calls = 0;
  let now = 0;
  const read = createDiscordProfileReader({
    botToken: "synthetic-token",
    now: () => now,
    request: async (input, init): Promise<Response> => {
      calls++;
      assert.equal(
        String(input),
        `https://discord.com/api/v10/guilds/${guildId}/members/${id}`,
      );
      assert.equal(
        new Headers(init?.headers).get("Authorization"),
        "Bot synthetic-token",
      );
      return Response.json({ user, nick: "Guild Nickname" });
    },
  });
  const signal = AbortSignal.timeout(3000);
  assert.deepEqual(await read(id, [guildId], signal), {
    displayName: "Guild Nickname",
    username: "example_user",
  });
  await read(id, [guildId], signal);
  assert.equal(calls, 1);
  now = 600001;
  await read(id, [guildId], signal);
  assert.equal(calls, 2);
});

test("a former member can still be identified through their global profile", async () => {
  const paths: string[] = [];
  const read = createDiscordProfileReader({
    botToken: "synthetic-token",
    request: async (input): Promise<Response> => {
      paths.push(new URL(String(input)).pathname);
      return String(input).includes("/guilds/")
        ? Response.json({ code: 10007 }, { status: 404 })
        : Response.json(user);
    },
  });
  assert.deepEqual(await read(id, [guildId], AbortSignal.timeout(3000)), {
    displayName: "Global Name",
    username: "example_user",
  });
  assert.deepEqual(paths, [
    `/api/v10/guilds/${guildId}/members/${id}`,
    `/api/v10/users/${id}`,
  ]);
});

test("profile outages preserve a cached name and respect Retry-After across users", async () => {
  let now = 0;
  let calls = 0;
  const read = createDiscordProfileReader({
    botToken: "synthetic-token",
    now: () => now,
    request: async (): Promise<Response> => {
      calls++;
      return calls === 1
        ? Response.json({ user, nick: null })
        : Response.json(
            { retry_after: 120 },
            { status: 429, headers: { "Retry-After": "120" } },
          );
    },
  });
  const signal = AbortSignal.timeout(3000);
  await read(id, [guildId], signal);
  now = 600001;
  assert.equal((await read(id, [guildId], signal))?.displayName, "Global Name");
  await read("353938206640570379", [guildId], signal);
  assert.equal(calls, 2);
  now += 121000;
  await read("353938206640570379", [guildId], signal);
  assert.equal(calls, 3);
});

test("invalid IDs, missing credentials, mismatched profiles and aborted requests do not expose another account", async () => {
  let calls = 0;
  const read = createDiscordProfileReader({
    botToken: "synthetic-token",
    request: async (): Promise<Response> => {
      calls++;
      return Response.json({ ...user, id: "353938206640570379" });
    },
  });
  assert.equal(
    await read("invalid", [guildId], AbortSignal.timeout(3000)),
    null,
  );
  assert.equal(await read(id, [guildId], AbortSignal.abort()), null);
  assert.equal(calls, 0);
  assert.equal(await read(id, [guildId], AbortSignal.timeout(3000)), null);
  assert.equal(calls, 2);
  const unconfigured = createDiscordProfileReader({
    botToken: "",
    request: async (): Promise<Response> => {
      throw new Error("must not fetch");
    },
  });
  assert.equal(
    await unconfigured(id, [guildId], AbortSignal.timeout(3000)),
    null,
  );
});
