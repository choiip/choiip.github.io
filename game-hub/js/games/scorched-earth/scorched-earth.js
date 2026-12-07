export function init(container) {
    // =====================================================================
    // SCORCHED EARTH — modern remake of the classic artillery duel.
    // Rules source of truth: design/scorched-earth-prd.md
    //
    // Turn-based tank duel across destructible procedural terrain: aim by
    // angle/power under shifting wind, spend the cash your damage earns on
    // ever more ridiculous weapons. Fixed-timestep logic on setInterval,
    // rAF rendering with projectile interpolation. Canvas art + synthesized
    // audio only — no assets. Duel Run mode is the scored leaderboard mode.
    // =====================================================================

    const STORAGE_KEY = 'scorched-earth_highscores';

    // ---------- field & tuning ----------
    const W = 960;
    const H = 600;
    const DPR = Math.min(2, window.devicePixelRatio || 1);
    const TICK_MS = 1000 / 60;
    const DT = TICK_MS / 1000;
    const GRAV = 980;               // px/s²
    const COLW = 3;
    const COLS = Math.floor(W / COLW) + 1;
    const WIND_MAX = 150;           // px/s² horizontal
    const TURN_S = 30;
    const RESERVE = 300;            // never squeeze below the cheapest shell
    const MAX_HP = 100;
    const MOVE_PER_TURN = 60;
    const MOVE_STEP = 20;
    const SLOPE_MAX = 0.85;         // angle of repose (rise/run per column)
    const START_CASH_DUEL = 15000;
    const START_CASH_RUN = 12000;

    // ---------- weapon catalog (PRD §4) ----------
    const WEAPONS = [
        { id: 'cannon', name: 'Cannon', glyph: '💥', cost: 300, speed: 1000, dmg: 42, R: 62, crater: 24, color: '#ffd27a', desc: 'The reliable 6-shooter. Earn what you deal.' },
        { id: 'heavy', name: 'Heavy Cannon', glyph: '🧨', cost: 900, speed: 1060, dmg: 56, R: 74, crater: 32, color: '#ffb15c', desc: 'Bigger boom, bigger bill.' },
        { id: 'mortar', name: 'Long Tom', glyph: '🌠', cost: 700, speed: 800, dmg: 46, R: 66, crater: 27, color: '#ffd27a', desc: 'Slow lofter. Clears hilltop cowards.' },
        { id: 'rubber', name: 'Rubber Ball', glyph: '🔴', cost: 1100, speed: 960, dmg: 42, R: 62, crater: 24, color: '#f87171', bounce: true, fuse: 4.3, desc: 'Bounces. Fuse. Friendly fire included.' },
        { id: 'cluster', name: 'Cluster Bomb', glyph: '🎇', cost: 2400, speed: 920, dmg: 17, R: 40, crater: 13, color: '#fbbf24', cluster: 7, desc: 'Splits at apex into 7 angry bomblets.' },
        { id: 'missile', name: 'Smart Missile', glyph: '🚀', cost: 3200, speed: 900, dmg: 52, R: 62, crater: 25, color: '#67e8f9', homing: true, desc: 'Steers hard for 3.2 s. Then not.' },
        { id: 'napalm', name: 'Napalm', glyph: '🔥', cost: 1900, speed: 780, dmg: 10, R: 34, crater: 9, color: '#fb7185', napalm: true, desc: 'Small splash, mean burning patch.' },
        { id: 'rail', name: 'Rail Gun', glyph: '⚡', cost: 2600, speed: 2600, dmg: 55, R: 34, crater: 12, color: '#a5b4fc', rail: true, desc: 'Hypervelocity penetrator. Flat shot.' },
        { id: 'airstrike', name: 'Air Strike', glyph: '✈️', cost: 6000, speed: 0, dmg: 26, R: 52, crater: 20, color: '#94a3b8', plane: 4, desc: 'A jet scatters 4 bombs around the foe.' },
        { id: 'bigone', name: 'The Big One', glyph: '🌋', cost: 18000, speed: 860, dmg: 130, R: 150, crater: 95, color: '#fde047', big: true, desc: 'Map reshaper. Bring a helmet.' }
    ];
    const CANNON = WEAPONS[0];

    // ---------- foes & AI (PRD §5) ----------
    const FOE_NAMES = ['Private Dirtbag', 'Captain Ricochet', 'Major Boom', 'General Kaboom',
        'Baron Von Blast', 'Doctor Doomsday', 'Chrome Overlord', 'The Compiler'];
    const LEVELS = {
        rookie: { name: 'Rookie', angErr: 7, powErr: 7, think: [1.1, 1.9], smart: 0.12, shieldP: 0.10 },
        tactician: { name: 'Tactician', angErr: 3.5, powErr: 3.5, think: [1.0, 1.6], smart: 0.45, shieldP: 0.25 },
        ace: { name: 'Ace', angErr: 1.6, powErr: 1.6, think: [0.8, 1.3], smart: 0.75, shieldP: 0.40 }
    };
    function runLevel(round) {          // rounds are 1-based
        const t = Math.min(1, (round - 1) / 7);
        return {
            name: 'Run', angErr: 7 - 5.8 * t, powErr: 7 - 5.8 * t,
            think: [1.5 - 0.7 * t, 2.2 - 0.9 * t], smart: 0.10 + 0.75 * t, shieldP: 0.05 + 0.4 * t
        };
    }
    function foeName(round) {
        if (round <= FOE_NAMES.length) return FOE_NAMES[round - 1];
        return 'Grandmaster ' + (round - FOE_NAMES.length + 1);
    }

    // ---------- helpers ----------
    const rand = (lo, hi) => lo + Math.random() * (hi - lo);
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const lerp = (a, b, k) => a + (b - a) * k;

    function hash1(n) {
        const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
        return s - Math.floor(s);
    }
    function noise1(x) {
        const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
        return hash1(i) * (1 - u) + hash1(i + 1) * u;
    }
    function fbm1(x, oct) {
        let v = 0, a = 0.5, sum = 0;
        for (let o = 0; o < oct; o++) { v += a * noise1(x); sum += a; x *= 2.13; a *= 0.5; }
        return v / sum;
    }
    function hexA(hex, a) {
        const n = parseInt(hex.slice(1), 16);
        return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
    }
    function comma(n) { return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '\u2009'); }
    function escapeHtml(value) {
        return String(value).replace(/[&<>"']/g, (ch) => (
            { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
        ));
    }
    function getScores() {
        try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); } catch (e) { return []; }
    }
    function saveHighScore(initials, sc) {
        const scores = getScores();
        scores.push({ initials, score: sc, date: new Date().toISOString().slice(0, 10) });
        scores.sort((a, b) => b.score - a.score);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(scores.slice(0, 5)));
    }
    function renderLeaderboard() {
        const scores = getScores();
        if (!scores.length) return '<li class="empty">No scores yet…</li>';
        return scores
            .map((s, i) =>
                `<li><span><span class="rank">${i + 1}.</span><span class="initials">${escapeHtml(s.initials)}</span></span><span class="entry-score">${s.score}</span></li>`
            )
            .join('');
    }

    // ---------- lifecycle scaffolding ----------
    let destroyed = false;
    let rafId = 0;
    let tickId = 0;
    const timers = new Set();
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

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const reduced = () => prefersReducedMotion.matches;

    // ---------- audio (oscillators + one shared noise buffer) ----------
    let audioCtx = null;
    let noiseBuf = null;

    function getAudio() {
        if (!audioCtx) {
            const AC = window.AudioContext || window.webkitAudioContext;
            if (!AC) return null;
            audioCtx = new AC();
        }
        if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => { /* needs a gesture */ });
        return audioCtx;
    }
    function noiseSource(ac) {
        if (!noiseBuf) {
            noiseBuf = ac.createBuffer(1, ac.sampleRate * 1.2, ac.sampleRate);
            const d = noiseBuf.getChannelData(0);
            for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        }
        const src = ac.createBufferSource();
        src.buffer = noiseBuf;
        src.loop = true;
        return src;
    }
    function tone(freq, dur, type, vol, when, slideTo) {
        const ac = getAudio();
        if (!ac || ac.state !== 'running') return;
        const t0 = ac.currentTime + (when || 0);
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = type || 'triangle';
        osc.frequency.setValueAtTime(Math.max(20, freq), t0);
        if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(vol || 0.06, t0 + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        osc.connect(gain).connect(ac.destination);
        osc.start(t0);
        osc.stop(t0 + dur + 0.05);
    }
    function noiseHit(dur, vol, fFrom, fTo, when) {
        const ac = getAudio();
        if (!ac || ac.state !== 'running') return;
        const t0 = ac.currentTime + (when || 0);
        const src = noiseSource(ac);
        const filt = ac.createBiquadFilter();
        filt.type = 'lowpass';
        filt.frequency.setValueAtTime(fFrom, t0);
        filt.frequency.exponentialRampToValueAtTime(Math.max(30, fTo), t0 + dur);
        const gain = ac.createGain();
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        src.connect(filt).connect(gain).connect(ac.destination);
        src.start(t0);
        src.stop(t0 + dur + 0.05);
    }
    function sfx(name, size) {
        switch (name) {
            case 'click': tone(680, 0.05, 'triangle', 0.05); break;
            case 'select': tone(520, 0.07, 'triangle', 0.06, 0, 760); break;
            case 'invalid': tone(130, 0.12, 'sawtooth', 0.06); break;
            case 'chime': tone(660, 0.09, 'sine', 0.05); tone(990, 0.12, 'sine', 0.05, 0.09); break;
            case 'zap': tone(1400, 0.16, 'square', 0.05, 0, 300); noiseHit(0.1, 0.05, 4000, 800); break;
            case 'bounce': tone(300, 0.08, 'triangle', 0.06, 0, 150); break;
            case 'whistle': tone(1900, 0.7, 'sawtooth', 0.028, 0, 260); break;
            case 'nuke':
                noiseHit(1.8, 0.4, 900, 40); tone(70, 1.6, 'sine', 0.22, 0, 24);
                noiseHit(0.5, 0.22, 5000, 200, 0.15); break;
            case 'win': [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.24, 'triangle', 0.07, i * 0.12)); break;
            case 'lose': [392, 330, 262, 196].forEach((f, i) => tone(f, 0.3, 'sine', 0.08, i * 0.15)); break;
            case 'blast':
                noiseHit(0.45 + size * 0.3, 0.16 + size * 0.14, 3200, 90);
                tone(120 - size * 30, 0.35 + size * 0.2, 'sine', 0.1 + size * 0.06, 0, 30);
                break;
            case 'pop': tone(700, 0.08, 'square', 0.05, 0, 220); break;
        }
    }
    function sfxFire(w) {
        if (w.id === 'rail') { tone(1800, 0.22, 'sawtooth', 0.07, 0, 140); noiseHit(0.16, 0.08, 6000, 600); return; }
        if (w.id === 'mortar') { noiseHit(0.24, 0.12, 500, 60); tone(90, 0.3, 'sine', 0.12, 0, 40); return; }
        if (w.id === 'missile') { noiseHit(0.5, 0.09, 900, 3200); return; }
        if (w.id === 'airstrike') { noiseHit(0.4, 0.08, 400, 900); return; }
        const big = w.big ? 1 : 0;
        noiseHit(0.16 + big * 0.2, 0.14 + big * 0.12, 1600, 180);
        tone(150 - big * 50, 0.18, 'square', 0.09 + big * 0.08, 0, 50);
    }

    // ---------- DOM ----------
    const scoreDisplay = document.createElement('div');
    scoreDisplay.className = 'score-display';

    const canvas = document.createElement('canvas');
    canvas.width = W * DPR;
    canvas.height = H * DPR;
    canvas.className = 'game-canvas';
    canvas.style.width = W + 'px';
    canvas.style.touchAction = 'none';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'Scorched Earth: a turn-based artillery duel between two tanks on destructible terrain. Drag from your tank to aim and release to fire, or use arrow keys and space.');

    const controls = document.createElement('div');
    controls.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;justify-content:center;align-items:stretch;margin-top:10px;max-width:' + W + 'px;';

    const weapBtns = WEAPONS.map((w, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('aria-label', `${w.name} — $${w.cost}. ${w.desc}`);
        b.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:1px;width:76px;padding:5px 4px;background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-sm);color:var(--text-primary);font:inherit;font-size:0.68rem;cursor:pointer;touch-action:manipulation;';
        const g = document.createElement('span');
        g.style.cssText = 'font-size:1.15rem;line-height:1.1;';
        g.textContent = w.glyph;
        const n = document.createElement('span');
        n.style.cssText = 'font-weight:600;line-height:1.1;white-space:nowrap;';
        n.textContent = w.name;
        const c = document.createElement('span');
        c.style.cssText = 'color:var(--text-secondary);line-height:1.1;';
        c.textContent = '$' + w.cost;
        b.append(g, n, c);
        b.addEventListener('click', () => selectWeapon(i));
        controls.appendChild(b);
        return b;
    });

    function actionBtn(label, aria, onClick) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn btn-ghost';
        b.style.cssText += 'padding:0.5rem 0.9rem;font-size:0.85rem;touch-action:manipulation;';
        b.setAttribute('aria-label', aria);
        b.textContent = label;
        b.addEventListener('click', onClick);
        controls.appendChild(b);
        return b;
    }
    const moveLBtn = actionBtn('◀ Move', 'Move tank left', () => attemptMove(-1));
    const moveRBtn = actionBtn('Move ▶', 'Move tank right', () => attemptMove(1));
    const shieldBtn = actionBtn('🛡 Shield', 'Toggle shield for this turn', () => toggleShield());
    shieldBtn.setAttribute('aria-pressed', 'false');
    const fireBtn = document.createElement('button');
    fireBtn.type = 'button';
    fireBtn.className = 'btn btn-primary';
    fireBtn.style.cssText += 'padding:0.5rem 1.3rem;font-size:0.9rem;touch-action:manipulation;';
    fireBtn.setAttribute('aria-label', 'Fire weapon');
    fireBtn.textContent = 'FIRE';
    fireBtn.addEventListener('click', () => humanFire());
    controls.appendChild(fireBtn);

    const logStrip = document.createElement('div');
    logStrip.setAttribute('aria-live', 'polite');
    logStrip.style.cssText = 'margin-top:8px;min-height:1.4em;color:var(--text-secondary);font-size:0.9rem;font-variant-numeric:tabular-nums;';

    const touchHint = document.createElement('p');
    touchHint.className = 'touch-hint';
    touchHint.textContent = 'Drag on the battlefield to aim — release to fire. Pick weapons below.';

    container.append(scoreDisplay, canvas, controls, logStrip, touchHint);
    const ctx = canvas.getContext('2d');

    let logText = '';
    function setLog(msg) {
        logText = msg;
        logStrip.textContent = msg;
    }
    function syncScore() {
        let txt;
        if (mode === 'run') txt = `DUEL RUN · ROUND ${roundIdx} vs ${foeName(roundIdx)} · SCORE ${comma(score)} · BEST ${comma(best)}`;
        else if (mode === 'single') txt = `SINGLE DUEL — ${level.name.toUpperCase()} · fun runs do not rank`;
        else if (mode === 'hotseat') txt = '2-PLAYER DUEL · pass the keyboard';
        else txt = 'SCORCHED EARTH · classic artillery, modern boom';
        scoreDisplay.textContent = txt;
    }
    function humanCurrent() {
        return state === 'aim' && players[current] && !players[current].isCPU;
    }
    function syncControls() {
        const p = players[current];
        const live = state === 'aim' && p && !p.isCPU && p.alive;
        weapBtns.forEach((b, i) => {
            const w = WEAPONS[i];
            const selected = !!(p && p.weapon === w);
            b.style.borderColor = selected ? 'var(--accent)' : 'var(--border)';
            b.style.boxShadow = selected ? '0 0 0 1px var(--accent), 0 4px 14px -6px var(--accent)' : 'none';
            b.style.opacity = (p && p.cash >= w.cost) ? '1' : '0.45';
            b.disabled = !live || !p || p.cash < w.cost;
        });
        [moveLBtn, moveRBtn].forEach((b) => { b.disabled = !live || !p || p.moveLeft < MOVE_STEP; });
        shieldBtn.disabled = !live || !p;
        shieldBtn.textContent = p && p.shieldOn ? '🛡 Shield ON' : '🛡 Shield';
        shieldBtn.setAttribute('aria-pressed', p && p.shieldOn ? 'true' : 'false');
        fireBtn.disabled = !live;
        fireBtn.textContent = p ? `FIRE −$${p.weapon.cost}` : 'FIRE';
    }

    // ---------- world state ----------
    let mode = 'menu';               // menu | run | single | hotseat
    let state = 'menu';              // menu | aim | fire | between | over
    let roundIdx = 1;
    let level = LEVELS.rookie;
    let selectedLevel = 'rookie';    // 'vs X' choice on the start overlay
    let endOverlay = null;
    let score = 0;
    let best = getScores().reduce((m, s) => Math.max(m, s.score), 0);
    let players = [];
    let current = 0;
    let wind = 0;
    let turnLeft = TURN_S;
    let settleT = 0;
    let pending = 0;
    let turnsBattle = 0;
    let aiTimer = 0;
    let aiPlan = null;
    let shakeAmp = 0;
    let flash = 0;
    let banner = null;               // {text, sub, t}
    let menuBoomT = 1.2;

    const projs = [];
    const parts = [];
    const texts = [];
    const zones = [];
    const decals = [];
    const emitters = [];
    let plane = null;

    function mkPlayer(idx, x) {
        return {
            idx, x, y: 0, vy: 0, hp: MAX_HP, alive: true,
            cash: idx === 0 ? START_CASH_DUEL : START_CASH_DUEL,
            weapon: CANNON, aim: idx === 0 ? 45 : 135, power: 55,
            moveLeft: MOVE_PER_TURN, shieldOn: false, shieldMeter: 0,
            recoil: 0, isCPU: false, dmgBattle: 0, shots: 0, smokeT: 0,
            short: idx === 0 ? 'P1' : 'P2'
        };
    }
    const foeOf = (p) => players[1 - p.idx];
    const centerOf = (t) => ({ x: t.x, y: t.y - 10 });

    // ---------- terrain ----------
    const terrBuf = document.createElement('canvas');
    terrBuf.width = W * DPR;
    terrBuf.height = H * DPR;
    const tctx = terrBuf.getContext('2d');
    const bgBuf = document.createElement('canvas');
    bgBuf.width = W * DPR;
    bgBuf.height = H * DPR;
    const bctx = bgBuf.getContext('2d');

    const speck = document.createElement('canvas');
    speck.width = speck.height = 96;
    (function () {
        const c = speck.getContext('2d');
        for (let i = 0; i < 2600; i++) {
            const v = Math.random();
            c.fillStyle = v > 0.5 ? 'rgba(255,235,200,0.05)' : 'rgba(0,0,0,0.09)';
            c.fillRect(Math.random() * 96, Math.random() * 96, 1.6, 1.6);
        }
    })();
    const speckPat = tctx.createPattern(speck, 'repeat');

    const terr = { h: new Float32Array(COLS), scorch: new Float32Array(COLS), seed: 1, trees: [] };
    let terrGrad = null;

    function heightAt(x) {
        const f = clamp(x, 0, W) / COLW;
        const i = clamp(Math.floor(f), 0, COLS - 2);
        return lerp(terr.h[i], terr.h[i + 1], f - i);
    }
    function normalAt(x) {
        const dx = 6;
        const nx = heightAt(x + dx) - heightAt(x - dx);
        const len = Math.hypot(nx, 2 * dx) || 1;
        return { x: nx / len, y: -2 * dx / len };     // points up
    }

    function genTerrain(padL, padR) {
        terr.seed = Math.random() * 1000;
        for (let i = 0; i < COLS; i++) {
            const x = i * COLW;
            const base = fbm1(i * 0.013 + terr.seed, 5);
            const detail = fbm1(i * 0.06 + terr.seed * 2, 3);
            const edge = 1 - Math.pow(Math.abs(x - W / 2) / (W / 2), 2) * 0.25;
            terr.h[i] = clamp(H * (0.34 + 0.42 * (1 - base)) * edge + (detail - 0.5) * 34, 130, H - 70);
            terr.scorch[i] = 0;
        }
        // flattened spawn pads
        [padL, padR].forEach((px) => {
            const ci = clamp(Math.round(px / COLW), 4, COLS - 5);
            const ph = terr.h[ci];
            for (let i = Math.max(0, ci - 24); i <= Math.min(COLS - 1, ci + 24); i++) {
                const w = 1 - Math.abs(i - ci) / 24;
                if (w > 0) terr.h[i] = lerp(terr.h[i], ph, Math.pow(w, 1.4));
            }
        });
        // trees on gentle slopes
        terr.trees = [];
        for (let x = 30; x < W - 30; x += 7) {
            if (Math.abs(x - padL) < 60 || Math.abs(x - padR) < 60) continue;
            if (Math.random() < 0.075 && Math.abs(heightAt(x + 6) - heightAt(x - 6)) < 5 && heightAt(x) < H - 90) {
                terr.trees.push({ x, y: heightAt(x), r: rand(6, 11), pine: Math.random() < 0.4, sway: rand(0, 6.28) });
                x += 26;
            }
        }
        terrGrad = tctx.createLinearGradient(0, 60, 0, H);
        terrGrad.addColorStop(0, '#7c5a3d');
        terrGrad.addColorStop(0.3, '#5d4230');
        terrGrad.addColorStop(0.65, '#463222');
        terrGrad.addColorStop(1, '#2c211a');
        bakeBackground();
        repaint(0, COLS - 1);
    }

    function surfacePath(c, i0, i1) {
        c.beginPath();
        c.moveTo(i0 * COLW - 4, H + 60);
        c.lineTo(i0 * COLW - 4, terr.h[i0]);
        for (let i = i0; i <= i1; i++) c.lineTo(i * COLW, terr.h[i]);
        c.lineTo(i1 * COLW + 4, terr.h[i1]);
        c.lineTo(i1 * COLW + 4, H + 60);
        c.closePath();
    }
    function repaint(i0, i1) {
        i0 = clamp(i0, 0, COLS - 1);
        i1 = clamp(i1, 0, COLS - 1);
        const c = tctx;
        c.setTransform(DPR, 0, 0, DPR, 0, 0);
        c.save();
        c.beginPath();
        c.rect(i0 * COLW - 1, 0, (i1 - i0 + 1) * COLW + 2, H);
        c.clip();
        c.clearRect(i0 * COLW - 1, 0, (i1 - i0 + 1) * COLW + 2, H + 60);
        c.save();
        surfacePath(c, i0, i1);
        c.clip();
        c.fillStyle = terrGrad || '#5d4230';
        c.fillRect(i0 * COLW - 2, 0, (i1 - i0 + 4) * COLW, H + 60);
        // strata bands + speckle
        for (let y = 140; y < H; y += 64) {
            c.fillStyle = 'rgba(0,0,0,0.08)';
            c.fillRect(i0 * COLW - 2, y + fbm1(y * 0.31 + terr.seed, 2) * 20, (i1 - i0 + 4) * COLW, 10);
        }
        c.globalAlpha = 0.7;
        c.fillStyle = speckPat || '#000';
        c.fillRect(i0 * COLW - 2, 0, (i1 - i0 + 4) * COLW, H + 60);
        c.globalAlpha = 1;
        // scorch decals: smooth strips hugging the surface
        let s0 = -1;
        for (let i = i0; i <= i1 + 1; i++) {
            const s = i <= i1 ? terr.scorch[i] : 0;
            if (s >= 0.02 && s0 < 0) s0 = i;
            if ((s < 0.02 || i > i1) && s0 >= 0) {
                const e = i - 1;
                c.beginPath();
                c.moveTo(s0 * COLW, terr.h[s0] - 2);
                for (let k = s0; k <= e; k++) c.lineTo(k * COLW, terr.h[k] - 2);
                c.lineTo(e * COLW, terr.h[e] + 46);
                for (let k = e; k >= s0; k--) c.lineTo(k * COLW, terr.h[k] + 46);
                c.closePath();
                c.fillStyle = 'rgba(16,10,7,0.32)';
                c.fill();
                c.beginPath();
                c.moveTo(s0 * COLW, terr.h[s0] - 2);
                for (let k = s0; k <= e; k++) c.lineTo(k * COLW, terr.h[k] - 2);
                c.lineTo(e * COLW, terr.h[e] + 7);
                for (let k = e; k >= s0; k--) c.lineTo(k * COLW, terr.h[k] + 7);
                c.closePath();
                c.fillStyle = 'rgba(12,8,5,0.38)';
                c.fill();
                s0 = -1;
            }
        }
        c.restore();
        // grass band along the surface
        c.lineJoin = 'round';
        c.beginPath();
        c.moveTo(i0 * COLW - 4, terr.h[i0]);
        for (let i = i0; i <= i1; i++) c.lineTo(i * COLW, terr.h[i]);
        c.lineTo(i1 * COLW + 4, terr.h[i1]);
        c.strokeStyle = '#39663c';
        c.lineWidth = 9;
        c.stroke();
        c.strokeStyle = '#55a04e';
        c.lineWidth = 4.5;
        c.stroke();
        c.strokeStyle = '#8fd470';
        c.lineWidth = 1.6;
        c.stroke();
        // fringe blades
        c.strokeStyle = '#67b95e';
        c.lineWidth = 1;
        c.beginPath();
        for (let i = i0; i <= i1; i += 2) {
            if (hash1(i * 3.7 + terr.seed) < 0.5) continue;
            const x = i * COLW, y = terr.h[i] - 4;
            c.moveTo(x, y);
            c.lineTo(x + (hash1(i * 1.3) - 0.5) * 4, y - 3 - hash1(i * 2.1) * 2.5);
        }
        c.stroke();
        c.restore();
    }

    function dig(cx, cy, r) {
        const i0 = Math.max(0, Math.floor((cx - r) / COLW));
        const i1 = Math.min(COLS - 1, Math.ceil((cx + r) / COLW));
        for (let i = i0; i <= i1; i++) {
            const dx = i * COLW - cx;
            if (Math.abs(dx) >= r) continue;
            const dy = Math.sqrt(r * r - dx * dx) * 0.82;
            const bot = Math.min(H - 6, cy + dy);
            if (terr.h[i] < bot) {
                terr.h[i] = bot;
                terr.scorch[i] = Math.max(terr.scorch[i], clamp(1 - Math.abs(dx) / r, 0, 1));
            }
        }
        relax(i0 - 6, i1 + 6);
        repaint(i0 - 16, i1 + 16);
        killTrees(cx, cy, r + 14);
    }
    function relax(i0, i1) {
        i0 = Math.max(0, i0);
        i1 = Math.min(COLS - 1, i1);
        const limit = COLW * SLOPE_MAX;
        for (let pass = 0; pass < 14; pass++) {
            let any = false;
            for (let i = i0; i < i1; i++) {
                const d = terr.h[i + 1] - terr.h[i];
                if (d > limit) {
                    const m = (d - limit) * 0.45;
                    terr.h[i] += m; terr.h[i + 1] -= m;
                    any = true;
                    if (m > 1.7 && !reduced() && Math.random() < 0.3) {
                        spawnPart('dust', i * COLW, Math.min(terr.h[i], terr.h[i + 1]) - 2, rand(-14, 14), rand(-12, 6), rand(0.5, 1), rand(2, 4), '#8b7355');
                    }
                } else if (d < -limit) {
                    const m = (-d - limit) * 0.45;
                    terr.h[i] -= m; terr.h[i + 1] += m;
                    any = true;
                    if (m > 1.7 && !reduced() && Math.random() < 0.3) {
                        spawnPart('dust', (i + 1) * COLW, Math.min(terr.h[i], terr.h[i + 1]) - 2, rand(-14, 14), rand(-12, 6), rand(0.5, 1), rand(2, 4), '#8b7355');
                    }
                }
            }
            if (!any) break;
        }
    }
    function killTrees(cx, cy, r) {
        for (let k = terr.trees.length - 1; k >= 0; k--) {
            const t = terr.trees[k];
            if (Math.hypot(t.x - cx, t.y - cy) < r) {
                if (!reduced()) {
                    for (let s = 0; s < 7; s++) {
                        spawnPart('spark', t.x, t.y - t.r, rand(-60, 60), rand(-140, -20), rand(0.4, 0.8), rand(1.5, 3), '#6fbf5e');
                    }
                }
                terr.trees.splice(k, 1);
            }
        }
    }
    function drawTree(c, t, now) {
        const sway = reduced() ? 0 : Math.sin(now * 0.0012 + t.sway) * (0.03 + wind * 0.00022);
        c.save();
        c.translate(t.x, t.y);
        c.fillStyle = 'rgba(0,0,0,0.25)';
        c.beginPath();
        c.ellipse(0, 0, t.r * 1.1, t.r * 0.32, 0, 0, Math.PI * 2);
        c.fill();
        c.rotate(sway);
        c.strokeStyle = '#4a3628';
        c.lineWidth = Math.max(1.5, t.r * 0.18);
        c.beginPath();
        c.moveTo(0, 0);
        c.lineTo(0, -t.r);
        c.stroke();
        if (t.pine) {
            c.fillStyle = '#2f5d3a';
            c.beginPath();
            c.moveTo(-t.r * 0.75, -t.r * 0.6);
            c.lineTo(0, -t.r * 2.6);
            c.lineTo(t.r * 0.75, -t.r * 0.6);
            c.closePath();
            c.fill();
            c.fillStyle = '#3c7447';
            c.beginPath();
            c.moveTo(-t.r * 0.55, -t.r * 1.3);
            c.lineTo(0, -t.r * 2.9);
            c.lineTo(t.r * 0.55, -t.r * 1.3);
            c.closePath();
            c.fill();
        } else {
            c.fillStyle = '#37693e';
            c.beginPath();
            c.arc(0, -t.r * 1.35, t.r * 0.95, 0, Math.PI * 2);
            c.arc(-t.r * 0.6, -t.r, t.r * 0.62, 0, Math.PI * 2);
            c.arc(t.r * 0.6, -t.r * 1.02, t.r * 0.66, 0, Math.PI * 2);
            c.fill();
            c.fillStyle = '#4c8a4e';
            c.beginPath();
            c.arc(t.r * 0.15, -t.r * 1.55, t.r * 0.55, 0, Math.PI * 2);
            c.fill();
        }
        c.restore();
    }

    // ---------- sky / background ----------
    const clouds = [];
    function initClouds() {
        clouds.length = 0;
        for (let i = 0; i < 7; i++) {
            clouds.push({ x: rand(0, W), y: rand(40, 220), s: rand(0.6, 1.6), a: rand(0.14, 0.34), v: rand(3, 9) });
        }
    }
    function bakeBackground() {
        const c = bctx;
        c.setTransform(DPR, 0, 0, DPR, 0, 0);
        const sky = c.createLinearGradient(0, 0, 0, H);
        sky.addColorStop(0, '#131b30');
        sky.addColorStop(0.45, '#2e3c5e');
        sky.addColorStop(0.72, '#77607a');
        sky.addColorStop(1, '#b0775c');
        c.fillStyle = sky;
        c.fillRect(0, 0, W, H);
        // sun + glow
        const sx = rand(0.18, 0.82) * W;
        const sy = rand(95, 165);
        let g = c.createRadialGradient(sx, sy, 6, sx, sy, 170);
        g.addColorStop(0, 'rgba(255,214,150,0.85)');
        g.addColorStop(0.25, 'rgba(255,180,110,0.34)');
        g.addColorStop(1, 'rgba(255,150,90,0)');
        c.fillStyle = g;
        c.fillRect(sx - 180, sy - 180, 360, 360);
        c.fillStyle = '#ffe3ae';
        c.beginPath();
        c.arc(sx, sy, 22, 0, Math.PI * 2);
        c.fill();
        // ridge layers, far → near
        const ridges = [
            { y: H * 0.52, amp: 78, seed: 3.3, col: 'rgba(72,84,116,0.85)' },
            { y: H * 0.62, amp: 66, seed: 7.1, col: 'rgba(56,64,94,0.92)' },
            { y: H * 0.74, amp: 52, seed: 11.9, col: '#303a5a' }
        ];
        ridges.forEach((r) => {
            c.beginPath();
            c.moveTo(0, H);
            for (let x = 0; x <= W; x += 4) {
                c.lineTo(x, r.y - (fbm1(x * 0.004 + r.seed + terr.seed * 0.3, 4) - 0.5) * 2 * r.amp - r.amp * 0.4);
            }
            c.lineTo(W, H);
            c.closePath();
            c.fillStyle = r.col;
            c.fill();
        });
    }
    function drawClouds(c, now) {
        clouds.forEach((cl) => {
            c.save();
            c.globalAlpha = cl.a;
            c.fillStyle = '#e8d9d2';
            const x = ((cl.x % (W + 320)) + W + 320) % (W + 320) - 160;
            const r = 26 * cl.s;
            [[0, 0, 1], [r * 0.9, 4, 0.72], [-r * 0.95, 5, 0.62], [r * 0.35, -r * 0.42, 0.66]].forEach((o) => {
                c.beginPath();
                c.arc(x + o[0], cl.y + o[1], r * o[2], 0, Math.PI * 2);
                c.fill();
            });
            c.restore();
        });
    }
    function driftClouds(dt) {
        clouds.forEach((cl) => {
            if (reduced()) return;
            cl.x += (wind * 0.2 + cl.v) * dt;
        });
    }

    // ---------- particles / FX ----------
    function spawnPart(kind, x, y, vx, vy, ttl, size, color) {
        if (parts.length > 820) parts.shift();
        parts.push({ kind, x, y, vx, vy, t: 0, ttl, size, color, rot: rand(0, 6.28), vr: rand(-6, 6) });
    }
    function addShake(a) {
        if (!reduced()) shakeAmp = Math.min(26, shakeAmp + a);
    }
    function fxExplosion(x, y, s) {
        s = clamp(s, 0.3, 2.8);
        const q = reduced() ? 0.3 : 1;
        addShake(clamp(7 * s, 3, 22));
        parts.push({ kind: 'flashc', x, y, vx: 0, vy: 0, t: 0, ttl: 0.16, size: 34 * s, color: '#fff2c8', rot: 0, vr: 0 });
        parts.push({ kind: 'ring', x, y, vx: 0, vy: 0, t: 0, ttl: 0.32, size: 10, color: 'rgba(255,220,150,0.7)', grow: 230 * s, rot: 0, vr: 0 });
        const fireN = Math.round(44 * s * q);
        for (let i = 0; i < fireN; i++) {
            const a = rand(0, Math.PI * 2), sp = rand(15, 130) * s;
            spawnPart('fire', x + Math.cos(a) * rand(0, 8) * s, y + Math.sin(a) * rand(0, 8) * s,
                Math.cos(a) * sp, Math.sin(a) * sp - rand(10, 70) * s, rand(0.3, 0.75), rand(3, 9) * s, '#ffcf5c');
        }
        const sparkN = Math.round(26 * s * q);
        for (let i = 0; i < sparkN; i++) {
            const a = rand(0, Math.PI * 2), sp = rand(120, 480) * s;
            spawnPart('spark', x, y, Math.cos(a) * sp, Math.sin(a) * sp - 80 * s, rand(0.25, 0.7), rand(1.2, 2.6), '#ffe08a');
        }
        const smokeN = Math.round(14 * s * q);
        for (let i = 0; i < smokeN; i++) {
            const a = rand(0, Math.PI * 2), sp = rand(10, 60) * s;
            spawnPart('smoke', x, y - 4, Math.cos(a) * sp, -rand(20, 80) * s, rand(0.9, 1.9), rand(6, 14) * s, '#3a3f4d');
        }
        const debN = Math.round(12 * s * q);
        const tints = ['#6b4a33', '#54391f', '#3f7a44', '#7c5a3d'];
        for (let i = 0; i < debN; i++) {
            const a = rand(-Math.PI, 0), sp = rand(90, 380) * s;
            spawnPart('debris', x, y, Math.cos(a) * sp, Math.sin(a) * sp, rand(0.6, 1.4), rand(2, 4.5), tints[(Math.random() * tints.length) | 0]);
        }
    }
    function fxRipple(x, y, color) {
        parts.push({ kind: 'ring', x, y, vx: 0, vy: 0, t: 0, ttl: 0.3, size: 6, color: color || 'rgba(103,232,249,0.8)', grow: 190, rot: 0, vr: 0 });
    }
    function addFloat(x, y, text, color) {
        texts.push({ x, y, text, color, t: 0 });
    }
    function updateParts(dt) {
        for (let i = parts.length - 1; i >= 0; i--) {
            const p = parts[i];
            p.t += dt;
            if (p.t >= p.ttl) { parts.splice(i, 1); continue; }
            switch (p.kind) {
                case 'fire':
                    p.x += (p.vx + wind * 0.3) * dt; p.y += p.vy * dt;
                    p.vy -= 46 * dt; p.vx *= 0.985;
                    break;
                case 'smoke':
                    p.x += (p.vx + wind * 0.6) * dt; p.y += p.vy * dt;
                    p.vy -= 12 * dt; p.size += 14 * dt;
                    break;
                case 'spark':
                    p.px = p.x; p.py = p.y;
                    p.x += (p.vx + wind * 0.2) * dt; p.y += p.vy * dt;
                    p.vy += 620 * dt; p.vx *= 0.99;
                    break;
                case 'debris':
                case 'casing':
                    p.x += (p.vx + wind * 0.15) * dt; p.y += p.vy * dt;
                    p.vy += 900 * dt; p.rot += p.vr * dt;
                    {
                        const gy = heightAt(p.x);
                        if (p.y > gy && p.vy > 0) { p.y = gy; p.vy *= -0.42; p.vx *= 0.7; }
                    }
                    break;
                case 'dust':
                    p.x += (p.vx + wind * 0.4) * dt; p.y += p.vy * dt;
                    break;
                case 'ring':
                    p.size += p.grow * dt;
                    break;
                case 'flashc':
                    break;
            }
        }
    }
    function drawParts(c) {
        // non-additive pass
        parts.forEach((p) => {
            const k = p.t / p.ttl;
            if (p.kind === 'smoke' || p.kind === 'dust') {
                c.globalAlpha = (p.kind === 'smoke' ? 0.34 : 0.5) * (1 - k);
                c.fillStyle = p.color;
                c.beginPath();
                c.arc(p.x, p.y, p.size * (1 + k * 1.4), 0, Math.PI * 2);
                c.fill();
            } else if (p.kind === 'debris' || p.kind === 'casing') {
                c.globalAlpha = 1 - k * k;
                c.save();
                c.translate(p.x, p.y);
                c.rotate(p.rot);
                c.fillStyle = p.color;
                if (p.kind === 'casing') c.fillRect(-2, -1, 4, 2);
                else c.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
                c.restore();
            }
        });
        // additive pass
        c.globalCompositeOperation = 'lighter';
        parts.forEach((p) => {
            const k = p.t / p.ttl;
            switch (p.kind) {
                case 'fire': {
                    c.globalAlpha = (1 - k) * 0.85;
                    const col = k < 0.3 ? '#fff6cf' : k < 0.6 ? '#ffcf5c' : '#ff6f2f';
                    c.fillStyle = col;
                    c.beginPath();
                    c.arc(p.x, p.y, Math.max(0.5, p.size * (1 - k * 0.7)), 0, Math.PI * 2);
                    c.fill();
                    break;
                }
                case 'spark': {
                    c.globalAlpha = (1 - k) * 0.9;
                    c.strokeStyle = p.color;
                    c.lineWidth = p.size * (1 - k);
                    c.beginPath();
                    c.moveTo(p.px !== undefined ? p.px : p.x, p.py !== undefined ? p.py : p.y);
                    c.lineTo(p.x, p.y);
                    c.stroke();
                    break;
                }
                case 'ring': {
                    c.globalAlpha = (1 - k) * 0.75;
                    c.strokeStyle = p.color;
                    c.lineWidth = 3 * (1 - k) + 0.6;
                    c.beginPath();
                    c.arc(p.x, p.y, p.size, 0, Math.PI * 2);
                    c.stroke();
                    break;
                }
                case 'flashc': {
                    c.globalAlpha = (1 - k);
                    const g = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size * (1 + k));
                    g.addColorStop(0, p.color);
                    g.addColorStop(1, 'rgba(255,180,90,0)');
                    c.fillStyle = g;
                    c.beginPath();
                    c.arc(p.x, p.y, p.size * (1 + k), 0, Math.PI * 2);
                    c.fill();
                    break;
                }
            }
        });
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
    }
    function updateEmitters(dt) {
        for (let i = emitters.length - 1; i >= 0; i--) {
            const e = emitters[i];
            e.t -= dt;
            e.acc += dt;
            if (e.acc >= e.rate) {
                e.acc = 0;
                e.fn();
            }
            if (e.t <= 0) emitters.splice(i, 1);
        }
    }

    // ---------- tanks ----------
    function updateTank(p, dt, now) {
        if (!p.alive) {
            p.smokeT -= dt;
            if (p.smokeT <= 0 && !reduced()) {
                p.smokeT = 0.12;
                spawnPart('smoke', p.x + rand(-6, 6), p.y - 8, rand(-8, 8), -rand(24, 46), rand(1, 1.8), rand(4, 8), '#2c303c');
                if (Math.random() < 0.35) spawnPart('fire', p.x + rand(-6, 6), p.y - 6, rand(-6, 6), -rand(20, 50), rand(0.3, 0.6), rand(2, 4), '#ff9c3f');
            }
            return;
        }
        const ground = heightAt(p.x);
        if (ground > p.y + 0.5) {                    // airborne (crater opened / ledge)
            p.vy += GRAV * dt;
            p.y += p.vy * dt;
            if (p.y >= ground) {
                const fall = p.vy;
                p.y = ground; p.vy = 0;
                if (fall > 620) {
                    const dmg = Math.min(35, Math.round((fall - 620) / 26));
                    addFloat(p.x, p.y - 42, `FALL −${dmg}`, '#fbbf24');
                    damageTank(p, dmg, 1 - p.idx, 'fall');
                }
                if (!reduced()) for (let i = 0; i < 6; i++) spawnPart('dust', p.x + rand(-10, 10), ground, rand(-20, 20), -rand(5, 25), rand(0.4, 0.8), rand(2, 5), '#9b8468');
            }
        } else if (ground < p.y - 14) {              // ground surged up (landslide)
            const rise = p.y - ground;
            p.y = ground;
            const dmg = Math.min(24, Math.round((rise - 14) * 0.8));
            if (dmg > 0) {
                addFloat(p.x, p.y - 42, `BURIED −${dmg}`, '#fbbf24');
                damageTank(p, dmg, 1 - p.idx, 'landslide');
            }
        } else {
            p.y = ground;
            p.vy = 0;
        }
        p.recoil = Math.max(0, p.recoil - dt * 5);
        if (p.hp < 35) {
            p.smokeT -= dt;
            if (p.smokeT <= 0 && !reduced()) {
                p.smokeT = 0.22;
                spawnPart('smoke', p.x + rand(-5, 5), p.y - 12, rand(-6, 6), -rand(20, 36), rand(0.8, 1.4), rand(3, 6), '#454b59');
            }
        }
    }
    function muzzleOf(p) {
        const rad = p.aim * Math.PI / 180;
        const dx = Math.cos(rad), dy = -Math.sin(rad);
        return { x: p.x + dx * 30, y: p.y - 12 + dy * 30, dx, dy };
    }
    function drawTank(c, p, now, aiming) {
        const col = p.idx === 0 ? ['#fb923c', '#c2410c', '#fed7aa'] : ['#38bdf8', '#0369a1', '#bae6fd'];
        c.save();
        c.translate(p.x, p.y);
        // shadow
        c.fillStyle = 'rgba(0,0,0,0.3)';
        c.beginPath();
        c.ellipse(0, 1, 19, 4.5, 0, 0, Math.PI * 2);
        c.fill();
        // shield dome
        if (p.shieldOn && p.alive) {
            const pul = reduced() ? 0.5 : 0.5 + Math.sin(now * 0.006) * 0.15;
            const g = c.createRadialGradient(0, -10, 4, 0, -10, 32);
            g.addColorStop(0, 'rgba(103,232,249,0.02)');
            g.addColorStop(0.8, `rgba(103,232,249,${0.10 * pul})`);
            g.addColorStop(1, `rgba(103,232,249,${0.34 * pul})`);
            c.fillStyle = g;
            c.beginPath();
            c.arc(0, -10, 32, 0, Math.PI * 2);
            c.fill();
            c.strokeStyle = `rgba(140,240,255,${0.4 + 0.3 * pul})`;
            c.lineWidth = 1.4;
            c.setLineDash([7, 6]);
            c.lineDashOffset = reduced() ? 0 : -now * 0.02;
            c.beginPath();
            c.arc(0, -10, 32, 0, Math.PI * 2);
            c.stroke();
            c.setLineDash([]);
        }
        if (!p.alive) {
            c.fillStyle = '#26292f';
            c.beginPath();
            c.moveTo(-17, -2); c.lineTo(17, -2); c.lineTo(12, -11); c.lineTo(-13, -13);
            c.closePath();
            c.fill();
            c.strokeStyle = '#12141a';
            c.lineWidth = 3.4;
            c.beginPath();
            c.moveTo(-18, 0); c.lineTo(18, 0);
            c.stroke();
            c.restore();
            return;
        }
        // tracks
        c.fillStyle = '#171b26';
        roundRect(c, -18, -8, 36, 9, 4.5);
        c.fill();
        c.fillStyle = '#31384a';
        for (let i = -3; i <= 3; i++) {
            c.beginPath();
            c.arc(i * 5.2, -3.5, 2, 0, Math.PI * 2);
            c.fill();
        }
        // hull
        const hg = c.createLinearGradient(0, -20, 0, -6);
        hg.addColorStop(0, col[0]);
        hg.addColorStop(1, col[1]);
        c.fillStyle = hg;
        roundRect(c, -15, -17, 30, 11, 3.5);
        c.fill();
        c.strokeStyle = 'rgba(10,12,20,0.85)';
        c.lineWidth = 1.2;
        c.stroke();
        // turret
        c.fillStyle = col[0];
        c.beginPath();
        c.arc(0, -17, 6.4, Math.PI, 0);
        c.closePath();
        c.fill();
        c.stroke();
        // barrel
        const rad = p.aim * Math.PI / 180;
        c.save();
        c.translate(0, -14);
        c.rotate(-rad);
        const rec = p.recoil * 5;
        c.fillStyle = '#2a3040';
        roundRect(c, 4 - rec, -2.1, 24, 4.2, 1.6);
        c.fill();
        c.fillStyle = '#454e66';
        roundRect(c, 24 - rec, -3, 6, 6, 1.6);
        c.fill();
        c.restore();
        // wind pennant
        const pw = clamp((wind / WIND_MAX) * 11, -12, 12);
        const flut = reduced() ? 0 : Math.sin(now * 0.01 + p.idx) * 2;
        c.strokeStyle = 'rgba(255,255,255,0.55)';
        c.lineWidth = 1;
        c.beginPath();
        c.moveTo(-10, -17); c.lineTo(-10, -25);
        c.stroke();
        c.fillStyle = p.idx === 0 ? '#fde68a' : '#a5f3fc';
        c.beginPath();
        c.moveTo(-10, -25);
        c.quadraticCurveTo(-10 + pw * 0.5, -25 + flut, -10 + pw, -23.5 + flut * 0.4);
        c.quadraticCurveTo(-10 + pw * 0.5, -21, -10, -20.5);
        c.closePath();
        c.fill();
        // aim readout while aiming
        if (aiming) {
            c.font = '700 11px "Inter", system-ui, sans-serif';
            c.textAlign = 'center';
            c.fillStyle = 'rgba(244,246,251,0.92)';
            c.fillText(`${Math.round(p.aim)}° · ${Math.round(p.power)}`, 0, -34);
        }
        c.restore();
    }
    function roundRect(c, x, y, w, h, r) {
        c.beginPath();
        c.moveTo(x + r, y);
        c.arcTo(x + w, y, x + w, y + h, r);
        c.arcTo(x + w, y + h, x, y + h, r);
        c.arcTo(x, y + h, x, y, r);
        c.arcTo(x, y, x + w, y, r);
        c.closePath();
    }

    // ---------- firing & projectiles ----------
    function makeProj(x, y, vx, vy, w, owner, extra) {
        return Object.assign({
            x, y, lx: x, ly: y, vx, vy, w, owner, t: 0, bounces: 0,
            trail: [], dead: false, bomb: false, sub: false
        }, extra || {});
    }
    function fireWeapon(p) {
        const w = p.weapon;
        if (p.cash < w.cost) {
            setLog(`Not enough cash for the ${w.name} — pick another.`);
            sfx('invalid');
            syncControls();
            return false;
        }
        p.cash -= w.cost;
        p.shots++;
        turnsBattle++;
        p.recoil = 1;
        const m = muzzleOf(p);
        // muzzle flash + casing
        parts.push({ kind: 'flashc', x: m.x, y: m.y, vx: 0, vy: 0, t: 0, ttl: 0.1, size: 12, color: '#ffedbe', rot: 0, vr: 0 });
        if (!reduced()) {
            const perp = { x: -m.dy, y: m.dx };
            spawnPart('casing', m.x, m.y, m.dx * 90 + perp.x * 80, m.dy * 90 + perp.y * 80 - 130, rand(0.8, 1.4), 2.4, '#d8b25e');
            for (let i = 0; i < 5; i++) {
                spawnPart('spark', m.x, m.y, m.dx * rand(80, 260) + rand(-40, 40), m.dy * rand(80, 260) + rand(-40, 40), rand(0.15, 0.35), rand(1, 2), '#ffd9a0');
            }
        }
        sfxFire(w);
        addShake(w.big ? 10 : Math.min(3, w.dmg / 20));
        if (w.plane) {
            startPlane(p, w);
        } else {
            const v = w.speed * (0.18 + 0.82 * p.power / 100);
            projs.push(makeProj(m.x, m.y, m.dx * v, m.dy * v, w, p.idx));
        }
        state = 'fire';
        settleT = 0;
        setLog(`${p.short} fires ${w.name} (−$${comma(w.cost)}) · bank $${comma(p.cash)}`);
        syncControls();
        return true;
    }
    function startPlane(p, w) {
        const foe = foeOf(p);
        const dir = p.x < W / 2 ? 1 : -1;
        const x0 = dir > 0 ? -34 : W + 34;
        plane = { x: x0, y: 64, vx: dir * 340 };
        pending += w.plane;
        const offs = [-150, -50, 60, 170];
        for (let k = 0; k < w.plane; k++) {
            const bx = clamp(foe.x + offs[k] + rand(-26, 26), 40, W - 40);
            const delay = Math.max(0.2, Math.abs(bx - x0) / 340) * 1000;
            addTimeout(() => {
                if (state !== 'fire' && state !== 'between') { pending--; return; }
                projs.push(makeProj(bx, 64, dir * 40, 80, w, p.idx, { bomb: true }));
                sfx('whistle');
            }, delay);
        }
        setLog(`${p.short} calls in an AIR STRIKE!`);
    }
    function stepProjectiles(dt) {
        for (let i = projs.length - 1; i >= 0; i--) {
            const pr = projs[i];
            if (pr.dead) { projs.splice(i, 1); continue; }
            pr.lx = pr.x; pr.ly = pr.y;
            pr.trail.push(pr.x, pr.y);
            if (pr.trail.length > 52) pr.trail.splice(0, 2);
            const steps = pr.w.rail ? 8 : 4;
            const h = dt / steps;
            for (let s = 0; s < steps && !pr.dead; s++) {
                pr.t += h;
                pr.vx += wind * h;
                pr.vy += GRAV * h;
                if (pr.w.homing && pr.t < 3.2) {
                    const foe = players[1 - pr.owner];
                    if (foe && foe.alive) {
                        const ct = centerOf(foe);
                        const cur = Math.atan2(pr.vy, pr.vx);
                        const des = Math.atan2(ct.y - pr.y, ct.x - pr.x);
                        let d = des - cur;
                        while (d > Math.PI) d -= Math.PI * 2;
                        while (d < -Math.PI) d += Math.PI * 2;
                        const turn = clamp(d, -2.4 * h, 2.4 * h);
                        const sp = Math.hypot(pr.vx, pr.vy);
                        const na = cur + turn;
                        pr.vx = Math.cos(na) * sp;
                        pr.vy = Math.sin(na) * sp;
                    }
                }
                pr.x += pr.vx * h;
                pr.y += pr.vy * h;
                if (pr.x < -40 || pr.x > W + 40 || pr.y > H + 30) {
                    pr.dead = true;
                    if (pr.bomb) pending--;
                    break;
                }
                if (pr.t > 0.32) {
                    // shield dome interception (enemy shots only)
                    let blocked = false;
                    for (let tIdx = 0; tIdx < 2; tIdx++) {
                        const tk = players[tIdx];
                        if (!tk.alive || !tk.shieldOn || tIdx === pr.owner) continue;
                        const ct = centerOf(tk);
                        const dNow = Math.hypot(pr.x - ct.x, pr.y - ct.y);
                        if (dNow < 32) {
                            fxRipple(pr.x, pr.y, 'rgba(140,240,255,0.9)');
                            sfx('zap');
                            if (pr.bomb) pending--;
                            pr.dead = true;
                            blocked = true;
                            setLog('Shield dome absorbs the shot!');
                            break;
                        }
                    }
                    if (blocked) break;
                    // direct tank hits
                    for (let tIdx = 0; tIdx < 2; tIdx++) {
                        const tk = players[tIdx];
                        if (!tk.alive) continue;
                        const ct = centerOf(tk);
                        if (Math.hypot(pr.x - ct.x, pr.y - ct.y) < 14) {
                            detonate(pr, pr.x, pr.y, tk);
                            break;
                        }
                    }
                    if (pr.dead) break;
                }
                // terrain
                const gy = heightAt(pr.x);
                if (pr.y >= gy) {
                    const sp = Math.hypot(pr.vx, pr.vy);
                    if (pr.w.bounce && pr.bounces < 6 && sp > 260 && pr.t < (pr.w.fuse || 9) - 0.7) {
                        const n = normalAt(pr.x);
                        const dot = pr.vx * n.x + pr.vy * n.y;
                        if (dot < 0) {
                            pr.vx -= 1.62 * dot * n.x;
                            pr.vy -= 1.62 * dot * n.y;
                            pr.bounces++;
                            pr.y = gy - 1;
                            sfx('bounce');
                            if (!reduced()) for (let dcount = 0; dcount < 4; dcount++) {
                                spawnPart('dust', pr.x, gy, rand(-30, 30), -rand(10, 50), rand(0.3, 0.6), rand(2, 4), '#9b8468');
                            }
                            continue;
                        }
                    }
                    detonate(pr, pr.x, gy);
                    break;
                }
                // cluster split at apex
                if (pr.w.cluster && pr.t > 0.35 && pr.vy >= 0 && !pr.sub) {
                    const baseA = Math.atan2(pr.vy, pr.vx);
                    const baseSp = Math.hypot(pr.vx, pr.vy) * 0.3 + 60;
                    for (let b = 0; b < pr.w.cluster; b++) {
                        const a = baseA + rand(-0.9, 0.2);
                        const sp = baseSp * rand(0.5, 1.2);
                        projs.push(makeProj(pr.x, pr.y, Math.cos(a) * sp, Math.sin(a) * sp, pr.w, pr.owner, { sub: true }));
                    }
                    fxRipple(pr.x, pr.y, 'rgba(251,191,36,0.9)');
                    sfx('pop');
                    pr.dead = true;
                    break;
                }
                if (pr.w.fuse && pr.t >= pr.w.fuse) {
                    detonate(pr, pr.x, pr.y);
                    break;
                }
            }
            // missile smoke
            if (pr.w.homing && pr.t < 3.2 && !reduced() && Math.random() < 0.85) {
                spawnPart('smoke', pr.x, pr.y, rand(-8, 8), rand(-8, 8), rand(0.5, 1), rand(2, 4), '#cbd5e1');
            }
        }
    }
    function detonate(pr, x, y, directTank) {
        if (pr.dead && pr.didDetonate) return;
        pr.dead = true;
        pr.didDetonate = true;
        if (pr.bomb) pending--;
        const w = pr.w;
        const s = w.big ? 2.6 : clamp(w.crater / 24, 0.65, 1.5) * (pr.sub ? 0.7 : 1);
        fxExplosion(x, y, s);
        dig(x, y, w.crater);
        if (pr.w.rail) {
            decals.push({ x1: pr.lx - pr.vx * 0.05, y1: pr.ly - pr.vy * 0.05, x2: x, y2: y, t: 0, ttl: 0.3 });
        }
        if (w.napalm) {
            zones.push({ x: clamp(x, 12, W - 12), y: heightAt(x), t: 2.6, acc: 0, owner: pr.owner });
        }
        if (w.big) {
            flash = Math.min(1, flash + 0.9);
            addShake(24);
            sfx('nuke');
            let mx = x;
            emitters.push({
                t: 1.5, acc: 1, rate: 0.05, fn: () => {
                    mx += rand(-10, 10);
                    spawnPart('smoke', mx + rand(-14, 14), y - rand(10, 40), rand(-30, 30), -rand(120, 220), rand(1.4, 2.4), rand(12, 22), '#57534e');
                    spawnPart('fire', mx, y - rand(0, 26), rand(-40, 40), -rand(60, 160), rand(0.4, 0.8), rand(5, 10), '#ffb347');
                }
            });
        } else {
            sfx('blast', s / 2.6);
        }
        for (let tIdx = 0; tIdx < 2; tIdx++) {
            const tk = players[tIdx];
            if (!tk.alive) continue;
            const ct = centerOf(tk);
            const d = Math.hypot(x - ct.x, y - ct.y);
            if (d < w.R) {
                let raw = w.dmg * (1 - Math.pow(clamp(d / w.R, 0, 1), 1.6));
                if (directTank === tk) {
                    raw *= 1.35;
                    addFloat(tk.x, tk.y - 52, 'DIRECT!', '#fde047');
                }
                damageTank(tk, raw, pr.owner, 'shot');
            }
        }
    }
    function damageTank(t, raw, attackerIdx, src) {
        if (!t.alive || raw <= 0) return;
        let dmg = raw;
        if (t.shieldOn) {
            const abs = Math.min(dmg * 0.7, t.shieldMeter);
            t.shieldMeter -= abs;
            dmg -= abs;
            if (abs > 0.5) fxRipple(t.x, t.y - 10, 'rgba(103,232,249,0.9)');
            if (t.shieldMeter <= 0) { t.shieldMeter = 0; t.shieldOn = false; }
        }
        dmg = Math.round(dmg);
        if (dmg <= 0) return;
        t.hp = Math.max(0, t.hp - dmg);
        const a = players[attackerIdx] || players[1 - t.idx];
        a.cash += dmg;
        a.dmgBattle += dmg;
        if (mode === 'run' && attackerIdx === 0) score += Math.round(dmg * 5);
        addFloat(t.x + rand(-8, 8), t.y - 40, `−${dmg}`, '#fb7185');
        addFloat(t.x + rand(14, 26), t.y - 26, `+$${dmg}`, '#fbbf24');
        if (src === 'shot' && dmg >= 25) setLog(`BIG HIT — ${t.short} takes ${dmg}!`);
        syncScore();
        syncControls();
        if (t.hp <= 0 && t.alive) {
            t.alive = false;
            t.shieldOn = false;
            sfx('lose', 0);
            addFloat(t.x, t.y - 54, 'DESTROYED', '#f45b69');
            for (let k = 0; k < 5; k++) {
                addTimeout(() => {
                    if (destroyed) return;
                    fxExplosion(t.x + rand(-12, 12), t.y - rand(4, 16), rand(0.5, 0.9));
                    sfx('blast', rand(0.1, 0.4));
                }, k * 150);
            }
        }
    }

    // ---------- fire zones / plane / decals ----------
    function updateZones(dt) {
        for (let i = zones.length - 1; i >= 0; i--) {
            const z = zones[i];
            z.t -= dt;
            z.acc += dt;
            if (!reduced() && Math.random() < 0.7) {
                spawnPart('fire', z.x + rand(-z.w, z.w), z.y - rand(0, 6), rand(-10, 10), -rand(40, 110), rand(0.25, 0.6), rand(2.5, 6), '#ff8f3c');
                spawnPart('smoke', z.x + rand(-z.w, z.w), z.y - 8, rand(-10, 10), -rand(30, 70), rand(0.7, 1.3), rand(3, 6), '#57534e');
            }
            if (z.acc >= 0.4) {
                z.acc = 0;
                for (let tIdx = 0; tIdx < 2; tIdx++) {
                    const tk = players[tIdx];
                    if (!tk.alive || tIdx === z.owner) continue;
                    if (Math.abs(tk.x - z.x) < z.w + 10 && Math.abs(centerOf(tk).y - z.y) < 30) {
                        damageTank(tk, 4, z.owner, 'fire');
                    }
                }
            }
            if (z.t <= 0) zones.splice(i, 1);
        }
    }
    function updatePlane(dt) {
        if (!plane) return;
        plane.x += plane.vx * dt;
        if (!reduced() && Math.random() < 0.5) {
            spawnPart('smoke', plane.x - Math.sign(plane.vx) * 20, plane.y, rand(-6, 6), rand(-4, 6), rand(0.8, 1.6), rand(2, 4), '#cbd5e1');
        }
        if (plane.x < -60 || plane.x > W + 60) plane = null;
    }
    function drawPlane(c) {
        if (!plane) return;
        const dir = Math.sign(plane.vx);
        c.save();
        c.translate(plane.x, plane.y);
        c.scale(dir, 1);
        c.fillStyle = '#1f2430';
        c.beginPath();
        c.moveTo(18, 0);
        c.lineTo(2, -4);
        c.lineTo(-14, -3);
        c.lineTo(-18, -9);
        c.lineTo(-15, -3);
        c.lineTo(-6, -2);
        c.lineTo(-2, 3);
        c.lineTo(8, 2);
        c.closePath();
        c.fill();
        c.restore();
    }
    function updateDecals(dt) {
        for (let i = decals.length - 1; i >= 0; i--) {
            decals[i].t += dt;
            if (decals[i].t >= decals[i].ttl) decals.splice(i, 1);
        }
    }
    function drawDecals(c) {
        decals.forEach((d) => {
            const k = 1 - d.t / d.ttl;
            c.globalCompositeOperation = 'lighter';
            c.strokeStyle = `rgba(165,180,252,${0.8 * k})`;
            c.lineWidth = 2.4 * k + 0.5;
            c.beginPath();
            c.moveTo(d.x1, d.y1);
            c.lineTo(d.x2, d.y2);
            c.stroke();
            c.globalCompositeOperation = 'source-over';
        });
    }

    // ---------- turn flow ----------
    function newWind() {
        wind = rand(-WIND_MAX, WIND_MAX);
        if (Math.abs(wind) < 24) wind = rand(-WIND_MAX, WIND_MAX) * 0.6;
    }
    function setBanner(text, sub) {
        banner = { text, sub: sub || '', t: 2.1 };
    }
    function startMatch(m) {
        mode = m;
        roundIdx = 1;
        score = 0;
        if (m === 'single') level = LEVELS[selectedLevel];
        players = [mkPlayer(0, 0), mkPlayer(1, 0)];
        if (m === 'run' || m === 'single') players[1].isCPU = true;
        if (m === 'run') players[0].cash = START_CASH_RUN;
        else { players[0].cash = START_CASH_DUEL; players[1].cash = START_CASH_DUEL; }
        if (m === 'hotseat') { players[0].short = 'P1'; players[1].short = 'P2'; }
        if (m === 'run' || m === 'single') { players[0].short = 'YOU'; players[1].short = 'CPU'; }
        startBattle();
    }
    function startBattle() {
        const padL = rand(140, 320);
        const padR = clamp(padL + rand(380, 560), padL + 380, 820);
        projs.length = 0; parts.length = 0; texts.length = 0; zones.length = 0;
        decals.length = 0; emitters.length = 0; plane = null;
        pending = 0; settleT = 0; turnsBattle = 0; flash = 0; shakeAmp = 0;
        genTerrain(padL, padR);
        initClouds();
        players.forEach((p, i) => {
            p.x = i === 0 ? padL : padR;
            p.y = heightAt(p.x);
            p.vy = 0;
            p.hp = MAX_HP;
            p.alive = true;
            p.moveLeft = MOVE_PER_TURN;
            p.shieldOn = false;
            p.shieldMeter = 0;
            p.dmgBattle = 0;
            p.recoil = 0;
            p.aim = i === 0 ? 45 : 135;
            p.power = 55;
            if (p.cash < p.weapon.cost) p.weapon = CANNON;
        });
        if (mode === 'run') {
            level = runLevel(roundIdx);
            players[1].cash = START_CASH_RUN + 1500 * (roundIdx - 1);
            players[1].name = foeName(roundIdx);
            setBanner(`ROUND ${roundIdx} — ${foeName(roundIdx).toUpperCase()}`, 'incoming fire inbound');
        }
        current = 0;
        newWind();
        turnLeft = TURN_S;
        state = 'aim';
        if (mode !== 'run') setBanner(players[current].isCPU ? 'CPU SETUP' : (mode === 'hotseat' ? 'PLAYER 1 — YOUR SHOT' : 'YOUR SHOT'), 'drag to aim · release to fire');
        sfx('chime');
        syncControls();
        syncScore();
        setLog(mode === 'run' ? `Round ${roundIdx}: ${foeName(roundIdx)} takes the field.` : 'Battle up! Drag to aim, release to fire.');
        if (players[current].isCPU) prepAI();
    }
    function switchTurn() {
        if (players[1 - current].alive) current = 1 - current;
        // if the non-shooter is dead, resolveDeaths already routed here only when nobody died
        players[current].moveLeft = MOVE_PER_TURN;
        players[current].shieldMeter = Math.min(40, players[current].shieldMeter + 8);
        newWind();
        turnLeft = TURN_S;
        state = 'aim';
        sfx('chime');
        const p = players[current];
        if (p.isCPU) {
            setBanner(`${mode === 'run' ? foeName(roundIdx) : level.name.toUpperCase()} EYES YOU`, 'the enemy is plotting');
            prepAI();
        } else {
            setBanner(mode === 'hotseat' ? `PLAYER ${current + 1} — YOUR SHOT` : 'YOUR SHOT', `${wind > 0 ? 'wind →' : 'wind ←'} ${Math.round(Math.abs(wind) / 15)} · drag to aim`);
        }
        syncControls();
        setLog(`${p.short}: angle ${Math.round(p.aim)}° · power ${Math.round(p.power)} · wind ${wind > 0 ? '→' : '←'} ${Math.round(Math.abs(wind) / 15)} m/s`);
    }
    function resolveDeaths() {
        const d0 = !players[0].alive, d1 = !players[1].alive;
        if (!d0 && !d1) { switchTurn(); return; }
        const winner = (d0 && d1) ? current : (d0 ? 1 : 0);
        state = 'between';
        syncControls();
        if (mode === 'run') {
            if (winner === 0) winRound(); else loseRun();
        } else {
            setBanner(`${players[winner].short} WINS!`, 'the dust settles');
            sfx(winner === 0 || mode === 'hotseat' ? 'win' : 'lose');
            addTimeout(() => showWinnerModal(winner), 1600);
        }
    }
    function winRound() {
        const bonus = 800 + 600 * (roundIdx - 1);
        const fast = turnsBattle <= 6 ? 400 : 0;
        score += bonus + fast;
        players[0].cash += 4000;
        best = Math.max(best, score);
        setBanner('FOE SCORCHED', `+$4,000 bank · +${comma(bonus + fast)} pts${fast ? ' · FAST WIN' : ''}`);
        sfx('win');
        syncScore();
        setLog(`${foeName(roundIdx)} is scrap. +$4,000, next foe inbound.`);
        addTimeout(() => { roundIdx++; startBattle(); }, 2200);
    }
    function loseRun() {
        setBanner('YOU WERE SCORCHED', 'the run ends here');
        sfx('lose');
        addTimeout(() => showEndModal(), 1700);
    }

    // ---------- human actions ----------
    function selectWeapon(i) {
        const p = players[current];
        if (!humanCurrent() || !p.alive) return;
        const w = WEAPONS[i];
        if (p.cash < w.cost) { sfx('invalid'); setLog(`The ${w.name} costs $${comma(w.cost)} — you hold $${comma(p.cash)}.`); return; }
        p.weapon = w;
        sfx('select');
        setLog(`${w.name} selected · ${w.desc}`);
        syncControls();
    }
    function humanFire() {
        const p = players[current];
        if (!humanCurrent() || !p.alive) return;
        fireWeapon(p);
    }
    function attemptMove(dir) {
        const p = players[current];
        if (!humanCurrent() || !p.alive || p.moveLeft < MOVE_STEP) { sfx('invalid'); return; }
        const nx = clamp(p.x + dir * MOVE_STEP, 26, W - 26);
        if (Math.abs(heightAt(nx) - heightAt(p.x)) > 20) { sfx('invalid'); setLog('That cliff is too steep to climb.'); return; }
        if (Math.hypot(nx - foeOf(p).x, 0) < 34) { sfx('invalid'); setLog('Too close to the enemy tank.'); return; }
        p.x = nx;
        p.y = heightAt(nx);
        p.vy = 0;
        p.moveLeft -= MOVE_STEP;
        sfx('click');
        if (!reduced()) for (let i = 0; i < 5; i++) spawnPart('dust', nx - dir * 8, p.y - 2, rand(-16, 16), -rand(5, 20), rand(0.3, 0.7), rand(2, 4), '#9b8468');
        syncControls();
    }
    function aiMove(p, dir) {
        const nx = clamp(p.x + dir * MOVE_STEP, 26, W - 26);
        if (Math.abs(heightAt(nx) - heightAt(p.x)) > 20 || Math.abs(nx - foeOf(p).x) < 34) return;
        p.x = nx;
        p.y = heightAt(nx);
        p.vy = 0;
        p.moveLeft -= MOVE_STEP;
    }
    function toggleShield() {
        const p = players[current];
        if (!humanCurrent() || !p.alive) return;
        if (p.shieldOn) { p.shieldOn = false; sfx('click'); }
        else if (p.cash >= 400 + RESERVE) {
            p.cash -= 400;
            p.shieldOn = true;
            p.shieldMeter = Math.max(p.shieldMeter, 12);
            sfx('zap');
            fxRipple(p.x, p.y - 10, 'rgba(103,232,249,0.9)');
            setLog('Shield raised for this turn (−$400).');
        } else {
            sfx('invalid');
            setLog('Shield needs $400 plus the $300 shell reserve.');
        }
        syncControls();
    }

    // ---------- AI (PRD §5) ----------
    function simDist(x0, y0, angDeg, pow, w, foe, self) {
        const rad = angDeg * Math.PI / 180;
        let vx = Math.cos(rad) * w.speed * (0.18 + 0.82 * pow / 100);
        let vy = -Math.sin(rad) * w.speed * (0.18 + 0.82 * pow / 100);
        let x = x0, y = y0;
        let minD = 1e9;
        const dtS = 1 / 30;
        const ct = centerOf(foe);
        const cs = centerOf(self);
        for (let t = 0; t < 6; t += dtS) {
            vx += wind * dtS;
            vy += GRAV * dtS;
            x += vx * dtS;
            y += vy * dtS;
            if (x < -30 || x > W + 30 || y > H + 40) break;
            const d = Math.hypot(x - ct.x, y - ct.y);
            if (d < minD) minD = d;
            if (t > 0.2 && Math.hypot(x - cs.x, y - cs.y) < 15) return 1e9;  // shoot own tank: never
            if (y >= heightAt(x)) break;
        }
        return minD;
    }
    function solveShot(p) {
        const foe = foeOf(p);
        const m = muzzleOf(p);
        let bestAng = p.aim, bestPow = p.power, bestD = 1e9;
        const w = p.weapon;
        for (let ang = 10; ang <= 170; ang += 5) {
            for (let pow = 24; pow <= 100; pow += 8) {
                const d = simDist(m.x, m.y, ang, pow, w, foe, p);
                if (d < bestD) { bestD = d; bestAng = ang; bestPow = pow; }
            }
        }
        return { ang: bestAng, pow: bestPow, miss: bestD };
    }
    function pickWeapon(p) {
        const foe = foeOf(p);
        const dist = Math.abs(foe.x - p.x);
        const dy = Math.abs(foe.y - p.y);
        const cands = [[CANNON, 10], [WEAPONS[1], 6], [WEAPONS[2], dist < 560 ? 5 : 2],
            [WEAPONS[3], 3], [WEAPONS[4], 4], [WEAPONS[5], 5], [WEAPONS[6], 3],
            [WEAPONS[7], (dy < 150 && dist < 640) ? 7 : 1], [WEAPONS[8], 4], [WEAPONS[9], 2 + level.smart * 14]];
        let pool = cands.filter(([w]) => p.cash >= w.cost + (w.cost > RESERVE ? 0 : RESERVE));
        if (!pool.length) pool = [[CANNON, 10]];
        pool = pool.map(([w, wt]) => {
            let k = wt;
            if (w.cost > 2000) k *= 0.5 + level.smart;         // richer, bolder shots at high skill
            return [w, k];
        });
        let tot = 0;
        pool.forEach(([, k]) => { tot += k; });
        let r = Math.random() * tot;
        for (const [w] of pool) {
            r -= (pool.find((x) => x[0] === w)[1]);
            if (r <= 0) return w;
        }
        return pool[0][0];
    }
    function prepAI() {
        const p = players[current];
        const foe = foeOf(p);
        // pre-shot behavior
        if (level.shieldP > 0 && !p.shieldOn && p.hp < 62 && p.cash >= 700 + RESERVE && Math.random() < level.shieldP) {
            p.cash -= 400;
            p.shieldOn = true;
            p.shieldMeter = Math.max(p.shieldMeter, 12);
        }
        if (p.moveLeft >= MOVE_STEP && (p.x < 120 || p.x > W - 120) && Math.random() < 0.6) {
            aiMove(p, p.x < W / 2 ? 1 : -1);
        }
        p.weapon = pickWeapon(p);
        let plan = solveShot(p);
        if (plan.miss > 130 && p.weapon !== CANNON) {          // unreachable toy? bail to cannon
            const keep = p.weapon;
            p.weapon = CANNON;
            const alt = solveShot(p);
            if (alt.miss < plan.miss) plan = alt; else p.weapon = keep;
        }
        plan.ang = clamp(plan.ang + rand(-1, 1) * level.angErr * (0.5 + Math.random()), 2, 178);
        plan.pow = clamp(plan.pow + rand(-1, 1) * level.powErr * (0.5 + Math.random()), 5, 100);
        aiPlan = plan;
        aiTimer = rand(level.think[0], level.think[1]);
    }
    function aiFire() {
        const p = players[current];
        p.aim = aiPlan.ang;
        p.power = aiPlan.pow;
        fireWeapon(p);
        aiPlan = null;
    }

    // ---------- input ----------
    let aimDrag = null;   // {id, sx, sy, moved}

    function canvasPos(e) {
        const rect = canvas.getBoundingClientRect();
        return {
            x: ((e.clientX - rect.left) / rect.width) * W,
            y: ((e.clientY - rect.top) / rect.height) * H
        };
    }
    function aimFromPoint(p, pt) {
        const dx = pt.x - p.x;
        const dy = pt.y - (p.y - 12);
        let ang = Math.atan2(-dy, dx) * 180 / Math.PI;
        ang = clamp(ang, 2, 178);
        p.aim = ang;
        p.power = clamp((Math.hypot(dx, dy) - 60) / 2.6 + 4, 1, 100);
    }
    function onCanvasPointerDown(e) {
        if (destroyed) return;
        e.preventDefault();
        if (!humanCurrent()) return;
        const p = players[current];
        if (!p.alive) return;
        const ac = getAudio();
        if (ac) ac.resume().catch(() => { /* gesture */ });
        const pt = canvasPos(e);
        aimDrag = { id: e.pointerId, sx: pt.x, sy: pt.y, moved: false };
        try { canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId); } catch (err) { /* unsupported */ }
        aimFromPoint(p, pt);
        syncControls();
    }
    function onCanvasPointerMove(e) {
        if (destroyed) return;
        if (aimDrag && aimDrag.id === e.pointerId && humanCurrent()) {
            e.preventDefault();
            const p = players[current];
            const pt = canvasPos(e);
            aimFromPoint(p, pt);
            if (Math.hypot(pt.x - aimDrag.sx, pt.y - aimDrag.sy) > 18) aimDrag.moved = true;
        } else {
            const pt = canvasPos(e);
            const near = players.some((t) => t.alive && Math.hypot(pt.x - t.x, pt.y - (t.y - 10)) < 90);
            canvas.style.cursor = near && humanCurrent() ? 'crosshair' : 'default';
        }
    }
    function onCanvasPointerUp(e) {
        if (destroyed) return;
        if (!aimDrag || aimDrag.id !== e.pointerId) return;
        const wasDrag = aimDrag.moved;
        aimDrag = null;
        if (wasDrag && humanCurrent()) humanFire();
    }
    function onKeyDown(e) {
        if (destroyed) return;
        if (e.target instanceof HTMLInputElement) return;
        if (e.target instanceof HTMLButtonElement) {
            // keep focus on the pressed button, but stop arrows/space scrolling the page
            if ([' ', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) e.preventDefault();
            return;
        }
        const k = e.key;
        if (state === 'menu') return;
        if (!humanCurrent()) return;
        const p = players[current];
        if (!p.alive) return;
        const stepA = e.shiftKey ? 5 : 1;
        const stepP = e.shiftKey ? 5 : 1;
        switch (k) {
            case 'ArrowLeft':
                e.preventDefault();
                p.aim = clamp(p.aim + stepA, 2, 178);
                break;
            case 'ArrowRight':
                e.preventDefault();
                p.aim = clamp(p.aim - stepA, 2, 178);
                break;
            case 'ArrowUp':
                e.preventDefault();
                p.power = clamp(p.power + stepP, 1, 100);
                break;
            case 'ArrowDown':
                e.preventDefault();
                p.power = clamp(p.power - stepP, 1, 100);
                break;
            case ' ':
                e.preventDefault();
                humanFire();
                break;
            case 'a': case 'A':
                attemptMove(-1);
                break;
            case 'd': case 'D':
                attemptMove(1);
                break;
            case 's': case 'S':
                toggleShield();
                break;
            case 'q': case 'Q':
                selectWeapon((WEAPONS.indexOf(p.weapon) + WEAPONS.length - 1) % WEAPONS.length);
                break;
            case 'e': case 'E':
                selectWeapon((WEAPONS.indexOf(p.weapon) + 1) % WEAPONS.length);
                break;
            default:
                if (k >= '0' && k <= '9') {
                    const i = k === '0' ? 9 : parseInt(k, 10) - 1;
                    selectWeapon(i);
                }
        }
    }

    // ---------- overlays ----------
    function showModeSelect() {
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay';
        const modal = document.createElement('div');
        modal.className = 'modal';
        modal.style.width = 'min(100%, 26rem)';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-labelledby', 'se-title');
        modal.innerHTML = `
            <h2 id="se-title">SCORCHED EARTH</h2>
            <p class="final-score">Classic artillery duel over destructible terrain —
            <strong>you earn what you dish out</strong>. Bank it into bigger boom.</p>
            <ul style="text-align:left; color:var(--text-secondary); margin:0.75rem 0 1.1rem; padding-left:1.2rem;">
                <li>Drag on the field to aim — release to fire</li>
                <li>Keys: ←/→ angle · ↑/↓ power · Space fire · A/D move · 1–0 weapons · S shield</li>
                <li>Wind shifts every turn. Terrain remembers everything.</li>
            </ul>
            <div class="modal-actions">
                <button type="button" id="se-run" class="btn btn-primary">Duel Run (scored)</button>
                <button type="button" data-se-level="rookie" class="btn btn-ghost">vs Rookie</button>
                <button type="button" data-se-level="tactician" class="btn btn-ghost">vs Tactician</button>
                <button type="button" data-se-level="ace" class="btn btn-ghost">vs Ace</button>
                <button type="button" id="se-hotseat" class="btn btn-ghost">2 Players</button>
            </div>`;
        overlay.appendChild(modal);
        container.appendChild(overlay);
        const close = () => overlay.remove();
        overlay.querySelector('#se-run').addEventListener('click', () => { close(); sfx('select'); startMatch('run'); });
        overlay.querySelectorAll('[data-se-level]').forEach((b) => {
            b.addEventListener('click', () => {
                close(); sfx('select');
                selectedLevel = b.dataset.seLevel;
                startMatch('single');
            });
        });
        overlay.querySelector('#se-hotseat').addEventListener('click', () => { close(); sfx('select'); startMatch('hotseat'); });
    }

    function showWinnerModal(winnerIdx) {
        if (destroyed || endOverlay) return;
        banner = null;
        const w = players[winnerIdx];
        const l = players[1 - winnerIdx];
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay';
        const modal = document.createElement('div');
        modal.className = 'modal';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-labelledby', 'se-winner');
        modal.innerHTML = `
            <h2 id="se-winner">${escapeHtml(w.short)} WINS THE DUEL</h2>
            <p class="final-score">${escapeHtml(w.short)} dealt <strong>${Math.round(w.dmgBattle)}</strong> damage in
            ${w.shots} shot${w.shots === 1 ? '' : 's'} — ${escapeHtml(l.short)} held $${comma(l.cash)} to spend it on regrets.</p>
            <div class="modal-actions">
                <button type="button" id="se-again" class="btn btn-primary">Rematch</button>
                <button type="button" id="se-home" class="btn btn-ghost">Home</button>
            </div>`;
        overlay.appendChild(modal);
        container.appendChild(overlay);
        endOverlay = overlay;
        overlay.querySelector('#se-home').addEventListener('click', () => {
            window.dispatchEvent(new CustomEvent('hub:home'));
        });
        overlay.querySelector('#se-again').addEventListener('click', () => {
            removeEnd();
            startMatch(mode);
        });
    }
    function removeEnd() {
        if (endOverlay) { endOverlay.remove(); endOverlay = null; }
    }
    function showEndModal() {
        if (destroyed || endOverlay) return;
        banner = null;
        const finalScore = Math.round(score);
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay';
        const modal = document.createElement('div');
        modal.className = 'modal';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-labelledby', 'se-end');
        modal.innerHTML = `
            <h2 id="se-end">RUN INCINERATED</h2>
            <p class="final-score">${foeName(roundIdx)} gets the trophy this time.</p>
            <p class="final-score">Rounds cleared: <strong>${roundIdx - 1}</strong> · Final score: <strong>${finalScore}</strong></p>
            <ol class="leaderboard" id="se-leaderboard" aria-live="polite">${renderLeaderboard()}</ol>
            <form id="se-initials-form" class="initials-form" autocomplete="off">
                <label for="se-initials">Your Initials</label>
                <input id="se-initials" name="initials" maxlength="3" placeholder="BOOM" spellcheck="false" autocomplete="off" autocapitalize="characters">
            </form>
            <div class="modal-actions">
                <button type="submit" form="se-initials-form" id="se-save" class="btn btn-primary">Save Score</button>
                <button type="button" id="se-again" class="btn btn-ghost">Play Again</button>
                <button type="button" id="se-home" class="btn btn-ghost">Home</button>
            </div>`;
        overlay.appendChild(modal);
        container.appendChild(overlay);
        endOverlay = overlay;

        const form = overlay.querySelector('#se-initials-form');
        const input = overlay.querySelector('#se-initials');
        const saveBtn = overlay.querySelector('#se-save');
        const againBtn = overlay.querySelector('#se-again');
        let saved = false;
        input.addEventListener('input', () => {
            const cleaned = input.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
            if (cleaned !== input.value) input.value = cleaned;
        });
        if (finalScore > 0) {
            form.addEventListener('submit', (e) => {
                e.preventDefault();
                if (saved) return;
                saved = true;
                const initials = (input.value.trim().toUpperCase() || '???').slice(0, 3);
                saveHighScore(initials, finalScore);
                best = Math.max(best, finalScore);
                syncScore();
                overlay.querySelector('#se-leaderboard').innerHTML = renderLeaderboard();
                saveBtn.textContent = 'Saved ✓';
                saveBtn.disabled = true;
                input.disabled = true;
            });
            input.focus();
        } else {
            form.remove();
            saveBtn.remove();
            againBtn.focus();
        }
        againBtn.addEventListener('click', () => {
            removeEnd();
            startMatch('run');
        });
        overlay.querySelector('#se-home').addEventListener('click', () => {
            window.dispatchEvent(new CustomEvent('hub:home'));
        });
    }

    // ---------- tick ----------
    function tick() {
        if (destroyed) return;
        driftClouds(DT);
        updateEmitters(DT);
        updateParts(DT);
        updateDecals(DT);
        if (banner) {
            banner.t -= DT;
            if (banner.t <= 0) banner = null;
        }
        flash = Math.max(0, flash - DT * 1.6);
        shakeAmp = Math.max(0, shakeAmp - DT * 42);
        for (let i = texts.length - 1; i >= 0; i--) {
            const t = texts[i];
            t.t += DT;
            t.y -= 26 * DT;
            if (t.t > 1.25) texts.splice(i, 1);
        }
        if (state === 'menu') {
            menuBoomT -= DT;
            if (menuBoomT <= 0) {
                menuBoomT = rand(1.3, 2.6);
                const x = rand(80, W - 80);
                fxExplosion(x, heightAt(x) - rand(0, 40), rand(0.35, 0.7));
            }
            return;
        }
        if (state === 'aim' || state === 'fire' || state === 'between') {
            players.forEach((p) => updateTank(p, DT, performance.now()));
            updateZones(DT);
            updatePlane(DT);
            // a zone/fall/landslide kill can land outside the fire-settle path
            if (state === 'aim' && (!players[0].alive || !players[1].alive)) resolveDeaths();
        }
        if (state === 'aim') {
            const p = players[current];
            if (p.isCPU) {
                aiTimer -= DT;
                if (aiTimer <= 0 && aiPlan) aiFire();
            } else {
                turnLeft -= DT;
                if (turnLeft <= 0) {
                    if (p.cash < p.weapon.cost) p.weapon = CANNON;
                    setLog('Time! Auto-firing the current setup.');
                    fireWeapon(p);
                }
            }
        } else if (state === 'fire') {
            stepProjectiles(DT);
            if (projs.length === 0 && pending === 0) {
                settleT += DT;
                if (settleT > 0.45) resolveDeaths();
            } else {
                settleT = 0;
            }
        }
    }

    // ---------- render ----------
    let lastTs = 0;
    function frame(ts) {
        if (destroyed) return;
        const alpha = clamp((ts - lastTs) / TICK_MS, 0, 1) || 0;
        lastTs = ts;
        draw(ctx, ts, alpha);
        rafId = requestAnimationFrame(frame);
    }
    function txt(c, s, x, y, size, color, align, weight) {
        c.font = `${weight || 600} ${size}px "Inter", system-ui, sans-serif`;
        c.textAlign = align || 'center';
        c.fillStyle = color;
        c.fillText(s, x, y);
    }
    function aimPreview() {
        if (state !== 'aim' || !humanCurrent()) return [];
        const p = players[current];
        if (!p.alive) return [];
        const w = p.weapon;
        if (w.plane) return [];
        const m = muzzleOf(p);
        const v = w.speed * (0.18 + 0.82 * p.power / 100);
        let x = m.x, y = m.y, vx = m.dx * v, vy = m.dy * v;
        const pts = [];
        const dtS = 1 / 40;
        let t = 0;
        let impact = null;
        for (; t < 5; t += dtS) {
            vx += wind * dtS;
            vy += GRAV * dtS;
            x += vx * dtS;
            y += vy * dtS;
            if (x < -20 || x > W + 20 || y > H) { impact = null; break; }
            pts.push(x, y);
            if (y >= heightAt(x)) { impact = { x, y: heightAt(x) }; break; }
        }
        return { pts, show: t < 5.5, impact };
    }
    function drawHUDPanel(c, p, x, alignRight) {
        const wpx = 216, hpx = 58;
        const x0 = alignRight ? x - wpx : x;
        c.fillStyle = 'rgba(8,11,20,0.62)';
        roundRect(c, x0, 12, wpx, hpx, 12);
        c.fill();
        const active = p === players[current] && (state === 'aim' || state === 'fire');
        c.strokeStyle = active ? (p.idx === 0 ? 'rgba(251,146,60,0.9)' : 'rgba(56,189,248,0.9)') : 'rgba(255,255,255,0.12)';
        c.lineWidth = active ? 1.6 : 1;
        roundRect(c, x0, 12, wpx, hpx, 12);
        c.stroke();
        const pad = 12;
        const barX = x0 + pad;
        let label = p.isCPU && mode === 'run' ? foeName(roundIdx) : p.short;
        c.textAlign = 'left';
        txt(c, label, barX, 31, 13, '#f4f6fb', 'left', 700);
        c.textAlign = 'right';
        txt(c, `$${comma(p.cash)}`, x0 + wpx - pad, 31, 13, '#fbbf24', 'right', 700);
        // HP bar
        const hpW = wpx - pad * 2;
        c.fillStyle = 'rgba(255,255,255,0.08)';
        roundRect(c, barX, 38, hpW, 8, 4);
        c.fill();
        const hpk = p.hp / MAX_HP;
        if (hpk > 0) {
            c.fillStyle = hpk > 0.5 ? (p.idx === 0 ? '#fb923c' : '#38bdf8') : (p.idx === 0 ? '#fbbf24' : '#7dd3fc');
            roundRect(c, barX, 38, Math.max(6, hpW * hpk), 8, 4);
            c.fill();
        }
        // shield pip
        c.fillStyle = 'rgba(255,255,255,0.08)';
        roundRect(c, barX, 50, 70, 5, 2.5);
        c.fill();
        if (p.shieldMeter > 0) {
            c.fillStyle = p.shieldOn ? '#67e8f9' : 'rgba(103,232,249,0.5)';
            roundRect(c, barX, 50, Math.max(4, 70 * (p.shieldMeter / 40)), 5, 2.5);
            c.fill();
        }
        txt(c, `${p.weapon.glyph} ${p.weapon.name}`, x0 + wpx - pad, 56, 10.5, 'rgba(154,163,181,1)', 'right', 600);
    }
    function drawWind(c) {
        const cx = W / 2;
        const mag = Math.abs(wind) / WIND_MAX;
        const dirSign = wind >= 0 ? 1 : -1;
        c.fillStyle = 'rgba(8,11,20,0.55)';
        roundRect(c, cx - 74, 12, 148, 30, 12);
        c.fill();
        // chevrons
        const n = 1 + Math.round(mag * 3);
        for (let i = 0; i < n; i++) {
            const off = (i - (n - 1) / 2) * 12;
            c.strokeStyle = `rgba(244,246,251,${0.35 + mag * 0.5})`;
            c.lineWidth = 2;
            c.beginPath();
            c.moveTo(cx - 44 + off, 22);
            c.lineTo(cx - 40 + off + dirSign * 7, 27);
            c.lineTo(cx - 44 + off, 32);
            c.stroke();
        }
        txt(c, `${Math.round(Math.abs(wind) / 15)} m/s`, cx + 34, 32, 13, '#f4f6fb', 'center', 700);
        // turn timer bar (human aim only)
        if (state === 'aim' && players[current] && !players[current].isCPU) {
            const k = clamp(turnLeft / TURN_S, 0, 1);
            c.fillStyle = 'rgba(255,255,255,0.1)';
            roundRect(c, cx - 74, 46, 148, 5, 2.5);
            c.fill();
            c.fillStyle = turnLeft < 10 ? '#f45b69' : '#6c8cff';
            if (k > 0) { roundRect(c, cx - 74, 46, Math.max(4, 148 * k), 5, 2.5); c.fill(); }
        }
    }
    function drawTrail(c, pr) {
        const n = pr.trail.length / 2;
        if (n < 2) return;
        c.globalCompositeOperation = 'lighter';
        for (let i = 1; i < n; i++) {
            const k = i / n;
            c.strokeStyle = hexA(pr.w.color, 0.06 + k * 0.5);
            c.lineWidth = (pr.w.rail ? 2.6 : 2) * k + 0.4;
            c.beginPath();
            c.moveTo(pr.trail[(i - 1) * 2], pr.trail[(i - 1) * 2 + 1]);
            c.lineTo(pr.trail[i * 2], pr.trail[i * 2 + 1]);
            c.stroke();
        }
        c.globalCompositeOperation = 'source-over';
    }
    function drawProj(c, pr, alpha) {
        const x = lerp(pr.lx, pr.x, alpha);
        const y = lerp(pr.ly, pr.y, alpha);
        c.globalCompositeOperation = 'lighter';
        const g = c.createRadialGradient(x, y, 0, x, y, pr.w.rail ? 12 : 9);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.4, pr.w.color);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        c.fillStyle = g;
        c.beginPath();
        c.arc(x, y, pr.w.rail ? 12 : 9, 0, Math.PI * 2);
        c.fill();
        c.globalCompositeOperation = 'source-over';
        c.fillStyle = pr.w.id === 'rubber' ? '#ef4444' : '#1c1e26';
        c.beginPath();
        c.arc(x, y, pr.w.id === 'rubber' ? 4.6 : 3.2, 0, Math.PI * 2);
        c.fill();
    }
    function draw(c, now, alpha) {
        c.setTransform(DPR, 0, 0, DPR, 0, 0);
        c.clearRect(0, 0, W, H);
        c.save();
        if (shakeAmp > 0.2) c.translate(rand(-1, 1) * shakeAmp, rand(-1, 1) * shakeAmp);
        c.drawImage(bgBuf, 0, 0, W, H);
        drawClouds(c, now);
        c.drawImage(terrBuf, 0, 0, W, H);
        zones.forEach((z) => {
            c.globalCompositeOperation = 'lighter';
            const g = c.createRadialGradient(z.x, z.y, 2, z.x, z.y, 40);
            g.addColorStop(0, `rgba(255,140,60,${0.3 + Math.sin(now * 0.02) * 0.08})`);
            g.addColorStop(1, 'rgba(255,120,40,0)');
            c.fillStyle = g;
            c.beginPath();
            c.arc(z.x, z.y, 40, 0, Math.PI * 2);
            c.fill();
            c.globalCompositeOperation = 'source-over';
        });
        terr.trees.forEach((t) => drawTree(c, t, now));
        drawDecals(c);
        if (state !== 'menu') players.forEach((p) => drawTank(c, p, now, p === players[current] && state === 'aim' && !p.isCPU));
        // trajectory preview
        const prev = aimPreview();
        if (prev.pts && prev.pts.length) {
            const total = prev.pts.length / 2;
            const upto = Math.max(6, Math.floor(total * 0.45));
            c.globalCompositeOperation = 'lighter';
            for (let i = 0; i < upto; i++) {
                const k = i / upto;
                c.fillStyle = hexA('#8fd4ff', 0.55 * (1 - k) + 0.12);
                c.beginPath();
                c.arc(prev.pts[i * 2], prev.pts[i * 2 + 1], i % 3 === 0 ? 2.4 : 1.4, 0, Math.PI * 2);
                c.fill();
            }
            c.globalCompositeOperation = 'source-over';
        }
        drawPlane(c);
        projs.forEach((pr) => { if (!pr.dead) { drawTrail(c, pr); drawProj(c, pr, alpha); } });
        drawParts(c);
        texts.forEach((t) => {
            const k = 1 - t.t / 1.25;
            c.globalAlpha = k;
            txt(c, t.text, t.x, t.y, 14, t.color, 'center', 800);
            c.globalAlpha = 1;
        });
        c.restore();
        if (flash > 0) {
            c.fillStyle = `rgba(255,250,235,${(reduced() ? 0.3 : 0.9) * flash})`;
            c.fillRect(0, 0, W, H);
        }
        // HUD (outside shake)
        if (state !== 'menu') {
            drawHUDPanel(c, players[0], 16, false);
            drawHUDPanel(c, players[1], W - 16, true);
            drawWind(c);
            if (mode === 'run') txt(c, `ROUND ${roundIdx} · ${foeName(roundIdx)}`, W / 2, 68, 11, 'rgba(154,163,181,0.9)', 'center', 600);
        }
        if (banner) {
            const k = banner.t > 1.8 ? (2.1 - banner.t) / 0.3 : Math.min(1, banner.t / 0.5);
            c.globalAlpha = clamp(k, 0, 1);
            txt(c, banner.text, W / 2, H * 0.4, 40, '#f4f6fb', 'center', 800);
            if (banner.sub) txt(c, banner.sub, W / 2, H * 0.4 + 26, 14, '#9aa3b5', 'center', 600);
            c.globalAlpha = 1;
        }
        // vignette
        c.fillStyle = vignette;
        c.fillRect(0, 0, W, H);
    }
    const vignette = (() => {
        const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, H * 0.95);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(1, 'rgba(5,8,18,0.4)');
        return g;
    })();

    // ---------- boot ----------
    function startLoop() {
        stopLoop();
        tickId = setInterval(tick, TICK_MS);
        lastTs = performance.now();
        rafId = requestAnimationFrame(frame);
    }
    function stopLoop() {
        if (tickId) clearInterval(tickId);
        tickId = 0;
        if (rafId) cancelAnimationFrame(rafId);
        rafId = 0;
    }

    // menu backdrop world
    genTerrain(rand(180, 300), rand(660, 800));
    initClouds();
    syncScore();
    syncControls();
    startLoop();
    showModeSelect();

    const gestureResume = () => {
        if (destroyed) return;
        const ac = getAudio();
        if (ac) ac.resume().catch(() => { /* needs a gesture */ });
    };
    function pageTouchMoveHandler(e) {
        if (destroyed) return;
        if (e.target instanceof Element && e.target.closest('#game-container')) e.preventDefault();
    }
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keydown', gestureResume, { once: true });
    window.addEventListener('pointerdown', gestureResume, { once: true });
    canvas.addEventListener('pointerdown', onCanvasPointerDown);
    canvas.addEventListener('pointermove', onCanvasPointerMove);
    canvas.addEventListener('pointerup', onCanvasPointerUp);
    canvas.addEventListener('pointercancel', onCanvasPointerUp);
    document.addEventListener('touchmove', pageTouchMoveHandler, { passive: false });

    return {
        destroy: () => {
            destroyed = true;
            stopLoop();
            clearTimers();
            window.removeEventListener('keydown', onKeyDown);
            window.removeEventListener('keydown', gestureResume);
            window.removeEventListener('pointerdown', gestureResume);
            canvas.removeEventListener('pointerdown', onCanvasPointerDown);
            canvas.removeEventListener('pointermove', onCanvasPointerMove);
            canvas.removeEventListener('pointerup', onCanvasPointerUp);
            canvas.removeEventListener('pointercancel', onCanvasPointerUp);
            document.removeEventListener('touchmove', pageTouchMoveHandler);
            try { if (audioCtx) audioCtx.close(); } catch (e) { /* already closed */ }
            container.innerHTML = '';
        }
    };
}
