# Heavens Age — scripting and engine reference

One place for every scripting and engine method already used in the game, in plain words. File and function
names are given for each item. Paths are relative to the repository root.

---

## 1. Renderer and tone mapping — `src/core/renderer.ts`, `src/core/postfx.ts`

- **`EngineRenderer`** (`src/core/renderer.ts`) owns the one WebGL canvas (`#game-canvas`) and the one
  `THREE.WebGLRenderer`. Created with `antialias: true`, `powerPreference: 'high-performance'`, `stencil: false`,
  `alpha: false`. Output colour space is sRGB (`gl.outputColorSpace = SRGBColorSpace`), tone mapping is
  `ACESFilmicToneMapping` (exposure 1.0 on high, 1.03 on medium, 1.06 on low — see `setQuality`), shadow map
  type is `PCFSoftShadowMap`, clear colour `0x0a1220`.
- **`attach(scene, camera)`** stores the active scene/camera and lazy-loads the post chain with
  `import('./postfx')` so first load stays light. **`setActiveScene(scene)`** switches the main render pass
  between the open world, a dungeon and the arena. **`render(dt)`** draws through the post chain when the
  quality preset has `post !== 'none'`, else calls `gl.render`.
- **`renderToTarget(target, scene, camera)`** renders a scene to an offscreen `WebGLRenderTarget` with ACES
  tone mapping (used by previews/portraits) and restores the previous target and tone mapping.
- **`setDepthOfField(on, focus, aperture)`**, **`setGrade(night, fade, hurt)`** pass cinema settings to the post
  chain; **`pixelRatio`** and **`postReady`** expose state.
- **`CinematicPost`** (`src/core/postfx.ts`) is an `EffectComposer` chain in linear HDR, in this order:
  `RenderPass` -> `AfterimagePass(0.62)` (camera motion blur) -> `BokehPass` (depth of field, focus 12,
  aperture 0.00012, maxblur 0.0045) -> `UnrealBloomPass(res, 0.55, 0.62, 0.8)` -> `OutputPass` (tone map +
  sRGB) -> `ShaderPass(GradeShader)` (colour grade, vignette, grain; takes night/fade/hurt).
  `setQuality`, `setSize`, `setScene`, `setNight`, `setDepthOfField` toggle passes per preset.
- Quality presets (`QUALITY_PRESETS` in `shared/constants.ts`) give pixel ratio cap, shadow toggle and size,
  post level, weather density and render distance. **`setHeroDetail` / `getHeroDetail`** map quality to the hero
  detail level (`low`, `medium`, `high`).

## 2. Lighting and environment map — `src/world/world.ts`, `src/core/game.ts`

- **World lights** (`World.init` in `src/world/world.ts`): a `HemisphereLight(0xa8c8e8, 0x4a5a4a, 0.4)` and a
  `DirectionalLight(0xfff1d0, 3.2)` named `sun` with `castShadow = true`; its target is a separate
  `sunTarget` object added to the scene.
- **Image-based lighting** (`buildEnvironment`): a small throwaway scene holds the live sky shader sphere, a
  bright sun card and a ground bounce card. It is rendered into a `PMREMGenerator` target and set as
  `scene.environment`, so reflections show the real sky and the sun. It is rebuilt when the sun moves more
  than a few degrees (`envSunDir.dot(sunDir) < 0.965`) or when night changes by more than 0.3.
- **Fog**: `scene.fog = new THREE.FogExp2(colour, density)`; colour/density come from the continent's sky
  preset (`CONTINENTS[id].sky`) and blend to a night fog colour with `night`.
- **Hero lights** (`Game.ensureHeroRim`, `Game.updateHeroLight` in `src/core/game.ts`): a cool rim
  `DirectionalLight` behind the hero along the camera-to-hero axis (intensity `HERO_RIM_INTENSITY[detail] * 0.5`)
  and a warm beauty fill between the camera and the hero offset to the left (`HERO_FILL_INTENSITY[detail]`).
  Both follow the camera every frame; intensities are exported from `src/entities/rig.ts`.
- **Showcase stage** (`src/core/showcase.ts`) has its own lights and camera for the character showcase page.

## 3. Shadows and the contact shadow — `src/world/world.ts`, `src/entities/rig.ts`, `src/core/materials.ts`

