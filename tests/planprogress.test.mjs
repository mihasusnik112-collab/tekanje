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
            if (ch === '*' && next === '/') { inBlockComment = false; i++; }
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
        if (ch === '/' && next === '/') { inLineComment = true; i++; continue; }
        if (ch === '/' && next === '*') { inBlockComment = true; i++; continue; }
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

function extractConst(src, name) {
    const signature = `const ${name} = `;
    const startIdx = src.indexOf(signature);
    assert.notEqual(startIdx, -1, `Konstanta "${name}" ni bila najdena`);
    const braceStart = src.indexOf(name.endsWith('PROTOCOLS') ? '[' : '{', startIdx);
    const open = src[braceStart];
    const close = open === '{' ? '}' : ']';
    let depth = 0;
    let inSingle = false;
    let inDouble = false;
    let inTemplate = false;
    let escaped = false;
    for (let i = braceStart; i < src.length; i++) {
        const ch = src[i];
        if (inSingle || inDouble || inTemplate) {
            if (escaped) escaped = false;
            else if (ch === '\\') escaped = true;
            else if (inSingle && ch === "'") inSingle = false;
            else if (inDouble && ch === '"') inDouble = false;
            else if (inTemplate && ch === '`') inTemplate = false;
            continue;
        }
        if (ch === "'") { inSingle = true; continue; }
        if (ch === '"') { inDouble = true; continue; }
        if (ch === '`') { inTemplate = true; continue; }
        if (ch === open) depth++;
        else if (ch === close) {
            depth--;
            if (depth === 0) return src.slice(startIdx, i + 1);
        }
    }
    throw new Error(`Nezaključena konstanta "${name}"`);
}

const SIGNATURES = [
    'function toLocalDateKey(',
    'function buildWeeklyScheduleForFrequency(',
    'function getMondayOfWeek(',
    'function getCalendarMonthBounds(',
    'function countScheduledProtocols(',
    'function weeklyProtocolRequirements(',
    'function monthProtocolRequirements(',
    'function isHistoryItemForProfile(',
    'function workoutHistoryDateKey(',
    'function parseWorkoutMeta(',
    'function detectPlannedProtocolKey(',
    'function detectWorkoutProtocolLabel(',
    'function countProtocolCompletions(',
    'function protocolProgressRatio(',
    'function renderProtocolProgressRows(',
    'function renderWeightLossWeeklyCalendar('
];

function loadPlan(extra = {}) {
    const ctx = {
        Math,
        Date,
        Number,
        Object,
        String,
        parseFloat,
        isNaN,
        currentUser: 'Miha',
        wlCalendarWeekOffset: 0,
        wlCalendarMonthOffset: 0,
        wlLastKcalByType: { '12-3-30': 350, zone2: 320, hiit: 340 },
        getLocalHistoryAll: () => [],
        document: { getElementById() { return null; } },
        ...extra
    };
    vm.createContext(ctx);
    vm.runInContext(
        `${extractConst(source, 'WL_PLAN_PROTOCOLS')}\n${extractConst(source, 'WL_PROTOCOL_META')}\n${SIGNATURES.map((sig) => extractFunctionSource(source, sig)).join('\n')}`,
        ctx
    );
    return ctx;
}

function atLocalNoon(year, monthIndex, day) {
    return new Date(year, monthIndex, day, 12, 0, 0).toISOString();
}

function workout(partial) {
    return {
        user_name: 'Miha',
        duration_sec: 1800,
        distance_km: 3,
        calories: 300,
        avg_incline: 1,
        gpx_name: '',
        notes: '',
        created_at: atLocalNoon(2026, 11, 16),
        ...partial
    };
}

function counts(obj) {
    return JSON.parse(JSON.stringify(obj));
}

test('tedenski načrt hrani število posamezne vadbe, ne izmišljenega cilja', () => {
    const ctx = loadPlan();
    assert.deepEqual(counts(ctx.weeklyProtocolRequirements(2)), { '12-3-30': 1, zone2: 1, hiit: 0 });
    assert.deepEqual(counts(ctx.weeklyProtocolRequirements(3)), { '12-3-30': 1, zone2: 1, hiit: 1 });
    assert.deepEqual(counts(ctx.weeklyProtocolRequirements(4)), { '12-3-30': 2, zone2: 1, hiit: 1 });
    assert.deepEqual(counts(ctx.weeklyProtocolRequirements(5)), { '12-3-30': 2, zone2: 2, hiit: 1 });
    assert.deepEqual(counts(ctx.weeklyProtocolRequirements(6)), { '12-3-30': 2, zone2: 2, hiit: 2 });
    assert.deepEqual(counts(ctx.weeklyProtocolRequirements(99)), counts(ctx.weeklyProtocolRequirements(4)));
});

