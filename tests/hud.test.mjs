import test from 'node:test';
import assert from 'node:assert/strict';
import { deepEqual as looseEqual } from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
const source = [...html.matchAll(/<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/gi)]
    .sort((a, b) => b[1].length - a[1].length)[0][1];

function scanPast(src, i, open, close) {
    let depth = 0, mode = null, escaped = false;
    for (; i < src.length; i++) {
        const ch = src[i], next = src[i + 1];
        if (mode === 'line') { if (ch === '\n') mode = null; continue; }
        if (mode === 'block') { if (ch === '*' && next === '/') { mode = null; i++; } continue; }
        if (mode === "'" || mode === '"' || mode === '`') {
            if (escaped) escaped = false; else if (ch === '\\') escaped = true; else if (ch === mode) mode = null;
            continue;
        }
        if (ch === '/' && next === '/') { mode = 'line'; i++; continue; }
        if (ch === '/' && next === '*') { mode = 'block'; i++; continue; }
        if (ch === "'" || ch === '"' || ch === '`') { mode = ch; continue; }
        if (ch === open) depth++;
        else if (ch === close) { depth--; if (depth === 0) return i; }
    }
    return -1;
}
function fnSrc(signature) {
    const start = source.indexOf(signature);
    assert.notEqual(start, -1, `Manjka ${signature}`);
    const pEnd = scanPast(source, start + signature.indexOf('('), '(', ')');
    const bStart = source.indexOf('{', pEnd);
    return source.slice(start, scanPast(source, bStart, '{', '}') + 1);
}
function load(sigs, extra = '', ctx = {}) {
    const c = { console, Math, Number, Date, JSON, Object, Array, Promise, ...ctx };
    vm.createContext(c);
    vm.runInContext(extra + '\n' + sigs.map(fnSrc).join('\n'), c);
    return c;
}

test('Tempo: min/km iz hitrosti, prazno pod 1 km/h', () => {
    const c = load(['function formatPaceMinKm(']);
    assert.equal(c.formatPaceMinKm(10), '6:00 /km');
    assert.equal(c.formatPaceMinKm(9.5), '6:19 /km');
    assert.equal(c.formatPaceMinKm(6), '10:00 /km');
    assert.equal(c.formatPaceMinKm(0.9), '');
    assert.equal(c.formatPaceMinKm(0), '');
    assert.equal(c.formatPaceMinKm(NaN), '');
});

test('Barva utripa glede na ciljno cono: v coni, nad, močno nad, pod, brez signala', () => {
    const c = load(['function hrTargetStatus('], 'const HR_WELL_ABOVE_BPM = 10;');
    assert.equal(c.hrTargetStatus(0, 114, 133), 'none');
    assert.equal(c.hrTargetStatus(100, 114, 133), 'below');
    assert.equal(c.hrTargetStatus(114, 114, 133), 'in');
    assert.equal(c.hrTargetStatus(133, 114, 133), 'in');
    assert.equal(c.hrTargetStatus(134, 114, 133), 'above');
    assert.equal(c.hrTargetStatus(143, 114, 133), 'above');
    assert.equal(c.hrTargetStatus(144, 114, 133), 'high');
});

test('Barvanje kartice utripa uporablja cono 2 (60–70 % max HR), skladno z aplikacijo', () => {
    const classes = new Set();
    const card = { classList: { toggle: (n, on) => { if (on) classes.add(n); else classes.delete(n); } } };
    const c = load(['function hrTargetStatus(', 'function applyHrCardTargetColor(', 'function getZone2TargetBpmRange('],
        'const HR_WELL_ABOVE_BPM = 10;', {
            getProfileMaxHr: () => 190,
            document: { querySelector: () => card }
        });
    c.applyHrCardTargetColor(120); // 114–133
    looseEqual([...classes], ['hr-t-in']);
    c.applyHrCardTargetColor(140);
    looseEqual([...classes], ['hr-t-above']);
    c.applyHrCardTargetColor(150);
    looseEqual([...classes], ['hr-t-high']);
    c.applyHrCardTargetColor(0);
    looseEqual([...classes], []);
});