- **Sun shadow cascade**: the shadow camera is a tight box that follows the hero. `shadowHalf()` and the
  shadow-camera setup in `applyShadowFrustum` set `left/right/top/bottom`, `near = SUN_DIST - 46`,
  `far = SUN_DIST + 52` (sun sits `SUN_DIST = 80` m from its target along the light direction). Bias
  `-0.00035`, normal bias `0.028`, radius `1.4`. `updateDayNight` snaps the shadow centre to the shadow-map
  texel grid in the light's own frame so edges do not crawl while the hero walks.
- **Quality scaling** (`setQuality`): shadow map size and enabled flag come from the preset; on change the old
  shadow map is disposed.
- **Contact shadow** (`HeroRig`, `contactShadow` in `src/entities/rig.ts`): a 1.35 m upward-facing plane at
  root + 0.03 m with the soft radial blob texture, `transparent`, `opacity 0.66`, `depthWrite: false`,
  `polygonOffset -2`, `renderOrder 1`. The material is built in `getArmorMats` (`src/core/materials.ts`,
  material `shadow`); it draws its own blob canvas so the texture always uploads in the main renderer.
- **Hero props** cast shadows (`castShadow`/`receiveShadow` on meshes); the rig's meshes and weapons set these
  in the builders.

## 4. Instancing, LOD and the draw-call / triangle budget

- **Instanced scenery** (`src/world/world.ts`): trees, snow caps, round tree crowns, rocks, grass and mist are
  `THREE.InstancedMesh` objects (`trunkMesh`, `coneMesh`, `roundMesh`, `rockMesh`, `snowMesh`, `grassMesh`,
  `mist`). Matrices are written with `setMatrixAt` into a reusable `Object3D` dummy during chunk streaming, and
  the live count is set through `.count` (see `streamChunks` / the instance fill code around lines 1490-1565).
  All instanced meshes are `frustumCulled = false`, cast/receive shadows off, and hidden above `.count`.
- **Geometry merging**: the world uses `mergeGeometries` (`three/addons/utils/BufferGeometryUtils.js`) to fold
  static terrain pieces and town props into a few big buffers (`mergeGeometries` calls in `src/world/world.ts`).
  Citadels fold every static piece into one mesh per material in `src/world/citadel.ts` ("Speed rule", around
  line 697), and the build reports draw buckets and sprite counts; `tests/citadel.test.ts` checks it.
- **LOD**: hero detail levels `HERO_DETAILS = ['low', 'medium', 'high']` in `src/entities/rig.ts` scale
  segments, rivets, finger segments, hair card count, head grid size, cape segments and shield segments
  (`DETAIL` table near line 38). Quality maps to detail with `heroDetailForQuality`. Remote players, party
  allies and the arena bot use `low`, the player hero uses the preset detail. Clothing/equipment collapses to a
  few draw calls per material bucket.
- **Budget** (`HeroRig.stats`): every rig counts triangles, mesh draws, sprites and material names. The test
  `hero budget: triangles and draws per preset` (`tests/hero.test.ts`) enforces high <= 60,000 triangles and
  <= 48 mesh draws, medium <= 45,000, low <= 27,000; the no-shield test keeps high draws <= 45 (the default
  adventurer hero sits near 54,000 triangles / 43 draws). `classes.test.ts` keeps low <= 46 draws and high
  <= 48 draws.

## 5. Rig, pose solving and hand grip frames — `src/entities/rig.ts`

- **`HeroRig`** is the character rig class. It builds the body from primitive parts with `PartBuilder`-style
  helpers (`wb.add`, `wb.k`, `wb.g`, `wb.b` = add / keep-material / geometry / both) into groups:
  `root -> body -> torso -> head, cape; body -> legL/legR -> shinL/shinR`; arms `armR -> foreR -> hand`,
  `armL -> foreL -> hand`. Weapon groups are mounted in the right forearm (`weapon`) and optionally the left
  (`offhand`), plus `back` socket. `stats`, `sockets`, `dispose()` expose data and cleanup.
- **Class look**: `src/entities/classLook.ts` describes 15 looks (line + tier -> colours, armour style, pauldron,
  mantle, head piece, cape, robe, weapon kind). `classLookFor(lineId, tier)` clamps bad input to the adventurer.
  `getArmorMats(lineId, tier, fashion)` (`src/core/materials.ts`) builds and caches the material set per look
  and fashion tint.
