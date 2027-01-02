# Heavens Age

Browser MMORPG: Three.js client + Node/TypeScript server (WebSocket relay, accounts, server-authoritative economy, Titan Guard).

## Run

```bash
npm install
npm run build          # production client build into dist/
npm start              # production server on http://localhost:3000
# development: npm run dev  (Vite on :3000, API/WS server on :8080)
```

`npm start` serves the built client, the account/economy API, premium checkout and the WebSocket relay on port 3000.

## Play

1. Open the title screen. Create an account (username, password, optional email, hero name — blank until you type it) or play offline on this browser.
2. New heroes get **100 bag slots**, plus a **random gift pickup pet and fashion set borrowed for 7 days** in separate gift slots (outside the bag). Open **Hero (C)** to see the remaining days. After expiry you can delete the gift with the 🗑 button or renew it permanently for Omega Coins.
3. Controls — PC: click = action, click-and-drag = 360° orbit camera (above and below), scroll = zoom, WASD move. Mobile: virtual stick move, tap = attack, one-finger drag = orbit, pinch = zoom. The camera is damped and never clips the ground.
4. Each continent capital is a **unique biome citadel** with walls, grand gate, banners, braziers, statues and a central monument. Inside: equipment shop, stone & scroll merchant, bank, job master, forge, guildhouse entrance, arena entrance, mailbox, quest givers, healer.

## Server configuration (environment variables)

| Variable | Purpose |
| --- | --- |
| `PORT` | HTTP port for client + server on one port (3000 in production, 8080 in dev; hosts such as Render set it) |
| `DATABASE_PATH` | Full path of the SQLite database file (for example `/var/data/heavens-age.db`). Default `./data/heavens-age.db`. |
| `HEAVENS_AGE_DATA_DIR` | Folder for `gm-accounts.txt` and, without `DATABASE_PATH`, for the database (default `./data`) |
| `POLAR_API_KEY`, `POLAR_PRODUCT_PET|MOUNT|FASHION|BOOST` | Live Polar checkout. Without them the premium shop runs in clearly labelled demo mode. |
| `POLAR_WEBHOOK_SECRET` | Optional Polar webhook signature check |
| `BREVO_API_KEY`, `MAIL_FROM` | Primary password reset sender: Brevo HTTPS API (free plan, 300 mails a day, no card). `MAIL_FROM` must be a plain sender address. |
| `RESEND_API_KEY` | Optional fallback sender, used only when Brevo is not set or fails. |

Mail notes: Render's free plan blocks outbound SMTP ports, so Heavens Age calls the Brevo and Resend HTTPS REST APIs only (never SMTP, no nodemailer). Set at least `BREVO_API_KEY` (or `RESEND_API_KEY` as fallback) plus `MAIL_FROM` in the Render dashboard. Without them the reset flow says clearly that email is not set up and sends nothing.
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional Google sign-in. Without them the button is shown as not set up. |

## Security model

