# Product Requirements Document (PRD): Neon Glide (Racer)

## 1. Product Overview
Neon Glide is a high-speed, 3D-perspective lane-dodging racer. The player controls a futuristic car speeding down an infinite neon highway shared with slower-moving traffic, weaving between cars and trucks to maximize distance and score, and grabbing turbo orbs for temporary speed boosts.

## 2. Game Mechanics

### 2.1 World and Perspective
- **Pseudo-3D Projection**: Uses a vanishing-point projection system to simulate 3D depth on a 2D canvas.
- **Environment**: A stylized neon world featuring a dark sky, a synth-wave sun, and a scrolling cityscape skyline.
- **Road System**: A scrolling-band road with neon edge markers whose lane count (3–5) is chosen by the player in the pre-run menu (default 5); the road width and lane-divider layout adapt to the selection.

### 2.2 Vehicle Control
- **Lanes**: The car can occupy one of the chosen number of lanes (3–5), evenly spaced and centred on the road; the player starts in the middle lane.
- **Lane Changing**: Switching lanes is handled via a smooth interpolation (tween) to create a natural lateral shift.
- **Banking**: The car tilts slightly (banks) into the direction of the lane change.
- **Steering Lock**: After a lane change, steering back in the opposite direction is locked for a randomized 0.4–0.6 s window (same-direction chains remain instant). A blocked input triggers a brief car recoil, a low thud, and a "STEER"/"STEERING LOCKED" recharge bar in the HUD.

### 2.3 Traffic and Difficulty
- **Moving Traffic**: Obstacles are other vehicles that drive forward at their own speed (~16–24 u/s; trucks slower), so the player closes on them — a busy-highway feel. All vehicles in a spawn pattern share one pattern speed to keep formations coherent.
- **Vehicle Types**:
    - **Cars**: Single-lane traffic (body, cabin, rear window, taillight bar).
    - **Truck**: A wide cargo truck spanning two lanes (taller, longer, taillight pairs).
- **Spawn Patterns** (mapped onto traffic):
    - **Barrier**: One car in a random lane.
    - **Blocker**: A wide truck covering two lanes.
    - **Pillar**: Cars in every lane except one free lane, wherever the gap falls (scales with the chosen lane count).
    - **Slalom/Stagger**: Series of staggered cars requiring weaving (stagger reverses direction, spaced ≥ the steering lock).
    - **Convoy** (tier 4+): Two cars abreast flanking one gap lane, then a follow-up car in the gap lane.
    - **Rush** (tier 5): 4–5 cars in a tight same-direction weave.
- **Tiered Spawning**: Five difficulty tiers as distance grows: <300 m, <800 m, <1500 m, <2600 m, 2600 m+. Pattern spacing scales with the player-vs-traffic closing speed so reaction windows stay fair.
- **Dynamic Speed**: The base speed ramps up as the distance increases; speed eases toward its target for smooth boost/decay transitions.

### 2.4 Combat and Health
- **Shields**: The player starts with 3 shields.
- **Collision**:
    - **Hit**: Colliding with a traffic vehicle consumes one shield and triggers a brief period of invulnerability. Any hit also cancels an active turbo boost.
    - **Penalty**: A hit causes a temporary speed penalty.
- **Game Over**: Occurs when shields are depleted. The game enters a "crashing" state with slow-motion physics before fully stopping.

### 2.5 Turbo Orbs
- **Pickup**: A glowing golden orb spawns periodically (~every 380–700 m) in a random lane, drifting slowly forward. Collecting it on overlap grants a boost.
- **Effect**: Raises the speed cap to 135% of `MAX_SPEED` for a random **3, 5, or 10 s** (the floor also lifts just above normal max). Warp streaks intensify, a "TURBO ns" countdown with a timer bar shows in the HUD, and the speed readout turns gold.
- **Expiry**: Speed decays smoothly back to the normal cap; the music returns to its normal variant.