- **Hand grip frames** (`HandFrame`, `gripFrameFromAxis`, `mirrorFrame`, `handFrameFor(kind, side)`):
  a hand frame is an orthonormal basis `ex, ey, ez` (thumb side, finger direction, back of hand), an origin
  `O` at the wrist and a `pole` (the grip centre in forearm space) plus the hilt axis `A`. `handFrameFor`
  returns `BLADE_R` for the right hand of sword weapons (`vow`, `twin`, `sunblade`), the upright carry frame
  `UPRIGHT_HAND_R` for the Magician staffs (`crook`, `fork`, `sunstaff`) and the bows (`longbow`, `eaglebow`,
  `grovebow`), the relaxed left hand `HAND_FRAME.L` (`RELAX_L`) otherwise, and mirrored frames for the dual-wield
  off-hand.
  `BLADE_AXIS`/`BLADE_FINGERS` define the upright sword hilt in forearm space; `O_R` is the cuff mouth.
- **Weapon mount** (`weaponMount(kind)`): returns the quaternion in the fist frame and the grip height
  `gripY` along the hilt. Swords use `SWORD_MOUNT` (a -90 deg roll about the hilt so the blade flat faces
  sideways and the edge points forward) and grip under the guard (`vow`/`twin` 0.19, `sunblade` 0.29); bows
  use `BOW_MOUNT` with `gripY` 0 (the middle of the riser sits in the palm); Magician staffs use `FLIP_MOUNT`
  with the shaft held low so the butt rests on the ground at idle (`crook`/`sunstaff` 0.135, `fork` 0.365);
  other weapons use `FLIP_MOUNT` with `HAND_GRIP.y`.
- **Rest arms** (`restPoseFor(kind, ranged)`): `BLADE_REST` / `SUNBLADE_REST` (shoulder x/z rotation, forearm
  x) hang the sword hand at the outer right hip; the staff/bow arm uses the upright carry rest (`STAFF_REST` /
  `BOW_REST`).
- **Two-bone arm IK** (`update`): each arm is solved from a shoulder position toward the hand pole with
  `armR.rotation.x/z` (shoulder swing and outward angle) and `foreR.rotation.x` (elbow bend). For Magician
  staffs and bows, `update` keeps the shoulder swing `armR.rotation.x` and solves `armR.rotation.z` and
  `foreR.rotation.x` from the body and torso orientation so the forearm stays vertical and the shaft or bow
  stands upright in the fist in every pose (the gait adds a shoulder lift so the tip clears the floor). The
  left arm is relaxed or carries the shield grip bar at `(0, 0, -0.215)` in the shield group.
- **Legs and ground contact** (`update`): `legL/legR.rotation.x` swing from the hip, `shinL/shinR.rotation.x`
  fold the knee. The whole-body idle breath (torso only) is separate; the body height is computed every frame
  from the four sole corners of both boots (`SOLE_Y = -0.621`, `SOLE_Z = [-0.108, 0.238]`) through the leg,
  shin and body-roll transforms so the lowest sole corner rests exactly on the ground line (`y = 0` in root
  space) in idle, walk, run and attack. `game.ts` places `rig.root` at `groundHeight(x, z)`.
- **Gait**: `walkK`/`runK` blend from `anim.state`; the stride phase advances with the real ground speed
  (`anim.speed`, about 0.40 s per cycle at the 20 mph default, 300 steps a minute) so the planted boot moves at ground
  speed. `GAIT_W` is the town walk (duty 0.62, always one boot down). `GAIT_R` is the run: duty 0.33 leaves a flight phase
  where both boots leave the floor and the body rides a small ballistic arc; the swing leg runs in joint space
  from the exact toe-off pose to the exact heel-strike pose with knee fold (`fold`) and hip lift (`hip`); the torso
  leans forward, the shoulders and hips counter-rotate (the hip yaw is cancelled at the boot by an opposing roll so
  the planted foot does not slide), and the bent arms pump in opposition to the legs. `swordGait` and `runBlade`
  damp the weapon arm swing. `anim.attack` (0..1) drives the blade melee swing or cast branch in `update`;
  `anim.cast` the cast pose. `triggerBlink()` and the idle head/eye saccades run in `update`.
