# Hosting Soilguessr's games on BroBro: a README for BroBro's Claude

This is for the AI working on BroBro's code (brobro.druvce.pro). It says what BroBro needs so that games
created on **Soilguessr** (https://soilguessr.com), or any other outside front end, run as ordinary BroBro
parties. The full rules for each game are in [brobro-requests.md](brobro-requests.md); this file links to
them instead of repeating them. Druv's earlier answer is in [one-session-for-soilguessr.md](one-session-for-soilguessr.md).

## The setup in a few lines

- Soilguessr is a static site (GitHub Pages). It has **no server, no accounts and no party system**.
- BroBro owns everything: login, players, friends, presence, parties, maps, scoring, stored games.
- Soilguessr logs in with BroBro's `/connect` (PKCE) flow, keeps the `bb_…` token, and opens **one
  socket.io connection to BroBro** with it. It draws BroBro's `party:state` and sends BroBro's events.
- A Soilguessr tab and a BroBro tab of the same player are **one player in one party**.
- Soilguessr's own games are new **party kinds**. BroBro runs their rules on its server, the same way it runs
  Classic; Soilguessr only draws the screens (the soil triangle, Satellite Soil's map, the voice recorder).

## What Soilguessr sends and expects

**Login.** `GET /connect?client_id=soilguessr&redirect_uri=https://soilguessr.com/&state&code_challenge`,
then `POST /api/connect/token`. The token is sent as `Authorization: Bearer bb_…` on REST calls. Any BroBro
account can log in: every player gets their own token from your `/connect` page, so friends who join a soil
party log in on soilguessr.com with their own BroBro accounts.

**Socket.** Socket.io client 4.8.1 (loaded from BroBro's own `/socket.io/socket.io.js`):

```js
io("https://brobro.druvce.pro", {
  auth: { token: "bb_…", client: "soilguessr" },   // client is informational
  transports: ["websocket", "polling"]
});
```

- Treat `handshake.auth.token` exactly like the `sg_session` cookie: same user, same presence, same party.
- On a bad token, fail with `connect_error` message `"unauthorized"`. If the token is valid but needs the
  newer consent, please use the same text as REST, `"Log in with BroBro again to use this"`: Soilguessr
  sends the player back through `/connect` when an error contains "again".
- On every (re)connect, send that player's current `presence` and `party:state` (or `party:state null`).

**CORS.** Only `https://soilguessr.com` and `https://www.soilguessr.com`. Echo the origin, `Vary: Origin`,
allow headers `Content-Type, Authorization`, methods `GET, POST, DELETE, OPTIONS`, no credentials. This is
needed on socket.io **and on every REST route Soilguessr calls, including the 404 and error answers**.

**Every socket event is answered with an ack.** Soilguessr calls `socket.timeout(8000).emit(event, data, cb)`
and treats no answer within 8 s as a failure. Answer `cb({ ok: true })` or `cb({ ok: false, error: "readable text" })`.
Soilguessr shows `error` as it is.

## Google keys: each site uses its own

- Soilguessr draws Street View with its own Google key, restricted to soilguessr.com (Google refuses it from any other site). BroBro never needs it and must not ask for it.
- Soilguessr never uses BroBro's key. For soil games, send only the spot (`lat, lng, panoId, heading`), never a key or a signed Google URL.
- Picking spots and looking up soil need no Google calls: spots come from your maps, soil from SoilGrids (item 11).

## The generic "game kind" contract

The goal: a new Soilguessr game is one more `kind` on BroBro's existing party code, not a new system.
Put each kind's rules behind one interface on the server, for example:

```js
// one module per kind; Classic itself can be the default kind
kinds["soil-classic"] = {
  name: "Soil Classic",                     // shown as "Soilguessr: Soil Classic"
  page: "https://soilguessr.com/#game",     // where a player opens this game
  defaults: { timeLimit: 0 },  options: { timeLimit: [0,30,60,90,120,180,300] },
  minPlayers: 1, maxPlayers: 8,
  settings(party, userId, data) {},         // validate + apply party:settings; return error text or nothing
  start(party) {},                          // pick spots, enter the first phase
  events: { "party:guess"(party, userId, data) {}, /* kind-only events */ },
  tick(party, now) {},                      // clocks: close a phase when its time is up
  view(party, userId) {},                   // what THIS player may see (hide answers and other players' tasks)
  result(party) {}                          // the stored game on "final"
};
```

**Create.** `party:create { mapId, kind }`. `kind` missing means BroBro's own Classic, as today.
An unknown `kind` must be refused (`{ok:false, error:"…"}`), never silently turned into Classic.
`mapId` is any of BroBro's maps (the same grid as Classic), plus `"soilguessr:starter"` for Soil Classic.

**Settings / start / flow.** Unchanged BroBro events, host only where BroBro already says so:
`party:settings {…}` (lobby only), `party:start`, `party:endRound`, `party:next`, `party:toLobby`,
`party:leave`, `party:join`. Kind-specific events are listed per kind below. Phases are named per kind;
every kind has `lobby` first and `final` last.

**`party:state` fields Soilguessr reads** (on top of what BroBro sends now):

```js
{
  id, kind, phase, hostId,
  map: { id, name, description, image, locationCount },  // lobby banner; may be the map object you already send
  settings: { … },   options: { … },          // options: the allowed values for each setting (dropdowns)
  members: [{ id, username, avatarUrl, points, guessed, participating, roundsPlayed, timeMs }],
  round, totalRounds, isLastRound,
  roundEndsAt, phaseEndsAt, readyEndsAt,       // server-time ms; null when there is no clock
  serverNow,                                   // Date.now() on the server, sent with every state
  location,                                    // the current spot, never with the answer in it
  lastRound, history,                          // results, after the round closes
  you                                          // per player: this player's own task (see Voice Memos)
}
```

- `party:state` is **per player** (`view(party, userId)`): send each socket its own copy. Never send the
  soil answer, another player's place, or another player's memo before the rules allow it.
- `game.html` and `voicememo.html` read `party.options.*` and `party.map.name` without checks, so
  always send `options` and `map`.

**Presence.** While a party plays a kind, put it on each member's presence game:
`{ kind: "soil-classic", map, round, rounds, partyId }`, and show it on BroBro as
**"Soilguessr: &lt;name&gt;"** (e.g. "Soilguessr: Satellite Soil") with your usual Join button.

**Joining from BroBro.** Join does `party:join` as today, then opens the kind's `page` in a new tab:
`#game` (soil-classic), `#satsoil` (soil-satellite), `#voicememo` (soil-voicememo). Soilguessr picks the
party up from `party:state`. (Details: [item 17](brobro-requests.md#j-friends-messages-and-joining-across-both-sites).)

**Storing games.** On `final`, BroBro stores one game per player, the body of
[item 8](brobro-requests.md#f-soilguessr-games-stored-in-brobro-so-games-and-profiles-all-come-from-brobro)
with that `kind`. Soilguessr does not post games itself any more. Show them in Past games, `recent`,
`played` and the profile `soil` summary (items 9 and 10).

## The kinds today

| kind | page | Rules (full detail) |
|---|---|---|
| `soil-classic` | `#game` | [item 11](brobro-requests.md#f-soilguessr-games-stored-in-brobro-so-games-and-profiles-all-come-from-brobro): Street View, guess the soil on the texture triangle + pin the place, 2,500 + 2,500 a round |
| `soil-satellite` | `#satsoil` | item 11, "Satellite Soil is place only": `soil: null`, place scores out of 5,000. **Expert** (`settings.expert`) adds soil group, elevation and climate, up to another 5,000 a round |
| `soil-voicememo` | `#voicememo` | [item 14](brobro-requests.md#i-streetview-voice-memos-as-a-brobro-party), **but with simultaneous chains** (below) |
| Soil Streaks | (Streaks) | Not a party kind: a `streak:play` level, `"soil-texture"` / `"soil-group"`. [Item 18](brobro-requests.md#k-soil-streaks-as-a-level-of-your-streaks) |

Soil Classic and Satellite Soil use BroBro's own phases (`lobby → round → results → final`) and
`party:guess { lat, lng, soil: {sand, silt, clay} | null, extra? }`. The spot's soil comes from SoilGrids
on BroBro's server (item 11 has the exact WCS call). `party.location` in a round is
`{ lat, lng, panoId, heading }` (+ `expert` choices for Expert); the soil only appears in `lastRound`.

### Voice Memos: simultaneous chains (this replaces item 14's one-at-a-time order)

`voicememo.html` now plays **every chain at once**: each member starts one chain, and in each phase
**every player acts**. Settings: `speakTime` = `searchTime` (always sent together), `chains` is ignored
(one per member). 2 to 8 players.

- `hops = members − 1`. Phases: `lobby → speak → listen → speak → listen … → results → final`.
  Step `hop` (1…hops) has one `speak` and one `listen`. In `speak`, each player records a take for the
  next player in their order; in `listen`, each player hears the memo sent to them and pins it.
  From step 2, a player's place is **their own last pin** (`kind: "guess"`), or a random spot if they had
  no pin (`kind: "lost"`).
- Each phase starts with `readyEndsAt = now + 5000`. The clock is then `phaseEndsAt = readyEndsAt + speakTime`
  (speak) or `readyEndsAt + searchTime` (listen). The phase ends when everyone is done or the clock runs out
  (accept 1.5 s late).
- Per-player task, sent only to that player:

```js
you: { chain,               // which chain this task belongs to
       location,            // speak: { lat, lng, panoId?, heading?, kind: "origin"|"guess"|"lost", label? }
       memo,                // listen: { url, durMs, transcript: [{t, text}], transcribed }
       from, to,            // whose memo you hear / who hears yours (user ids)
       done }               // true once this player finished this phase
done: [userId, …]           // public: who has finished this phase
```

- Events: `party:swapSpot` (step 1, before recording), `party:record`, `party:memo { memo }`,
  `party:guess { lat, lng }` (null pin allowed), `party:next` (host: results → final), `party:toLobby`.
- Audio: `POST /api/soil/memo/<partyId>` (token, raw body, `audio/webm` or `audio/mp4`, max 4 MB) → `{ url }`.
  Serve the file with the CORS header and `Accept-Ranges: bytes` (the page reads it to draw a waveform).
- Results: `chains: [{ starter, order, origin: {lat, lng, label}, finalKm, hops: [{ speakerId, listenerId,
  target, guess, km, points, memo }] }]`. Each pin scores for its distance to its chain's **origin**:
  `round(5000·e^(−km/1492.7))`. Suggested: the pin's points go to the player who placed it (`members[].points`).

## What is missing on BroBro today (probed 2026-12-18, without logging in)

Working now (newer than "Not live yet" in Druv's note):

- [x] socket.io polling and websocket answer `Access-Control-Allow-Origin` for both Soilguessr origins
      and not for other origins.
- [x] REST preflights (`/api/maps`, `/api/me/avatar`, `/api/connect/frame`) allow `Authorization`.
- [x] A bearer token is checked on `/api/maps`, `/api/players/<id>`, `POST /api/connect/frame`,
      `POST /api/soil/games` (a bad token gets `401 "Log in with BroBro again to use this"`).
- [x] Socket connect packet without a valid token → `44{"message":"unauthorized"}`. (Whether the real
      token is accepted was not tested: no token was used.)

Missing:

- [ ] **Party kinds.** Druv's note: item 11 "Not yet". `party:create { kind }` for `soil-classic`,
      `soil-satellite`, `soil-voicememo`; the `"soilguessr:starter"` map; SoilGrids lookups; scoring;
      per-player `view`; `options`, `readyEndsAt`, `you`, `done`, `chains`.
- [ ] **Acks** on every party event (`{ok, error}`), and refusing unknown kinds.
- [ ] **`POST /api/soil/memo/<partyId>`**: 404 today, and its 404/OPTIONS carry no CORS header.
- [ ] **Socket error text** for a token that needs the newer consent: say "…again…" like REST.
- [ ] **Presence `kind` + "Soilguessr: …" label + Join that opens soilguessr.com** (items 11, 17).
- [ ] Storing soil party games on `final` (item 8 body) and the profile `soil` summary (BroBro's public
      `/js/profile.js` has no `soil` section yet).
- [ ] `/connect/pictures/<id>.jpg` and `/map-images/<mapId>` answer 404 for a made-up id (expected);
      check them with a real id.

## How to test end to end

1. **CORS** (no login):
   `curl -i -H "Origin: https://soilguessr.com" "https://brobro.druvce.pro/socket.io/?EIO=4&transport=polling"`
   → `200`, `access-control-allow-origin: https://soilguessr.com`. Repeat for `/api/soil/memo/x` with
   `-X OPTIONS -H "Access-Control-Request-Method: POST" -H "Access-Control-Request-Headers: authorization,content-type"` → `204`.
2. **A fake front end** on BroBro's test copy: a page served from an allowed origin that logs in through
   `/connect`, connects with `auth: { token }`, and runs:

```js
s.timeout(8000).emit("party:create", { mapId: "<a map id>", kind: "soil-classic" }, console.log); // {ok:true}
s.on("party:state", p => console.log(p.kind, p.phase, p.options, p.location));             // soil-classic lobby …
s.timeout(8000).emit("party:start", {}, console.log);
s.timeout(8000).emit("party:guess", { lat: 42, lng: -93, soil: { sand: 20, silt: 50, clay: 30 } }, console.log);
```

   Check: `location` has no `soil` during the round; `lastRound` has `truth`, `soilPts`, `placePts`; the
   game appears in Past games after `final`. Then `kind: "nope"` must answer `{ok:false}`.
3. **Two players, two sites.** Player A on soilguessr.com starts Soil Classic; player B, a friend on
   brobro.druvce.pro, sees "Soilguessr: Soil Classic", presses Join, and soilguessr.com/#game opens in the
   same party. Starting from either site moves both.
4. **Voice Memos** with 2 or 3 players (the minimum is 2): every player gets a `you.location` in `speak` and a `you.memo` in
   `listen`; nobody gets anyone else's; `readyEndsAt` is the same for all; results show 3 chains.
5. **Satellite Soil Expert:** `party:settings { expert: true }` in the lobby, `location.expert` has the
   4+4 choices, the final total is out of 50,000.

## Known limits on Soilguessr's side

- Soilguessr's socket now keeps retrying (up to 10 s between tries) and wakes up again after a page change;
  an expired login on the socket sends the player through `/connect` once.
