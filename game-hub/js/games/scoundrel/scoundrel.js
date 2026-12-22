// Scoundrel — a solitaire dungeon-crawl card game (2011 rules by Zach Gage & Kurt Bieg).
// 44-card deck: a standard deck minus jokers, red face cards, and red aces.
// Descend room by room: fight monsters (♠/♣), bind weapons (♦2–10), drink potions
// (♥2–10). Start with 20 HP; clear the whole dungeon to win.
// DOM-based (no canvas) and event-driven (no game loop). See design/scoundrel-prd.md.

export function init(container) {
    const HIGHSCORE_KEY = 'scoundrel_highscores';
    const MUTED_KEY = 'scoundrel_muted';
    const MAX_HP = 20;
    const ROOM_SIZE = 4;
    const ROOM_RESOLVE = 3;

    const SUITS = ['♠', '♥', '♦', '♣'];
    const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
    const SUIT_NAMES = { '♠': 'Spades', '♥': 'Hearts', '♦': 'Diamonds', '♣': 'Clubs' };
    const TYPE_LABELS = { monster: 'Monster', weapon: 'Weapon', potion: 'Potion' };

    // ---------- lifecycle ----------
    let destroyed = false;
    const timers = new Set();
    const activeAnims = new Set();

    function addTimeout(fn, ms) {
        const id = setTimeout(() => {
            timers.delete(id);
            if (!destroyed) fn();
        }, ms);
        timers.add(id);
        return id;
    }

    function clearTimers() {
        timers.forEach(clearTimeout);
        timers.clear();
    }

    function reducedMotion() {
        return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    // ---------- audio (Web Audio oscillators only) ----------
    let audioCtx = null;
    let muted = localStorage.getItem(MUTED_KEY) === '1';

    function ensureAudio() {
        if (!audioCtx) {
            const AC = window.AudioContext || window.webkitAudioContext;
            if (!AC) return null;
            audioCtx = new AC();
        }
        if (audioCtx.state === 'suspended') audioCtx.resume();
        return audioCtx;
    }

    function tone(freq, dur, type, vol, when, slideTo) {
        if (muted) return;
        const ac = ensureAudio();
        if (!ac) return;
        const t0 = ac.currentTime + (when || 0);
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = type || 'sine';
        osc.frequency.setValueAtTime(freq, t0);
        if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(1, slideTo), t0 + dur);
        gain.gain.setValueAtTime(vol || 0.1, t0);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        osc.connect(gain).connect(ac.destination);
        osc.start(t0);
        osc.stop(t0 + dur + 0.05);
    }

    function sfx(name, arg) {
        switch (name) {
            case 'click':
                tone(520, 0.05, 'triangle', 0.08);
                break;
            case 'deal':
                tone(700, 0.05, 'triangle', 0.09);
                tone(880, 0.05, 'triangle', 0.07, 0.06);
                break;
            case 'hurt': {
                const dmg = arg || 5;
                const base = Math.max(60, 190 - dmg * 6);
                tone(base, 0.28, 'sawtooth', 0.2, 0, Math.max(40, base * 0.35));
                tone(base * 0.5, 0.32, 'square', 0.12, 0.02, Math.max(30, base * 0.25));
                break;
            }
            case 'clang':
                tone(1250, 0.07, 'square', 0.09);
                tone(1870, 0.16, 'triangle', 0.07, 0.015);
                break;
            case 'block':
                tone(320, 0.12, 'triangle', 0.12, 0, 270);
                break;
            case 'potion':
                tone(290, 0.13, 'sine', 0.13, 0, 520);
                tone(520, 0.14, 'sine', 0.12, 0.13, 780);
                break;
            case 'equip':
                tone(880, 0.09, 'triangle', 0.1, 0, 1420);
                tone(1420, 0.1, 'triangle', 0.06, 0.08);
                break;
            case 'avoid':
                tone(640, 0.28, 'sine', 0.1, 0, 190);
                break;
            case 'win':
                tone(523, 0.16, 'triangle', 0.14, 0);
                tone(659, 0.16, 'triangle', 0.14, 0.13);
                tone(784, 0.16, 'triangle', 0.14, 0.26);
                tone(1047, 0.34, 'triangle', 0.15, 0.39);
                break;
            case 'lose':
                tone(320, 0.3, 'sawtooth', 0.14, 0, 170);
                tone(210, 0.35, 'sawtooth', 0.14, 0.22, 100);
                tone(120, 0.55, 'sawtooth', 0.13, 0.45, 55);
                break;
        }
    }

    function toggleMute() {
        muted = !muted;
        localStorage.setItem(MUTED_KEY, muted ? '1' : '0');
        soundBtn.textContent = muted ? '🔇' : '🔊';
        soundBtn.setAttribute('aria-label', muted ? 'Unmute sound' : 'Mute sound');
        soundBtn.setAttribute('aria-pressed', String(muted));
        if (!muted) {
            ensureAudio();
            sfx('click');
        }
    }

    // ---------- helpers ----------
    function escapeHtml(value) {
        return String(value).replace(/[&<>"']/g, (ch) => (
            { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
        ));
    }

    function cardType(suit) {
        if (suit === '♠' || suit === '♣') return 'monster';
        if (suit === '♦') return 'weapon';
        return 'potion';
    }

    function rankValue(rank) {
        if (rank === 'J') return 11;
        if (rank === 'Q') return 12;
        if (rank === 'K') return 13;
        if (rank === 'A') return 14;
        return parseInt(rank, 10);
    }

    function cardLabel(card) {
        return `${card.rank}${card.suit}`;
    }

    function weaponName(w) {
        return `${SUIT_NAMES[w.suit]} ${w.rank}`;
    }

    function cardAriaLabel(card) {
        if (card.type === 'monster') {
            return `${card.rank} of ${SUIT_NAMES[card.suit]}, monster, hits for ${card.value}`;
        }
        if (card.type === 'weapon') {
            return `${SUIT_NAMES[card.suit]} ${card.rank}, weapon, blocks up to ${card.value}`;
        }
        return `${SUIT_NAMES[card.suit]} ${card.rank}, potion, heals ${card.value}`;
    }

    let uidCounter = 0;

    function buildDeck() {
        const cards = [];
        for (const suit of SUITS) {
            const red = suit === '♥' || suit === '♦';
            for (const rank of RANKS) {
                // Remove red face cards (J/Q/K) and red aces
                if (red && (rank === 'J' || rank === 'Q' || rank === 'K' || rank === 'A')) continue;
                cards.push({
                    uid: ++uidCounter,
                    suit,
                    rank,
                    red,
                    value: rankValue(rank),
                    type: cardType(suit)
                });
            }
        }
        // Fisher–Yates shuffle
        for (let i = cards.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [cards[i], cards[j]] = [cards[j], cards[i]];
        }
        return cards;
    }

    // ---------- game state ----------
    let deck = [];        // the Dungeon; deck.pop() draws from the top
    let roomCards = [];   // unresolved cards in the current room
    let discard = [];
    let hp = MAX_HP;
    let weapon = null;    // { ...card, lastKill: null|number, kills: number[] }
    let potionUsed = false;
    let avoidedLast = false;
    let roomCount = 0;
    let resolvedInRoom = 0;
    let roomTarget = 0;
    let lastResolved = null;
    let phase = 'idle';   // 'idle' | 'playing' | 'over'
    let busy = false;     // input locked while a deal animation plays
    const pendingDeals = new Set(); // uids of cards that should animate in

    // ---------- DOM ----------
    container.innerHTML = `
        <div class="sc-board" id="sc-board">
            <div class="sc-hud">
                <div class="sc-hp" id="sc-hp">
                    <div class="sc-hp-track"><div class="sc-hp-fill" id="sc-hp-fill"></div></div>
                    <span class="sc-hp-text" id="sc-hp-text">20 / 20</span>
                </div>
                <div class="sc-meta">
                    <span class="sc-meta-chip" id="sc-room-chip">Ready</span>
                    <span class="sc-meta-chip" id="sc-progress-chip">—</span>
                </div>
                <div class="sc-hud-btns">
                    <button type="button" class="sc-icon-btn" id="sc-rules-btn" aria-label="How to play">❓</button>
                    <button type="button" class="sc-icon-btn" id="sc-sound-btn" aria-label="Mute sound" aria-pressed="false">🔊</button>
                </div>
            </div>

            <div class="sc-table">
                <div class="sc-pile" id="sc-deck-pile">
                    <div class="sc-pile-cards" aria-hidden="true"><span></span><span></span><span></span></div>
                    <span class="sc-pile-count" id="sc-deck-count">44</span>
                    <span class="sc-pile-label">Dungeon</span>
                </div>
                <div class="sc-room-row" id="sc-room-row" aria-label="Current room"></div>
                <div class="sc-pile" id="sc-discard-pile">
                    <div class="sc-pile-cards sc-pile-cards--flat" aria-hidden="true"><span></span></div>
                    <span class="sc-pile-count" id="sc-discard-count">0</span>
                    <span class="sc-pile-label">Discard</span>
                </div>
            </div>

            <div class="sc-weapon-panel" id="sc-weapon-panel" aria-label="Equipped weapon"></div>

            <div class="sc-controls">
                <button type="button" class="btn btn-ghost sc-avoid-btn" id="sc-avoid-btn">
                    <span aria-hidden="true">🌀</span> Avoid Room <kbd aria-hidden="true">A</kbd>
                </button>
            </div>

            <p class="sc-status" id="sc-status" role="status" aria-live="polite">Prepare to descend.</p>

            <footer class="sc-footer">Scoundrel · 44-card dungeon · resolve 3 of 4 · never avoid two rooms in a row</footer>
        </div>
        <div class="sc-fly" id="sc-fly" aria-hidden="true"></div>
    `;

    const boardEl = container.querySelector('#sc-board');
    const flyLayer = container.querySelector('#sc-fly');
    const hpWrapEl = container.querySelector('#sc-hp');
    const hpFillEl = container.querySelector('#sc-hp-fill');
    const hpTextEl = container.querySelector('#sc-hp-text');
    const roomChipEl = container.querySelector('#sc-room-chip');
    const progressChipEl = container.querySelector('#sc-progress-chip');
    const deckPileEl = container.querySelector('#sc-deck-pile');
    const discardPileEl = container.querySelector('#sc-discard-pile');
    const deckCountEl = container.querySelector('#sc-deck-count');
    const discardCountEl = container.querySelector('#sc-discard-count');
    const roomRowEl = container.querySelector('#sc-room-row');
    const weaponPanelEl = container.querySelector('#sc-weapon-panel');
    const avoidBtn = container.querySelector('#sc-avoid-btn');
    const statusEl = container.querySelector('#sc-status');
    const rulesBtn = container.querySelector('#sc-rules-btn');
    const soundBtn = container.querySelector('#sc-sound-btn');

    // ---------- rendering ----------
    function setStatus(text) {
        statusEl.textContent = text;
    }

    function renderHUD() {
        const shown = Math.max(0, hp);
        hpFillEl.style.width = `${(shown / MAX_HP) * 100}%`;
        hpFillEl.classList.toggle('sc-hp-fill--mid', shown > 6 && shown <= 12);
        hpFillEl.classList.toggle('sc-hp-fill--low', shown <= 6);
        hpTextEl.textContent = `${shown} / ${MAX_HP}`;
        roomChipEl.textContent = phase === 'idle' ? 'Ready' : `Room ${roomCount}`;
        if (phase === 'playing') {
            progressChipEl.textContent = `${resolvedInRoom} / ${roomTarget} resolved`;
        } else {
            progressChipEl.textContent = phase === 'over' ? 'Run over' : '—';
        }
        avoidBtn.disabled = phase !== 'playing' || busy || avoidedLast || roomCards.length === 0;
        avoidBtn.title = avoidedLast
            ? 'You just avoided — resolve cards before avoiding again'
            : 'Sweep the whole room to the bottom of the dungeon';
    }

    function renderPiles() {
        deckCountEl.textContent = String(deck.length);
        discardCountEl.textContent = String(discard.length);
        deckPileEl.classList.toggle('sc-pile--empty', deck.length === 0);
        discardPileEl.classList.toggle('sc-pile--empty', discard.length === 0);
    }

    function buildCardEl(card, index) {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = `sc-card sc-card--${card.type}${card.red ? ' sc-card--red' : ''}`;
        el.dataset.uid = String(card.uid);
        el.setAttribute('aria-label', cardAriaLabel(card));
        el.innerHTML = `
            <span class="sc-card-inner">
                <span class="sc-card-face sc-card-front">
                    <span class="sc-card-type">${TYPE_LABELS[card.type]}</span>
                    <span class="sc-card-corner sc-card-corner--tl">${card.rank}${card.suit}</span>
                    <span class="sc-card-pip" aria-hidden="true">${card.suit}</span>
                    <span class="sc-card-corner sc-card-corner--br">${card.rank}${card.suit}</span>
                    <span class="sc-card-key" aria-hidden="true">${index + 1}</span>
                </span>
                <span class="sc-card-face sc-card-back"><span class="sc-card-back-mark" aria-hidden="true">✦</span></span>
            </span>`;
        el.addEventListener('click', () => onCardClick(card));
        return el;
    }

    function renderRoom() {
        roomRowEl.innerHTML = '';
        roomCards.forEach((card, i) => {
            roomRowEl.appendChild(buildCardEl(card, i));
        });
        if (!reducedMotion() && pendingDeals.size > 0) {
            const deckRect = deckPileEl.getBoundingClientRect();
            let delay = 0;
            roomCards.forEach((card) => {
                if (!pendingDeals.has(card.uid)) return;
                pendingDeals.delete(card.uid);
                const el = roomRowEl.querySelector(`[data-uid="${card.uid}"]`);
                if (!el) return;
                const r = el.getBoundingClientRect();
                el.style.setProperty('--fly-x', `${deckRect.left + deckRect.width / 2 - (r.left + r.width / 2)}px`);
                el.style.setProperty('--fly-y', `${deckRect.top + deckRect.height / 2 - (r.top + r.height / 2)}px`);
                el.style.setProperty('--deal-delay', `${delay}ms`);
                el.classList.add('sc-card--deal');
                delay += 85;
            });
        } else {
            pendingDeals.clear();
        }
    }

    function renderWeapon() {
        weaponPanelEl.innerHTML = '';
        const slot = document.createElement('div');
        slot.className = 'sc-weapon-slot';
        if (!weapon) {
            slot.innerHTML = `
                <span class="sc-weapon-empty" aria-hidden="true">♦</span>
                <span class="sc-weapon-info">
                    <span class="sc-weapon-name">No weapon</span>
                    <span class="sc-weapon-rule">Monsters hurt you fully. Equip a ♦ card to fight back.</span>
                </span>`;
        } else {
            let rule;
            rule = weapon.lastKill === null
                ? 'Fresh — can fight any monster.'
                : `Last kill ${weapon.lastKill} — can fight ${weapon.lastKill} or less.`;
            const shown = weapon.kills.slice(-7);
            const more = weapon.kills.length - shown.length;
            const killsHtml = weapon.kills.length
                ? `<span class="sc-kill-stack" role="img" aria-label="Killed with this weapon: ${weapon.kills.join(', ')}">${shown.map((v) => `<span class="sc-kill-mini">${v}</span>`).join('')}${more > 0 ? `<span class="sc-kill-more">+${more}</span>` : ''}</span>`
                : '';
            slot.innerHTML = `
                <span class="sc-weapon-card${weapon.red ? ' sc-card--red' : ''}" aria-hidden="true">${weapon.rank}${weapon.suit}</span>
                <span class="sc-weapon-info">
                    <span class="sc-weapon-name">${weaponName(weapon)}</span>
                    <span class="sc-weapon-rule">${rule}</span>
                    ${killsHtml}
                </span>`;
        }
        weaponPanelEl.appendChild(slot);
    }

    function renderAll() {
        renderHUD();
        renderPiles();
        renderWeapon();
        renderRoom();
    }

    // ---------- juice: flying ghosts, floats, shake ----------
    function animateGhost(fromEl, toEl, opts) {
        const o = opts || {};
        if (destroyed || reducedMotion() || !fromEl || !toEl) return;
        const from = fromEl.getBoundingClientRect();
        const to = toEl.getBoundingClientRect();
        if (from.width === 0) return;
        const ghost = fromEl.cloneNode(true);
        ghost.removeAttribute('data-uid');
        ghost.classList.add('sc-ghost');
        ghost.setAttribute('aria-hidden', 'true');
        ghost.tabIndex = -1;
        ghost.style.cssText = `position:fixed;left:${from.left}px;top:${from.top}px;width:${from.width}px;height:${from.height}px;margin:0;z-index:70;pointer-events:none;`;
        flyLayer.appendChild(ghost);
        const dx = (to.left + to.width / 2) - (from.left + from.width / 2);
        const dy = (to.top + to.height / 2) - (from.top + from.height / 2);
        const anim = ghost.animate([
            { transform: 'translate(0, 0) scale(1) rotate(0deg)', opacity: 1 },
            { transform: `translate(${dx}px, ${dy}px) scale(${o.scale || 0.5}) rotate(${o.spin || 8}deg)`, opacity: o.fadeout === false ? 1 : 0.7 }
        ], {
            duration: o.duration || 360,
            delay: o.delay || 0,
            easing: 'cubic-bezier(0.3, 0.6, 0.4, 1)',
            fill: o.delay ? 'backwards' : 'none'
        });
        activeAnims.add(anim);
        anim.onfinish = () => { activeAnims.delete(anim); ghost.remove(); };
        anim.oncancel = () => { activeAnims.delete(anim); ghost.remove(); };
    }

    function floatText(text, cls) {
        if (destroyed || reducedMotion()) return;
        const el = document.createElement('span');
        el.className = `sc-float ${cls}`;
        el.textContent = text;
        hpWrapEl.appendChild(el);
        const anim = el.animate([
            { transform: 'translate(-50%, 0)', opacity: 1 },
            { transform: 'translate(-50%, -36px)', opacity: 0 }
        ], { duration: 950, easing: 'ease-out' });
        activeAnims.add(anim);
        anim.onfinish = () => { activeAnims.delete(anim); el.remove(); };
    }

    function damageFx(amount) {
        floatText(`−${amount}`, 'sc-float--damage');
        if (reducedMotion()) return;
        hpFillEl.classList.remove('sc-flash');
        boardEl.classList.remove('sc-shake');
        void boardEl.offsetWidth; // restart the animations
        hpFillEl.classList.add('sc-flash');
        boardEl.classList.add('sc-shake');
        addTimeout(() => {
            hpFillEl.classList.remove('sc-flash');
            boardEl.classList.remove('sc-shake');
        }, 500);
    }

    // ---------- game flow ----------
    function weaponUsable(card) {
        return weapon !== null && (weapon.lastKill === null || card.value <= weapon.lastKill);
    }

    function removeCardFromRoom(card) {
        const idx = roomCards.indexOf(card);
        if (idx !== -1) roomCards.splice(idx, 1);
    }

    function dealIntoRoom() {
        roomCount++;
        while (roomCards.length < ROOM_SIZE && deck.length > 0) {
            const card = deck.pop();
            roomCards.push(card);
            pendingDeals.add(card.uid);
        }
        // A full room resolves 3 of 4; a short room (dungeon ran dry) resolves entirely.
        roomTarget = roomCards.length >= ROOM_SIZE ? ROOM_RESOLVE : roomCards.length;
        renderAll();
        sfx('deal');
        busy = true;
        const ms = reducedMotion() ? 0 : Math.max(0, roomCards.length - 1) * 85 + 450;
        if (ms === 0) {
            busy = false;
        } else {
            addTimeout(() => {
                busy = false;
                renderHUD();
            }, ms);
        }
        if (roomCards.length >= ROOM_SIZE) {
            setStatus(`Room ${roomCount}: resolve any 3 of the 4 cards.`);
        } else {
            setStatus(`The dungeon ran dry — resolve all ${roomCards.length} card${roomCards.length === 1 ? '' : 's'} in this room.`);
        }
    }

    function postResolve() {
        renderAll();
        if (hp <= 0) {
            endRun(false);
            return;
        }
        if (resolvedInRoom >= roomTarget) {
            // Room complete — whatever is left is the carryover into the next room.
            const carry = roomCards.slice();
            roomCards = [];
            resolvedInRoom = 0;
            potionUsed = false;
            avoidedLast = false;
            if (deck.length === 0 && carry.length === 0) {
                renderAll();
                endRun(true);
                return;
            }
            roomCards = carry;
            dealIntoRoom();
        }
    }

    function onCardClick(card) {
        if (phase !== 'playing' || busy) return;
        ensureAudio();
        if (card.type === 'monster') {
            if (weaponUsable(card)) {
                openFightMenu(card);
            } else {
                resolveMonsterBare(card);
            }
        } else if (card.type === 'weapon') {
            resolveWeapon(card);
        } else {
            resolvePotion(card);
        }
    }

    function resolveMonsterBare(card) {
        const el = roomRowEl.querySelector(`[data-uid="${card.uid}"]`);
        removeCardFromRoom(card);
        discard.push(card);
        lastResolved = card;
        resolvedInRoom++;
        hp -= card.value;
        sfx('hurt', card.value);
        animateGhost(el, discardPileEl, { scale: 0.5, spin: -12 });
        damageFx(card.value);
        setStatus(`Fought the ${cardLabel(card)} barehanded — took ${card.value} damage.`);
        postResolve();
    }

    function resolveMonsterWith(card) {
        const el = roomRowEl.querySelector(`[data-uid="${card.uid}"]`);
        const dmg = Math.max(0, card.value - weapon.value);
        removeCardFromRoom(card);
        weapon.lastKill = card.value;
        weapon.kills.push(card.value);
        lastResolved = card;
        resolvedInRoom++;
        hp -= dmg;
        // The slain monster lands on the weapon's kill-stack, not the discard pile.
        animateGhost(el, weaponPanelEl, { scale: 0.35, spin: 14 });
        if (dmg > 0) {
            sfx('clang');
            addTimeout(() => sfx('hurt', dmg), 90);
            damageFx(dmg);
            setStatus(`${weaponName(weapon)} crushed the ${cardLabel(card)} — took ${dmg} damage.`);
        } else {
            sfx('block');
            setStatus(`${weaponName(weapon)} blocked the ${cardLabel(card)} completely!`);
        }
        postResolve();
    }

    function resolveWeapon(card) {
        const el = roomRowEl.querySelector(`[data-uid="${card.uid}"]`);
        removeCardFromRoom(card);
        if (weapon) discard.push(weapon); // old weapon and its kill-stack are discarded
        weapon = { ...card, lastKill: null, kills: [] };
        lastResolved = card;
        resolvedInRoom++;
        sfx('equip');
        animateGhost(el, weaponPanelEl, { scale: 0.4, spin: 8, fadeout: false });
        setStatus(`Equipped the ${weaponName(weapon)} — fresh, it can fight any monster.`);
        postResolve();
    }

    function resolvePotion(card) {
        const el = roomRowEl.querySelector(`[data-uid="${card.uid}"]`);
        removeCardFromRoom(card);
        discard.push(card);
        lastResolved = card;
        resolvedInRoom++;
        if (!potionUsed) {
            potionUsed = true;
            const heal = Math.min(card.value, MAX_HP - hp);
            hp += heal;
            sfx('potion');
            animateGhost(el, hpWrapEl, { scale: 0.2, spin: -20 });
            if (heal > 0) {
                floatText(`+${heal} HP`, 'sc-float--heal');
                setStatus(`Drank the ${cardLabel(card)} — healed ${heal} HP.`);
            } else {
                setStatus(`Drank the ${cardLabel(card)} — already at full health.`);
            }
        } else {
            animateGhost(el, discardPileEl, { scale: 0.45, spin: 10 });
            setStatus(`The ${cardLabel(card)} is wasted — this room's potion is already used.`);
        }
        postResolve();
    }

    function avoidRoom() {
        if (phase !== 'playing' || busy || avoidedLast || roomCards.length === 0) return;
        ensureAudio();
        // Capture ghosts while the cards are still in the DOM, then sweep them
        // to the bottom of the dungeon and deal a fresh room.
        roomCards.forEach((card, i) => {
            const el = roomRowEl.querySelector(`[data-uid="${card.uid}"]`);
            if (el) animateGhost(el, deckPileEl, { scale: 0.35, spin: -14, duration: 320, delay: i * 55 });
        });
        deck.unshift(...roomCards);
        roomCards = [];
        resolvedInRoom = 0;
        potionUsed = false;
        avoidedLast = true;
        sfx('avoid');
        dealIntoRoom();
        setStatus('You slipped past the room. No avoiding the next one — resolve a card.');
    }

    // ---------- win / lose / scoring ----------
    function endRun(won) {
        phase = 'over';
        busy = false;
        let score;
        let breakdown = '';
        if (won) {
            score = hp;
            if (hp === MAX_HP && lastResolved && lastResolved.type === 'potion') {
                score += lastResolved.value;
                breakdown = `Potion bonus +${lastResolved.value} — finished the dungeon at full health.`;
            }
            sfx('win');
            setStatus('The dungeon is clear. You survived!');
        } else {
            let monsterSum = 0;
            for (const c of deck) if (c.type === 'monster') monsterSum += c.value;
            for (const c of roomCards) if (c.type === 'monster') monsterSum += c.value;
            score = hp - monsterSum;
            breakdown = `${hp} HP − ${monsterSum} in unresolved monsters still in the dungeon.`;
            sfx('lose');
            setStatus('You have been slain…');
        }
        renderAll();
        showEndModal(won, score, breakdown);
    }

    // ---------- high scores ----------
    function getScores() {
        try {
            return JSON.parse(localStorage.getItem(HIGHSCORE_KEY) || '[]');
        } catch (err) {
            return [];
        }
    }

    function saveHighScore(initials, runScore) {
        const scores = getScores();
        scores.push({ initials, score: runScore, date: new Date().toLocaleDateString() });
        scores.sort((a, b) => b.score - a.score);
        localStorage.setItem(HIGHSCORE_KEY, JSON.stringify(scores.slice(0, 5)));
    }

    function renderLeaderboard() {
        const scores = getScores();
        if (scores.length === 0) {
            return '<li class="empty">No scores yet…</li>';
        }
        return scores.map((s, i) =>
            `<li><span><span class="rank">${i + 1}.</span><span class="initials">${escapeHtml(s.initials)}</span></span><span class="entry-score">${escapeHtml(s.score)}</span></li>`
        ).join('');
    }

    // ---------- overlays ----------
    let startOverlay = null;
    let rulesOverlay = null;
    let fightOverlay = null;

    function showStart() {
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay';
        overlay.innerHTML = `
            <div class="modal" role="dialog" aria-modal="true" aria-labelledby="sc-start-title">
                <h2 id="sc-start-title">🃏 Scoundrel</h2>
                <p class="sc-start-sub">A solitaire dungeon crawl. Clear the 44-card dungeon with your 20 HP — or die trying.</p>
                <ul class="sc-start-rules">
                    <li>Rooms hold 4 cards — resolve any 3; one carries over.</li>
                    <li>♠♣ monsters hit · ♦ weapons block (and degrade) · ♥ potions heal — one per room.</li>
                    <li>Avoid a room? Fine — but never twice in a row.</li>
                </ul>
                <div class="modal-actions">
                    <button type="button" id="sc-start-btn" class="btn btn-primary">Start Run</button>
                    <button type="button" id="sc-start-sound" class="btn btn-ghost">${muted ? '🔇 Sound: Off' : '🔊 Sound: On'}</button>
                </div>
            </div>`;
        container.appendChild(overlay);
        startOverlay = overlay;
        overlay.querySelector('#sc-start-btn').addEventListener('click', () => {
            ensureAudio();
            sfx('click');
            startRun();
        });
        overlay.querySelector('#sc-start-sound').addEventListener('click', (e) => {
            toggleMute();
            e.currentTarget.textContent = muted ? '🔇 Sound: Off' : '🔊 Sound: On';
        });
        overlay.querySelector('#sc-start-btn').focus();
    }

    function closeStartOverlay() {
        if (!startOverlay) return;
        startOverlay.remove();
        startOverlay = null;
    }

    function showRules() {
        if (rulesOverlay) return;
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay';
        overlay.innerHTML = `
            <div class="modal sc-rules-modal" role="dialog" aria-modal="true" aria-labelledby="sc-rules-title">
                <h2 id="sc-rules-title">How to Play</h2>
                <div class="sc-rules-body">
                    <p><strong>The dungeon</strong> is a 44-card deck. Rooms hold 4 cards: resolve any 3, and the leftover carries over. When the dungeon runs dry, a short room must be resolved entirely.</p>
                    <p><strong>♠ ♣ Monsters</strong> hit for their card value (A = 14). Fight barehanded, or with a weapon.</p>
                    <p><strong>♦ Weapons (2–10)</strong> equip automatically and block damage up to their value. After a kill, a weapon can only fight monsters <em>equal to or lower</em> than that kill. A weapon that cannot fight simply stays equipped.</p>
                    <p><strong>♥ Potions (2–10)</strong> heal their value, capped at 20 HP — but only the first potion resolved each room works.</p>
                    <p><strong>🌀 Avoid</strong> sweeps the whole room to the bottom of the dungeon and deals a fresh one — but never two rooms in a row.</p>
                    <p><strong>Survive</strong> the whole deck with HP above 0. Score = remaining HP, plus the last potion's value if you finish at 20. Die, and your score is your HP minus every unresolved monster left in the dungeon.</p>
                </div>
                <div class="modal-actions">
                    <button type="button" id="sc-rules-close" class="btn btn-primary">Got it</button>
                </div>
            </div>`;
        container.appendChild(overlay);
        rulesOverlay = overlay;
        sfx('click');
        overlay.querySelector('#sc-rules-close').addEventListener('click', closeRules);
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) closeRules();
        });
        overlay.querySelector('#sc-rules-close').focus();
    }

    function closeRules() {
        if (!rulesOverlay) return;
        rulesOverlay.remove();
        rulesOverlay = null;
    }

    function openFightMenu(card) {
        const dmg = Math.max(0, card.value - weapon.value);
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay';
        overlay.innerHTML = `
            <div class="modal sc-fight-modal" role="dialog" aria-modal="true" aria-labelledby="sc-fight-title">
                <h2 id="sc-fight-title">Fight the ${cardLabel(card)}</h2>
                <p class="sc-fight-hits">It hits for <strong>${card.value}</strong>.</p>
                <div class="sc-fight-options">
                    <button type="button" id="sc-fight-weapon" class="btn btn-primary">
                        ${weaponName(weapon)} — take ${dmg} damage
                    </button>
                    <button type="button" id="sc-fight-bare" class="btn btn-ghost">
                        Barehanded — take ${card.value} damage
                    </button>
                    <button type="button" id="sc-fight-cancel" class="btn btn-ghost">Cancel</button>
                </div>
            </div>`;
        container.appendChild(overlay);
        fightOverlay = overlay;
        sfx('click');
        overlay.querySelector('#sc-fight-weapon').addEventListener('click', () => {
            closeFightMenu();
            resolveMonsterWith(card);
        });
        overlay.querySelector('#sc-fight-bare').addEventListener('click', () => {
            closeFightMenu();
            resolveMonsterBare(card);
        });
        overlay.querySelector('#sc-fight-cancel').addEventListener('click', () => {
            closeFightMenu();
            setStatus('You step back from the fight.');
        });
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) closeFightMenu();
        });
        overlay.querySelector('#sc-fight-weapon').focus();
    }

    function closeFightMenu() {
        if (!fightOverlay) return;
        fightOverlay.remove();
        fightOverlay = null;
    }

    function showEndModal(won, score, breakdown) {
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay';
        overlay.innerHTML = `
            <div class="modal" role="dialog" aria-modal="true" aria-labelledby="sc-modal-title">
                <h2 id="sc-modal-title">${won ? '🏆 You Survived!' : '💀 Slain'}</h2>
                <p class="final-score">Final score: <strong>${score}</strong></p>
                ${breakdown ? `<p class="sc-breakdown">${escapeHtml(breakdown)}</p>` : ''}
                <ol class="leaderboard" id="sc-leaderboard" aria-live="polite">${renderLeaderboard()}</ol>
                <form id="sc-initials-form" class="initials-form" autocomplete="off">
                    <label for="sc-initials">Your Initials</label>
                    <input id="sc-initials" name="initials" maxlength="3" placeholder="ALX" spellcheck="false" autocomplete="off" autocapitalize="characters">
                </form>
                <div class="modal-actions">
                    <button type="submit" form="sc-initials-form" id="sc-save" class="btn btn-primary">Save Score</button>
                    <button type="button" id="sc-again" class="btn btn-ghost">Play Again</button>
                    <button type="button" id="sc-home" class="btn btn-ghost">Home</button>
                </div>
            </div>`;
        container.appendChild(overlay);

        const form = overlay.querySelector('#sc-initials-form');
        const input = overlay.querySelector('#sc-initials');
        const saveBtn = overlay.querySelector('#sc-save');
        const againBtn = overlay.querySelector('#sc-again');
        let saved = false;

        // Restrict initials to 1–3 capital letters
        input.addEventListener('input', () => {
            const cleaned = input.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
            if (cleaned !== input.value) input.value = cleaned;
        });

        if (score > 0) {
            form.addEventListener('submit', (e) => {
                e.preventDefault();
                if (saved) return;
                saved = true;
                const initials = (input.value.trim().toUpperCase() || '???').slice(0, 3);
                saveHighScore(initials, score);
                overlay.querySelector('#sc-leaderboard').innerHTML = renderLeaderboard();
                saveBtn.textContent = 'Saved ✓';
                saveBtn.disabled = true;
                input.disabled = true;
            });
            input.focus();
        } else {
            // Negative score (death): skip the record entry entirely
            form.remove();
            saveBtn.remove();
            againBtn.focus();
        }

        againBtn.addEventListener('click', () => {
            overlay.remove();
            sfx('click');
            startRun();
        });
        overlay.querySelector('#sc-home').addEventListener('click', () => {
            window.dispatchEvent(new CustomEvent('hub:home'));
        });
    }

    // ---------- run control ----------
    function startRun() {
        clearTimers();
        deck = buildDeck();
        roomCards = [];
        discard = [];
        hp = MAX_HP;
        weapon = null;
        potionUsed = false;
        avoidedLast = false;
        roomCount = 0;
        resolvedInRoom = 0;
        roomTarget = 0;
        lastResolved = null;
        pendingDeals.clear();
        phase = 'playing';
        busy = false;
        closeStartOverlay();
        dealIntoRoom();
    }

    // ---------- keyboard ----------
    function onKey(e) {
        if (destroyed) return;
        if (e.key === 'Escape') {
            if (fightOverlay) {
                e.preventDefault();
                closeFightMenu();
            } else if (rulesOverlay) {
                e.preventDefault();
                closeRules();
            }
            return;
        }
        if (phase !== 'playing' || busy) return;
        if (fightOverlay || rulesOverlay || startOverlay) return;
        switch (e.key) {
            case '1':
            case '2':
            case '3':
            case '4': {
                const idx = Number(e.key) - 1;
                if (roomCards[idx]) {
                    e.preventDefault();
                    onCardClick(roomCards[idx]);
                }
                break;
            }
            case 'a':
            case 'A':
                e.preventDefault();
                avoidRoom();
                break;
            case 'm':
            case 'M':
                e.preventDefault();
                toggleMute();
                break;
        }
    }
    window.addEventListener('keydown', onKey);

    // ---------- wire controls ----------
    rulesBtn.addEventListener('click', () => {
        ensureAudio();
        showRules();
    });
    soundBtn.addEventListener('click', toggleMute);
    avoidBtn.addEventListener('click', () => {
        ensureAudio();
        avoidRoom();
    });

    // ---------- boot ----------
    if (muted) {
        soundBtn.textContent = '🔇';
        soundBtn.setAttribute('aria-label', 'Unmute sound');
        soundBtn.setAttribute('aria-pressed', 'true');
    }
    renderAll();
    showStart();

    return {
        destroy() {
            destroyed = true;
            clearTimers();
            activeAnims.forEach((a) => {
                try {
                    a.cancel();
                } catch (err) {
                    // already finished — nothing to cancel
                }
            });
            activeAnims.clear();
            window.removeEventListener('keydown', onKey);
            if (audioCtx) {
                try {
                    audioCtx.close();
                } catch (err) {
                    // context already closed
                }
                audioCtx = null;
            }
        }
    };
}