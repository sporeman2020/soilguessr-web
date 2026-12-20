# Requests for brobro.druvce.pro, from Soilguessr

For Druv's coding agent. Soilguessr (soilguessr.com, static on GitHub Pages) is a second front end on BroBro's backend. Parties, games, profiles and stats all live in BroBro. Soilguessr's side of every item below is already built and calling these endpoints. Each item says what to add and how to check it.

**No new login is needed from BroBro.** Soilguessr has no accounts of its own. Every page on soilguessr.com needs "Log in with BroBro" (the existing `/connect` flow), and any BroBro account can use it: each player gets their own token from your `/connect` page, and every request below comes with that player's token.

**Status (from Druv's answer, docs/one-session-for-soilguessr.md):** A, B, C (picture), D, F items 8–10 and G are built on BroBro but **not live yet**. Password and email changes, and E, are declined, which matches what Soilguessr wants. Still open: **item 11** (soil parties on BroBro, which the soil games now depend on), **H** (Druv is checking the Google key) and **L** (new, 2026-12-20: Soilguessr's six modes in BroBro's party system, joining from BroBro, a party relay, and Soilguessr keeping its own API keys). Soilguessr is ready for all of it: it uses the one-time frame address and `avatarUrl`, and sends the admin through `/connect` again on `401 "Log in with BroBro again…"`. Soilguessr no longer posts games to `POST /api/soil/games` from the browser (item 8): BroBro's server stores them when a soil party ends. When BroBro says it's live, set `brobroEmbed: true` in `js/config.js`.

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
    - `party:create { mapId, kind: "soil-classic" | "soil-satellite" }`. **`mapId` can be any of your maps** (World, the country maps, players' maps), picked from the same map grid as your own modes: pick the spots exactly the way you do for Classic, so soil games get your hand-picked Street View spots. `"soilguessr:starter"` (`maps/starter.json`, 20 spots with the soil already filled in) stays as one more map.
    - **Soil for spots that don't have it yet:** look it up on your server from SoilGrids' WCS, the same service Soilguessr's Satellite Soil uses (`https://maps.isric.org/mapserv?map=/map/<sand|silt|clay>.map&SERVICE=WCS&VERSION=2.0.1&REQUEST=GetCoverage&COVERAGEID=<prop>_0-5cm_mean&FORMAT=image/tiff&SUBSET=long(lng-0.025,lng+0.025)&SUBSET=lat(lat-0.025,lat+0.025)&SUBSETTINGCRS=http://www.opengis.net/def/crs/EPSG/0/4326&OUTPUTCRS=http://www.opengis.net/def/crs/EPSG/0/4326`). It answers in about 0.4 s per property with no rate limit (the REST API allows only ~5 a minute). Use the centre cell, or the nearest cell where sand, silt and clay are all above 0 (SoilGrids has holes, even in farmland), and convert g/kg to % of their sum. Soilguessr's reference code is `soilAt()` in `js/spot-finder.js`; tested on Iowa, Poltava and Nakuru, 4 spots in about 1 s.
    - **When:** pick round 1's spot and fetch its soil when the lobby opens (before Start), and fetch round *n+1*'s while round *n* plays, so a round never waits. If a spot has no soil within ~2.5 km (a city, desert rock, a ferry), skip it and draw another from the map. Keep the soil you found with the spot (or cache it by spot id) so the next game doesn't ask again. The WRB soil group (`/classification/query` on the REST API) is optional: only the results screen shows it, so leave it `null` if the REST API is busy.
    - Unchanged from your parties: `party:settings {timeLimit}`, `party:start`, `party:endRound`, `party:next`, `party:toLobby`, `party:leave`, phases `lobby → round → results → final`, `roundEndsAt`, `serverNow`, `isLastRound`, `members[{id, username, points, guessed, participating, roundsPlayed, timeMs}]`, `history`. Five rounds, at most the map's spot count; `options.timeLimit` of `[0,30,60,90,120,180,300]`.
    - `party.location` during a round: `{lat, lng, panoId, heading}` only. Never send `soil` before the round closes. No Google key needed: Soilguessr draws Street View and maps with its own key, so BroBro's key never reaches Soilguessr.
    - `party:guess { lat, lng, soil: {sand, silt, clay} }`: either half may be `null` (a timeout sends whatever is placed). Percentages are 0–100 and sum to 100 (±1.5). Accept guesses up to 1.5 s after `roundEndsAt`.
    - **Satellite Soil is place only:** the soil is shown on its map, so its guesses send `soil: null` and the place alone scores out of 5,000: `km < 0.15 ? 5000 : round(5000·e^(−km/1492.7))`, with `soilPts: 0`. Spots for it need soil within a few km (skip ones in the sea or a big lake); Soilguessr fills SoilGrids' small holes itself.
    - **Satellite Soil Expert** (`party:settings { expert: true }`, host, lobby only, Satellite Soil only; keep it in `settings.expert`). Each round also asks for the soil group, the elevation and the climate zone, worth up to another 5,000 together, so a five-round game goes up to 50,000 instead of 25,000.
      - **Answers** (look them up when you pick the spot, with its soil): `wrb` = SoilGrids' most likely WRB group (`/classification/query`, or the `wrb` WCS `MostProbable` layer); `elevation` in metres from AWS Terrain Tiles (Terrarium PNG, `R*256 + G + B/256 − 32768`, zoom 12) or any DEM you prefer; `climate` = Köppen–Geiger code (`Cfb`, `BWh`, …) from Beck et al.'s 1 km map (free, CC BY 4.0, https://www.gloh2o.org/koppen/).
      - **Choices, sent with the round** in `party.location.expert = { wrbChoices: [4 names], climateChoices: [{code, name} × 4] }`, shuffled, the right one among them. Make the wrong ones believable: soil groups and climate zones found within ~1,000 km of the spot where possible.
      - **Guess:** `party:guess { lat, lng, soil: null, extra: { wrb, elevation, climate } }` (`climate` is the code; any may be `null` on a timeout).
      - **Scoring (5,000 together):** soil group 1,667 if right, 556 if in the same family (steppe: Chernozems/Kastanozems/Phaeozems; leached: Luvisols/Alisols/Acrisols/Lixisols; young: Cambisols/Regosols/Fluvisols/Leptosols/Arenosols; wet: Gleysols/Stagnosols/Histosols; tropical: Ferralsols/Nitisols/Plinthosols; dry: Calcisols/Gypsisols/Solonchaks/Durisols; acid forest: Podzols/Umbrisols; clay: Vertisols), else 0. Elevation `round(1667·e^(−|guess − true| / (150 + 0.2·max(0, true))))`. Climate 1,666 if right, 555 if the first letter matches (A/B/C/D/E), else 0.
      - **In `lastRound`:** `location.expert = { wrb, elevation, climate: {code, name} }`, and per guess `extra` (as sent) and `extraPts: { wrb, elevation, climate }`, included in `points`.
    - **Soil Duels** = Soil Classic with your Duels setting: `party:settings { vs: true }` (and `vsRush`), exactly as your Duels on Classic: everyone starts with 6,000 health, anyone below the round's best loses the gap times the round's multiplier, rounds go on until one player is left. Send it the way you do for Duels (`party.vs = { start, multiplier }`, members' `health`, `lastRound.vs = { damage, multiplier }`); Soilguessr draws those. Soilguessr's fallback uses x1 for rounds 1-4, then +0.5 a round (GeoGuessr's): use your own Duels multiplier if it differs, and tell us so we match it.
    - Soil Classic scoring, 2,500 per half:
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

> **Fallback (2026-12-19):** until BroBro hosts `soil-voicememo`, Soilguessr's host browser runs it for your party (js/soil-host.js, PeerJS), recordings sent browser to browser. The lobby lists the whole BroBro party and Start waits for 3 connected players. The same fallback takes over Soil Classic, Satellite Soil and Soil Duels when BroBro accepts the party but doesn't leave the lobby within 6 s of Start.

> **Update:** Voice Memos now runs every chain at once (each player starts one, everyone records then everyone pins, round the circle). The order below is replaced by "Voice Memos: simultaneous chains" in [README-for-brobro.md](README-for-brobro.md); the rest of this item still applies.

14. **A third Soilguessr party kind, `soil-voicememo`** ("Streetview Telephone with your voice"). Soilguessr's page (`voicememo.html`) draws your `party:state` the way `game.html` does, and has no one-device fallback: the players are the party. The rules were first written as a small reference server in `voicememo.html` (`Server()`, since removed from the page; see its git history); the events and the state below are exactly what it used.
    - **Presence:** `{kind: "soil-voicememo", map, round, rounds}`, shown as **"Soilguessr: Streetview Voice Memos"**, like items 11.
    - **Create:** `party:create { mapId, kind: "soil-voicememo" }`, from Soilguessr's home page: the player picks Voice Memos, then any of your maps, and the spots come from that map the way your Classic picks them (pass 1's place; later places are the previous pin). At least 2 members to start and at most 12 (answer `party:start` with an error outside that; with 2, each chain is one memo and one search): players join from the Friends list, the host sets the rules and starts once the party has filled up. The record time (`speakTime`) and the search time (`searchTime`) are separate settings again: `party:settings { speakTime }` and `party:settings { searchTime }`, each from `options.speakTime` / `options.searchTime`.
    - **Settings (host, lobby only):** `party:settings { speakTime, searchTime, chains }`. `options`: `speakTime` `[15,30,45,60,90,120,180]`, `searchTime` `[15,30,45,60,90,120,180,300]`, `chains` `[1 … members]`. Defaults 60, 60, 1. Soilguessr shows one time for both and always sends `speakTime` and `searchTime` together with the same value; please keep them equal (if only one arrives, set the other to it).
    - **A chain** goes through every member once. Chain *i* starts with member *i* (rotating), so `order` is the members from that starter. There are `hops = members − 1` passes. Each pass has two phases:
      1. **`speak`:** `speakerId = order[hop−1]` is shown a place and records **one take**. Pass 1's place is a spot from the map (`origin`). From pass 2 on, the place is **the spot the previous player pinned** (`{lat, lng, kind: "guess"}`), so the speaker describes wherever the last pin landed. If the previous player ran out of time with no pin, send a random spot instead (`kind: "lost"`).
      2. **`listen`:** `listenerId = order[hop]` hears the memo and pins where it is. After this the listener becomes the next pass's speaker, until the last listener's pin ends the chain.
    - **Phases:** `lobby → speak → listen → speak → listen … → results → (next chain) … → final`.
    - **Feed-in countdown before every turn:** when a `speak` or `listen` phase begins, set `readyEndsAt = now + 5 s` (with `serverNow`) so every player counts down together. Soilguessr shows the count to all players; at zero the speaker's Street View opens and the recording starts by itself, and the listener's memo plays. So start the listener's search clock after it: `phaseEndsAt = readyEndsAt + searchTime`. The speaker's clock already starts at `party:record`.
    - **State** (all your usual party fields, plus): `phase`, `chain`, `totalChains`, `hop`, `hops`, `order`, `speakerId`, `listenerId`, `settings`, `options`, `recording` (the speaker has started the take), `phaseEndsAt` + `serverNow` (during `speak` once recording starts: speakTime from `party:record`; during `listen`: searchTime from the moment the memo is delivered), `members[{id, username, points}]`.
    - **Privacy:** `location` (`{lat, lng, panoId?, heading?, kind, label?}`) goes **only to the speaker during `speak`**. `memo` goes **only to the current listener during `listen`** (everyone else sees who is doing what). Nobody gets either early. After the chain, `lastChain` (below) is public.
    - **Events** (each answered `{ok, error}`):
      - `party:swapSpot`: speaker only, pass 1 only, before recording. Replace the starting place with an unused spot from the map (some spots have no Street View).
      - `party:record`: speaker starts the take. Server sets `recording: true` and `phaseEndsAt = now + speakTime`. The page stops the recorder at the limit.
      - **The audio:** `POST /api/soil/memo/<partyId>` (token), body is the raw recording, `Content-Type: audio/webm` (or `audio/mp4`). Reply `{url}`: a playable address for the party members. Keep it for the game (the results screen replays every memo) and delete it a day after the game. Limit 4 MB. Serve it with `Access-Control-Allow-Origin: https://soilguessr.com` (and `Accept-Ranges: bytes`): Soilguessr's player reads the recording to draw its waveform; without the header it falls back to a plain bar.
      - `party:memo { memo: { url, durMs, transcript: [{t, text}], transcribed } }`: speaker, after the upload. `transcript` is made by the speaker's browser (`t` = seconds into the memo). The server moves to `listen`, sets `phaseEndsAt = now + searchTime`.
      - `party:guess { lat, lng }`: the current listener. `lat`/`lng` may be `null` when the clock ran out with no pin. Accept it up to 1.5 s after `phaseEndsAt`. The page sends the placed pin for the listener when the time is up.
      - `party:next` (host, from `results`): next chain, or `final` after the last. `party:toLobby`, `party:leave` as in your other parties.
    - **Scoring (once per chain, shared):** the **last pin** is judged against the chain's **first** place: `d = km(lastGuess, origin)`, `points = d == null ? 0 : round(5000·e^(−d/1492.7))` (the page uses 1500; use whichever you use for Classic). **Every member of the chain gets those points** (so a chain is cooperative, like Telephone). Also report each pass's accuracy (`km` between that pin and the place it was trying to find) for the results table; it is not scored.
    - **`lastChain`** (in `results`): `{ chain, order, origin: {lat, lng, label}, finalKm, points, hops: [{ speakerId, listenerId, target: {lat, lng}, guess: {lat, lng} | null, km, memo: {url, durMs, transcript, transcribed} }] }`.
    - **Stored game on `final`:** `kind: "soil-voicememo"`, one entry per chain with the hops (without the audio) and its points. Item 8's body with `rounds` replaced by `chains`.

## J. Friends, messages and joining across both sites

15. **Friends and who's online: the same rule as BroBro.** Soilguessr's sidebar listed everyone in `presence` as a friend and online, which showed players who aren't your friends. It now shows only entries marked as friends (`friend: true`) and online (`online: true`). Please either send only the player's own friends in `presence` to Soilguessr connections, or say which field your own sidebar uses (and how it tells online, offline and in a game), so Soilguessr copies your rule exactly.
16. **Messages, the same conversations on both sites.** Soilguessr's sidebar should send and show messages through your own messaging, not a copy: one conversation, seen on either site. Please list the socket events and payloads (send, receive, history, unread count, read receipts) so Soilguessr can use them.
17. **Joining a friend's Soilguessr game from BroBro.** When a friend's presence game has a soil `kind`, show it as "Soilguessr: Soil Classic" (etc.) with your usual Join button. Joining does `party:join` as normal, then opens the game on Soilguessr: `https://soilguessr.com/#game` for `soil-classic`, `#satsoil` for `soil-satellite`, `#voicememo` for `soil-voicememo` (Soilguessr's page picks the party up from your `party:state`). Soilguessr's sidebar will offer the same Join both ways once it knows the field your presence uses for the party id (item 15).

## K. Soil Streaks as a level of your Streaks

18. **Soil Streaks = your Streaks with soil instead of countries.** Same event, same rules, same screens, same storage: `streak:play { level: "soil-texture", mode, timeLimit }` (and `level: "soil-group"` for the harder version, the way you have country and region).
    - **Spot:** a Street View spot from the map, picked the way your Streaks picks it, with its soil looked up as in item 11 (SoilGrids WCS). Skip spots with no soil within ~2.5 km.
    - **Answer:** `soil-texture`: one of the 12 USDA texture classes (sand, loamy sand, sandy loam, loam, silt loam, silt, sandy clay loam, clay loam, silty clay loam, sandy clay, silty clay, clay), from sand/silt/clay with the usual rules (`Soil.texture()` in Soilguessr's `js/soil.js`). `soil-group`: the WRB reference soil group. The player taps a region of the texture triangle (or picks a group) instead of a country; right adds one to the streak and goes on, wrong ends it, exactly as your Streaks does.
    - **Stored** like your streak games, `kind: "streak"`, `streak.level: "soil-texture" | "soil-group"`, so it counts in Past games, the profile and the boards.
    - **Presence:** "Soilguessr: Soil Streaks" (item 15/17), with Join if your Streaks allows it.
    - Soilguessr draws it on its own page with the triangle; it needs your streak events and state to do that (or the frame of item 12, with the triangle added on your side).

## L. Soilguessr's modes inside BroBro's party system (what Soilguessr still needs)

> Added 2026-12-20. Soilguessr now has six modes: Soil Classic, Satellite Soil, Soil Duels (Soil Classic with `vs`), Streetview Voice Memos, Sentinel (find a ship from satellite pictures) and Wikipedia Duels (race from one Wikipedia page to another). Items 11 and 14 ask BroBro to *run* some of them. This item asks for less than that and covers all six: BroBro keeps the party (who's in it, who hosts, which mode, which map, which settings) and tells everyone's browser where to play. The rounds can run in the host's Soilguessr browser, which they already do today through `js/soil-host.js`. If BroBro later runs a mode itself (items 11 and 14), nothing here changes for the players.

19. **Soilguessr supplies its own API keys. Keep it that way.**
    - BroBro never sends its keys to Soilguessr: not in `party:state`, presence, `/api/connect/*` or anything else. That includes the Google Maps key in `GET /api/me` (item 13).
    - Soilguessr draws Street View, maps and satellite pictures with its own keys. It reads soil, Wikipedia and ship data from free public services itself. Its keys stay in Soilguessr's own settings (restricted to soilguessr.com), never in its public repo.
    - BroBro shouldn't call paid services on Soilguessr's behalf, or proxy them. If a mode needs data, Soilguessr fetches it.
    - Soilguessr never receives password data: login stays "Log in with BroBro" (the `/connect` flow and its token).
    - Check: no response or socket message to a Soilguessr token contains `googleMapsApiKey` or any other key.

20. **Party kinds BroBro holds but doesn't run.** Accept these in `party:create { kind, mapId?, settings? }`, keep them in the party, and send them in `party:state` and presence like your own modes, without starting your own rounds:

    | `kind` | Shown as | Map | Players | Page on Soilguessr |
    |---|---|---|---|---|
    | `soil-classic` | Soilguessr: Soil Classic (Soil Duels when `settings.vs`) | any of your maps (`mapId` required) | 1+ (Duels 2+) | `/#game` |
    | `soil-satellite` | Soilguessr: Satellite Soil | any of your maps (`mapId` required) | 1+ | `/#satsoil` |
    | `soil-voicememo` | Soilguessr: Streetview Voice Memos | any of your maps (`mapId` required) | 2–12 | `/#voicememo` |
    | `soil-sentinel` | Soilguessr: Sentinel | none (Soilguessr's own ships) | 1+ | `/#sentinel` |
    | `soil-wikirace` | Soilguessr: Wikipedia Duels | none (Wikipedia) | 1+ | `/#wikirace` |

    - **There's no default map.** For the three map modes, `mapId` is whatever the host picked from your map grid. Refuse `party:create` without one (`{error: "Pick a map first."}`), and never swap in another map. `party:settings { mapId }` from the host in the lobby changes it.
    - **Settings pass through.** Store `party:settings` keys for these kinds as sent: `timeLimit`, `vs`, `vsRush`, `expert`, `speakTime`, `searchTime`, `rounds`, `mapId`. Only the host may change them, and only in the lobby. Echo them in `party.settings` so every member's page shows the same lobby.
    - **Phase.** Keep `phase: "lobby"` until the host starts. Then set `phase: "playing"` (or keep your own name for it) until `party:toLobby` or the party ends, so presence can show "in a game".
    - **Members.** Join, leave, invite, the host passing on when they leave, and the party roster all stay exactly as your parties do now. Soilguessr's in-browser host only lets in your party's current members.
    - Check: from soilguessr.com, `party:create { kind: "soil-sentinel" }` answers `{ok: true}`, and every member's sockets (BroBro tabs and Soilguessr tabs) get a `party:state` with that `kind`, the host's settings and the roster.

21. **Start sends everyone to the game, wherever they are.** When the host starts a party of one of these kinds, send every member a `party:launch` event: `{ partyId, kind, url: "https://soilguessr.com/#<page>", hostId }`.
    - **A member on soilguessr.com:** Soilguessr's page goes to the right game itself.
    - **A member on brobro.druvce.pro:** show it the way you show your own game starting, with a **Play on Soilguessr** button that opens the `url`. If that member has never connected Soilguessr, the button goes through `/connect` first, then on to the `url`. Don't open a new tab without a click: browsers block that.
    - Also send it when someone joins a party that's already playing, so a late joiner lands in the game.
    - Check: the host starts Wikipedia Duels on Soilguessr. A friend in the same party who has only BroBro open gets the launch prompt and ends up in the same race.

22. **Joining a friend's Soilguessr game from BroBro (completes item 17).**
    - **Friends list and party line:** a friend in one of these kinds shows as "Soilguessr: <mode>" with your usual **Join** button.
    - **Join:** `party:join` as normal, then the same launch prompt as item 21 (to the lobby page if the party is still in its lobby).
    - **Presence:** send the party id in each friend's presence game (`{ kind, partyId, map, phase }`) to both sites, so Soilguessr's sidebar can offer the same Join. Also please answer item 15 (which field marks a friend, and how online, offline and in-game are told apart).
    - **The other way round:** a Soilguessr player who joins a friend's party that's playing one of *your* modes gets your normal `party:state`. Soilguessr opens your game screen for it through the frame address of item 12.

23. **Pick Soilguessr's modes from BroBro (optional).** In your game-mode picker, add a Soilguessr group listing the five kinds above. Picking one creates the party with that `kind` (and the map from your map grid for the three map modes), then follows item 21.
    - Don't hard-code Soilguessr's list: read it from `https://soilguessr.com/modes.json` (item 26).

24. **A message relay inside the party (replaces the PeerJS fallback).** Today the host's browser and the other members' browsers connect directly through the free PeerJS service. It's unreliable on some networks, and it can't reach a member whose browser blocks WebRTC. Please add:
    - **`party:relay { to?, data }`.** The party's host may send to one member (`to: userId`) or to all. Any other member may send only to the host. Forward it as `party:relay { from, data }` to the receiver's sockets.
    - **Limits:** only between members of the same party; `data` at most 256 KB a message (Voice Memos recordings are sent in parts); about 20 messages a second per sender. Drop the rest with `{error}`.
    - **Nothing stored:** BroBro doesn't read or keep `data`. It's the game's own traffic: moves, guesses, the state the host sends out.
    - Check: two members of a party, on two networks, exchange `party:relay` messages through BroBro with WebRTC turned off in one browser.
    - Soilguessr keeps PeerJS as the backup until this is live, then switches to the relay.

25. **Two read endpoints Soilguessr's host needs (add to item 4).** Token and CORS as in item 4:
    - `GET /api/maps/<id>` with the map's spots: `{ id, name, description, image, locations: [{ lat, lng, panoId, heading }] }`. Soilguessr's host plays the map the host picked from these spots, and looks up soil for each spot itself (SoilGrids, free).
    - `GET /api/parties/<id>`: the party's current roster and host, for a member who refreshes the page in the middle of a game. Or say that `party:state` is always sent again on reconnect, which works too.
    - Check: `curl -H "Origin: https://soilguessr.com" -H "Authorization: Bearer bb_…" https://brobro.druvce.pro/api/maps/<id>` returns the spots with the CORS header.

26. **A party kind BroBro has no reference for: check Soilguessr for it.** Soilguessr will keep adding modes, and BroBro shouldn't need a change for each one. When `party:create`, `party:join`, `party:settings`, presence or a friend's Join meets a `kind` BroBro doesn't know, look it up in Soilguessr's mode list before refusing it:
    - **Where:** `GET https://soilguessr.com/modes.json` (public, no key or token, served by GitHub Pages with `Access-Control-Allow-Origin: *`). Fetch it from your server, keep it for an hour, and fetch it again sooner when a kind isn't in your cached copy (at most once a minute).
    - **What it says, per mode:** `kind`, `name`, `shownAs` (the label for friends lists and the party line), `description`, `needsMap`, `players {min, max}`, `page` (where members play), `settings` (each allowed key with its allowed values), `defaults`, and optionally `variant` plus `create.settings` (Soil Duels is `soil-classic` created with `vs: true`).
    - **Hosting a kind found there:** hold the party the way item 20 describes, using that entry's rules:
      - Refuse `party:create` without `mapId` when `needsMap` is true.
      - Accept only the settings keys and values it lists, starting from `defaults`.
      - Refuse `party:start` outside `players.min`–`players.max`.
      - Label it with `shownAs` in presence.
      - On start, send `party:launch` with that entry's `page` (item 21).
      - Joining from BroBro works the same way (item 22).
    - **Trust:** take only the kinds starting `soil-`, and only from `https://soilguessr.com/modes.json`, never from an address a client sends. Treat every field as plain text, and send players only to `page` addresses on `https://soilguessr.com/`. If the file can't be fetched and the kind isn't cached, answer `{error: "That game isn't available right now."}`.
    - **Your own modes win:** if BroBro already knows a kind (because it runs it, as items 11 and 14 ask), use your own rules and ignore the file's entry.
    - Check: Soilguessr adds a new mode to `modes.json`. Without any change on BroBro, a party can be created with it from either site, it shows as its `shownAs` label in the friends list, and Start sends every member to its `page`.

**Already done on Soilguessr's side for item L:** `modes.json` with all six modes (Soil Duels as a variant of Soil Classic), updated whenever a mode is added or its settings change; the in-browser host for all six modes (`js/soil-host.js`), and games that survive a refresh (the host's game is saved in the tab and members reconnect by themselves). Each mode's lobby takes the map the host picked, with no default map. Soilguessr already listens for both new events, so nothing more is needed on its side when BroBro adds them:
- **`party:launch`** (item 21): a Soilguessr tab in that party goes to the mode's page. It only follows `soil-` kinds and `https://soilguessr.com/#<page>` addresses (`js/toolbar.js`).
- **`party:relay`** (item 24): a member asks BroBro once whether it relays (any answer counts as yes). From then on, the hello, moves and states go through BroBro instead of PeerJS. A host always accepts both. Messages over 180,000 characters go in parts. Sending is paced to 15 a second, and a newer state for the same player replaces one still waiting. Until BroBro answers, PeerJS carries everything, as now (`js/soil-host.js`).
- **New kinds:** the toolbar names and routes any `soil-` mode it finds in `modes.json`, so a mode added there shows up in Soilguessr's party line and friends list too.

---

**Soilguessr files that call all this:**

| File | What it covers |
|---|---|
| `js/brobro.js` | Log in with BroBro (any BroBro account, token from `/connect`) |
| `js/toolbar.js` | socket, party sidebar, account changes |
| `js/home-data.js` | maps, daily, games, boards |
| `js/brobro-profile.js` | profiles, using your `/js/profile.js` |
| `js/soil-party.js`, `game.html` | soil games, as BroBro parties |
| `voicememo.html` | Streetview Voice Memos (item 14), BroBro party only |
| `js/soil-host.js` | the in-browser host for all six modes, until BroBro runs them (item L) |
| `sentinel.html`, `wikirace.html` | Sentinel and Wikipedia Duels, BroBro party kinds (item L) |
| `modes.json` | Soilguessr's mode list, for kinds BroBro has no reference for (item 26) |