- **Combat clip phases and blending** (`shared/anim.ts`, `HeroRig.update`): a one-shot clip is split into windup,
  active, contact, recovery and chain timestamps (`ATTACK_PHASES`, `RANGED_PHASES`, `CAST_PHASES`; durations
  `ATTACK_DUR`, `CAST_DUR`, `MOB_ATTACK_DUR`). The rig computes raw clip offsets (with hip / chest / arm overlap,
  fast-in / slow-out strike ease and front-foot lunge) and blends them with `poseBlendK`: fast ease-in to a swing,
  0.24 s smoothstep release back to idle / locomotion when the clip ends or is cancelled (scalars only, no
  allocation). `anim.variant` (0 diagonal, 1 overhead, 2 rising backhand) picks the swing shape. Two small
  under-damped springs add wrist / blade lag and overshoot. Cape, tabard and hair also follow the torso twist.
- **Stats and disposal**: `stats` counts every mesh; `dispose()` frees geometries/materials.

## 6. Materials and textures

- **`src/core/materials.ts`**: `getArmorMats(lineId, tier, fashion)` caches one `ArmorMats` set per look:
  physical materials for `armor`, `cloth`, `cape`, `leather`, `gem`, `blade`, `hair*`, `cornea`, `skin`, `hand`,
  `face`, `lip`, `eyeWhite`, standard materials for `gold`, `bronze`, `dark`, `fur`, `brow`, basic for
  `bladeCore`, `energy`, the glow sprite `gemGlow`, and the contact `shadow` material. Helpers:
  `stdMat(key, params)`, `basicMat(key, colour, extra)`, `glowSpriteMat(colour, opacity)`, plus shader
  injection (`onBeforeCompile`) for the iris, skin scatter, gem pulse, blade rune glow and clearcoat details.
- **`src/core/textures.ts`**: `getTextures()` builds the shared `TexPack`: procedural metal normal and
  roughness maps (`fbmTile`, `tileNoise`, `hashf`, `normalFromHeight`), terrain and cloth normals, and canvas
  textures `glow`, `blob`, `rune` (`canvas2d(size)`, `makeGlow`, `makeBlob`, `makeRune`).
- **`src/core/heroTex.ts`**: procedural hero maps (`getProcTextures`, `onHeroMaps`): 1024 face atlas, skin
  map/normal/roughness, hand atlas with `HAND_TILES`/`handUV`/`FACE_UV`/`FACE`, iris, sclera, brow/lash card,
  hair strand card, hair tile and normal, leather normal, lip curves (`lipCurves`). Maps may also be replaced
  by image files in `public/hero/` via `onHeroMaps` (async image load, `prep` sets colour space/repeat).
- **`src/core/worldTex.ts`**: world texture maps (`WORLD_MAP_NAMES`: terrain_grass/soil/rock/sand/snow/ice,
  cliff, bark, wall, roof, wood) from `public/world/` via `onWorldMaps`/`getWorldMap`, with procedural fallbacks
  in the same file.
- **`src/world/citadelStyles.ts`**, **`citadelKit.ts`**, **`buildings.ts`**, **`props.ts`**: palette, merged
  kit parts, house builder and town props (lanterns, braziers, signs, stalls) shared by every citadel/town.

## 7. Day and night cycle — `src/world/world.ts`

- `World.dayClock` runs 0..1 (one full day is `dayLen = 480` s, about 8 minutes). 0.25 = sunrise, 0.5 = noon,
  0.75 = sunset, 0.0 = midnight. Each continent starts at a different clock value.
- `updateDayNight(dt, px, py, pz)` advances the clock, computes sun direction (`sunDir`) and moon direction
  (`moonDir`), the `night` factor `clamp((0.1 - elev) / 0.28, 0, 1)`, feeds the sky shader uniforms
  (`uNight`, `uSunDir`, `uMoonDir`), moves the sun or moon light, scales sun/hemisphere intensity, blends fog
  colour, switches the light source at `elev > -0.02`, refreshes the environment map and the water reflection,
  and fades the additive god-ray sprites out at night or on low quality.
- **Sky shader** (`SKY_FRAG` / `buildSky`): gradient horizon, low sun band, moon disc and halo, stars, two
  drifting cloud decks, colour uniforms per continent (`uSky`, `uTop`, ...). A sky sphere of radius 3500 follows
  the camera (`frustumCulled = false`, `renderOrder = -100`).
- **Lamps**: citadel/town window, brazier and lantern glow sprites (`lamps` in `citadel.ts`) and the post grade
  follow the same night factor via `post.setNight(night, fade, hurt)`.

## 8. Camera rig — `src/core/game.ts` (`updateCamera`)

