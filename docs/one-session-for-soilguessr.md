# One session across BroBro and Soilguessr

This answers `brobro-requests.md` and `shared-session-request.md`. It adds to the "Log in with BroBro" note, which still applies.

**Not live yet.** It is built and tested on a copy of BroBro, with a small page standing in for Soilguessr. We'll tell you when it is on brobro.druvce.pro.

## What you need to change

1. **Everyone presses Continue once more.** Soilguessr can now do much more than see a name, so BroBro asks again. Tokens from before that still work on `/api/connect/me`, but everything below answers `401 {"error":"Log in with BroBro again to use this"}`. When you get that, call `logIn()`.
2. **Frames open with a one-time address**, not with the token in the URL (section F below).
3. **Password and email stay on BroBro.** Please link to `https://brobro.druvce.pro` for both and take the forms out.

## Your list

| Request | Answer |
|---|---|
| A. Socket with the token | Done. `io(BROBRO, { auth: { token } })`, websocket or polling |
| A. One player, many tabs | Done. Presence, parties and `party:state` go by player, on both sites |
| A. Events | Done, the same events and payloads as our home page |
| B. Read API | Done: `maps`, `quizzes`, `home`, `users`, `daily`, `games`, `games/<id>`, `leaderboard`, `leaderboard/<mapId>`, `players/<id>` |
| C. Picture | Done. `POST` answers `{ avatar, avatarUrl }`; use `avatarUrl`, it needs no login |
| C. Password and email | No. They answer `403` with a message you can show |
| D. Public pictures | Done: `/map-images/<mapId>` and `/connect/pictures/<userId>.jpg` for every player with a picture |
| E. Password login | No. Use the "Log in with BroBro" button |
| F. Soil games | Done, items 8, 9 and 10 |
| F. Soil parties (item 11) | Not yet. Keep `soilPartiesOnBrobro` at `false` |
| G. Our screens in a frame | Done, with a one-time address |

Any other address, admin pages included, doesn't accept the token.

## Soil games

`POST /api/soil/games` takes the body you described and answers `{"ok":true}`, also for a repeat. A few details:

- `total` must be the sum of `soilPts` and `placePts`, and each is a whole number from 0 to 2500.
- `truth` is needed in every round. `guess`, and the pair `guessLat` and `guessLng`, may be `null`.
- We work out the distance ourselves, and date the game when it arrives.
- At most 60 sends an hour for each player. After that you get `429`; keep the game and send it later.
- Soil games show in Past games, in the latest games and in `played`. They are not on leaderboards and don't count for records, because the player's own browser reports the score.

## Our game screens in a frame

```js
async function openBroBro(frame, hash = "") {
  const r = await fetch(`${BROBRO}/api/connect/frame`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem(KEY)}` },
    body: JSON.stringify({ to: hash }), // "#games", "#player/<id>", or "" for the home page or the game that is on
  });
  if (r.ok) frame.src = (await r.json()).url; // works once, within a minute
}

addEventListener("message", (e) => {
  if (e.origin !== BROBRO || !e.data) return;
  if (e.data.soilguessr === "route") { /* e.data.hash: where our page is now */ }
  if (e.data.soilguessr === "login") { /* the frame's session ended: call openBroBro again */ }
});
```

- Our top bar and player list are always hidden in the frame. The line with the map, round and time left stays during a round.
- A frame session lasts 12 hours, and ends when the token ends or BroBro restarts.
- Once it's open, change pages inside it by calling `openBroBro` again.
- Tested in Chrome. Safari and Firefox are not tested.

## Logging out

`POST /api/connect/logout` also ends that token's socket and its frames.

## The Google key (section H)

Thanks, we'll check its restrictions.
