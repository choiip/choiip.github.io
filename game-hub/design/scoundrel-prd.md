# Product Requirements Document (PRD): Scoundrel

## 1. Product Overview
Scoundrel (2011, Zach Gage & Kurt Bieg) is a solitaire roguelike card game played
with a standard deck. The player descends through a 44-card "Dungeon" one room at
a time, fighting monsters, gathering weapons and drinking potions, trying to clear
the whole deck with health above zero. This is a faithful digital adaptation: it is
the first fully DOM-based game in the hub (no canvas), rendered as real
playing-card faces on the dark hub theme.

## 2. Game Mechanics

### 2.1 The Deck (44 cards)
A standard 52-card deck minus 10 cards: both Jokers, all red face cards
(J/Q/K of ♥ and ♦), and both red Aces (A♥, A♦). Ranks: 2–10 face value,
J = 11, Q = 12, K = 13, A = 14.

| Suit | Count | Role | Rule |
| :--- | :---: | :--- | :--- |
| ♠ ♣ (black) | 26 | **Monsters** | Damage = card value (up to 14) |
| ♦ 2–10 | 9 | **Weapons** | Absorb damage equal to their value; binding |
| ♥ 2–10 | 9 | **Potions** | Heal value worth of HP, capped at 20; one per room |

### 2.2 Health
- Start at **20 HP**; 20 is also the maximum (potions never exceed it).
- Dropping to **0 or below** ends the run immediately (you are "Slain"), even if
  it was the last card of the dungeon.

### 2.3 Rooms
- Flip cards from the top of the Dungeon until **4 are face-up**. That is the Room.
- You must **resolve any 3 of the 4**, in any order. The card you leave is the
  **carryover** and joins the next Room (only 3 new cards are flipped then).
- **Short rooms**: if the Dungeon cannot refill the Room to 4 (it ran out), the
  Room is smaller and **every card in it must be resolved as one room** — the
  one-potion-per-room limit still applies across the whole short room (this
  prevents splitting a room to reset the potion limit).
- **Avoid**: before resolving anything, you may scoop the entire Room (all 4
  cards, including the carryover) to the **bottom** of the Dungeon and deal a
  fresh Room. You may avoid as many rooms as you like but **never two in a row**.

### 2.4 Fighting Monsters
When you face a monster you choose how to fight (a weapon you *can* use is never
forced):
- **Barehanded**: take damage equal to the monster's full value; the monster goes
  to the discard pile.
- **With a weapon**: damage = `max(0, monster value − weapon value)`. The monster
  is placed **on the weapon's kill-stack** (not discarded), and the weapon's
  "last kill" becomes the monster's value.
- **Weapon degradation** (the core rule): a weapon may only fight monsters with a
  value **equal to or lower than its last kill** (classic 2011 rule). A fresh weapon
  (no kills) can fight anything. A weapon that cannot fight a given monster simply
  stays equipped — you fight that monster barehanded.
- **Weapons are binding**: resolving a weapon card forces you to equip it. The
  previous weapon **and its entire kill-stack** go to the discard pile.

### 2.5 Potions
- The **first** potion resolved in a Room heals `min(value, 20 − HP)` and marks the
  room's potion as used — even if it healed 0 (you were already full).
- Any **further** potion resolved in the same Room is discarded with no effect.
- The potion-used flag resets each new Room.

### 2.6 Win / Lose / Scoring
- **Win**: the Dungeon and Room are fully cleared with HP > 0.
  - Score = remaining HP.
  - **Potion bonus**: if you end at exactly 20 HP and the last card resolved was a
    potion, add that potion's value (best possible score = 30 with a 10♥).
- **Lose**: HP ≤ 0 at any point.
  - Score = `HP − (sum of all unresolved monster values)`, where unresolved
    monsters are those still in the Dungeon deck **plus** those in the current
    Room. This is always negative.
- **Leaderboard**: only scores **> 0** are saved (hub contract). Wins always
  qualify; deaths never do (their negative score is shown in the end modal only).

### 2.7 Documented Interpretations
- Death score counts unresolved monsters in the Deck **and** the current Room
  (the official site's wording is "monsters in the Dungeon"; we include the Room
  because those monsters are also "further" for the player). Monsters on a weapon
  kill-stack are dead and never counted.
- The potion bonus is applied literally: `HP === 20 && last resolved card is a
  potion` → add the potion's value, regardless of whether it actually healed.

## 3. User Interface (UI)

