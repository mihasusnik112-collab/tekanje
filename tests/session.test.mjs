import test from 'node:test';
import assert from 'node:assert/strict';
import { deepEqual as eq } from 'node:assert';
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
const STATE = `var currentDistance = 0; var deviceDistanceKm = null; var deviceDistanceAtMs = 0; var sessionDeviceBaselineKm = null;
var sessionBaselinePending = false; var deviceReportsDistance = false; var treadmillElapsedSec = null; var sessionElapsedBaselineSec = null;`;
function load(sigs, extra = '') {
    const c = { console, Math, Number, Date };
    vm.createContext(c);
    vm.runInContext(STATE + '\n' + extra + '\n' + sigs.map(fnSrc).join('\n'), c);
    return c;
}
const DIST = ['function noteDeviceDistance(', 'function beginSessionDistanceBaseline(', 'function noteTreadmillElapsed('];

test('Razdalja seje: druga oseba začne od 0, čeprav steza nadaljuje štetje', () => {
    const c = load(DIST);
    // prvi tek: steza od 0
    c.beginSessionDistanceBaseline();
    c.noteDeviceDistance(0);
    c.noteDeviceDistance(1.2);
    assert.equal(c.currentDistance, 1.2);
    // drugi tek isti dan: steza nadaljuje pri 1.2
    c.beginSessionDistanceBaseline();
    assert.equal(c.currentDistance, 0);
    c.noteDeviceDistance(1.2);
    assert.equal(c.currentDistance, 0);
    c.noteDeviceDistance(1.75);
    assert.ok(Math.abs(c.currentDistance - 0.55) < 1e-9);
});

test('Razdalja seje: izhodišče je prvi paket, če ob zagonu še ni svežega podatka', () => {
    const c = load(DIST);
    c.beginSessionDistanceBaseline();
    assert.equal(c.sessionBaselinePending, true);
    c.noteDeviceDistance(3.4); // kumulativno s steze
    assert.equal(c.currentDistance, 0);
    c.noteDeviceDistance(3.9);
    assert.ok(Math.abs(c.currentDistance - 0.5) < 1e-9);
});

test('Razdalja seje: če se steza sama ponastavi na 0, aplikacija sledi od 0', () => {
    const c = load(DIST);
    c.noteDeviceDistance(2.0);
    c.beginSessionDistanceBaseline();
    c.noteDeviceDistance(2.3);
    assert.ok(Math.abs(c.currentDistance - 0.3) < 1e-9);
    c.noteDeviceDistance(0); // steza ponastavljena
    assert.equal(c.currentDistance, 0);
    c.noteDeviceDistance(0.4);
    assert.ok(Math.abs(c.currentDistance - 0.4) < 1e-9);
});

test('Razdalja seje: zastarel podatek s steze (> 15 s) se ne uporabi kot izhodišče', () => {
    const c = load(DIST);
    c.noteDeviceDistance(5);
    c.deviceDistanceAtMs = Date.now() - 20000;
    c.beginSessionDistanceBaseline();
    assert.equal(c.sessionBaselinePending, true);
    c.noteDeviceDistance(5.1);
    assert.equal(c.currentDistance, 0);
});

test('Zgodovina: kratki treningi se shranijo; preskoči se le ponesrečen zagon', () => {
    const c = load(['function shouldSaveWorkoutToHistory('], 'const MIN_SAVED_WORKOUT_SEC = 30;');
    assert.equal(c.shouldSaveWorkoutToHistory(60, 0.05, 5), true, '1 min');
    assert.equal(c.shouldSaveWorkoutToHistory(4 * 60, 0.3, 20), true, '4 min');
    assert.equal(c.shouldSaveWorkoutToHistory(30, 0, 0), true, '30 s');
    assert.equal(c.shouldSaveWorkoutToHistory(10, 0.03, 0), true, 'kratek, a z razdaljo');
    assert.equal(c.shouldSaveWorkoutToHistory(5, 0, 0), false, 'ponesrečen zagon');
    assert.equal(c.shouldSaveWorkoutToHistory(29, 0.01, 0), false);
});

test('BLE: steza pošilja razdaljo prek noteDeviceDistance (FTMS in FitShow), stop pošlje FTMS Reset', () => {
    assert.ok(!/currentDistance = distKm;/.test(source));
    assert.ok(!/currentDistance = parsed\.distanceM \/ 1000;/.test(source));
    assert.equal((source.match(/noteDeviceDistance\(/g) || []).length >= 4, true);
    const stop = fnSrc('async function stopTreadmillBelt(');
    assert.match(stop, /new Uint8Array\(\[0x01\]\)/);
    assert.match(fnSrc('function startWorkoutMetricsTracking('), /beginSessionDistanceBaseline\(\)/);
});