test('december 2026: teden od ponedeljka in mesečne zahteve iz istega razporeda', () => {
    const ctx = loadPlan();
    const now = new Date(2026, 11, 16, 18, 30, 0);
    const mon = ctx.getMondayOfWeek(0, now);
    assert.equal(ctx.toLocalDateKey(mon), '2026-12-14');
    const sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6);
    assert.equal(ctx.toLocalDateKey(sun), '2026-12-20');

    const bounds = ctx.getCalendarMonthBounds(0, now);
    assert.equal(ctx.toLocalDateKey(bounds.start), '2026-12-01');
    assert.equal(ctx.toLocalDateKey(bounds.end), '2026-12-31');
    assert.deepEqual(counts(ctx.monthProtocolRequirements(2026, 11, 4)), { '12-3-30': 9, zone2: 5, hiit: 4 });
    assert.deepEqual(counts(ctx.monthProtocolRequirements(2026, 11, 2)), { '12-3-30': 4, zone2: 5, hiit: 0 });
});

test('opravljene vadbe šteje po protokolu, obdobju in profilu', () => {
    const ctx = loadPlan();
    const items = [
        workout({ created_at: atLocalNoon(2026, 11, 14), gpx_name: 'interval|Metoda 12-3-30 (Hoja v klanec)||8.0|12.0' }),
        workout({ created_at: atLocalNoon(2026, 11, 14), notes: '12-3-30 še enkrat isti dan' }),
        workout({ created_at: atLocalNoon(2026, 11, 17), gpx_name: 'interval|Metoda 12-3-30 (Hoja v klanec)||8.0|12.0' }),
        workout({ created_at: atLocalNoon(2026, 11, 15), gpx_name: 'interval|Ciljni kardio v Coni 2 (40 min)||1.5|1.5' }),
        workout({ created_at: atLocalNoon(2026, 11, 19), notes: 'HIIT Intervali (Kratki šprinti)', avg_incline: 1 }),
        workout({ created_at: atLocalNoon(2026, 11, 13), notes: 'HIIT prejšnji teden' }),
        workout({ created_at: atLocalNoon(2026, 11, 1), notes: 'zone 2 prvi v mesecu', avg_incline: 1.5 }),
        workout({ created_at: atLocalNoon(2026, 10, 30), notes: '12-3-30 november' }),
        workout({ created_at: atLocalNoon(2027, 0, 1), notes: '12-3-30 januar' }),
        workout({ created_at: atLocalNoon(2026, 11, 16), gpx_name: 'gpx|Krim||2.0|4.0', avg_incline: 2 }),
        workout({ created_at: atLocalNoon(2026, 11, 18), avg_incline: 11, notes: '' }),
        workout({ user_name: 'Žena', created_at: atLocalNoon(2026, 11, 14), notes: '12-3-30' }),
        workout({ user: 'Miha', user_name: 'Žena', created_at: atLocalNoon(2026, 11, 19), notes: 'šprint' }),
        { user_name: 'Miha', date: atLocalNoon(2026, 11, 15), notes: 'Cona 2 ročni vnos', avg_incline: 1 }
    ];

    const miha = items.filter((item) => ctx.isHistoryItemForProfile(item, 'Miha'));
    const zena = items.filter((item) => ctx.isHistoryItemForProfile(item, 'Žena'));
    assert.equal(miha.length, 13);
    assert.equal(zena.length, 1);
    assert.equal(ctx.isHistoryItemForProfile(items[12], 'Miha'), true);

    const week = ctx.countProtocolCompletions(miha, '2026-12-14', '2026-12-20');
    assert.deepEqual(counts(week), { '12-3-30': 4, zone2: 2, hiit: 2 });

    const month = ctx.countProtocolCompletions(miha, '2026-12-01', '2026-12-31');
    assert.deepEqual(counts(month), { '12-3-30': 4, zone2: 3, hiit: 3 });

    assert.deepEqual(counts(ctx.countProtocolCompletions(zena, '2026-12-14', '2026-12-20')), { '12-3-30': 1, zone2: 0, hiit: 0 });
    assert.equal(ctx.detectPlannedProtocolKey(workout({ gpx_name: 'gpx|Krim||2.0|4.0', avg_incline: 2 })), '');
    assert.equal(ctx.detectWorkoutProtocolLabel(workout({ gpx_name: 'gpx|Krim||2.0|4.0', avg_incline: 2 })), '🗺️ GPX tek');
    assert.equal(ctx.detectPlannedProtocolKey(workout({ avg_incline: 11, notes: '' })), '12-3-30');
});

