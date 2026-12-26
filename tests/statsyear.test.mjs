import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexHtml = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
const inlineScripts = [...indexHtml.matchAll(/<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/gi)];
assert.ok(inlineScripts.length > 0, 'index.html mora vsebovati inline <script>');
const source = inlineScripts[0][1];

function extractFunctionSource(src, signature) {
    const startIdx = src.indexOf(signature);
    assert.notEqual(startIdx, -1, `Funkcija "${signature}" ni bila najdena v index.html`);
    let paren = 0;
    let parenSeen = false;
    let braceStart = -1;
    let inSigSingle = false;
    let inSigDouble = false;
    let inSigTemplate = false;
    let sigEscaped = false;
    for (let i = startIdx; i < src.length; i++) {
        const ch = src[i];
        if (inSigSingle || inSigDouble || inSigTemplate) {
            if (sigEscaped) sigEscaped = false;
            else if (ch === '\\') sigEscaped = true;
            else if (inSigSingle && ch === "'") inSigSingle = false;
            else if (inSigDouble && ch === '"') inSigDouble = false;
            else if (inSigTemplate && ch === '`') inSigTemplate = false;
            continue;
        }
        if (ch === "'") { inSigSingle = true; continue; }
        if (ch === '"') { inSigDouble = true; continue; }
        if (ch === '`') { inSigTemplate = true; continue; }
        if (ch === '(') { paren++; parenSeen = true; continue; }
        if (ch === ')') { paren--; continue; }
        if (parenSeen && paren === 0 && ch === '{') { braceStart = i; break; }
    }
    assert.notEqual(braceStart, -1, `Manjka telo za "${signature}"`);
    let depth = 0;
    let inSingle = false;
    let inDouble = false;
    let inTemplate = false;
    let inLineComment = false;
    let inBlockComment = false;
    let escaped = false;

    for (let i = braceStart; i < src.length; i++) {
        const ch = src[i];
        const next = src[i + 1];

        if (inLineComment) {
            if (ch === '\n') inLineComment = false;
            continue;
        }
        if (inBlockComment) {
            if (ch === '*' && next === '/') {
                inBlockComment = false;
                i++;
            }
            continue;
        }
        if (inSingle || inDouble || inTemplate) {
            if (escaped) escaped = false;
            else if (ch === '\\') escaped = true;
            else if (inSingle && ch === "'") inSingle = false;
            else if (inDouble && ch === '"') inDouble = false;
            else if (inTemplate && ch === '`') inTemplate = false;
            continue;
        }

        if (ch === '/' && next === '/') {
            inLineComment = true;
            i++;
            continue;
        }
        if (ch === '/' && next === '*') {
            inBlockComment = true;
            i++;
            continue;
        }
        if (ch === "'") { inSingle = true; continue; }
        if (ch === '"') { inDouble = true; continue; }
        if (ch === '`') { inTemplate = true; continue; }

        if (ch === '{') depth++;
        else if (ch === '}') {
            depth--;
            if (depth === 0) return src.slice(startIdx, i + 1);
        }
    }
    throw new Error(`Nezaključen blok za "${signature}"`);
}

const helperSrc = [
    'function parseWorkoutMeta(',
    'function parseWorkoutHistoryDate(',
    'function workoutHistoryYear(',
    'function listStatsYearOptions(',
    'function normalizeStatsYearFilter(',
    'function filterHistoryByStatsYear(',
    'function computeWorkoutStatsSummary(',
    'function statsYearHintText('
].map((sig) => extractFunctionSource(source, sig)).join('\n');

function loadHelpers() {
    const ctx = vm.createContext({ Date, Number, Math, Array, Set, String, isNaN });
    vm.runInContext(helperSrc, ctx);
    return ctx;
}

const NOW_2026 = new Date('2026-01-01T08:00:00');

const HISTORY = [
    {
        created_at: '2026-03-12T10:00:00.000Z',
        distance_km: 5.2,
        duration_sec: 1800,
        calories: 320,
        avg_incline: 2,
        max_incline: 4
    },
    {
        created_at: '2026-06-01T07:30:00.000Z',
        distance_km: 3.1,
        duration_sec: 1500,
        calories: 210,
        avg_incline: 1,
        max_incline: 3
    },
    {
        created_at: '2025-11-20T18:00:00.000Z',
        distance_km: 8.0,
        duration_sec: 2400,
        calories: 540,
        avg_incline: 4,
        max_incline: 12
    },
    {
        date: '15. 4. 2024, 19:05:00',
        distanceKm: 4.4,
        durationSec: 2100,
        calories: 280,
        gpx_name: 'steza|Tek| |1.5|6'
    }
];