test('Medčasi: zazna vsak polni km, čas je od prejšnjega km', () => {
    const c = load(['function detectKmSplits(']);
    const st = { nextKm: 1, lastSec: 0 };
    looseEqual(c.detectKmSplits(st, 0.5, 200), []);
    looseEqual(c.detectKmSplits(st, 1.01, 372), [{ km: 1, sec: 372 }]);
    looseEqual(c.detectKmSplits(st, 1.9, 600), []);
    looseEqual(c.detectKmSplits(st, 2.0, 730), [{ km: 2, sec: 358 }]);
    looseEqual(c.detectKmSplits(st, 2.0, 740), [], 'isti km se ne ponovi');
    // skok čez 2 km hkrati: čas se razdeli
    const st2 = { nextKm: 1, lastSec: 0 };
    looseEqual(c.detectKmSplits(st2, 2.1, 600), [{ km: 1, sec: 300 }, { km: 2, sec: 300 }]);
});

test('Medčasi: oblika časa in shranjevanje po vadbi', () => {
    const c = load(['function formatSplitTime(']);
    assert.equal(c.formatSplitTime(372), '6:12');
    assert.equal(c.formatSplitTime(59.6), '1:00');
    const store = {};
    const c2 = load(['function getLocalWorkoutSplitsMap(', 'function getLocalWorkoutSplits(', 'function saveLocalWorkoutSplits('], '', {
        localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } }
    });
    c2.saveLocalWorkoutSplits(42, [{ km: 1, sec: 360 }]);
    looseEqual(c2.getLocalWorkoutSplits(42), [{ km: 1, sec: 360 }]);
    looseEqual(c2.getLocalWorkoutSplits(7), []);
});

test('Napoved naslednjega koraka', () => {
    const c = load(['function formatNextStepPreview(']);
    assert.equal(c.formatNextStepPreview({ speed: 6, incline: 2 }, 10), 'Čez 10 s: 6,0 km/h, 2 %');
    assert.equal(c.formatNextStepPreview({ speed: 7.5, incline: 2.5 }, 3.2), 'Čez 4 s: 7,5 km/h, 2,5 %');
    assert.equal(c.formatNextStepPreview(null, 5), '');
});

test('Napoved koraka: prikaz le v zadnjih 10 s, pisk enkrat na korak', () => {
    const els = {};
    const mk = () => ({ textContent: '', classList: { on: false, toggle(n, v) { this.on = v; }, add() {}, remove() {} }, setAttribute() {} });
    for (const id of ['hudProgramProgress', 'hudProgramStepLabel', 'hudProgramTimeLabel', 'hudNextStep', 'fsHudProgramProgress', 'fsHudProgramStepLabel', 'fsHudProgramTimeLabel', 'fsHudNextStep']) els[id] = mk();
    let beeps = 0;
    const ctx = {
        programSteps: [{ duration: 60, speed: 5, incline: 1, name: 'A' }, { duration: 60, speed: 6, incline: 2, name: 'B' }],
        currentStepIdx: 0, stepTimeRemaining: 30, startTime: 1000, isProgramActive: true, nextStepCueKey: '',
        zone2Auto: { programActive: false, inMainPhase: false },
        getProgramProgressState: () => ({ step: ctx.programSteps[ctx.currentStepIdx], stepIdx: ctx.currentStepIdx, elapsed: 5, totalDuration: 120, ratio: 0.1 }),
        getEffectiveSpeedKmh: () => 5, formatProgramClock: (x) => String(x),
        formatNextStepPreview: null, playNextStepCue: () => { beeps++; },
        document: { getElementById: (id) => els[id] || null }
    };
    const c = load(['function formatNextStepPreview(', 'function updateHudProgramProgress('], '', ctx);
    c.playNextStepCue = () => { beeps++; };
    c.updateHudProgramProgress();
    assert.equal(els.fsHudNextStep.textContent, '');
    c.stepTimeRemaining = 10;
    c.updateHudProgramProgress();
    assert.equal(els.fsHudNextStep.textContent, 'Čez 10 s: 6,0 km/h, 2 %');
    assert.equal(els.fsHudNextStep.classList.on, true);
    c.stepTimeRemaining = 9;
    c.updateHudProgramProgress();
    assert.equal(beeps, 1, 'pisk le enkrat na korak');
    c.currentStepIdx = 1; c.stepTimeRemaining = 8; // zadnji korak: ni naslednjega
    c.updateHudProgramProgress();
    assert.equal(els.fsHudNextStep.textContent, '');
});

