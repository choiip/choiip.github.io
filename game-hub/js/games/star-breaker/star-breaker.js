export function init(container) {
    // =====================================================================
    // STARBREAKER — neon vertical space shooter (PRD: design/star-breaker-prd.md)
    //
    // Fixed-timestep logic on setInterval(tick, TICK_MS); rendering runs on
    // requestAnimationFrame and interpolates entity positions between the last
    // two ticks, so game speed is identical on any machine. Asteroids are
    // procedural jagged polygons; big rocks split into smaller, faster ones.
    // Three hits end the run. Canvas art + oscillator SFX only — no assets.
    // =====================================================================

    const STORAGE_KEY = 'star-breaker_highscores';

    // ---------- field & tuning ----------
    const W = 440;
    const H = 640;
    const TICK_MS = 1000 / 60;
    const STEP = TICK_MS / 1000;

    const SHIP_R = 10;                 // collision circle
    const SHIP_MAXV = 400;             // px/s (keys + stick top speed)
    const SHIP_ACC = 2400;             // px/s² keyboard thrust
    const FIRE_S = 0.16;               // auto-fire repeat interval
    const BULLET_SPD = 620;
    const BULLET_R = 3;
    const LIVES = 3;
    const MAX_LIVES = 5;
    const INVULN_S = 1.5;
    const SHIELD_S = 10;               // shield power-up duration
    const SHATTER_P = 0.25;            // large rock → unshootable gray shards
    const DEATH_S = 1.0;               // death beat before the modal
    const RAMP_S = 150;                // seconds to reach max difficulty
    const SPAWN_CAP = 16;
    const PARTICLE_CAP = 460;

    // tier table (PRD §3); shard is the unshootable fragment tier
    const TIERS = {
        large: { rMin: 30, rMax: 38, mul: 0.60, glow: '#a78bfa', boom: 'large' },
        medium: { rMin: 17, rMax: 22, mul: 0.80, glow: '#e879f9', boom: 'medium' },
        small: { rMin: 10, rMax: 13, mul: 1.00, glow: '#fb7185', boom: 'small' },
        shard: { rMin: 8, rMax: 12, mul: 1.35, glow: '#94a3b8', boom: 'small', shootable: false }
    };

    // power-up drops (PRD §3a): drop chance per destroyed tier
    const DROP_CHANCE = { large: 0.14, medium: 0.09, small: 0.05 };
    const POWERUPS = {
        shield: { color: '#22d3ee', label: 'S' },
        bonus: { color: '#fbbf24', label: '+' },
        life: { color: '#f472b6', label: '\u2665' }
    };

    const COLORS = {
        ship: '#22d3ee',
        bullet: '#22d3ee',
        flame1: '#fbbf24',
        flame2: '#f472b6'
    };

    const rand = (lo, hi) => lo + Math.random() * (hi - lo);
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

    // ---------- DOM ----------
    const scoreDisplay = document.createElement('div');
    scoreDisplay.className = 'score-display';

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    canvas.className = 'game-canvas';
    canvas.style.touchAction = 'none';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'Starbreaker: a neon space shooter. Fly with the mouse or WASD; the cannons fire automatically; on touch, drag anywhere to fly. Blast asteroids, catch power-ups, dodge rocks, three hits end the run.');

    const touchHint = document.createElement('p');
    touchHint.className = 'touch-hint';
    touchHint.textContent = 'Drag anywhere on the field to fly — the cannons fire automatically.';

    container.append(scoreDisplay, canvas, touchHint);
    const ctx = canvas.getContext('2d');

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const reduced = () => prefersReducedMotion.matches;
    const touchMode = window.matchMedia('(hover: none) and (pointer: coarse)').matches
        || ('ontouchstart' in window);

    // ---------- helpers ----------
    function hexA(hex, a) {
        const n = parseInt(hex.slice(1), 16);
        return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
    }

    function escapeHtml(value) {
        return String(value).replace(/[&<>"']/g, (ch) => (
            { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
        ));
    }

    function getScores() {
        try {
            return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
        } catch (e) {
            return [];
        }
    }

    function saveHighScore(initials, score) {
        const scores = getScores();
        scores.push({ initials, score, date: new Date().toISOString().slice(0, 10) });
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

    // ---------- audio (oscillators + shared noise buffer only) ----------
    let audioCtx = null;
    let sfxBus = null;
    let noiseBuf = null;

    function getAudio() {
        if (!audioCtx) {
            const AC = window.AudioContext || window.webkitAudioContext;
            if (!AC) return null;
            audioCtx = new AC();
            sfxBus = audioCtx.createGain();
            sfxBus.gain.value = 0.6;
            sfxBus.connect(audioCtx.destination);
            const len = Math.floor(audioCtx.sampleRate * 0.8);
            noiseBuf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
            const data = noiseBuf.getChannelData(0);
            for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
        }
        return audioCtx;
    }

    // house signature: playSound(freq, type, duration) with optional sweep/vol
    function playSound(freq, type, duration, vol, sweepTo, delay) {
        if (!audioCtx || audioCtx.state !== 'running') return;
        const t0 = audioCtx.currentTime + (delay || 0);
        const o = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        o.type = type;
        o.frequency.setValueAtTime(freq, t0);
        if (sweepTo) o.frequency.exponentialRampToValueAtTime(sweepTo, t0 + duration);
        g.gain.setValueAtTime(vol, t0);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + duration);
        o.connect(g);
        g.connect(sfxBus);
        o.start(t0);
        o.stop(t0 + duration + 0.02);
    }

    function noiseBurst(duration, vol, filterFreq) {
        if (!audioCtx || audioCtx.state !== 'running') return;
        const t0 = audioCtx.currentTime;
        const src = audioCtx.createBufferSource();
        src.buffer = noiseBuf;
        const filter = audioCtx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(filterFreq, t0);
        filter.frequency.exponentialRampToValueAtTime(Math.max(60, filterFreq * 0.25), t0 + duration);
        const g = audioCtx.createGain();
        g.gain.setValueAtTime(vol, t0);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + duration);
        src.connect(filter);
        filter.connect(g);
        g.connect(sfxBus);
        src.start(t0);
        src.stop(t0 + duration + 0.02);
    }

    function sfxLaser() { playSound(980, 'square', 0.08, 0.06, 220); }
    function sfxBoom(size) {
        if (size === 'small') { playSound(300, 'triangle', 0.12, 0.16, 90); noiseBurst(0.18, 0.16, 900); }
        else if (size === 'medium') { playSound(230, 'triangle', 0.18, 0.22, 70); noiseBurst(0.26, 0.22, 700); }
        else { playSound(180, 'sawtooth', 0.28, 0.28, 45); noiseBurst(0.36, 0.28, 520); }
    }
    function sfxHurt() { playSound(320, 'sawtooth', 0.4, 0.3, 48); noiseBurst(0.3, 0.22, 600); }
    function sfxPickup(kind) {
        if (kind === 'shield') {
            playSound(660, 'sine', 0.1, 0.16);
            playSound(880, 'sine', 0.14, 0.16, null, 0.09);
        } else if (kind === 'bonus') {
            playSound(880, 'triangle', 0.09, 0.16);
            playSound(1175, 'triangle', 0.12, 0.16, null, 0.07);
        } else {
            playSound(523, 'sine', 0.1, 0.16);
            playSound(659, 'sine', 0.1, 0.16, null, 0.09);
            playSound(784, 'sine', 0.16, 0.18, null, 0.18);
        }
    }
    function sfxShieldHit() {
        // high metallic clink — clearly apart from the damage saw and pickup chimes
        playSound(1200, 'square', 0.06, 0.16, 420);
        noiseBurst(0.1, 0.14, 2600);
    }
    function sfxGameOver() {
        playSound(440, 'sine', 0.18, 0.2, null, 0);
        playSound(370, 'sine', 0.18, 0.2, null, 0.2);
        playSound(294, 'sine', 0.34, 0.22, null, 0.4);
    }
    function sfxLaunch() { playSound(330, 'sine', 0.26, 0.18, 660); }

    // ---------- starfield (3 parallax layers, PRD §6) ----------
    const starLayers = [
        { speed: 14, size: 1, alpha: 0.35, stars: [] },
        { speed: 34, size: 1.4, alpha: 0.6, stars: [] },
        { speed: 66, size: 2, alpha: 0.9, stars: [] }
    ];
    const STAR_COUNTS = [42, 26, 12];
    starLayers.forEach((layer, li) => {
        for (let i = 0; i < STAR_COUNTS[li]; i++) {
            layer.stars.push({ x: Math.random() * W, y: Math.random() * H, tw: Math.random() * Math.PI * 2 });
        }
    });

    // ---------- run state ----------
    let state = 'ready';               // 'ready' | 'playing' | 'dying' | 'over'
    let destroyed = false;
    let tickId = null;
    let rafId = null;
    let lastTickAt = 0;

    let score = 0;
    let bestScore = 0;
    let lives = LIVES;
    let elapsed = 0;
    let spawnTimer = 0;
    let fireCooldown = 0;
    let invuln = 0;
    let shieldT = 0;
    let shieldBlockCd = 0;
    let deathTimer = 0;
    let shakeT = 0;

    const ship = { x: W / 2, y: H - 90, px: W / 2, py: H - 90, vx: 0, vy: 0 };
    let asteroids = [];
    let bullets = [];
    let particles = [];
    let rings = [];
    let powerups = [];
    let lastScoreText = '';

    // input state
    const keys = new Set();
    let controlMode = 'keys';          // 'keys' | 'mouse' | 'stick'
    const mouse = { x: W / 2, y: H - 90, seen: false };
    const touchPointers = new Map();   // pointerId -> { bx, by, x, y }
    let stick = null;                  // active stick pointer record

    // ---------- HUD ----------
    function updateScoreHud() {
        const text = `Score: ${score} · Best: ${bestScore}`;
        if (text !== lastScoreText) {
            lastScoreText = text;
            scoreDisplay.textContent = text;
        }
    }

    // ---------- difficulty & spawning ----------
    const difficulty = () => Math.min(1, elapsed / RAMP_S);

    function makeAsteroid(tierKey, x, y, parentVx, parentVy) {
        const tier = TIERS[tierKey];
        const r = rand(tier.rMin, tier.rMax);
        const d = difficulty();
        const baseVy = (62 + 188 * d) * tier.mul;
        const n = 8 + Math.floor(Math.random() * 4);
        const radii = [];
        for (let i = 0; i < n; i++) radii.push(rand(0.7, 1.18));
        let vx;
        let vy;
        if (parentVx != null) {
            // fragment: inherit a share of the parent drift, fan out
            vx = parentVx * 0.35 + rand(-95, 95);
            vy = Math.max(40, (parentVy || 0) * 0.35 + baseVy * rand(0.55, 0.9));
        } else {
            vx = rand(-55, 55);
            vy = baseVy * rand(0.85, 1.15);
        }
        return {
            tier: tierKey, r, n, radii,
            x, y, px: x, py: y, vx, vy,
            rot: rand(0, Math.PI * 2), vrot: rand(-1.6, 1.6),
            glow: tier.glow, boom: tier.boom,
            shootable: tier.shootable !== false
        };
    }

    function spawnTop() {
        const roll = Math.random();
        const tierKey = roll < 0.4 ? 'large' : roll < 0.75 ? 'medium' : 'small';
        const tier = TIERS[tierKey];
        const r = (tier.rMin + tier.rMax) / 2;
        return makeAsteroid(tierKey, rand(r + 8, W - r - 8), -r - 6);
    }

    function splitChildren(a) {
        if (a.tier === 'large') {
            if (Math.random() < SHATTER_P) {
                // shatter: deadly but unshootable gray shards (PRD §3)
                const n = Math.random() < 0.5 ? 3 : 2;
                for (let i = 0; i < n; i++) asteroids.push(makeAsteroid('shard', a.x, a.y, a.vx, a.vy));
            } else {
                const n = Math.random() < 0.4 ? 3 : 2;
                for (let i = 0; i < n; i++) asteroids.push(makeAsteroid('medium', a.x, a.y, a.vx, a.vy));
            }
        } else if (a.tier === 'medium') {
            for (let i = 0; i < 2; i++) asteroids.push(makeAsteroid('small', a.x, a.y, a.vx, a.vy));
        }
    }

    // ---------- power-ups ----------
    function maybeDropPowerup(a) {
        if (a.tier === 'shard') return;
        if (Math.random() >= DROP_CHANCE[a.tier]) return;
        const roll = Math.random();
        const kind = roll < 0.4 ? 'shield' : roll < 0.75 ? 'bonus' : 'life';
        powerups.push({
            kind, x: a.x, y: a.y,
            vx: rand(-18, 18), vy: 75,
            phase: rand(0, Math.PI * 2)
        });
    }

    function collectPowerup(p) {
        const spec = POWERUPS[p.kind];
        burst(p.x, p.y, spec.color, 14, true);
        shockRing(p.x, p.y, spec.color, 200);
        sfxPickup(p.kind);
        if (p.kind === 'shield') {
            shieldT = SHIELD_S;
        } else if (p.kind === 'bonus') {
            score += 100;
        } else if (lives < MAX_LIVES) {
            lives++;
        } else {
            score += 100;   // at the life cap a heart converts to points
        }
        updateScoreHud();
    }

    // ---------- effects ----------
    function burst(x, y, color, count, hot) {
        if (reduced()) return;
        for (let i = 0; i < count && particles.length < PARTICLE_CAP; i++) {
            const ang = rand(0, Math.PI * 2);
            const spd = rand(40, 260);
            particles.push({
                x, y,
                vx: Math.cos(ang) * spd,
                vy: Math.sin(ang) * spd,
                life: rand(0.35, 0.8), max: 0.8,
                size: rand(1.5, 3.5),
                color: hot && Math.random() < 0.3 ? '#ffffff' : color
            });
        }
    }

    function shockRing(x, y, color, rv) {
        if (reduced()) return;
        rings.push({ x, y, r: 4, rv, life: 0.26, max: 0.26, color });
    }

    function shake(seconds) {
        if (!reduced()) shakeT = seconds;
    }

    // ---------- run control ----------
    function resetRun() {
        score = 0;
        lives = LIVES;
        elapsed = 0;
        spawnTimer = 0.9;
        fireCooldown = 0;
        invuln = 0;
        shieldT = 0;
        shieldBlockCd = 0;
        deathTimer = 0;
        shakeT = 0;
        asteroids = [];
        bullets = [];
        particles = [];
        rings = [];
        powerups = [];
        ship.x = ship.px = W / 2;
        ship.y = ship.py = H - 90;
        ship.vx = ship.vy = 0;
        keys.clear();
        touchPointers.clear();
        stick = null;
        updateScoreHud();
    }

    function startLoop() {
        stopLoop();
        lastTickAt = performance.now();
        tickId = setInterval(tick, TICK_MS);
        rafId = requestAnimationFrame(frame);
    }

    function stopLoop() {
        if (tickId != null) { clearInterval(tickId); tickId = null; }
        if (rafId != null) { cancelAnimationFrame(rafId); rafId = null; }
    }

    function beginRun() {
        if (state === 'playing' || state === 'dying' || destroyed) return;
        if (readyOverlay) { readyOverlay.remove(); readyOverlay = null; }
        if (endOverlay) { endOverlay.remove(); endOverlay = null; }
        const ac = getAudio();
        if (ac) ac.resume().catch(() => { /* needs a gesture */ });
        resetRun();
        state = 'playing';
        sfxLaunch();
        startLoop();
    }

    function gameOver() {
        state = 'over';
        stopLoop();
        sfxGameOver();
        bestScore = Math.max(bestScore, score);
        updateScoreHud();
        showEndModal();
    }

    function damageShip() {
        lives--;
        invuln = INVULN_S;
        shake(0.35);
        burst(ship.x, ship.y, COLORS.ship, 30, true);
        shockRing(ship.x, ship.y, COLORS.ship, 320);
        if (lives <= 0) {
            state = 'dying';
            deathTimer = DEATH_S;
            burst(ship.x, ship.y, COLORS.flame1, 40, true);
            burst(ship.x, ship.y, COLORS.flame2, 30, false);
            sfxBoom('large');
        } else {
            sfxHurt();
        }
    }

    // ---------- fixed-step logic ----------
    function stickVector() {
        if (!stick) return null;
        const dx = stick.x - stick.bx;
        const dy = stick.y - stick.by;
        const len = Math.hypot(dx, dy);
        const R = 48;
        const DEAD = 0.16;
        if (len < R * DEAD) return null;
        const scale = Math.min(1, len / R);
        return { x: (dx / len) * scale, y: (dy / len) * scale };
    }

    function updateShip(dt) {
        ship.px = ship.x;
        ship.py = ship.y;
        const sv = stickVector();
        if (sv) {
            controlMode = 'stick';
            const k = Math.min(1, 10 * dt);
            ship.vx += (sv.x * SHIP_MAXV - ship.vx) * k;
            ship.vy += (sv.y * SHIP_MAXV - ship.vy) * k;
        } else if (controlMode === 'mouse' && mouse.seen) {
            // smooth follow: exponential approach, capped travel per tick.
            // Convert the step into velocity so the shared integration below
            // moves the ship exactly once.
            let mx = (mouse.x - ship.x) * (1 - Math.exp(-16 * dt));
            let my = (mouse.y - ship.y) * (1 - Math.exp(-16 * dt));
            const maxStep = 900 * dt;
            const mlen = Math.hypot(mx, my);
            if (mlen > maxStep) { mx = (mx / mlen) * maxStep; my = (my / mlen) * maxStep; }
            ship.vx = mx / dt;
            ship.vy = my / dt;
        } else {
            const ax = (keys.has('right') ? 1 : 0) - (keys.has('left') ? 1 : 0);
            const ay = (keys.has('down') ? 1 : 0) - (keys.has('up') ? 1 : 0);
            if (ax || ay) {
                const len = Math.hypot(ax, ay);
                ship.vx += (ax / len) * SHIP_ACC * dt;
                ship.vy += (ay / len) * SHIP_ACC * dt;
                const spd = Math.hypot(ship.vx, ship.vy);
                if (spd > SHIP_MAXV) { ship.vx = (ship.vx / spd) * SHIP_MAXV; ship.vy = (ship.vy / spd) * SHIP_MAXV; }
            } else {
                const fr = Math.exp(-6 * dt);
                ship.vx *= fr;
                ship.vy *= fr;
            }
        }
        ship.x += ship.vx * dt;
        ship.y += ship.vy * dt;
        if (ship.x < 16) { ship.x = 16; ship.vx = 0; }
        if (ship.x > W - 16) { ship.x = W - 16; ship.vx = 0; }
        if (ship.y < 16) { ship.y = 16; ship.vy = 0; }
        if (ship.y > H - 16) { ship.y = H - 16; ship.vy = 0; }
    }

    function tick() {
        if (destroyed) return;
        lastTickAt = performance.now();
        const dt = STEP;

        // starfield drift
        for (const layer of starLayers) {
            for (const s of layer.stars) {
                s.y += layer.speed * dt;
                if (s.y > H) { s.y = -2; s.x = Math.random() * W; }
            }
        }

        // particles & rings always update
        for (let i = particles.length - 1; i >= 0; i--) {
            const p = particles[i];
            p.life -= dt;
            if (p.life <= 0) { particles.splice(i, 1); continue; }
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.vx *= 0.92;
            p.vy *= 0.92;
        }
        for (let i = rings.length - 1; i >= 0; i--) {
            const r = rings[i];
            r.life -= dt;
            if (r.life <= 0) { rings.splice(i, 1); continue; }
            r.r += r.rv * dt;
        }
        if (shakeT > 0) shakeT = Math.max(0, shakeT - dt);

        if (state === 'dying') {
            deathTimer -= dt;
            if (deathTimer <= 0) gameOver();
            return;
        }
        if (state !== 'playing') return;

        elapsed += dt;
        if (invuln > 0) invuln -= dt;
        if (shieldT > 0) shieldT -= dt;
        if (shieldBlockCd > 0) shieldBlockCd -= dt;
        if (fireCooldown > 0) fireCooldown -= dt;

        updateShip(dt);

        // cannons are automatic — no ammo, no reload, no fire control (PRD §2)
        if (fireCooldown <= 0) {
            fireCooldown = FIRE_S;
            bullets.push({ x: ship.x, y: ship.y - 18, py: ship.y - 18 });
            sfxLaser();
        }

        // bullets
        for (let i = bullets.length - 1; i >= 0; i--) {
            const b = bullets[i];
            b.py = b.y;
            b.y -= BULLET_SPD * dt;
            if (b.y < -16) bullets.splice(i, 1);
        }

        // asteroid spawning
        spawnTimer -= dt;
        if (spawnTimer <= 0 && asteroids.length < SPAWN_CAP) {
            asteroids.push(spawnTop());
            const d = difficulty();
            if (d > 0.5 && Math.random() < 0.35 && asteroids.length < SPAWN_CAP) asteroids.push(spawnTop());
            const every = 1.5 + (0.55 - 1.5) * d;
            spawnTimer = every * rand(0.7, 1.3);
        }

        // asteroid motion (side-wall bounce, despawn below the bottom edge)
        for (let i = asteroids.length - 1; i >= 0; i--) {
            const a = asteroids[i];
            a.px = a.x;
            a.py = a.y;
            a.x += a.vx * dt;
            a.y += a.vy * dt;
            a.rot += a.vrot * dt;
            if (a.x < a.r) { a.x = a.r; a.vx = Math.abs(a.vx); }
            if (a.x > W - a.r) { a.x = W - a.r; a.vx = -Math.abs(a.vx); }
            if (a.y > H + a.r + 8) asteroids.splice(i, 1);
        }

        // power-ups drift down; fly into one to collect it
        for (let i = powerups.length - 1; i >= 0; i--) {
            const p = powerups[i];
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            if (p.y > H + 16) { powerups.splice(i, 1); continue; }
            const dx = p.x - ship.x;
            const dy = p.y - ship.y;
            const rr = 12 + SHIP_R + 2;
            if (dx * dx + dy * dy < rr * rr) {
                powerups.splice(i, 1);
                collectPowerup(p);
            }
        }

        // bullets vs shootable asteroids (shards let bullets pass through)
        for (let i = bullets.length - 1; i >= 0; i--) {
            const b = bullets[i];
            for (let j = asteroids.length - 1; j >= 0; j--) {
                const a = asteroids[j];
                if (!a.shootable) continue;
                const dx = a.x - b.x;
                const dy = a.y - b.y;
                if (dx * dx + dy * dy < (a.r + BULLET_R) * (a.r + BULLET_R)) {
                    bullets.splice(i, 1);
                    asteroids.splice(j, 1);
                    score += 10;
                    maybeDropPowerup(a);
                    updateScoreHud();
                    burst(a.x, a.y, a.glow, a.tier === 'large' ? 22 : a.tier === 'medium' ? 15 : 11, true);
                    shockRing(a.x, a.y, a.glow, a.tier === 'large' ? 260 : 180);
                    sfxBoom(a.boom);
                    splitChildren(a);
                    break;
                }
            }
        }

        // asteroids vs ship — a shield blocks everything; shields don't absorb
        if (invuln <= 0) {
            for (const a of asteroids) {
                const dx = a.x - ship.x;
                const dy = a.y - ship.y;
                const rr = a.r * 0.82 + SHIP_R;
                if (dx * dx + dy * dy < rr * rr) {
                    if (shieldT > 0) {
                        // each blocked rock drains 1 s off the shield; the
                        // cooldown also gives continuous contact a grace so a
                        // single grinding rock can't empty the bubble instantly
                        if (shieldBlockCd <= 0) {
                            shieldBlockCd = 0.4;
                            shieldT = Math.max(0, shieldT - 1);
                            sfxShieldHit();
                            burst(a.x, a.y, POWERUPS.shield.color, 8, false);
                            shockRing(ship.x, ship.y, POWERUPS.shield.color, 240);
                        }
                    } else {
                        damageShip();
                    }
                    break;
                }
            }
        }
    }

    // ---------- rendering ----------
    function drawShip(g, x, y, scale, alpha, flame) {
        g.save();
        g.translate(x, y);
        g.scale(scale, scale);
        g.globalAlpha = alpha;
        // engine flame
        const thrusting = controlMode === 'keys'
            ? (keys.has('up') || keys.has('down') || keys.has('left') || keys.has('right'))
            : true;
        if (flame && thrusting && !reduced()) {
            const flick = rand(6, 13);
            g.beginPath();
            g.moveTo(-4, 10);
            g.lineTo(0, 12 + flick);
            g.lineTo(4, 10);
            g.closePath();
            g.fillStyle = Math.random() < 0.5 ? COLORS.flame1 : COLORS.flame2;
            g.fill();
        }
        // hull (neon double-stroke glow)
        g.beginPath();
        g.moveTo(0, -16);
        g.lineTo(-11, 12);
        g.lineTo(-4, 7);
        g.lineTo(4, 7);
        g.lineTo(11, 12);
        g.closePath();
        g.fillStyle = '#0e1626';
        g.fill();
        g.lineJoin = 'round';
        g.strokeStyle = hexA(COLORS.ship, 0.22);
        g.lineWidth = 6;
        g.stroke();
        g.strokeStyle = COLORS.ship;
        g.lineWidth = 2;
        g.stroke();
        // cockpit
        g.beginPath();
        g.arc(0, -2, 2.6, 0, Math.PI * 2);
        g.fillStyle = '#e0feff';
        g.fill();
        g.restore();
    }

    function drawAsteroid(g, a, alpha) {
        const x = a.px + (a.x - a.px) * alpha;
        const y = a.py + (a.y - a.py) * alpha;
        g.save();
        g.translate(x, y);
        g.rotate(a.rot);
        if (!a.shootable) g.globalAlpha = 0.6;   // faded: cannot be shot
        g.beginPath();
        for (let i = 0; i < a.n; i++) {
            const ang = (i / a.n) * Math.PI * 2;
            const r = a.r * a.radii[i];
            if (i === 0) g.moveTo(Math.cos(ang) * r, Math.sin(ang) * r);
            else g.lineTo(Math.cos(ang) * r, Math.sin(ang) * r);
        }
        g.closePath();
        g.fillStyle = 'rgba(20, 26, 46, 0.9)';
        g.fill();
        g.lineJoin = 'round';
        g.strokeStyle = hexA(a.glow, 0.22);
        g.lineWidth = 5;
        g.stroke();
        g.strokeStyle = hexA(a.glow, 0.85);
        g.lineWidth = 1.6;
        g.stroke();
        g.restore();
    }

    function drawPowerup(g, p, now) {
        const spec = POWERUPS[p.kind];
        const pulse = reduced() ? 1 : 1 + 0.08 * Math.sin(now / 160 + p.phase);
        const r = 11 * pulse;
        g.save();
        g.translate(p.x, p.y);
        g.beginPath();
        g.arc(0, 0, r, 0, Math.PI * 2);
        g.fillStyle = 'rgba(14, 22, 38, 0.92)';
        g.fill();
        g.strokeStyle = hexA(spec.color, 0.25);
        g.lineWidth = 5;
        g.stroke();
        g.strokeStyle = spec.color;
        g.lineWidth = 1.8;
        g.stroke();
        g.fillStyle = spec.color;
        g.font = '700 11px sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(spec.label, 0, 1);
        g.restore();
    }

    function drawShieldRing(g, x, y, now) {
        // cyan bubble + remaining-time arc sweeping clockwise as it drains
        g.save();
        g.translate(x, y);
        g.beginPath();
        g.arc(0, 0, 24, 0, Math.PI * 2);
        g.strokeStyle = hexA(POWERUPS.shield.color, reduced() ? 0.4 : 0.25 + 0.15 * Math.sin(now / 130));
        g.lineWidth = 2;
        g.stroke();
        const frac = clamp(shieldT / SHIELD_S, 0, 1);
        g.beginPath();
        g.arc(0, 0, 24, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
        g.strokeStyle = hexA(POWERUPS.shield.color, 0.9);
        g.lineWidth = 2.5;
        g.stroke();
        g.restore();
    }

    function render(now) {
        const alpha = tickId != null
            ? Math.min(1, Math.max(0, (now - lastTickAt) / TICK_MS))
            : 1;

        ctx.clearRect(0, 0, W, H);
        ctx.save();
        if (shakeT > 0) {
            const amp = 6 * (shakeT / 0.35);
            ctx.translate(rand(-amp, amp), rand(-amp, amp));
        }

        // starfield
        for (const layer of starLayers) {
            for (const s of layer.stars) {
                let a = layer.alpha;
                if (!reduced()) a *= 0.75 + 0.25 * Math.sin(now / 500 + s.tw);
                ctx.fillStyle = `rgba(220, 235, 255, ${a.toFixed(3)})`;
                ctx.fillRect(s.x, s.y, layer.size, layer.size);
            }
        }

        // rings
        for (const r of rings) {
            const a = r.life / r.max;
            ctx.beginPath();
            ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
            ctx.strokeStyle = hexA(r.color, (a * 0.7).toFixed(3));
            ctx.lineWidth = 2;
            ctx.stroke();
        }

        // particles
        for (const p of particles) {
            const a = Math.max(0, p.life / p.max);
            ctx.globalAlpha = a;
            ctx.fillStyle = p.color;
            const sz = Math.max(0.5, p.size * a + 0.5);
            ctx.fillRect(p.x - sz / 2, p.y - sz / 2, sz, sz);
        }
        ctx.globalAlpha = 1;

        // bullets (interpolated)
        for (const b of bullets) {
            const y = b.py + (b.y - b.py) * alpha;
            ctx.fillStyle = hexA(COLORS.bullet, 0.25);
            ctx.fillRect(b.x - 2.5, y - 8, 5, 16);
            ctx.fillStyle = '#d9feff';
            ctx.fillRect(b.x - 1.25, y - 6, 2.5, 12);
        }

        // asteroids
        for (const a of asteroids) drawAsteroid(ctx, a, alpha);

        // power-ups
        for (const p of powerups) drawPowerup(ctx, p, now);

        // ship (blink while invulnerable; hidden while dying/over)
        if (state === 'playing') {
            const sx = ship.px + (ship.x - ship.px) * alpha;
            const sy = ship.py + (ship.y - ship.py) * alpha;
            const blink = invuln > 0 && Math.floor(invuln * 8) % 2 === 0;
            if (!blink) drawShip(ctx, sx, sy, 1, 1, true);
            if (shieldT > 0) drawShieldRing(ctx, sx, sy, now);
        }

        // lives glyphs
        for (let i = 0; i < Math.min(lives, MAX_LIVES); i++) {
            drawShip(ctx, W - 26 - i * 24, 24, 0.5, 0.85, false);
        }

        // touch controls: one floating joystick, anywhere on the field
        if (touchMode && (state === 'playing' || state === 'dying')) {
            if (stick) {
                ctx.beginPath();
                ctx.arc(stick.bx, stick.by, 34, 0, Math.PI * 2);
                ctx.strokeStyle = hexA(COLORS.ship, 0.35);
                ctx.lineWidth = 2;
                ctx.stroke();
                const dx = stick.x - stick.bx;
                const dy = stick.y - stick.by;
                const len = Math.hypot(dx, dy);
                const R = 48;
                const k = len > R ? R / len : 1;
                ctx.beginPath();
                ctx.arc(stick.bx + dx * k, stick.by + dy * k, 16, 0, Math.PI * 2);
                ctx.fillStyle = hexA(COLORS.ship, 0.45);
                ctx.fill();
            } else {
                ctx.setLineDash([4, 5]);
                ctx.beginPath();
                ctx.arc(W / 2, H - 60, 26, 0, Math.PI * 2);
                ctx.strokeStyle = hexA(COLORS.ship, 0.25);
                ctx.lineWidth = 2;
                ctx.stroke();
                ctx.setLineDash([]);
            }
        }

        ctx.restore();
    }

    function frame(now) {
        if (destroyed) return;
        render(now);
        rafId = requestAnimationFrame(frame);
    }

    // ---------- start overlay ----------
    let readyOverlay = null;

    function showReady() {
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay';
        const modal = document.createElement('div');
        modal.className = 'modal';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-labelledby', 'sb-ready-title');
        modal.innerHTML = `
            <h2 id="sb-ready-title">STARBREAKER</h2>
            <p class="final-score">Blast the asteroid belt — every rock scores <strong>10</strong>.
            Big rocks split into faster ones. Three hits and you&rsquo;re space dust.</p>
            <ul class="sb-controls" style="text-align:left; color:var(--text-secondary); margin:0.75rem 0 1.25rem; padding-left:1.2rem;">
                <li>Move: mouse or WASD / arrows &mdash; cannons fire automatically</li>
                <li>Catch rewards: <span style="color:#22d3ee;">S shield 10&thinsp;s</span> ·
                    <span style="color:#fbbf24;">+ bonus 100</span> ·
                    <span style="color:#f472b6;">&hearts; extra life</span></li>
                <li>Some big rocks shatter into <span style="color:#94a3b8;">gray fragments</span> &mdash;
                    bullets pass through, dodge them</li>
                <li>Touch: drag anywhere to fly</li>
            </ul>
            <div class="modal-actions">
                <button type="button" id="sb-launch" class="btn btn-primary">Launch</button>
            </div>
            <p style="margin:0.9rem 0 0; color:var(--text-secondary); font-size:0.9rem;">Press any key or tap to launch.</p>`;
        overlay.appendChild(modal);
        container.appendChild(overlay);
        readyOverlay = overlay;

        overlay.querySelector('#sb-launch').addEventListener('click', () => beginRun());
        // tap anywhere on the overlay launches
        overlay.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            beginRun();
        });
    }

    // ---------- end modal (shared hub pattern) ----------
    let endOverlay = null;

    function showEndModal() {
        if (destroyed || endOverlay) return;
        const finalScore = score;
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay';
        const modal = document.createElement('div');
        modal.className = 'modal';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-labelledby', 'sb-end-title');
        modal.innerHTML = `
            <h2 id="sb-end-title">SHIP LOST</h2>
            <p class="final-score">The belt claims another breaker.</p>
            <p class="final-score">Final score: <strong>${finalScore}</strong></p>
            <ol class="leaderboard" id="sb-leaderboard" aria-live="polite">${renderLeaderboard()}</ol>
            <form id="sb-initials-form" class="initials-form" autocomplete="off">
                <label for="sb-initials">Your Initials</label>
                <input id="sb-initials" name="initials" maxlength="3" placeholder="NEB" spellcheck="false" autocomplete="off" autocapitalize="characters">
            </form>
            <div class="modal-actions">
                <button type="submit" form="sb-initials-form" id="sb-save" class="btn btn-primary">Save Score</button>
                <button type="button" id="sb-again" class="btn btn-ghost">Play Again</button>
                <button type="button" id="sb-home" class="btn btn-ghost">Home</button>
            </div>`;
        overlay.appendChild(modal);
        container.appendChild(overlay);
        endOverlay = overlay;

        const form = overlay.querySelector('#sb-initials-form');
        const input = overlay.querySelector('#sb-initials');
        const saveBtn = overlay.querySelector('#sb-save');
        const againBtn = overlay.querySelector('#sb-again');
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
                bestScore = Math.max(bestScore, finalScore);
                updateScoreHud();
                overlay.querySelector('#sb-leaderboard').innerHTML = renderLeaderboard();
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

        againBtn.addEventListener('click', () => beginRun());
        overlay.querySelector('#sb-home').addEventListener('click', () => {
            window.dispatchEvent(new CustomEvent('hub:home'));
        });
    }

    // ---------- input ----------
    function canvasPos(e) {
        const rect = canvas.getBoundingClientRect();
        return {
            x: ((e.clientX - rect.left) / rect.width) * W,
            y: ((e.clientY - rect.top) / rect.height) * H
        };
    }

    function onKeyDown(e) {
        if (destroyed) return;
        if (e.target instanceof HTMLInputElement) return;
        const k = e.key.toLowerCase();
        if (state === 'ready') {
            if (e.repeat) return;
            if (k === 'tab' || k === 'shift' || k === 'control' || k === 'alt' || k === 'meta' || k === 'escape' || k === 'f5') return;
            e.preventDefault();
            beginRun();
            return;
        }
        if (state !== 'playing') return;
        switch (k) {
            case ' ':
                // cannons are automatic; just stop Space from scrolling the page
                e.preventDefault();
                break;
            case 'w': case 'arrowup':
                e.preventDefault(); keys.add('up'); controlMode = 'keys'; break;
            case 's': case 'arrowdown':
                e.preventDefault(); keys.add('down'); controlMode = 'keys'; break;
            case 'a': case 'arrowleft':
                e.preventDefault(); keys.add('left'); controlMode = 'keys'; break;
            case 'd': case 'arrowright':
                e.preventDefault(); keys.add('right'); controlMode = 'keys'; break;
        }
    }

    function onKeyUp(e) {
        if (destroyed) return;
        switch (e.key.toLowerCase()) {
            case 'w': case 'arrowup': keys.delete('up'); break;
            case 's': case 'arrowdown': keys.delete('down'); break;
            case 'a': case 'arrowleft': keys.delete('left'); break;
            case 'd': case 'arrowright': keys.delete('right'); break;
        }
    }

    function onCanvasPointerDown(e) {
        if (destroyed) return;
        e.preventDefault();
        const ac = getAudio();
        if (ac) ac.resume().catch(() => { /* needs a gesture */ });
        if (state !== 'playing') return;
        const p = canvasPos(e);
        if (e.pointerType === 'touch') {
            if (!stick) {
                // floating joystick: first touch sets the base under the thumb
                const rec = { bx: p.x, by: p.y, x: p.x, y: p.y };
                touchPointers.set(e.pointerId, rec);
                stick = rec;
            }
        } else if (e.pointerType === 'mouse') {
            controlMode = 'mouse';
            mouse.x = p.x;
            mouse.y = p.y;
            mouse.seen = true;
        }
    }

    function onCanvasPointerMove(e) {
        if (destroyed) return;
        if (e.pointerType === 'touch') {
            const rec = touchPointers.get(e.pointerId);
            if (!rec) return;
            e.preventDefault();
            const p = canvasPos(e);
            rec.x = p.x;
            rec.y = p.y;
        } else if (e.pointerType === 'mouse') {
            const p = canvasPos(e);
            if (p.x !== mouse.x || p.y !== mouse.y) {
                mouse.x = p.x;
                mouse.y = p.y;
                mouse.seen = true;
                if (state === 'playing') controlMode = 'mouse';
            }
        }
    }

    function releasePointer(e) {
        if (destroyed) return;
        if (e.pointerType === 'mouse') return;
        const rec = touchPointers.get(e.pointerId);
        if (!rec) return;
        touchPointers.delete(e.pointerId);
        if (stick === rec) stick = null;
    }

    // window-level cleanup for releases that happen off-canvas
    function onWindowPointerUp(e) {
        releasePointer(e);
    }

    function pageTouchMoveHandler(e) {
        if (destroyed) return;
        if (e.target instanceof Element && e.target.closest('#game-container')) {
            e.preventDefault();
        }
    }

    const gestureResume = () => {
        if (destroyed) return;
        const ac = getAudio();
        if (ac) ac.resume().catch(() => { /* needs a gesture */ });
    };

    // ---------- lifecycle ----------
    bestScore = getScores()[0] ? getScores()[0].score : 0;
    updateScoreHud();
    showReady();
    // idle starfield drift behind the instructions overlay
    startLoop();

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('keydown', gestureResume, { once: true });
    window.addEventListener('pointerdown', gestureResume, { once: true });
    window.addEventListener('pointerup', onWindowPointerUp);
    window.addEventListener('pointercancel', onWindowPointerUp);
    canvas.addEventListener('pointerdown', onCanvasPointerDown);
    canvas.addEventListener('pointermove', onCanvasPointerMove);
    canvas.addEventListener('pointerup', releasePointer);
    canvas.addEventListener('pointercancel', releasePointer);
    document.addEventListener('touchmove', pageTouchMoveHandler, { passive: false });

    return {
        destroy: () => {
            destroyed = true;
            stopLoop();
            window.removeEventListener('keydown', onKeyDown);
            window.removeEventListener('keyup', onKeyUp);
            window.removeEventListener('keydown', gestureResume);
            window.removeEventListener('pointerdown', gestureResume);
            window.removeEventListener('pointerup', onWindowPointerUp);
            window.removeEventListener('pointercancel', onWindowPointerUp);
            canvas.removeEventListener('pointerdown', onCanvasPointerDown);
            canvas.removeEventListener('pointermove', onCanvasPointerMove);
            canvas.removeEventListener('pointerup', releasePointer);
            canvas.removeEventListener('pointercancel', releasePointer);
            document.removeEventListener('touchmove', pageTouchMoveHandler);
            try {
                if (audioCtx) audioCtx.close();
            } catch (e) { /* already closed */ }
            container.innerHTML = '';
        }
    };
}
