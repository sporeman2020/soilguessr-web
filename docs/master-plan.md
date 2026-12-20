# Soilguessr master plan

What each game is for, what to improve in each one and in the systems they share, and the order to do it in.
Request numbers (item 11, 14, 18 ...) refer to `docs/brobro-requests.md`. Game details are in `docs/soilguessr-games.json`.

## 1. Goals

The site has one goal: **a player learns to read soil by playing**. Every mode should teach one skill, score it fairly, and show what you got wrong.

| Mode | The skill it teaches | Goal today | Goal to aim for |
|---|---|---|---|
| Soil Classic | Read soil from what you see, then place it in the world | Guess texture + place | Learn the texture classes and what they look like (colour, crops, terrain) |
| Satellite Soil | Read soil *patterns* at map scale | Find the place from the soil map | Know the big soil regions of the world (loess belts, laterite, peat, deserts) |
| Soil Duels | The Classic skill, under pressure | Health duel (built into Classic) | A proper mode of its own, with its own card, lobby text and end screen |
| Soil Streaks | Name a texture or soil group quickly | Specced, not built (item 18) | The fast "drill" mode for learning the classes |
| Voice Memos | Describe a place with the right words | Cooperative telephone chain | Players describe soil and terrain in words, not just landmarks |
| Sentinel | Read coastlines and shipping from above | Single player, 115 rounds | A daily ship, a leaderboard, longer tracks |

## 2. Shared systems: what to improve

### Parties and hosting
1. **BroBro hosts the soil games (items 11, 14).** This is the biggest blocker: Classic, Satellite and Voice Memos only play fully once BroBro runs them as parties. Until then, the in-browser fallback (`js/soil-host.js`) must stay reliable. Add a short "who is hosting" line in the lobby (BroBro or this browser) so problems are easier to report.
2. **Rejoin after a refresh.** A player who reloads mid-game should land back in the same round with their guess kept. Test it for both BroBro hosting and the fallback.
3. **Host leaves.** If the host closes the tab, hand the party to the next player instead of ending it.

### Scoring
4. **One scoring sheet.** Put every formula (soil half, place half, Satellite, Sentinel, Voice Memos, Expert) in `js/soil.js` and use it everywhere, so BroBro and the fallback can never score differently.
5. **Satellite Soil scale.** It scores the same distance curve as Classic (1,492.7 km), but it gives a 165 km window. A tighter curve (Sentinel uses 300 km) would reward reading the pattern rather than knowing the continent.
6. **Partial texture credit.** In Classic, a guess in the neighbouring texture class should score visibly better than one across the triangle. It already does through distance; say so on the results screen ("1 class away").

### Leaderboards and records
7. **`party.board` for soil games (new request 19).** The end screen now shows "Best on this map" as BroBro's podium, but only when BroBro sends `party.board` (`[{ userId, username, avatar, best, bestTimeMs, avg, games }]`). Ask BroBro to send it for `soil-classic` and `soil-satellite` on `party:state`, as it does for its own maps.
8. **Soil leaderboards on BroBro's Leaderboards page.** Through items 8 and 9 (stored games), soil games should appear under their map with a "Soil Classic" / "Satellite Soil" chip, the same way BroBro splits its modes.
9. **Personal bests.** "New best on this map!" on the end screen when your game beats your previous best (needs the board or `/api/players/<id>` soil summary, item 10).
10. **Daily soil spot.** One shared spot a day for Classic and one for Satellite, with one try each, like BroBro's Map of the day. This is the easiest way to get a leaderboard that everyone has played on the same terms.

### Learning
11. **Explain the answer.** On every results screen, one sentence about the soil: what the texture means and why this place has it ("Clay loam: river floodplain, fine sediment"). This can be generated from the WRB group and texture, with no new data.
12. **Texture class guide.** A page (or a panel on the Soil Finder) with the 12 USDA classes, what each feels like, and an example spot for each from the starter map.
13. **Mistakes recap.** On the end screen, a line for your weakest skill this game ("Your soil guesses were good; your places averaged 2,400 km off").