test('Wake Lock: zahteva, brez podvajanja, ponovno ob vrnitvi, sprostitev, tiho če ni podprt', async () => {
    let requests = 0;
    const sentinel = () => ({ released: false, addEventListener() {}, release() { this.released = true; return Promise.resolve(); } });
    const nav = { wakeLock: { request: async () => { requests++; return sentinel(); } } };
    const c = load(['async function requestWorkoutWakeLock(', 'function releaseWorkoutWakeLock('], 'let wakeLockSentinel = null;', { navigator: nav });
    await c.requestWorkoutWakeLock();
    await c.requestWorkoutWakeLock();
    assert.equal(requests, 1);
    c.releaseWorkoutWakeLock();
    await c.requestWorkoutWakeLock(); // npr. po vrnitvi v ospredje
    assert.equal(requests, 2);
    const c2 = load(['async function requestWorkoutWakeLock('], 'let wakeLockSentinel = null;', { navigator: {} });
    await c2.requestWorkoutWakeLock(); // ne vrže
    const c3 = load(['async function requestWorkoutWakeLock('], 'let wakeLockSentinel = null;', { navigator: { wakeLock: { request: async () => { throw new Error('denied'); } } } });
    await c3.requestWorkoutWakeLock();
    // življenjski cikel: zahteva ob zagonu, ponovno ob visibilitychange, sprostitev ob ustavitvi
    assert.ok(source.includes('await requestWorkoutWakeLock();'));
    assert.match(fnSrc('async function stopWorkout('), /releaseWorkoutWakeLock\(\)/);
    assert.match(source, /visibilityState === 'visible' && isWorkoutActive\) \{\s*await requestWorkoutWakeLock\(\)/);
});

test('Kompaktni HUD: elementi in pravila obstajajo', () => {
    for (const id of ['fsHudMusicToggle', 'fsHudChartToggle', 'valPace', 'fsHudNextStep', 'fsHudSpeedChartWrap', 'fsHudProgramProgress']) {
        assert.ok(html.includes(`id="${id}"`), id);
    }
    const css = html.slice(html.indexOf('<style id="hudCompactV78">'), html.indexOf('</style>', html.indexOf('<style id="hudCompactV78">')));
    assert.match(css, /hud-music-playing/);
    assert.match(css, /#fullscreenHudOverlay:not\(\.hud-show-chart\) #fsHudSpeedChartWrap \{ display: none; \}/);
    assert.match(css, /clamp\(/);
    assert.match(css, /vh/);
    assert.match(fnSrc('function toggleHudSpeedChart('), /setHudChartPref/);
});

test('HUD ura: oblika HH:MM:SS (24 h, vodilne ničle)', () => {
    const c = load(['function formatClockHms(']);
    assert.equal(c.formatClockHms(new Date(2026, 11, 9, 7, 5, 3)), '07:05:03');
    assert.equal(c.formatClockHms(new Date(2026, 11, 9, 0, 0, 0)), '00:00:00');
    assert.equal(c.formatClockHms(new Date(2026, 11, 9, 21, 45, 59)), '21:45:59');
    assert.equal(c.formatClockHms(new Date(2026, 11, 9, 12, 0, 0)), '12:00:00');
});

test('HUD ura: en interval, zagon ob odprtju in počistitev ob zaprtju HUD', () => {
    const el = { textContent: '' };
    let created = 0, cleared = 0, seq = 0;
    const c = load(['function formatClockHms(', 'function updateHudClock(', 'function startHudClock(', 'function stopHudClock('],
        'let hudClockInterval = null;', {
            document: { getElementById: (id) => (id === 'fsHudClock' ? el : null) },
            setInterval: () => { created++; return ++seq; },
            clearInterval: () => { cleared++; }
        });
    c.startHudClock();
    assert.match(el.textContent, /^\d{2}:\d{2}:\d{2}$/);
    c.startHudClock(); // ponovno odprtje ne ustvari drugega intervala
    assert.equal(created, 2);
    assert.equal(cleared, 1);
    c.stopHudClock();
    assert.equal(cleared, 2);
    c.stopHudClock(); // brez intervala ne počisti ničesar
    assert.equal(cleared, 2);
    assert.match(fnSrc('function openFullscreenHud('), /startHudClock\(\)/);
    assert.match(fnSrc('function closeFullscreenHud('), /stopHudClock\(\)/);
    assert.ok(html.includes('id="fsHudClock"'));
});