# Requests for brobro.druvce.pro, from Soilguessr

For Druv's coding agent. Soilguessr (soilguessr.com, static on GitHub Pages) is a second front end on BroBro's backend. Parties, games, profiles and stats all live in BroBro. Soilguessr's side of every item below is already built and calling these endpoints. Each item says what to add and how to check it.

**No new login is needed from BroBro.** Soilguessr has no accounts of its own. Every page on soilguessr.com needs "Log in with BroBro" (the existing `/connect` flow), and for now Soilguessr only keeps the token for one BroBro account (sean). So every request below comes from that token.

**Status (from Druv's answer, docs/one-session-for-soilguessr.md):** A, B, C (picture), D, F items 8–10 and G are built on BroBro but **not live yet**. Password and email changes, and E, are declined, which matches what Soilguessr wants. Still open: **item 11** (soil parties on BroBro, which the soil games now depend on) and **H** (Druv is checking the Google key). Soilguessr is ready for all of it: it uses the one-time frame address and `avatarUrl`, and sends the admin through `/connect` again on `401 "Log in with BroBro again…"`. Soilguessr no longer posts games to `POST /api/soil/games` from the browser (item 8): BroBro's server stores them when a soil party ends. When BroBro says it's live, set `brobroEmbed: true` in `js/config.js`.

**Shared rules for every item**

- **Auth:** a Soilguessr request carries `Authorization: Bearer bb_…`, the admin's token from `/api/connect/token`. Treat it as that user, exactly like the `sg_session` cookie. Never require the cookie: browsers don't send it from another site.
- **Allowed origins:** only `https://soilguessr.com` and `https://www.soilguessr.com`. Echo the exact origin in `Access-Control-Allow-Origin` with `Vary: Origin`, allow headers `Content-Type, Authorization` and methods `GET, POST, DELETE, OPTIONS`, and don't send `Allow-Credentials`.
- **Errors:** `{ "error": "readable message" }`, which Soilguessr shows as it is.

Already done and working (thanks): the `/connect` flow, `/api/connect/token`, `/api/connect/me`, `/api/connect/logout`, `/api/connect/up`.

---

## A. Live connection and parties (one session across both sites)

1. **Socket.io accepts the token.** In the socket auth middleware, also accept `socket.handshake.auth.token`, look it up like `/api/connect/me`, and set the same user as the cookie path does. Server option: `cors: { origin: [the two origins] }`.
   - Check: `io("https://brobro.druvce.pro", { auth: { token } })` from soilguessr.com connects. Today it gets `connect_error: unauthorized`, and the polling handshake has no `Access-Control-Allow-Origin`.
2. **One player, many sockets.** Key presence and party membership by user id, not socket. `party:state` and `presence` go to all of that user's sockets.
   - Check: a BroBro tab and a Soilguessr tab show as one player in one party. Starting a game in either moves both.
3. **These events work from Soilguessr unchanged:** `presence`, `party:state`, `party:create`, `party:join`, `party:start`, `party:guess`, `party:next`, `party:leave`, `party:settings`, `streak:play`, `daily:play`, `friend:request|accept|decline|cancel|remove`. Soilguessr sends the same payloads as your home page.

## B. Read API with the token (+ CORS)

4. Accept the token on these existing GET endpoints:
   - `/api/maps`, `/api/quizzes`, `/api/home`, `/api/users`, `/api/daily`
   - `/api/games?mine=&before=&mapId=`, `/api/games/<id>`
   - `/api/leaderboard/<mapId>`
   - `/api/players/<id>`

   Soilguessr's main page (map grid, daily, Past games, Leaderboards) and profile page are drawn from exactly these.
   - Check: `curl -H "Origin: https://soilguessr.com" -H "Authorization: Bearer bb_…" https://brobro.druvce.pro/api/maps` returns 200 with the CORS header. Today it returns `401`.

## C. Picture changes with the token (+ CORS)

5. Accept the token on:
   - `POST /api/me/avatar {image: "data:image/jpeg;base64,…"}` (256×256 JPEG)
   - `DELETE /api/me/avatar`

   Reply to an avatar change with the new picture's public URL. (Password and email changes stay on BroBro: Soilguessr no longer asks for them.)

## D. Public pictures (an `<img>` can't send a token)

6. Serve these without login:
   - `/map-images/<mapId>`, which redirects to `/login` today.
   - `/connect/pictures/<userId>.jpg` for **every** player. Today it has only people who approved Soilguessr. `/avatars/…` stays as it is.

   Soilguessr rewrites `/avatars/<id>.jpg` to `/connect/pictures/<id>.jpg`.

## E. (Withdrawn) Password login from Soilguessr

7. Not needed any more: Soilguessr only uses the "Log in with BroBro" button. If `POST /api/connect/login` was started, it can be dropped.

## F. Soilguessr games stored in BroBro (so games and profiles all come from BroBro)

8. **`POST /api/soil/games` (token).** Body:

   ```json
   { "id": "sg_…", "kind": "soil-classic", "mapId": "soilguessr:starter", "mapName": "Soils of the world",
     "startedAt": 1797…, "endedAt": 1797…, "total": 12345, "maxTotal": 25000,
     "rounds": [ { "label": "Iowa corn belt, USA", "lat": 42.03, "lng": -93.63, "guessLat": 40.1, "guessLng": -90.2,
                   "truth": {"sand":14.8,"silt":53.7,"clay":31.4}, "guess": {"sand":20,"silt":50,"clay":30},
                   "texture": "silty clay loam", "guessTexture": "silty clay loam",
                   "soilPts": 2100, "placePts": 1800, "km": 300 } ] }
   ```

   - Store it as that user's game. `id` is set by Soilguessr; ignore a repeat with the same id, because Soilguessr resends unsent games.
   - Reply `{ok:true}`.
   - Validate: `rounds` ≤ 10, `soilPts` and `placePts` 0–2500, `total` = sum.
9. **Count them everywhere a game counts:** `played`, `recent` (latest games, `kind:"soil-classic"`, with `mapName`), `/api/games` (Past games), and `/api/home` activity.
10. **A `soil` summary in `GET /api/players/<id>`:**

    ```json
    "soil": { "games": 3, "best": 18200, "rounds": 15, "soilPerRound": 1650, "exact": 6,
              "bestTextures": [ { "texture": "loam", "avg": 2100 } ] }
    ```

    Soilguessr's profile shows exactly this (it is your `/js/profile.js` plus a Soilguessr section from `p.soil`).
11. **Soil rounds as BroBro parties (needed: Soilguessr has no party system of its own).** Soil Classic and Satellite Soil are BroBro parties only: Soilguessr's game page draws your `party:state` and sends your events over the socket, and has no in-browser fallback. Until BroBro hosts them, the soil games say they need BroBro.
    - **Presence:** while a party plays a soil game, put its `kind` on the members' presence game (`{kind: "soil-classic", map, round, rounds}`), and show it in BroBro's friends list and party line the way you show your own modes: **"Soilguessr: Soil Classic"** / **"Soilguessr: Satellite Soil"**. Soilguessr's sidebar already shows it that way.
    - `party:create { mapId: "soilguessr:starter", kind: "soil-classic" | "soil-satellite" }`. The map file is `maps/starter.json`: spots with `{lat, lng, label, panoId?, soil:{texture, sand, silt, clay, wrb, nearKm?}}`.
    - Unchanged from your parties: `party:settings {timeLimit}`, `party:start`, `party:endRound`, `party:next`, `party:toLobby`, `party:leave`, phases `lobby → round → results → final`, `roundEndsAt`, `serverNow`, `isLastRound`, `members[{id, username, points, guessed, participating, roundsPlayed, timeMs}]`, `history`. Five rounds, at most the map's spot count; `options.timeLimit` of `[0,30,60,90,120,180,300]`.
    - `party.location` during a round: `{lat, lng, panoId, heading}` only. Never send `soil` before the round closes. No Google key needed: Soilguessr draws Street View and maps with its own key, so BroBro's key never reaches Soilguessr.
    - `party:guess { lat, lng, soil: {sand, silt, clay} }`: either half may be `null` (a timeout sends whatever is placed). Percentages are 0–100 and sum to 100 (±1.5). Accept guesses up to 1.5 s after `roundEndsAt`.
    - Scoring, 2,500 per half:
      - Soil: `d = sqrt(((Δsand)² + (Δsilt)² + (Δclay)²) / 2)` against the spot's mix normalised to 100. Score `d ≤ 2 ? 2500 : round(2500·e^(−(d−2)/11.5))`.
      - Place: `km < 0.15 ? 2500 : round(2500·e^(−km/1492.7))`.
    - `lastRound = { round, location: {lat, lng, panoId, label, soil, truth:{sand,silt,clay}}, guesses: [{userId, username, lat, lng, soil, texture, soilOff, distanceKm, soilPts, placePts, points, timeMs}] }`, sorted by points.
    - On `final`, store each player's game the way item 8 describes (the same body `POST /api/soil/games` takes). Soilguessr no longer sends games itself, so this is how they get stored.

## G. Show BroBro's game screens inside Soilguessr (optional)

12. Answered by Druv with a one-time address: Soilguessr calls `POST /api/connect/frame {to: "#<route>"}` with the token and opens the `url` it returns (once, within a minute); a `{soilguessr: "login"}` message from the frame means open it again. Soilguessr's side is built (`bb.html`). The original ask was a frame-only session cookie and `frame-ancestors https://soilguessr.com https://www.soilguessr.com`, with BroBro's top bar and sidebar hidden.
    - When your hash route changes inside the frame, `parent.postMessage({ soilguessr: "route", hash: location.hash }, "https://soilguessr.com")` so Soilguessr's address follows.
    - With this, Soilguessr shows your pages as they are (`#games`, `#leaderboard`, `#player/<id>`, rounds, results, final points) instead of its own copies: it flips one setting (`brobroEmbed`) and stops recreating them.

## H. Security note

13. `GET /api/me` (cookie) returns `googleMapsApiKey` to every logged-in player. Make sure that key is restricted in Google Cloud to BroBro's websites and to the APIs you use, or it can be copied and billed.

## I. Streetview Voice Memos as a BroBro party

14. **A third Soilguessr party kind, `soil-voicememo`** ("Streetview Telephone with your voice"). Soilguessr's page (`voicememo.html`) draws your `party:state` the way `game.html` does, and falls back to a one-device game when BroBro answers `party:create` with an error. The page already contains the rules as a small reference server (`Server()` in `voicememo.html`); the events and the state below are exactly what it uses.
    - **Presence:** `{kind: "soil-voicememo", map, round, rounds}`, shown as **"Soilguessr: Streetview Voice Memos"**, like items 11.
    - **Create:** `party:create { mapId: "soilguessr:starter", kind: "soil-voicememo" }`. At least 2 members to start, at most 8 (this is like your Streetview Telephone lobby: players join from the Friends list, the host sets the rules and starts).
    - **Settings (host, lobby only):** `party:settings { speakTime, searchTime, chains }`. `options`: `speakTime` `[15,30,45,60,90,120,180]`, `searchTime` `[15,30,45,60,90,120,180,300]`, `chains` `[1 … members]`. Defaults 60, 60, 1.
    - **A chain** goes through every member once. Chain *i* starts with member *i* (rotating), so `order` is the members from that starter. There are `hops = members − 1` passes. Each pass has two phases:
      1. **`speak`:** `speakerId = order[hop−1]` is shown a place and records **one take**. Pass 1's place is a spot from the map (`origin`). From pass 2 on, the place is **the spot the previous player pinned** (`{lat, lng, kind: "guess"}`), so the speaker describes wherever the last pin landed. If the previous player ran out of time with no pin, send a random spot instead (`kind: "lost"`).
      2. **`listen`:** `listenerId = order[hop]` hears the memo and pins where it is. After this the listener becomes the next pass's speaker, until the last listener's pin ends the chain.
    - **Phases:** `lobby → speak → listen → speak → listen … → results → (next chain) … → final`.
    - **State** (all your usual party fields, plus): `phase`, `chain`, `totalChains`, `hop`, `hops`, `order`, `speakerId`, `listenerId`, `settings`, `options`, `recording` (the speaker has started the take), `phaseEndsAt` + `serverNow` (during `speak` once recording starts: speakTime from `party:record`; during `listen`: searchTime from the moment the memo is delivered), `members[{id, username, points}]`.
    - **Privacy:** `location` (`{lat, lng, panoId?, heading?, kind, label?}`) goes **only to the speaker during `speak`**. `memo` goes **only to the current listener during `listen`** (everyone else sees who is doing what). Nobody gets either early. After the chain, `lastChain` (below) is public.
    - **Events** (each answered `{ok, error}`):
      - `party:swapSpot`: speaker only, pass 1 only, before recording. Replace the starting place with an unused spot from the map (some spots have no Street View).
      - `party:record`: speaker starts the take. Server sets `recording: true` and `phaseEndsAt = now + speakTime`. The page stops the recorder at the limit.
      - **The audio:** `POST /api/soil/memo/<partyId>` (token), body is the raw recording, `Content-Type: audio/webm` (or `audio/mp4`). Reply `{url}`: a playable address for the party members. Keep it for the game (the results screen replays every memo) and delete it a day after the game. Limit 4 MB.
      - `party:memo { memo: { url, durMs, transcript: [{t, text}], transcribed } }`: speaker, after the upload. `transcript` is made by the speaker's browser (`t` = seconds into the memo). The server moves to `listen`, sets `phaseEndsAt = now + searchTime`.
      - `party:guess { lat, lng }`: the current listener. `lat`/`lng` may be `null` when the clock ran out with no pin. Accept it up to 1.5 s after `phaseEndsAt`. The page sends the placed pin for the listener when the time is up.
      - `party:next` (host, from `results`): next chain, or `final` after the last. `party:toLobby`, `party:leave` as in your other parties.
    - **Scoring (once per chain, shared):** the **last pin** is judged against the chain's **first** place: `d = km(lastGuess, origin)`, `points = d == null ? 0 : round(5000·e^(−d/1492.7))` (the page uses 1500; use whichever you use for Classic). **Every member of the chain gets those points** (so a chain is cooperative, like Telephone). Also report each pass's accuracy (`km` between that pin and the place it was trying to find) for the results table; it is not scored.
    - **`lastChain`** (in `results`): `{ chain, order, origin: {lat, lng, label}, finalKm, points, hops: [{ speakerId, listenerId, target: {lat, lng}, guess: {lat, lng} | null, km, memo: {url, durMs, transcript, transcribed} }] }`.
    - **Stored game on `final`:** `kind: "soil-voicememo"`, one entry per chain with the hops (without the audio) and its points. Item 8's body with `rounds` replaced by `chains`.

---

**Soilguessr files that call all this:**

| File | What it covers |
|---|---|
| `js/brobro.js` | the admin login (sean only) |
| `js/toolbar.js` | socket, party sidebar, account changes |
| `js/home-data.js` | maps, daily, games, boards |
| `js/brobro-profile.js` | profiles, using your `/js/profile.js` |
| `js/soil-party.js`, `game.html` | soil games, as BroBro parties |
| `voicememo.html` | Streetview Voice Memos (item 14), with a one-device fallback |