### Polish
14. **One look for every end screen.** Classic and Satellite now use BroBro's end screen (below). Sentinel and Voice Memos should follow.
15. **Sound and motion.** A short reveal when the true spot drops on the results map, and counting-up points (both off with `prefers-reduced-motion`).
16. **Accessibility.** The triangle needs keyboard input (arrow keys move the point) and a text read-out that screen readers announce.

## 3. Mode by mode

### Soil Classic
- Guess-time hints: optionally show the climate zone or elevation after 30 s, for fewer points.
- On phones, the Soil and Location tabs could be one step after the other (soil first, then the map), so a first-time player doesn't miss half the guess.
- A results-screen link to the Soil Finder at that spot, so curious players can look around.

### Satellite Soil
- Tighten the distance curve (item 5 above).
- Expert mode is a good idea that's hard to find. Put it on the home card as its own button ("Expert"), not only as a lobby checkbox.
- Show the guessed place's soil next to the true one on the results screen, so players learn why they were wrong.

### Soil Duels
- Give it its own page state: home card → lobby with the duel on (this already happens through `soilguessr-vs`), but also its own end screen headline ("wins the duel"), which the new end screen already draws.
- Fill in its entry in `soilguessr-games.json` (goal, rounds, scoring), which is still "TO DECIDE".
- Decide whether Satellite Soil gets a duel too.

### Soil Streaks
- Waiting for BroBro's streak events (item 18). When they arrive, build the end screen like BroBro's `view-streak`: the count, your best, what you missed, and a map of it.
- Until then, a local drill version (texture classes only, no account needed) would let players practise.

### Streetview Voice Memos
- Its end screen is still a plain table. It is cooperative, so everyone in a chain gets the same points and a podium would only show ties. Instead: a **chain replay** (every memo, the pins on the map, each pass's distance), a **team score** headline, and a **"best describer"** award for the pass that lost the least distance.
- A prompt card for speakers ("mention the soil colour, the crops, the slope") to push the descriptions toward soil.

### Sentinel
- Today it's single player and saves nothing. Add a personal best (local first, then BroBro storage) and the BroBro-style end screen.
- Daily ship: one ship a day, everyone plays the same one.
- The ideas already written down in `soilguessr-games.json` (longer tracks, a track timeline slider, more ship facts as late hints) in that order.

## 4. End-of-game screen (done)

`game.html` (Soil Classic, Satellite Soil, Soil Duels) now ends like BroBro's `view-final`:
- **Left:** a map of every round: the true spots as numbered green dots, your pins in blue, dashed lines between them.
- **Right, top:** "Final results", then the winner's picture and 🏆 name with how they won and where you placed (a solo game shows your score, out of the maximum, with a bar).
- **The players** on BroBro's Leaderboards podium: 2nd, 1st, 3rd with medal rings and stepped blocks, then everyone from 4th down as rows with a bar. A duel ranks by health left.
- **Actions:** Home, Change settings, Play again (host), right under the ranking.
- **Your rounds:** the round-by-round table.
- **Best on this map:** the same podium for the map's leaderboard, with "Your 17,420 would place 5th on this map". It shows only when BroBro sends `party.board` (item 7 above).
- Phones: the map shrinks to the top third and the panel scrolls below it.

The podium is `SoilLobby.podium()` in `js/bb-lobby.js` with its styles in `css/bb-lobby.css`, so Sentinel and other pages can reuse it.

## 5. Order of work

1. **Now (no BroBro changes needed):** scoring sheet in `soil.js` (4); explain-the-answer sentence (11); mistakes recap (13); Sentinel end screen and local best (14); Voice Memos chain-replay end screen.
2. **Next (small BroBro asks):** `party.board` (7); stored soil games on the Leaderboards page (8, 9); daily soil spot (10).
3. **When BroBro hosts parties (items 11, 14):** rejoin and host hand-off (2, 3); Soil Duels as its own mode; Satellite curve change (5), since it changes scores and should land with stored games.
4. **When BroBro's streak events are ready (item 18):** Soil Streaks with BroBro's streak end screen.
5. **Ongoing:** texture class guide (12), accessibility (16), sound and motion (15).