- Accounts live in a file-backed SQLite database (`data/heavens-age.db`). Passwords use scrypt with a per-account random salt; plain passwords are never stored. Sessions use random tokens stored hashed.
- No email is needed to play.
- The server is the source of truth for inventory, equipment, bank, coins, diamonds, pets, fashion, trial gifts, guildhouse and upgrades. The client sends intents; the server validates and applies them inside a SQLite transaction and returns the authoritative snapshot. Progress sync accepts only XP, quests, position, attributes, flags and settings.
- Trades settle atomically in one transaction (both sides' items and coins move or nothing moves).
- **Titan Guard** rejects speed hacks, teleports, impossible acceleration, damage/loot/coin claims outside the rules and packet floods. Every refusal is written to the `guard_log` table and the server console with player, reason and time.

## Checks

```bash
npx tsc --noEmit
npm test                       # unit tests
node scripts/itest_accounts.mjs  # server integration test (server must be running)
node scripts/balance-sim.ts    # balance simulation
```

## Feature set: quests, GM, sieges, duels, UI, holidays

- **Quests**: Daily Quest Herald in every citadel (20 daily, 20 guild and 10 bounty quests, reset at 00:00 UTC per account); 2000 main story quests (one long chain per continent, generated into `src/data/generated/quests_extra.json`); 400 side quests. The final bounty of the day is a boss with a server-rolled rare drop and a 5% chance at a $0.25 premium shop coupon (demo credit in the premium wallet). Progress and rewards are validated on the server (`server/quests.ts`).
- **GM accounts**: two accounts with random passwords are created at first start. Passwords are printed once to the console and saved to `data/gm-accounts.txt` (mode 0600, git-ignored). GM commands go in the chat box (`/help` lists them); every command is logged in `gm_log` (`server/gm.ts`).
- **Guild sieges**: weekly window (Saturday 18:00-22:00 UTC, `SIEGE_DAY`/`SIEGE_HOURS` env overrides). The winner holds the citadel until the next siege: guild banner and name show in the citadel, members get +5% XP, and the leader sets a 0-7% sales tax on NPC shop purchases in that citadel (goes to the guild bank). See `server/guilds.ts`.
- **Duels**: right-click (PC) or long-press (touch) another player in the open world to challenge. Refused in citadels, dungeons and during a siege; the server keeps HP and ends the duel on death, surrender or leaving the area.
- **UI**: `I` inventory, `C` character, `K` skills, `Q` quests, `M` map, `B` bank, `G` guild, `P` premium, `F` forge, `V` Armory (all armor sets and weapons on the hero), `T` chat, `H` potion, `Esc` closes the top window. All menus are under one MENU tab at bottom right (also on mobile). A closable Helper panel sits at bottom left.
- **Holiday events**: Holiday Handler NPC in every citadel (and towns) with active event, holiday boss card, contest, leaderboard, time left, prize list, prize claims and the full event calendar. Eleven events rotate on their own along the real UTC calendar, one live at a time (`shared/events.ts`): Valentine Festival (Feb 7-14), Spring Awakening (Mar 20-Apr 20), Founders' Day (May 8-20), Summer Sun Festival (Jun 21-Jul 10), Mid-Year Festival (Jul 15-24), Starfall Nights (Aug 8-20), Harvest Moon Festival (Sep 22-Oct 12), Halloween Haunt (Oct 25-Nov 2), First Frost Fair (Nov 10-22), Winter Holidays (Dec 15-29), New Year Dawn (Dec 30-Jan 6). The server serves the schedule and the live event (`/api/events/status`, `server/events.ts`), so every player sees the same event and the same boss; the client polls it every 60 s and falls back to the shared calendar only when offline.
- **Holiday bosses**: one original boss per event (`shared/holidayBosses.ts`, models in `src/entities/holidayBosses.ts`), built in code on the monster rig and cached like other monster templates: Frostmane the Ice-Antler Stag, Chronos the Midnight Clock-Drake, Thornheart the Rosevine Golem, Bloomback the Eggshell Tortoise, Bellwether the Banner-Bearer Golem, Solclaw the Sunwheel Crab, Lanternfall the Sky-Kite Wyrm, Astralyn the Starfall Jelly, Cornucopia the Straw-Hat Scarecrow, Hollow the Great Jack-o'-Lantern and Rimeclaw the Frost Wolf. Each boss has three attacks, a glowing weak point that opens for a few seconds after every big attack (hits then deal 2.5x damage and always crit) and its own seasonal trophy drop (`hol_*` items, accepted by Titan Guard). The live boss stands on every continent beside the first world-boss site, scales with the continent, shares its HP with other players on the continent and counts for the event contest.
- **Holiday prizes**: 1st premium market item, 2nd $1.00 premium market coupon, 3rd 20,000,000,000 Omega Coins. The server keeps scores, picks winners and grants prizes; players claim only at the Holiday Handler.
- **Trade and mail**: the player trade window is in the HUD (right-click / long-press a player, Trade); deals settle atomically on the server and both clients receive the authoritative save. Mail is stored in SQLite and delivered player-to-player (`server/mail.ts`, `/api/mail/*`).
- **Server validation**: XP claims (`gainXp`) and quest events (`questEvent`) pass Titan Guard caps and rate limits like coins and loot.

### Server checks

```
npx tsc --noEmit && npm test && npm run build
npm start &                                   # :3000
node scripts/itest_accounts.mjs               # 42 checks
node scripts/itest_features.mjs               # 78 checks
npx tsx scripts/test_siege.ts                 # 25 checks (temp DB)
```

## Dungeon parties, profanity filter and phone deploy

- **Party Finder (parties of 3):** `server/parties.ts` + WS messages `party:*` (`shared/protocol.ts`). Queue alone or as a group, pick a dungeon and role (tank / healer / damage). The server joins 3 players per dungeon. If real players do not fill the party in 60 seconds, the server adds AI mercenaries for the missing roles; they scale to the dungeon level. Client: `src/core/game.ts` (AI allies follow the party, tank taunts, healer heals, damage uses skills; boss HP, XP and loot relays), panel in `src/ui/panels.ts` (countdown + Cancel), HUD + invite prompt in `src/ui/ui.ts`, context-menu "Invite to party". Loot goes to one real member in turn; XP is shared and each member claims it through the checked `gainXp` action. The run ends when every real member is out (`party:done`) or the boss dies (`party:bossDead`).
- **Profanity filter:** `server/chatFilter.ts` reads `config/badwords.txt` (or `BADWORDS_FILE`), reloads on file change, matches whole words only (normal words such as "class" or "assassin" are untouched) and masks the letters with asterisks. Applied to every chat channel, player hero name, guild name, guild message of the day (new `guildSetMotd` action, leader only, 200 chars) and mail subject/body.
- **Production start:** `npm start` builds and serves client + server on one port (`PORT`); `DATABASE_PATH` sets the database file and `HEAVENS_AGE_DATA_DIR` the folder for `gm-accounts.txt`. `Dockerfile`, `render.yaml`, `DEPLOY.md`.
- **Checks:** `node --import tsx --test tests/party-filter.test.ts tests/guild-filter.test.ts` (12 new unit tests; full `npm test` now 33 tests), `WAIT_AI=1 node scripts/itest_party.mjs` (32 checks, including the real 60 s AI fill), plus `scripts/itest_accounts.mjs` 42, `scripts/itest_features.mjs` 78, `npx tsx scripts/test_siege.ts` 25.

## Start flow: Login -> Character -> World

The game opens on the login screen (`src/core/startflow.ts`, loaded as a lazy chunk by `src/main.ts`).

1. **Login.** The Heavens Age title, a painted world backdrop (night sky, aurora, moon, ridges, cliff citadel and fjord on one 2D canvas, drawn once and panned slowly; one still frame when the device asks for reduced motion) and the account card: sign in with username and password, create a new account (username, password, optional email), continue as guest, and a lost password link that asks the server to send a reset mail (`/api/auth/forgot`). `?reset=<token>` opens the "choose a new password" form (`/api/auth/reset`). If the account server is not reachable, the account forms are hidden and guest play stays available. A stored session goes straight to the character screen.
2. **Character.** Cards for the account's characters: a small class-look portrait (same body rig, class kit and portrait stage as `?classes=1`), class name, tier, level, race and town. Create a character in three steps (race, then class, then name), pick one to play, or delete one after a confirm. There are 4 races (`shared/races.ts`: Human first, then Stonekin, Frostborn, Skyborn; race is a card label and colour accent, not a stat change) and 6 characters per account. A guest keeps the same roster in this browser (`localStorage` key `heavens_age_guest_chars`); an older single local save becomes the first guest character.
3. **World.** Play loads the game exactly as before, at that character's own save and town. Signed-in characters are selected with `/api/characters/select` and the game keeps the server-authoritative economy and Titan Guard sync.

Server side: `characters` and `active_character` tables (`server/db.ts`), roster logic in `server/characters.ts`, endpoints `GET /api/characters`, `POST /api/characters/create`, `POST /api/characters/select`, `POST /api/characters/delete` (`server/api.ts`). Each character owns a full save; `loadSaveJson` / `storeSaveJson` read and write the active character, so the economy, quests, mail and Titan Guard work per character without changes. Accounts made before characters existed are migrated from their single save on first use. The profanity filter runs on character names (`config/badwords.txt`): a name with a listed word is refused. `POST /api/auth/register` still accepts an optional `heroName`, which makes the first character.

The `?showcase=1` and `?classes=1` pages work as before. Checks: `tests/startflow.test.ts` (5), `tests/characters.test.ts` (4, real SQLite on a temp database), plus the existing suites.
