# PRD: Starbreaker

## 1. Executive Summary
A neon vertical space shooter. The player flies a glowing ship through a drifting
asteroid belt, blasting rocks for points while dodging them. The cannons fire
automatically; destroyed rocks may drop catchable rewards — shield, bonus points,
extra life. Every destroyed rock is worth **10 points**; big rocks split into
smaller, faster ones (or shatter into unshootable gray shards); the belt's speed
and density ramp up over time. **Three collisions end the run**, then the standard
hub game-over modal shows the final score and a **Play Again** button. All visuals
are canvas-drawn, all audio is Web Audio synthesis — no external assets.

## 2. Core Loop
1. Run starts from an instructions overlay (press any key / tap / Launch button).
2. Asteroids drift in from the top with random angles, spin, and procedurally
   generated jagged silhouettes; they bounce off the side walls and vanish below
   the bottom edge (no penalty). The ship's cannons **fire automatically** for the
   whole run — there is no ammo limit or reload, so no fire control exists.
3. Shoot asteroids (+10 each). Large → splits into 2–3 mediums, or (25 % of the
   time) **shatters into 2–3 gray shards** — fast, *unshootable* fragments that
   bullets pass through but still kill the ship on contact. Medium → 2 smalls,
   small → destroyed. Destroyed asteroids roll a power-up drop (§3a).
4. An asteroid touching the ship costs one life (unless shielded); after the
   third the run ends.
5. Game-over modal: final score, top-5 leaderboard, Play Again / Home.

## 3a. Power-ups (rewards to catch)
A destroyed asteroid may drop a drifting power-up (fly into it to collect):

| Kind | Drop chance (large / medium / small) | Effect |
| --- | --- | --- |
| **Shield** (S, cyan) | 14 % / 9 % / 5 % | 10 s invulnerability — an arc-timer ring surrounds the ship; **each rock blocked drains 1 s** off the shield (0.4 s contact grace per hit) with its own impact clink |
| **Bonus** (+, amber) | 14 % / 9 % / 5 % | +100 points |
| **Extra life** (♥, pink) | 14 % / 9 % / 5 % | +1 life up to 5; at cap instead +100 points |

Power-ups fall at ~75 px/s with slight horizontal drift, despawn below the
bottom edge, and each kind has its own pickup jingle + color-matched burst.

## 3. Asteroid Tiers & Difficulty Curve
| Tier | Radius | Speed factor | On destroy |
| --- | --- | --- | --- |
| Large | 30–38 px | ×0.60 | 75 %: 2–3 mediums · 25 %: 2–3 gray shards |
| Medium | 17–22 px | ×0.80 | 2 smalls |
| Small | 10–13 px | ×1.00 | — |
| Shard (frag only) | 8–12 px | ×1.35 | unshootable: bullets pass through, no points |

* **Difficulty** `d = min(1, elapsed / 150 s)` — the belt reaches its fastest state
  after ~2.5 minutes and stays capped there.
* Base small-rock fall speed: `62 + 188·d` px/s (× tier factor, ±15 % jitter).
* Spawn interval: `lerp(1.5, 0.55, d)` s with ±30 % jitter; a second asteroid joins
  the same spawn event with 35 % chance once `d > 0.5`. Cap 16 live asteroids.
* Spawn tier weights: large 40 % / medium 35 % / small 25 %.
* Every destroyed asteroid — parent or fragment — scores exactly 10 points.

## 4. Ship, Lives & Damage
* Collision circle r ≈ 10 px; the ship clamps to the field.
* 3 lives (max 5 via ♥ pickups). On hit: explosion, brief camera shake, then
  **1.5 s of flashing invulnerability** (blink ~8 Hz) so a cluster never
  chains-fatal-damages. While a shield is active no life is lost — instead each
  blocked hit drains 1 s off the shield timer (§3a).
* Lives 0 → ship explodes, ~1 s death beat, then the run ends (loop stops, modal opens).

## 5. Controls
* **Desktop** — Move: mouse (ship smoothly follows the cursor) or WASD/arrows
  (accel + friction physics). The last input type used wins. **No fire control**:
  cannons auto-repeat at 0.16 s for the whole run.
* **Mobile (coarse pointer)** — **floating virtual joystick anywhere on the
  field**: a touch sets the stick base under the thumb; the clamped offset
  (48 px radius, ~16 % dead zone) drives ship velocity. One stick at a time;
  extra touches are ignored. `{ passive: false }` + `preventDefault` everywhere
  — the page must never scroll.
* **Start**: instructions overlay; any key, a tap on it, or the Launch button.

## 6. Visuals (all procedural, neon on the dark theme)
* 3-layer parallax starfield (slow → fast, brighter nearer), downward drift while
  the run is live; subtle twinkle.
* Neon glow via layered strokes (thick low-alpha + thin bright) — no per-frame
  `shadowBlur`. Tier rim colors: large violet `#a78bfa`, medium fuchsia `#e879f9`,
  small rose `#fb7185`; unshootable gray shards `#94a3b8` drawn at ~60 % opacity
  so they read as "can't be shot"; ship and bullets cyan `#22d3ee`; engine flame
  amber/pink.
* Asteroids: 8–11 vertex radial-jitter polygons, rotating; dark stone fill.
* Power-ups: glowing rounded tokens with their glyph — S cyan, + amber, ♥ pink.
  Active shield: cyan ring with a remaining-time arc around the ship.
* Explosions: capped particle bursts (~460 total) + one expanding shockwave ring;
  engine trail flicker; camera shake on hit (all off under
  `prefers-reduced-motion: reduce`, which also freezes the twinkle).
* HUD: score/best in the shared `.score-display`; lives as mini ship glyphs on
  canvas (up to 5).

## 7. Audio (Web Audio oscillators + noise buffer only)
Laser zap (square 980→220 Hz, quieted for continuous fire), tier-scaled
explosion (thud oscillator + filtered noise burst), damage saw sweep, pickup
jingles per power-up kind, a high metallic clink when a blocked rock drains the
shield (distinct from damage and pickup sounds), three-note game-over cadence,
rising launch chime. AudioContext is created lazily on the first user gesture
and resumed before playing.

## 8. Timing Consistency
Fixed-timestep logic via `setInterval(tick, 1000/60)` + `requestAnimationFrame`
rendering that interpolates entity positions between the last two ticks
(alpha-scaled prev→cur lerp). Game speed never depends on frame rate. Both timers
are cancelled and recreated on every reset (`AGENTS.md` loop shape).

## 9. High Scores
`localStorage` key `star-breaker_highscores` — `{ initials, score, date }` sorted
desc, capped at 5, standard initials form (1–3 capitals, default `???`), saved once
and only when the final score > 0; zero score skips the form entirely.

## 10. Out of Scope
Power-up magnetism/timers beyond the shield, weapon variety, enemy ships,
sound/music toggle, pause.