test('progress: 2 od 3, presežek ostane poln, brez zahteve ni izmišljenega cilja', () => {
    const ctx = loadPlan();
    const twoOfThree = ctx.protocolProgressRatio(2, 3);
    assert.equal(twoOfThree.planned, true);
    assert.equal(twoOfThree.percent, 67);
    assert.deepEqual(
        { done: twoOfThree.done, required: twoOfThree.required },
        { done: 2, required: 3 }
    );

    const over = ctx.protocolProgressRatio(3, 2);
    assert.equal(over.percent, 100);
    assert.equal(over.done, 3);
    assert.equal(over.required, 2);

    const unplanned = ctx.protocolProgressRatio(1, 0);
    assert.equal(unplanned.planned, false);
    assert.equal(unplanned.required, 0);
    assert.equal(unplanned.done, 1);
});

test('koledar izriše tedenske in mesečne vrstice samo za aktivni profil', () => {
    const ctx = loadPlan();
    const now = new Date();
    const mon = ctx.getMondayOfWeek(0, now);
    const thu = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 3, 12);
    const prev = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() - 1, 12);
    const history = [
        workout({ user_name: 'Miha', created_at: mon.toISOString(), gpx_name: 'interval|Metoda 12-3-30 (Hoja v klanec)||8.0|12.0' }),
        workout({ user_name: 'Miha', created_at: thu.toISOString(), gpx_name: 'interval|Metoda 12-3-30 (Hoja v klanec)||8.0|12.0' }),
        workout({ user_name: 'Miha', created_at: mon.toISOString(), notes: '12-3-30 dodatno' }),
        workout({ user_name: 'Žena', created_at: mon.toISOString(), notes: 'HIIT Intervali' }),
        workout({ user_name: 'Miha', created_at: prev.toISOString(), notes: 'HIIT Intervali' })
    ];

    const els = {};
    ctx.currentUser = 'Miha';
    ctx.getLocalHistoryAll = () => history;
    ctx.document = {
        getElementById(id) {
            if (!els[id]) els[id] = { id, innerHTML: '', textContent: '', style: {}, value: id === 'calcWorkoutsPerWeek' ? '4' : '' };
            return els[id];
        }
    };

    ctx.renderWeightLossWeeklyCalendar();
    const weekHtml = els.wlWeekProtoProgress.innerHTML;
    const monthHtml = els.wlMonthProtoProgress.innerHTML;
    assert.match(weekHtml, /3 od 2, ta teden/);
    assert.match(weekHtml, /<strong>3 \/ 2<\/strong>/);
    assert.match(weekHtml, /width:100%/);
    assert.match(weekHtml, /0 od 1, ta teden/);
    assert.match(weekHtml, /<strong>0 \/ 1<\/strong>/);
    assert.doesNotMatch(weekHtml, /Žena/);

    const bounds = ctx.getCalendarMonthBounds(0, now);
    const monthReq = ctx.monthProtocolRequirements(bounds.start.getFullYear(), bounds.start.getMonth(), 4);
    const monthDone = ctx.countProtocolCompletions(
        history.filter((item) => ctx.isHistoryItemForProfile(item, 'Miha')),
        ctx.toLocalDateKey(bounds.start),
        ctx.toLocalDateKey(bounds.end)
    );
    assert.match(monthHtml, new RegExp(`${monthDone['12-3-30']} / ${monthReq['12-3-30']}`));
    assert.match(monthHtml, /ta mesec/);
    assert.match(els.wlCalMonthRange.textContent, /Ta mesec/);
    assert.match(els.wlMonthSummaryText.innerHTML, /načrtovanih vadb/);

    els.calcWorkoutsPerWeek.value = '2';
    ctx.renderWeightLossWeeklyCalendar();
    assert.match(els.wlWeekProtoProgress.innerHTML, /ni v načrtu/);
    assert.match(els.wlWeekProtoProgress.innerHTML, /<strong>3 \/ 1<\/strong>/);
    assert.doesNotMatch(els.wlWeekProtoProgress.innerHTML, /HIIT[\s\S]*role="progressbar"/);

    ctx.currentUser = 'Žena';
    els.calcWorkoutsPerWeek.value = '4';
    ctx.renderWeightLossWeeklyCalendar();
    assert.match(els.wlWeekProtoProgress.innerHTML, /<strong>0 \/ 2<\/strong>/);
    assert.match(els.wlWeekProtoProgress.innerHTML, /1 od 1, ta teden/);
    assert.match(els.wlWeekProtoProgress.innerHTML, /<strong>1 \/ 1<\/strong>/);
});

test('vmesnik v slovenščini pove, da mesečni cilj ni shranjen posebej', () => {
    assert.match(indexHtml, /id="wlWeekProtoProgress"/);
    assert.match(indexHtml, /id="wlMonthProtoProgress"/);
    assert.match(indexHtml, /Mesečni napredek vadb/);
    assert.match(indexHtml, /Posebnega mesečnega cilja aplikacija ne hrani/);
    assert.match(indexHtml, /shiftWeightLossCalendarMonth\(-1\)/);
});