- Third-person orbit camera: `camYaw`, `camPitch`, `camDistTarget`/`camDist` (damped with `lerp`),
  `camYawCur` smoothing, optional shake from `effects.shake`. Chain: player input in `src/core/input.ts`
  (mouse drag, wheel zoom, one-finger drag, pinch) updates the yaw/pitch/dist targets.
- The camera orbits the hero (target at chest height), is pushed in when a citadel building blocks the line
  using `shared/cameraBlock.ts` (box / rotated box / list tests), never goes below `groundHeight(x, z) + 0.8`
  (or the dungeon floor), and adds a distance bonus while mounted.
- **Cut-ins** (`cutIn`, `startBossIntro`, `bossKillMoment`): scripted short camera arcs around a boss intro or
  a boss kill, blended back into the orbit camera, with depth of field and slow motion.
- The hero rim/fill lights follow `camera.position` every frame (`updateHeroLight`).

## 9. Combat timing and state machine — `src/core/game.ts`, `shared/formulas.ts`

- Hero state fields: `atkCd`, `attackAnim` (-1 or 0..1, 0.44 s duration), `castAnim` (-1 or 0..1, 0.5 s),
  `dodgeT` (0.24 s roll, cooldown 0.85 s), `hitT`, `stagger`, `lean`. `useSkill(index)` starts a cast or a
  melee swing: casters set `castAnim` and queue `castVfxPending`, melee sets `attackAnim`; `attackAnim` is
  fed to the rig as `anim.attack`, `castAnim` as `anim.cast`. Basic attack / dodge are triggered from
  `update` input handling; `dodgeDx/Dz` set the roll direction and the game applies the tuck roll to
  `rig.body.rotation.x`. A basic attack (`attackKind = 'basic'`) lands its damage, slash VFX and hit-stop on the
  contact timestamp of its phase table (`resolveBasicStrike`); the blade trail uses the active window. A press
  during a swing is buffered (`attackBuffer`, `ATTACK_BUFFER`) and starts the next swing at the chain point once
  `atkCd` allows, cycling `attackVariant` (`swingVariant`). A dodge cancels windup or recovery, never the active
  frames. `hitStop` (`HITSTOP.light / crit / heavy / finisher`) zeroes only the animation clock (`animDt`);
  movement, cooldowns, input and AI timers keep running on the normal step.
- Mobs (`Mob`): `attackAnim`, `castAnim`, `stagger`, `hitT`, `aiTimer`, `wanderT`, `phase`, `enraged`,
  `abilityCd[]`, `deathT`. `updateMobs` runs AI: wander, aggro, chase, melee `strike` and abilities
  (`mobAbilityDamage`), boss phases at HP thresholds, weak-point window for holiday bosses (2.5x damage + crit),
  death and loot.
- Formulas (`shared/formulas.ts`): XP curve `xpRewardForLevel`, level stats, damage, crit, defence, HP/MP
  growth, stat points; `shared/constants.ts` holds speed, ranges, cooldowns, quality presets, UI sizes.
- Timers: `Game.time` (seconds), `Game.update(dt, time, frameNo)` main loop called from `main.ts` via
  `requestAnimationFrame`; `dt` is clamped.

## 10. Loot, quests, guilds, chat, filter, Titan Guard, SQL, mail, server/client split

- **Loot** (`src/core/game.ts`): `killMob` rolls drops, `spawnDrop`, `spawnGoldPile`, `spawnHealthOrb` create
  `DropEntity` objects (arc physics `vx/vy/vz`, magnet pull, auto-collect in `updateDrops`/`collectDrop`).
  Online play sends `{ type: 'loot', baseId, count }` through `Game.fireIntent` -> `server` `applyAction`
  (`server/economy.ts`), which validates the item against drop tables and adds it inside a transaction, then
  sends the authoritative `assets` snapshot back. Party drops go to one member in turn (`party:loot`).
- **Quests** (`shared/quests` data in `src/data/generated/quests_extra.json`, logic in `server/quests.ts`,
  client `Game.questEvent`/`completeQuest`, UI in `src/ui/panels.ts`): daily, guild, bounty and main/side
  quests; progress events are sent to the server (`questEvent` intent) and rewards are granted server-side.
- **Guilds** (`server/guilds.ts`, tables `guilds`, `guild_members`, `citadel_ownership`, `sieges`): create,
  invite, rank, MOTD (filtered), guild bank tax, weekly siege window (Saturday 18:00-22:00 UTC, env overrides),
  winner holds the citadel.