test('statistika: UI ima izbirnik let in možnost Vsa leta', () => {
    assert.match(indexHtml, /id="statsYearBar"/);
    assert.match(indexHtml, /aria-label="Obdobje statistike"/);
    assert.match(source, /Vsa leta/);
    assert.match(source, /function setStatsYearFilter\(/);
    assert.match(source, /function renderStatsForSelectedYear\(/);
});

test('workoutHistoryYear: prebere leto iz created_at in slovenskega datuma', () => {
    const ctx = loadHelpers();
    assert.equal(ctx.workoutHistoryYear({ created_at: '2026-03-12T10:00:00.000Z' }), 2026);
    assert.equal(ctx.workoutHistoryYear({ date: '15. 4. 2024, 19:05:00' }), 2024);
    assert.equal(ctx.workoutHistoryYear({}), null);
});

test('listStatsYearOptions: vedno vključi tekoče leto in leta iz zgodovine', () => {
    const ctx = loadHelpers();
    const years = Array.from(ctx.listStatsYearOptions(HISTORY, NOW_2026));
    assert.deepEqual(years, [2026, 2025, 2024]);
});

test('normalizeStatsYearFilter: privzeto tekoče leto, ohrani Vsa leta', () => {
    const ctx = loadHelpers();
    const years = ctx.listStatsYearOptions(HISTORY, NOW_2026);
    assert.equal(ctx.normalizeStatsYearFilter(null, years, NOW_2026), 2026);
    assert.equal(ctx.normalizeStatsYearFilter(undefined, years, NOW_2026), 2026);
    assert.equal(ctx.normalizeStatsYearFilter('all', years, NOW_2026), 'all');
    assert.equal(ctx.normalizeStatsYearFilter(2025, years, NOW_2026), 2025);
    assert.equal(ctx.normalizeStatsYearFilter(2019, years, NOW_2026), 2026);
});

test('filterHistoryByStatsYear: leto 2026, preteklo leto in Vsa leta', () => {
    const ctx = loadHelpers();
    const y2026 = ctx.filterHistoryByStatsYear(HISTORY, 2026);
    const y2025 = ctx.filterHistoryByStatsYear(HISTORY, 2025);
    const all = ctx.filterHistoryByStatsYear(HISTORY, 'all');

    assert.equal(y2026.length, 2);
    assert.equal(y2025.length, 1);
    assert.equal(all.length, 4);
    assert.equal(y2026.reduce((acc, i) => acc + i.distance_km, 0).toFixed(1), '8.3');
});

test('novo leto: 1. januarja brez vadb vrne prazno leto in ničelno statistiko', () => {
    const ctx = loadHelpers();
    const previousYearsOnly = HISTORY.filter((item) => ctx.workoutHistoryYear(item) !== 2026);
    const years = ctx.listStatsYearOptions(previousYearsOnly, NOW_2026);
    assert.ok(years.includes(2026), 'Tekoče leto mora biti na voljo tudi brez vadb');

    const filtered = ctx.filterHistoryByStatsYear(previousYearsOnly, 2026);
    assert.equal(filtered.length, 0);

    const summary = ctx.computeWorkoutStatsSummary(filtered);
    assert.equal(summary.totalDist, 0);
    assert.equal(summary.totalMin, 0);
    assert.equal(summary.totalCals, 0);
    assert.equal(summary.avgIncline, 0);
    assert.equal(summary.maxIncline, 0);
    assert.equal(summary.count, 0);
    assert.equal(Number.isNaN(summary.avgIncline), false);
    assert.match(ctx.statsYearHintText(2026, 0, 2026), /začne znova/);
});

test('Vsa leta: sešteje vse vadbe, izbrano leto pa samo tisto leto', () => {
    const ctx = loadHelpers();
    const all = ctx.computeWorkoutStatsSummary(ctx.filterHistoryByStatsYear(HISTORY, 'all'));
    const y2026 = ctx.computeWorkoutStatsSummary(ctx.filterHistoryByStatsYear(HISTORY, 2026));
    const y2025 = ctx.computeWorkoutStatsSummary(ctx.filterHistoryByStatsYear(HISTORY, 2025));

    assert.equal(all.totalDist.toFixed(1), '20.7');
    assert.equal(all.totalMin, 130);
    assert.equal(all.totalCals, 1350);
    assert.equal(all.maxIncline, 12);
    assert.equal(all.count, 4);

    assert.equal(y2026.totalDist.toFixed(1), '8.3');
    assert.equal(y2026.totalMin, 55);
    assert.equal(y2026.totalCals, 530);
    assert.equal(y2026.avgIncline, 1.5);
    assert.equal(y2026.maxIncline, 4);

    assert.equal(y2025.totalDist.toFixed(1), '8.0');
    assert.equal(y2025.maxIncline, 12);
});

test('computeWorkoutStatsSummary: prazna zgodovina ne vrne NaN', () => {
    const ctx = loadHelpers();
    const summary = ctx.computeWorkoutStatsSummary([]);
    assert.equal(summary.totalDist.toFixed(1), '0.0');
    assert.equal(summary.avgIncline.toFixed(1), '0.0');
    assert.equal(summary.maxIncline.toFixed(1), '0.0');
    assert.equal(ctx.computeWorkoutStatsSummary(null).count, 0);
});
