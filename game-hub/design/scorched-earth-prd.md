# PRD: Scorched Earth

## 1. Executive Summary
A modern remake of the classic turn-based artillery duel (Scorched Earth, 1990).
Two tanks sit on procedurally generated **destructible terrain** and trade
incoming fire — aiming by angle and power under shifting wind. Damage dealt is
paid out as **cash**, which buys ever more ridiculous weapons ("you earn what
you dish out"), up to a game-ending nuclear-grade **Big One**. All visuals are
canvas-drawn (dusk sky, parallax ridges, drifting clouds, grass/dirt terrain
with scorch decals, glowing projectile trails, layered explosions, screen
shake); all audio is Web Audio synthesis — no external assets.

## 2. Modes (start overlay)
The game opens on a mode-select modal:

| Mode | Opponent | Scored? |
| --- | --- | --- |
| **Duel Run** | Endless gauntlet of named CPU duelists, each smarter and richer than the last. **A single loss ends the run.** Cash carries between battles (+ $4 000 win bonus). | ✅ leaderboard |
| Single Duel — Rookie / Tactician / Ace | One duel vs one AI level, $15 000 each | ❌ (no initials form) |
| 2 Players | Hot-seat on one keyboard/couch | ❌ |

Single-duel and hot-seat end modals show the winner + Rematch / Home only
(same convention as Blocade). Duel Run ends with the standard hub game-over
modal + initials form.

## 3. Core Loop (per duel)
1. Fresh terrain each battle; tanks spawn on flattened pads at x ≈ 140–320 and
   640–820 (≥ 380 px apart). HP 100 each.
2. **Turns alternate.** Each turn: wind is re-rolled (`±150 px/s²`), shield
   meter regens +8, move budget resets (60 px/turn, 20 px steps), 30 s timer.
3. Active player aims (angle 0–180°, power 1–100 — see §6), optionally buys and
   selects a weapon, optionally moves or raises the shield, then fires.
4. Projectiles fly under gravity (980 px/s²) + wind, deform terrain on impact,
   damage tanks by distance falloff, collapse steep slopes (buried/fallen
   tanks take damage). Direct hit (within the tank hit-circle) ×1.35.
5. Every damage point paid converts **1:1 to cash** for the attacker.
6. Turn passes when the field settles (0.45 s quiet). Dead tanks resolve here,
   so a ricochet suicide is possible and counted.
7. Timer expiry auto-fires with the current aim (log line «Time!»).
8. A tank at 0 HP is destroyed (chain explosion, wreck keeps burning). Match
   ends per §2.

## 4. Weapons (catalog + economy)
Price in $; `speed` = muzzle velocity at power 100 (px/s); `dmg` at ground
zero; `R` = damage radius; crater carved in terrain.

| # | Weapon | Glyph | Cost | Speed | Dmg | R | Crater | Behavior |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Cannon | 💥 | 300 | 1000 | 42 | 62 | 24 | baseline |
| 2 | Heavy Cannon | 🧨 | 900 | 1060 | 56 | 74 | 32 | bigger boom |
| 3 | Long Tom | 🌠 | 700 | 800 | 46 | 66 | 27 | slow mortar, hill-clearer |
| 4 | Rubber Ball | 🔴 | 1100 | 960 | 42 | 62 | 24 | bounces (rest. 0.62, ≤6×), 4.3 s fuse, friendly fire! |
| 5 | Cluster Bomb | 🎇 | 2400 | 920 | 17 | 40 | 13 | splits at apex into 7 bomblets (17 dmg each) |
| 6 | Smart Missile | 🚀 | 3200 | 900 | 52 | 62 | 25 | homing (turn 2.4 rad/s, 3.2 s fuel), detonates on proximity |
| 7 | Napalm | 🔥 | 1900 | 780 | 10 | 34 | 9 | small blast + 2.6 s burning patch (4 dmg / 0.4 s tick in 40 px) |
| 8 | Rail Gun | ⚡ | 2600 | 2600 | 55 | 34 | 12 | hypervelocity penetrator, tiny crater, laser decal |
| 9 | Air Strike | ✈️ | 6000 | — | 26 | 52 | 20 | jet crosses at y 64, drops 4 bombs around the enemy (±170 px, jittered) |
| 10 | **The Big One** | 🌋 | 18 000 | 860 | 130 | 150 | 95 | whiteout flash, mushroom column, huge shake, reshapes the map |

Utility actions: **Shield** ($400/turn; caps at meter 40; absorbs 70 % of a hit
up to the remaining meter) and **Move** (free, 60 px/turn). A purchase is
blocked if it would leave less than $300 (the cheapest shell) in the bank
(shield keeps the reserve; direct purchases just need `cash ≥ cost`).
Damage falloff `dmg · (1 − (d/R)^1.6)`. Start cash: $15 000 (single/hot-seat),
$12 000 (Duel Run, carried + $4 000 per win); CPU foes carry $12 000 +
$1 500 × (round − 1) in the run.

## 5. AI
Simulation scan: ~460 candidate (angle, power) pairs are forward-simulated
(30 Hz, 6 s cap) against current terrain + wind; the shot with the closest
approach to the player wins, then gets jittered by the level error. Weapon
choice is weighted-random over affordable weapons (rails only on flatter
shots, nukes/airstrikes only when rich and confident).

| Level | Angle err | Power err | Think | Nuke appetite | Shield |
| --- | --- | --- | --- | --- | --- |
| Rookie | ±7° | ±7 | 1.1–1.9 s | low | 10 % |
| Tactician | ±3.5° | ±3.5 | 1.0–1.6 s | medium | 25 % |
| Ace | ±1.6° | ±1.6 | 0.8–1.3 s | high | 40 % |

Duel Run rounds interpolate all of the above across rounds 1→8 and then hold:
named foes Private Dirtbag → Captain Ricochet → Major Boom → General Kaboom →
Baron Von Blast → Doctor Doomsday → Chrome Overlord → The Compiler → endless
generated Grandmasters.

## 6. Controls
* **Aim anywhere with a drag** — pointer/touch direction from the tank sets the
  angle, drag distance (60→320 px) sets power; releasing after a drag ≥ 18 px
  fires; a tap/click without drag just re-aims. Partial dotted trajectory
  preview (first ~45 % of the arc, current wind) while it is your turn — the
  CPU gets no preview.
* **Keyboard** — ←/→ angle (×5 with Shift), ↑/↓ power, Space fire, A/D move,
  Q/E cycle weapons, 1–9/0 direct weapon select, S toggle shield.
* **DOM action bar under the canvas** — weapon cards (glyph, price), Move ◀ ▶,
  Shield (aria-pressed), FIRE with live price — the touch surface (drag-aim
  also works on touch; `touch-action: none` + `preventDefault` keep the page
  from scrolling).
* Start overlay launches the chosen mode; modal buttons carry `aria-label`s.

## 7. Visuals (modern, procedural, dark-theme compatible)
* Baked dusk sky: vertical gradient + radial sun glow + 3 fbm ridge layers;
  soft blob clouds drift with the wind.
* Terrain buffer: dirt gradient + speckle noise + strata, grass band with
  fringed blades, scorch decals where craters bite; splines collapse over the
  angle of repose; trees sway and burn away.
* Tanks: vector style — gradient hull, wheels, tracking barrel with recoil,
  team colors amber `#fb923c` vs cyan `#38bdf8`, wind pennant, canvas HUD
  panels (name, HP bar, shield pip, cash, weapon).
* Explosions: additive fireball + core flash + shockwave ring + rising smoke
  (wind-blown) + sparks + bouncing debris chunks; glowing projectile ribbons;
  muzzle flash + ejected casing; floating damage/cash numbers; big turns hit
  the screen with whiteout + shake; reduced motion strips shake, flash and
  ~75 % of particles.

## 8. Audio (oscillators + one noise buffer)
Weapon-class launch sounds (noise/saw thumps, deep whoosh for mortar, rising
laser zap for the rail), layered explosion (lowpass-swept noise + sine drop,
sized by blast), bounce blip, bomb whistle, shield zap, UI clicks, turn chime,
victory arpeggio / defeat cadence. AudioContext is created lazily on the first
gesture and resumed before playing.

## 9. Timing Consistency
Fixed-timestep logic `setInterval(tick, 1000/60)`; `requestAnimationFrame`
render interpolates projectile positions (prev→cur lerp). Projectiles integrate
with 4–8× substeps for exact collision. Both timers are cancelled/recreated on
every rematch; `destroy()` leaves nothing behind (AGENTS loop shape).

## 10. High Scores (Duel Run only)
`localStorage` key `scorched-earth_highscores` — `{ initials, score, date }`,
sorted desc, capped at 5, standard initials form (1–3 capitals, default `???`),
saved once and only when score > 0. Score: `+5 per damage point`, per win
`+800 + 600 × (round − 1)`, `+400` fast-win bonus (≤ 6 turns).

## 11. Out of Scope
Multi-round maps with water/bunkers, more than two tanks, movement physics
beyond walking, replay/undo, music, pause, online play, map editor.