- **Chat** (`shared/protocol.ts` messages, `server/index.ts` `case 'chat'`): world / zone / whisper channels,
  rate limit (6 messages), mute list, profanity filter `server/chatFilter.ts` (word list `config/badwords.txt`
  or `BADWORDS_FILE`, whole-word masking with the same number of asterisks, lazy reload on file change).
  `tests/guild-filter.test.ts` and `tests/party-filter.test.ts` cover the filter.
- **Titan Guard** (`server/guard.ts`, class `TitanGuard`): server-side anti-cheat. `checkMove` (bounds
  |x| <= 6200, |z| <= 7700; speed limits from `shared/movement.ts` and `shared/pets.ts` plus a 10% margin:
  `HERO_SPRINT_MPS * 1.1` on foot, `MOUNT_SPEED_MPS * 1.1` mounted; acceleration <= 60 m/s^2; a single step
  > 140 m is a teleport; a step > 60 m is a jump and all jumps since the last reset share a 150 m budget.
  There is no fixed total-distance cap: a time-based travel budget adds speed limit * elapsed time plus a 30 m
  grace, so walking or riding as far as you like is accepted. A refused packet is rejected and logged, then the
  anchor is resynced to the reported position and time so the player is not frozen; the travel and jump counters
  are kept. State resets on a flagged fast travel (`tp`), a continent change, a dungeon/arena enter or leave,
  and on the first report for an account), `checkArenaHit` / `checkBossHit` (90 ms / 60 ms cooldowns, damage caps,
  action rate), `checkXp` (amount and per-level cap, rate), `checkLoot` (item must exist in a drop table,
  count 1..10, rate), `checkCoinReward` (amount, cap, rate), `allowAction` (per-key sliding windows). Every
  refusal is written to `guard_log` (`player`, `reason`, `detail`, `ts`) and the console via `refuse`.
- **SQL schema** (`server/db.ts`, SQLite file `DATABASE_PATH` default `data/heavens-age.db`, WAL mode):
  tables `accounts`, `sessions` (hashed tokens, expiry), `saves` (JSON save per account), `guard_log`,
  `password_resets`, `gm_log`, `mail`, `guilds`, `guild_members`, `citadel_ownership`, `sieges`, `event_scores`,
  `event_winners`, `event_done`, `characters` (indexed by account), `active_character`. Passwords use
  `crypto.scryptSync` with a per-account random salt; sessions use `crypto.randomBytes(32)` stored as sha256.
  Prepared statements are built with `raw.prepare/get/run` wrappers and `tx()` transactions.
- **Mail** (`server/mail.ts`, tables `mail`): list, send, read, delete; prizes and gifts are delivered by mail.
- **HTTP API** (`server/api.ts`, `server/index.ts`): `/api/events/status`, `/api/auth/*` (providers,
  register, login, logout, me, forgot, reset, google start/callback), `/api/characters` (list, create,
  select, delete), `/api/game/state|sync|action`, `/api/gm/command`, `/api/quest/daily`, `/api/mail/*`,
  `/api/guild/*`, `/api/premium/*` (config, products, checkout, verify, polar webhook).
- **WebSocket** (`server/index.ts`, port `/ws`, same server port in production): `hello` (guest or account
  token), `state` (position updates checked by Titan Guard), `chat`, `boss:damage`, arena (`arena:queue`,
  `arena:join`, `arena:hit`, `arena:leave`), trade (`trade:request/offer/confirm/cancel`), duel
  (`duel:request/accept/decline/hit/surrender`), party (`party:invite/accept/decline/leave/queue/cancel/done/
  bossDead/boss/xp/loot`). `shared/protocol.ts` defines `ClientMessage` and `ServerMessage`; the client side is
  `src/net/client.ts` (`NetClient`), `src/net/account.ts` (`api`, `sendAction`, `syncProgress`, `accountMe`,
  `progressFromSave`, `snapshotToSave`) and `src/systems/save.ts` (local save, tokens, `newSave`,
  `applyNewPlayerGifts`, `loadSave`, `saveGame`, `deleteSave`).
- **Server / client split**: the client simulates movement, animation, combat feel and VFX; the server is the
  source of truth for accounts, inventory, equipment, bank, coins, diamonds, pets, mounts, fashion, trials,
  guilds, mail, quests, economy and PvP. The client sends intents; the server validates (Titan Guard), applies
  them in a SQLite transaction and returns a snapshot. Offline play runs the same game loop with a local save.
