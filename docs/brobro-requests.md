# Party requests for brobro.druvce.pro, from Soilguessr

For Druv's coding agent. Soilguessr (soilguessr.com, static on GitHub Pages) runs its own games: the rounds run in the party host's browser (`js/soil-host.js`). All Soilguessr needs from BroBro is the **party**: BroBro holds it (who's in it, who hosts, which mode, which map, which settings), lets people find and join it, and tells everyone's browser where to play. BroBro never runs the rounds.

Earlier requests (logins, profiles, stats, pictures, Streaks and the rest) are withdrawn. They're in this file's git history if they're ever wanted again.

**Shared rules for every item**

- **Who's asking:** Soilguessr talks to BroBro over your socket.io connection and your HTTP API with the player's own token from your `/connect` flow (`Authorization: Bearer bb_…`, or `socket.handshake.auth.token`). Treat it as that user, exactly like your session cookie.
- **Allowed origins:** only `https://soilguessr.com` and `https://www.soilguessr.com`.
- **No keys:** never send BroBro's API keys (the Google Maps key included) to Soilguessr. Soilguessr uses its own.
- **Errors:** `{ "error": "readable message" }`, which Soilguessr shows as it is.

---

## 1. Recognize Soilguessr's games as party kinds

Hold these parties like your own, without starting your own rounds. Any `kind` starting `soil-` is a Soilguessr game.

- **Where the list is:** `GET https://soilguessr.com/modes.json` (public, `Access-Control-Allow-Origin: *`). Each entry has `kind`, `name`, `shownAs` (the label for friends lists and the party line), `needsMap`, `players {min, max}`, `page` (where members play), `settings` (allowed keys and values) and `defaults`. Fetch it from your server and keep it for an hour. If a kind isn't in your copy, fetch again (at most once a minute). New Soilguessr modes then work with no change on BroBro.
- **Today's kinds:** `soil-classic` (Soil Classic; Soil Duels with `settings.vs`), `soil-satellite`, `soil-voicememo`, `soil-sentinel`, `soil-wikirace`.
- **Create:** `party:create { kind, mapId?, settings? }`. For a kind with `needsMap`, refuse it without a `mapId` (`{error: "Pick a map first."}`) and never swap in another map.
- **Settings:** the host may change them in the lobby with `party:settings`. Accept only the keys and values the entry lists, starting from `defaults`, and echo them in `party.settings`.
- **Phase:** `"lobby"` until the host starts, then `"playing"` until `party:toLobby` or the party ends, so presence can show "in a game".
- **Start:** refuse `party:start` outside `players.min`–`players.max`.
- **Members:** join, leave, invite, the host passing on when they leave, and the roster all work exactly as your parties do now.
- **Trust:** take kinds only from `https://soilguessr.com/modes.json`, never from an address a client sends. Treat every field as plain text, and only send players to `page` addresses on `https://soilguessr.com/`. If the file can't be fetched and the kind isn't cached, answer `{error: "That game isn't available right now."}`.
- **Check:** from soilguessr.com, `party:create { kind: "soil-sentinel" }` answers `{ok: true}`, and every member's sockets (BroBro tabs and Soilguessr tabs) get a `party:state` with that `kind`, the settings and the roster.

## 2. Start sends everyone to the game, wherever they are

When the host starts a Soilguessr party, send every member `party:launch { partyId, kind, url: "https://soilguessr.com/#<page>", hostId }`.

- **A member on soilguessr.com:** Soilguessr's page goes to the game by itself (already built).
- **A member on brobro.druvce.pro:** show it like your own game starting, with a **Play on Soilguessr** button that opens the `url`. If they've never connected Soilguessr, the button goes through `/connect` first. Don't open a tab without a click: browsers block that.
- **Late joiners:** also send it to someone who joins a party that's already playing.
- **Check:** the host starts Wikipedia Duels on Soilguessr. A friend in the party with only BroBro open gets the button and lands in the same race.

## 3. Joinable from BroBro

- **Friends list and party line:** a friend in a Soilguessr party shows as its `shownAs` label ("Soilguessr: Sentinel") with your usual **Join** button.
- **Join:** `party:join` as normal, then the item 2 button (to the lobby page if the party is still in its lobby).
- **Presence:** send each friend's game as `{ kind, partyId, map, phase }` to both sites, so Soilguessr's sidebar can offer the same Join.
- **Check:** a friend hosting Voice Memos on Soilguessr shows as "Soilguessr: Streetview Voice Memos" with Join in your friends list, and Join puts you in their lobby.

## 4. BroBro players can join Soilguessr's party-code lobbies (new)

A Soilguessr host can give their lobby a **party code**: 3 letters, a–z, shown in the lobby ("join with code abc"). Today the code only works on soilguessr.com, browser to browser, so someone on BroBro can't use it. Please let BroBro players join with it:

- **The host registers the code:** `party:code { code }` from the host's socket, for a Soilguessr party they host. BroBro keeps the code for that party until it ends or the host sends a new one. Answer `{ok: true, code}`, or `{error: "That code is taken."}` if another live party has it. Codes are case-insensitive; keep them lower case.
- **Joining with it:** `party:join { code }`. Any logged-in BroBro player, not only the host's friends, can join the party holding that code, from either site. Then it's a normal join: the roster, `party:state`, and the item 2 button to the mode's page.
- **Where to type it on BroBro:** a **Join with a code** box (on your home page or party sidebar) that sends `party:join { code }`. An unknown code answers `{error: "No game with that code."}`.
- **Limits:** about 10 tries a minute per player, so codes can't be guessed by brute force. A code stops working when its party ends.
- **Players without a BroBro account** keep joining on soilguessr.com with the code browser to browser, as now. Nothing changes for them.
- **Check:** a Soilguessr host's lobby shows code `abc`. A BroBro player who isn't their friend types `abc` into Join with a code, appears in the host's lobby, and gets sent to the game when the host starts.

## 5. A message relay inside the party

The host's browser and the members' browsers connect directly through the free PeerJS service today. That's unreliable on some networks, and it can't reach a browser that blocks WebRTC. Please add:

- **`party:relay { to?, data }`.** The host may send to one member (`to: userId`) or to all. Any other member may send only to the host. Forward it as `party:relay { from, data }` to the receiver's sockets.
- **Limits:** only between members of the same party; `data` at most 256 KB a message (Voice Memos recordings are sent in parts); about 20 messages a second per sender. Drop the rest with `{error}`.
- **Nothing stored:** BroBro doesn't read or keep `data`. It's the game's own traffic.
- **Check:** two members on two networks exchange `party:relay` messages through BroBro with WebRTC turned off in one browser.

## 6. Coming back after a refresh

A member who refreshes in the middle of a game needs the party's roster and host again. Either send `party:state` again on every reconnect, or add `GET /api/parties/<id>` (token, CORS as above) returning the same. Please say which.

---

**Already built on Soilguessr's side**

- `modes.json` with every mode, updated whenever a mode or its settings change (item 1).
- The in-browser host for every mode (`js/soil-host.js`). Games survive a refresh: the host's game is saved in the tab and members reconnect by themselves.
- **`party:launch`** (item 2): a Soilguessr tab goes to the mode's page. It only follows `soil-` kinds and `https://soilguessr.com/#<page>` addresses (`js/toolbar.js`).
- **`party:relay`** (item 5): a member asks BroBro once whether it relays (any answer counts as yes); from then on the game's messages go through BroBro instead of PeerJS. Until BroBro answers, PeerJS carries everything, as now (`js/soil-host.js`).
- Party codes on soilguessr.com, browser to browser (item 4).

**Not built yet:** sending `party:code` and joining by code through BroBro (item 4). Soilguessr will add both as soon as BroBro confirms the event names.