### 3.1 Visuals
- **Cards**: real playing-card faces (off-white, canonical black/red pips) with a
  small colored top strip per type (monster = slate, weapon = amber, potion =
  green) and a tiny type label for at-a-glance reading.
- **HUD**: health bar (green → amber → red as it drops) + `HP / 20`, room counter,
  resolve progress, rules (?) and sound (🔊/🔇) buttons.
- **Weapon slot**: equipped weapon card, its fanned kill-stack (minis + overflow
  count), and a plain-language rule line ("Fresh — can fight any monster" /
  "Last kill 10 — can fight 10 or less").
- **Table**: Dungeon pile (left) and Discard pile (right) as face-down stacks with
  live counts; the Room row in the middle.
- **Status line**: transient toast (`aria-live="polite"`) narrating each action.

### 3.2 Controls
| Action | Keyboard | Pointer / Touch |
| :--- | :--- | :--- |
| Resolve card | `1`–`4` (visible cards, left→right) | Tap / click card |
| Avoid room | `A` | "Avoid Room" button |
| Mute / unmute | `M` | 🔊 / 🔇 button |
| Cancel fight menu | `Esc` | Cancel button / click backdrop |
| Rules | — | ❓ button |

Fighting a monster with a usable weapon opens a small fight menu showing the
exact damage for each option (weapon vs barehanded) plus Cancel.

### 3.3 Game Flow
- **Start overlay**: title, compact rules, sound toggle, "Start Run".
- **Playing**: deal → resolve 3 → carryover → repeat until the Dungeon is clear
  or HP hits 0.
- **End modal**: win ("You Survived!") or loss ("Slain"), final score, optional
  bonus/breakdown subtext, leaderboard, initials form (wins only), Play Again,
  Home (`hub:home`).

## 4. "Juice" and Polish (UX)

### 4.1 Animations (CSS transitions/keyframes + Web Animations API)
- **Deal + flip**: cards fly in from the Dungeon pile with a stagger and a 3D
  `rotateY` flip (card-back → face). The flight offset is computed from the
  Dungeon pile's real position.
- **Resolve fly-out**: a resolved card is lifted into a fixed fly-layer and动画
  flies to its destination — discard pile (barehanded kill, potion, replaced weapon)
  or the weapon slot (monster killed by the weapon).
- **Avoid sweep**: the whole Room flies to the Dungeon pile in a staggered sweep.
- **Damage feedback**: HP bar flashes red, a floating `−N` rises from the bar, and
  the board shakes briefly (barehanded hurts more).
- **Heal feedback**: floating `+N` in green over the HP bar.
- **Weapon stack**: new kill mini pops into the fanned stack.
- All motion is skipped under `prefers-reduced-motion: reduce` (instant state
  changes, no shake/floats/flips).

### 4.2 Audio (Web Audio API oscillators only — no audio files)
Via a shared `tone(freq, dur, type, vol, when, slideTo)` helper; the AudioContext
is resumed on the first user gesture. Mute state persists in `localStorage`.

| Event | Sound |
| :--- | :--- |
| Deal / click | short triangle blip |
| Flip | upward sine whoosh |
| Get hurt (barehanded) | low sawtooth thud, pitch scaled by damage |
| Hit with weapon | metallic clang (+ thud if damage got through) |
| Fully blocked | soft triangle "block" |
| Drink potion | rising two-note "glug" glissando |
| Equip weapon | upward metallic shing |
| Avoid room | descending whoosh |
| Win | ascending arpeggio (C-E-G-C) |
| Lose | descending tones |

## 5. Technical Constraints
- **Self-contained ES module** `js/games/scoundrel/scoundrel.js` exporting exactly
  `init(container) → { destroy() }`; no imports between game modules.
- **No dependencies / build step**; served over HTTP (dynamic `import()`).
- **Persistence**: `localStorage` keys `scoundrel_highscores` (top 5
  `{initials, score, date}`, sorted desc) and `scoundrel_muted` (`"1"`/`"0"`).
- **XSS**: initials/leaderboard rendered only through an `escapeHtml` helper.
- **Accessibility**: cards are `<button>`s with descriptive `aria-label`s; the
  status line is an `aria-live` region; modals use `role="dialog"` +
  `aria-modal`; focus moves to the primary control / initials input on open.
- **Lifecycle**: `destroy()` sets a `destroyed` flag, clears all timers, removes
  the `keydown` listener, closes the AudioContext, and removes every appended
  node (board, fly-layer, overlays). Pending animation callbacks no-op early.
- **Performance**: event-driven (no game loop / rAF); only CSS animations and
  short-lived Web Animations run, all torn down on `destroy()`.