### 2.6 Scoring
- **Distance**: Primary score driver based on meters traveled.
- **Near Misses**: Dodging obstacles closely at high speeds grants bonus points (+5).
- **Passed Obstacles**: Passing through a gap successfully adds to the score.

## 3. User Interface (UI)

### 3.1 Visuals
- **The Car**: A detailed futuristic vehicle with a body, cabin, taillights, and a neon underglow.
- **Environment**: 
    - **Sky**: Gradient background with stars and a stylized "scanline" sun.
    - **Road**: Scrolling neon bands and la-dashes.
    - **Props**: Neon pylons and landmark arches that pass by at scale.
- **HUD**:
    - **Real-time Stats**: Displays current score, speed (km/h), and distance (m).
    - **Shield Indicator**: Visual representation of remaining shields (cyan chevrons).
    - **Best Score**: Displays the all-time high score.
    - **Turbo / Steering Indicators**: Top-centre "TURBO ns" countdown with timer bar during a boost, or a "STEER" recharge bar (turning "STEERING LOCKED" red) while the opposite-direction steer lock is active.

### 3.2 Controls
| Action | Keyboard | Touch |
| :--- | :--- | :--- |
| Move Left | `ArrowLeft` / `A` | Swipe Left |
| Move Right | `ArrowRight` / `D` | Swipe Right |
| Menu: pick lane count | `ArrowLeft` / `ArrowRight` / `1` / `2` / `3` | Tap a lane-count option |
| Menu: start race | `Enter` / `Space` (or activate the focused button) | Tap "Start Race" |

### 3.3 Game Flow
- **Pre-run menu**: A modal ("Choose your road") presents a 3/4/5-lane radio group and a Start Race button; the idle road scrolls behind it and re-forms live as the lane count changes. The game boots into this menu.
- **Countdown**: A 3-second "GET READY" countdown precedes the start of the race.
- **Game Over**: A blur effect and a high-score submission modal. "Play Again" (and `Space`/`Enter` on the game-over screen) returns to the pre-run menu so the lane count can be changed.

## 4. "Juice" and Polish (UX)

### 4.1 Animations and Effects
- **Warp Streaks**: Radial lines emerge from the vanishing point when the car reaches high speeds.
- **Screen Shake**: Triggered during collisions.
- **Particles**: 
    - **Shards**: Spawn upon hitting obstacles.
    - **Sparks**: Spawn during "near miss" events.
- **Bobs and Sways**: The car has a subtle vertical bob and a "crash" bounce during the game-over sequence.
- **Holographic UI**: HUD elements feature strong outlines and neon colors.

### 4.2 Audio
- **Engine**: A continuous sawtooth wave through a low-pass filter; pitch and filter cutoff scale with current speed.
- **Music**: A procedural synthwave loop (Web Audio oscillators only — no audio files) scheduled ~0.3 s ahead from the render loop: Am–F–C–G chord cycle with eighth-note bass pulse, 16th-note arpeggio, and off-beat hat ticks at 100 BPM. It fades in while racing and out on crash/game over.
- **Turbo Music**: While turbo is active the loop switches to a 132 BPM variant — driving sixteenth-note bass and an octave-up arpeggio — and reverts when the boost ends.
- **Sfx**: 
    - **Lane Change**: A quick triangle wave blip.
    - **Steer Locked**: A low square thud on a rejected opposite steer.
    - **Collision**: A low-frequency sawtooth thud.
    - **Near Miss**: A high-frequency triangle chime.
    - **Turbo Pickup**: A rising four-note square arpeggio; a soft descending tone on expiry.

## 5. Technical Constraints
- **Physics Engine**: Uses a fixed-timestep (60Hz) loop decoupled from the render loop to ensure consistent gameplay regardless of frame rate.
- **Optimization**: 
    - Pre-rendered offscreen canvases for the sky, sun, and skyline.
    - Z-sorting for obstacle rendering to ensure correct layering.
- **Persistence**: High scores saved to `localStorage` under `racer_highscores`.