- **Entry points**: `src/main.ts` boots the start flow (`src/core/startflow.ts`: login, character select,
  hero creation, `enterWorld`), routes (`src/core/bootRoutes.ts` `bootTarget`: `?classes=1` class gallery
  `src/core/gallery.ts`, `?showcase=1` hero showcase `src/core/showcase.ts`, all else the start flow), lazy
  content load (`src/data/index.ts` `loadContent`), then `new Game(...)` in `src/core/game.ts`. HUD and panels:
  `src/ui/ui.ts`, `src/ui/panels.ts`, layout `shared/hudLayout.ts`, scale `shared/hudScale.ts`.
  Offline fallback login: `src/core/fallback.ts`.

## 11. Tests, build and deploy

- **Unit tests** (`npm test` -> `node --import tsx --test tests/*.test.ts`; 18 files, 114 tests): hero rig
  (budget, materials, eyes, sockets, hands, face, pose, grip, ground contact: `tests/hero.test.ts`), ground
  height and boots on ground (`ground.test.ts`), citadel and building texture audits (`citadel.test.ts`,
  `buildings.test.ts`, `townProps.test.ts`), camera blocker (`cameraBlock.test.ts`), characters, class looks,
  content counts, holiday events/bosses, HUD layout and scale, progression, start flow, profanity filters
  (`guild-filter.test.ts`, `party-filter.test.ts`), features/new rules.
- **Integration tests** (`scripts/itest_accounts.mjs`, `scripts/itest_features.mjs`, `scripts/itest_party.mjs`):
  hit a running server at `http://127.0.0.1:3000`; check accounts, Titan Guard refusals, economy intents,
  mail, guilds, parties, trades, premium demo flow.
- **Other scripts**: `scripts/generate-content.ts` + `validate-content.ts` (`npm run content`) regenerate and
  check `src/data/generated/*.json`; `scripts/generate-quests.ts`; `scripts/balance-sim.ts` (`npm run balance`);
  `scripts/test_siege.ts`.
- **Build**: `npm run build` = `npm run content && vite build`. Vite (`vite.config.ts`) targets es2022, splits
  `three` and `vendor` chunks, no sourcemap. Output in `dist/` with hashed `assets/index-*.js` (the live bundle
  name changes every build). `npm run typecheck` is `tsc --noEmit`.
- **Run**: dev = `npm run dev` (Vite on :3000 proxying `/api` and `/ws` to `tsx watch server/index.ts` on
  :8080); production = `npm start` (`npm run build` then `NODE_ENV=production tsx server/index.ts`, one port,
  `PORT`, default 3000) or the Dockerfile. On a cloud workspace use `npx vite --port 3001 --host 0.0.0.0`.
- **Deploy**: Render Blueprint `render.yaml` (service `heavens-age`, build `npm ci --include=dev --no-audit
  --no-fund && npm run build`, start `npm start`, disk at `/var/data`, `DATABASE_PATH`, `HEAVENS_AGE_DATA_DIR`).
  The live site `https://heavens-age.onrender.com` rebuilds from `main`. See `DEPLOY.md` for env vars
  (`POLAR_*`, `BREVO_API_KEY`, `RESEND_API_KEY`, `MAIL_FROM`, `GOOGLE_CLIENT_*`, `BADWORDS_FILE`), GM account creation and the
  Fly.io / Docker alternative. Never commit secrets, the database or `data/`. Mail sender: Brevo is primary
  (`BREVO_API_KEY` + plain `MAIL_FROM`, free plan, 300 mails a day, no card); Resend (`RESEND_API_KEY`) is the
  fallback when Brevo is missing or fails. Render's free plan blocks outbound SMTP ports, so only the Brevo and
  Resend HTTPS REST APIs are used (no SMTP, no nodemailer).

---

## Open issues noticed while reading

- `src/world/world.ts` `setContinent` (around line 812) resets `dayClock` but has no comment that the change
  is intentional; harmless.
- `server/guard.ts` and `server/index.ts` keep in-memory state (sessions, mute list, arena queues) that is
  per-process: a restart clears chats/queues, which is expected for the single-process design.
- No TODO/FIXME markers remain in `src/`, `server/` or `shared/`.
