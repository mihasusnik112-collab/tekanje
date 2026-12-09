import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const INDEX_HTML_PATH = path.resolve(__dirname, '..', 'index.html');

const indexHtml = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
const inlineScripts = [...indexHtml.matchAll(/<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/gi)];
assert.ok(inlineScripts.length > 0, 'index.html mora vsebovati inline <script>');
const appScriptSource = inlineScripts[0][1];

/**
 * Izvleče posamezno funkcijo iz index.html (z upoštevanjem gnezdenih zavitih oklepajev),
 * da testi vedno preverjajo dejansko produkcijsko kodo brez podvajanja.
 */
function extractFunctionSource(source, signature) {
    const startIdx = source.indexOf(signature);
    assert.notEqual(startIdx, -1, `Funkcija "${signature}" ni bila najdena v index.html`);
    const braceStart = source.indexOf('{', startIdx);
    assert.notEqual(braceStart, -1, `Manjka '{' za "${signature}"`);

    let depth = 0;
    let inSingle = false;
    let inDouble = false;
    let inTemplate = false;
    let inLineComment = false;
    let inBlockComment = false;
    let escaped = false;

    for (let i = braceStart; i < source.length; i++) {
        const ch = source[i];
        const next = source[i + 1];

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
            if (escaped) {
                escaped = false;
            } else if (ch === '\\') {
                escaped = true;
            } else if (inSingle && ch === "'") {
                inSingle = false;
            } else if (inDouble && ch === '"') {
                inDouble = false;
            } else if (inTemplate && ch === '`') {
                inTemplate = false;
            }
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
            if (depth === 0) {
                return source.slice(startIdx, i + 1);
            }
        }
    }
    throw new Error(`Nezaključen blok za "${signature}"`);
}

const calculateTreadmillKcalSrc = extractFunctionSource(appScriptSource, 'function calculateTreadmillKcal(');
const haversineDistanceSrc = extractFunctionSource(appScriptSource, 'function haversineDistance(');
const parseGpxXmlSrc = extractFunctionSource(appScriptSource, 'function parseGpxXml(');
const executeStepSrc = extractFunctionSource(appScriptSource, 'async function executeStep(');
const clearLocalGeminiApiKeyOnlySrc = extractFunctionSource(appScriptSource, 'function clearLocalGeminiApiKeyOnly(');
const syncGeminiApiKeyFromAuthUserSrc = extractFunctionSource(appScriptSource, 'function syncGeminiApiKeyFromAuthUser(');
const saveGeminiApiKeySrc = extractFunctionSource(appScriptSource, 'async function saveGeminiApiKey(');
const clearGeminiApiKeyOverrideSrc = extractFunctionSource(appScriptSource, 'async function clearGeminiApiKeyOverride(');

/**
 * Minimalni XML DOMParser za GPX (podpira <name>, <trkpt lat lon> in <ele>) brez zunanjih knjižnic.
 */
class MinimalGpxDomParser {
    parseFromString(xmlText) {
        const nameMatch = xmlText.match(/<name>([\s\S]*?)<\/name>/i);
        const nameNodes = nameMatch ? [{ textContent: nameMatch[1].trim() }] : [];

        const trkptNodes = [];
        const trkptRegex = /<trkpt\b([^>]*)>([\s\S]*?)<\/trkpt>/gi;
        let match;
        while ((match = trkptRegex.exec(xmlText)) !== null) {
            const attrs = match[1];
            const inner = match[2];
            const latMatch = attrs.match(/\blat\s*=\s*["']([^"']+)["']/i);
            const lonMatch = attrs.match(/\blon\s*=\s*["']([^"']+)["']/i);
            const eleMatch = inner.match(/<ele>([\s\S]*?)<\/ele>/i);
            trkptNodes.push({
                getAttribute(attr) {
                    if (attr === 'lat') return latMatch ? latMatch[1] : null;
                    if (attr === 'lon') return lonMatch ? lonMatch[1] : null;
                    return null;
                },
                getElementsByTagName(tag) {
                    if (tag.toLowerCase() === 'ele' && eleMatch) {
                        return [{ textContent: eleMatch[1].trim() }];
                    }
                    return [];
                }
            });
        }

        return {
            getElementsByTagName(tag) {
                const t = tag.toLowerCase();
                if (t === 'trkpt') return trkptNodes;
                if (t === 'name') return nameNodes;
                return [];
            }
        };
    }
}

// ============================================================================
// 1. TESTI ZA IZRAČUN KALORIJ (calculateTreadmillKcal)
// ============================================================================
test('calculateTreadmillKcal: vrne 0 za neveljavno težo ali trajanje', () => {
    const ctx = vm.createContext({});
    vm.runInContext(calculateTreadmillKcalSrc, ctx);

    assert.equal(ctx.calculateTreadmillKcal(0, 6.0, 2, 30), 0);
    assert.equal(ctx.calculateTreadmillKcal(-70, 6.0, 2, 30), 0);
    assert.equal(ctx.calculateTreadmillKcal(80, 6.0, 2, 0), 0);
    assert.equal(ctx.calculateTreadmillKcal(80, 6.0, 2, -10), 0);
});

test('calculateTreadmillKcal: ACSM enačba za hojo (<= 6.4 km/h, npr. 12-3-30)', () => {
    const ctx = vm.createContext({});
    vm.runInContext(calculateTreadmillKcalSrc, ctx);

    // 80 kg, 4.8 km/h (80 m/min), 12% naklon, 30 min
    // VO2 = 0.1*80 + 1.8*80*0.12 + 3.5 = 8 + 17.28 + 3.5 = 28.78 ml/kg/min
    // kcal/min = (28.78 * 80 / 1000) * 5 = 11.512 -> 30 min = 345 kcal
    assert.equal(ctx.calculateTreadmillKcal(80, 4.8, 12, 30), 345);
});

test('calculateTreadmillKcal: ACSM enačba za tek (> 6.4 km/h)', () => {
    const ctx = vm.createContext({});
    vm.runInContext(calculateTreadmillKcalSrc, ctx);

    // 70 kg, 10.0 km/h (166.667 m/min), 1% naklon, 30 min
    // VO2 = 0.2*166.667 + 0.9*166.667*0.01 + 3.5 = 33.333 + 1.5 + 3.5 = 38.333
    // kcal/min = (38.333 * 70 / 1000) * 5 = 13.4167 -> 30 min = 403 kcal
    assert.equal(ctx.calculateTreadmillKcal(70, 10.0, 1, 30), 403);
});

test('calculateTreadmillKcal: večji naklon in večja teža povečata porabo', () => {
    const ctx = vm.createContext({});
    vm.runInContext(calculateTreadmillKcalSrc, ctx);

    const flat = ctx.calculateTreadmillKcal(75, 5.5, 0, 30);
    const uphill = ctx.calculateTreadmillKcal(75, 5.5, 8, 30);
    const heavier = ctx.calculateTreadmillKcal(95, 5.5, 8, 30);

    assert.ok(uphill > flat, `Naklon 8% (${uphill}) mora porabiti več kot 0% (${flat})`);
    assert.ok(heavier > uphill, `95 kg (${heavier}) mora porabiti več kot 75 kg (${uphill})`);
});

// ============================================================================
// 2. TESTI ZA BRANJE GPX IN RAZDALJE (haversineDistance, parseGpxXml)
// ============================================================================
test('haversineDistance: enaki koordinati vrneta 0 m, 1° širine je ~111,2 km', () => {
    const ctx = vm.createContext({ Math });
    vm.runInContext(haversineDistanceSrc, ctx);

    assert.equal(ctx.haversineDistance(46.0569, 14.5058, 46.0569, 14.5058), 0);

    const oneDegLatMeters = ctx.haversineDistance(46.0, 14.5, 47.0, 14.5);
    assert.ok(
        Math.abs(oneDegLatMeters - 111195) < 500,
        `Pričakovano ~111195 m, dobljeno ${oneDegLatMeters.toFixed(1)} m`
    );

    // Kratek segment ~111 m (0.001° širine)
    const shortSeg = ctx.haversineDistance(46.0569, 14.5058, 46.0579, 14.5058);
    assert.ok(
        Math.abs(shortSeg - 111.2) < 1.5,
        `Pričakovano ~111.2 m, dobljeno ${shortSeg.toFixed(2)} m`
    );
});

test('parseGpxXml: pravilno prebere točke, razdaljo, naklon in posodobi DOM', () => {
    const elements = {
        gpxInfoCard: { style: { display: 'none' } },
        gpxName: { textContent: '' },
        gpxDistance: { textContent: '' },
        gpxMaxIncLimitText: { textContent: '' }
    };
    let chartRendered = false;
    let alertMsg = null;

    const ctx = vm.createContext({
        Math,
        DOMParser: MinimalGpxDomParser,
        gpxPoints: [],
        gpxTotalLength: 0,
        maxInclineLimit: 15.0,
        document: { getElementById: (id) => elements[id] || null },
        renderGpxProfileChart: () => { chartRendered = true; },
        alert: (msg) => { alertMsg = msg; }
    });
    vm.runInContext(`${haversineDistanceSrc}\n${parseGpxXmlSrc}`, ctx);

    // 3 točke: 0 -> ~111.2 m (+11.12 m višine => ~10.0% naklon) -> ~222.4 m (0 m spremembe => 0.0% naklon)
    const sampleGpx = `<?xml version="1.0" encoding="UTF-8"?>
    <gpx version="1.1">
      <trk>
        <name>Šmarna Gora Test</name>
        <trkseg>
          <trkpt lat="46.0569" lon="14.5058"><ele>300.0</ele></trkpt>
          <trkpt lat="46.0579" lon="14.5058"><ele>311.12</ele></trkpt>
          <trkpt lat="46.0589" lon="14.5058"><ele>311.12</ele></trkpt>
        </trkseg>
      </trk>
    </gpx>`;

    ctx.parseGpxXml(sampleGpx);

    assert.equal(alertMsg, null);
    assert.equal(chartRendered, true);
    assert.equal(ctx.gpxPoints.length, 3);
    assert.equal(ctx.gpxPoints[0].distKm, 0);
    assert.equal(ctx.gpxPoints[0].inclinePct, 0);
    assert.ok(Math.abs(ctx.gpxPoints[1].inclinePct - 10.0) <= 0.2, `Pričakovan naklon ~10%, dobljeno ${ctx.gpxPoints[1].inclinePct}%`);
    assert.equal(ctx.gpxPoints[2].inclinePct, 0);
    assert.ok(Math.abs(ctx.gpxTotalLength - 0.2224) < 0.005, `Pričakovana dolžina ~0.222 km, dobljeno ${ctx.gpxTotalLength}`);
    assert.equal(elements.gpxInfoCard.style.display, 'block');
    assert.equal(elements.gpxName.textContent, 'Šmarna Gora Test');
    assert.equal(elements.gpxDistance.textContent, '0.22 km');
    assert.equal(elements.gpxMaxIncLimitText.textContent, '15.0%');
});

test('parseGpxXml: prazen GPX sproži opozorilo brez rušenja', () => {
    let alertMsg = null;
    const ctx = vm.createContext({
        DOMParser: MinimalGpxDomParser,
        gpxPoints: [],
        gpxTotalLength: 0,
        maxInclineLimit: 18.0,
        document: { getElementById: () => null },
        renderGpxProfileChart: () => {},
        alert: (msg) => { alertMsg = msg; }
    });
    vm.runInContext(`${haversineDistanceSrc}\n${parseGpxXmlSrc}`, ctx);

    ctx.parseGpxXml('<gpx><trk><trkseg></trkseg></trk></gpx>');
    assert.ok(alertMsg && alertMsg.includes('ne vsebuje točk'));
    assert.equal(ctx.gpxPoints.length, 0);
});

// ============================================================================
// 3. TESTI ZA PREHODE INTERVALOV (executeStep)
// ============================================================================
function createExecuteStepHarness(overrides = {}) {
    let intervalIdSeq = 1;
    let activeTimerCallback = null;
    let activeTimerId = null;

    const calls = {
        targets: [],
        alerts: 0,
        stoppedReasons: [],
        hudHidden: 0,
        zone2Configured: [],
        uiAlerts: []
    };

    const ctx = vm.createContext({
        Date,
        Math,
        programSteps: [
            { name: 'Ogrevanje', duration: 2, speed: 4.5, incline: 1.0 },
            { name: 'Glavni del', duration: 2, speed: 7.5, incline: 15.0 },
            { name: 'Ohlajanje', duration: 1, speed: 3.8, incline: 0.0 }
        ],
        currentStepIdx: 0,
        stepTimeRemaining: 0,
        activeProgramInterval: null,
        isProgramActive: true,
        treadmillBeltStarted: false,
        lastTargetSpeed: 0,
        lastTargetIncline: 0,
        maxInclineLimit: 12.0,
        ignorePhysicalStopUntil: 0,
        fitshowDeviceState: 0x03,
        fitshowSessionLive: false,
        zeroSpeedStreak: 0,
        setInterval: (fn) => {
            activeTimerId = intervalIdSeq++;
            activeTimerCallback = fn;
            return activeTimerId;
        },
        clearInterval: (id) => {
            if (id === activeTimerId) {
                activeTimerCallback = null;
                activeTimerId = null;
            }
        },
        playIntervalAlert: () => { calls.alerts++; },
        applyTreadmillTargets: async (speed, incline, opts) => {
            calls.targets.push({ speed, incline, opts: { start: !!opts?.start } });
            ctx.treadmillBeltStarted = true;
            return true;
        },
        configureZone2ForStep: (step) => { calls.zone2Configured.push(step.name); },
        updateUI: () => {},
        updateHudProgramProgress: () => {},
        hideHudProgramProgress: () => { calls.hudHidden++; },
        getEffectiveSpeedKmh: () => ctx.lastTargetSpeed,
        stopWorkout: async (reason) => { calls.stoppedReasons.push(reason); },
        alert: (msg) => { calls.uiAlerts.push(msg); },
        ...overrides
    });

    vm.runInContext(executeStepSrc, ctx);

    return {
        ctx,
        calls,
        async tick(times = 1) {
            for (let i = 0; i < times; i++) {
                assert.ok(activeTimerCallback, 'Pričakovan aktiven interval timer');
                await activeTimerCallback();
                // Omogoči razrešitev notranjih async klicev (executeStep)
                await Promise.resolve();
                await Promise.resolve();
            }
        },
        hasActiveTimer: () => activeTimerCallback !== null
    };
}

test('executeStep: preide skozi vse korake, omeji naklon in zaključi z interval_completed', async () => {
    const { ctx, calls, tick, hasActiveTimer } = createExecuteStepHarness();

    await ctx.executeStep(ctx.programSteps[0], true);
    assert.equal(calls.alerts, 0, 'Prvi korak ne sproži piska za menjavo');
    assert.deepEqual(calls.targets[0], { speed: 4.5, incline: 1.0, opts: { start: true } });
    assert.equal(ctx.lastTargetIncline, 1.0);
    assert.equal(ctx.stepTimeRemaining, 2);

    // 2 sekundi -> prehod na korak 1 (naklon 15% se omeji na maxInclineLimit = 12%)
    await tick(2);
    assert.equal(ctx.currentStepIdx, 1);
    assert.equal(calls.alerts, 1);
    assert.equal(calls.targets[1].speed, 7.5);
    assert.equal(calls.targets[1].incline, 15.0);
    assert.equal(calls.targets[1].opts.start, false);
    assert.equal(ctx.lastTargetIncline, 12.0, 'lastTargetIncline mora spoštovati maxInclineLimit');

    // 2 sekundi -> prehod na zadnji korak 2
    await tick(2);
    assert.equal(ctx.currentStepIdx, 2);
    assert.equal(calls.alerts, 2);
    assert.equal(calls.targets[2].speed, 3.8);

    // 1 sekunda -> konec programa
    await tick(1);
    assert.deepEqual(calls.stoppedReasons, ['interval_completed']);
    assert.equal(calls.alerts, 3, 'Ob koncu programa se sproži zaključni pisk');
    assert.equal(hasActiveTimer(), false, 'Ob koncu programa mora biti interval počiščen');
    assert.deepEqual(calls.zone2Configured, ['Ogrevanje', 'Glavni del', 'Ohlajanje']);
});

test('executeStep: če zagon steze pri prvem koraku spodleti, varno prekliče program', async () => {
    const { ctx, calls, hasActiveTimer } = createExecuteStepHarness({
        applyTreadmillTargets: async () => false
    });

    await ctx.executeStep(ctx.programSteps[0], true);
    assert.equal(ctx.isProgramActive, false);
    assert.equal(calls.hudHidden, 1);
    assert.equal(calls.uiAlerts.length, 1);
    assert.equal(hasActiveTimer(), false);
});

test('executeStep: 3 zaporedne sekunde hitrosti 0 na aktivni stezi sprožijo physical_stop', async () => {
    let simulatedSpeed = 0.0;
    const { ctx, calls, tick } = createExecuteStepHarness({
        fitshowSessionLive: true,
        ignorePhysicalStopUntil: 0,
        getEffectiveSpeedKmh: () => simulatedSpeed
    });

    await ctx.executeStep({ name: 'Tek', duration: 10, speed: 6.0, incline: 1.0 }, true);

    await tick(2);
    assert.equal(ctx.zeroSpeedStreak, 2);
    assert.equal(calls.stoppedReasons.length, 0, 'Po 2 s še ne sme ustaviti');
    assert.equal(ctx.stepTimeRemaining, 10, 'Med pavzo se čas koraka ne odšteva');

    // 3. zaporedna sekunda brez hitrosti -> physical_stop
    await tick(1);
    assert.deepEqual(calls.stoppedReasons, ['physical_stop']);
});

// ============================================================================
// 4. TESTI ZA SINHRONIZACIJO GEMINI API KLJUČA (Supabase Auth user_metadata)
// ============================================================================
function createGeminiKeyHarness(overrides = {}) {
    const store = new Map();
    const updateUserCalls = [];
    const alerts = [];
    const inputEl = { value: '' };

    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => { store.set(k, String(v)); },
        removeItem: (k) => { store.delete(k); }
    };

    const ctx = vm.createContext({
        Object,
        console: { warn: () => {} },
        localStorage,
        geminiApiKey: '',
        geminiQuotaBlockedUntil: 0,
        geminiModelsCache: ['gemini-2.5-flash'],
        currentAuthUser: { id: 'uid-123', email: 'test@example.com', user_metadata: {} },
        supabaseClient: {
            auth: {
                updateUser: async (payload) => {
                    updateUserCalls.push({ data: { gemini_api_key: payload?.data?.gemini_api_key } });
                    return {
                        data: {
                            user: {
                                id: 'uid-123',
                                email: 'test@example.com',
                                user_metadata: { gemini_api_key: payload?.data?.gemini_api_key }
                            }
                        },
                        error: null
                    };
                }
            }
        },
        document: {
            getElementById: (id) => (id === 'geminiApiKeyInput' ? inputEl : null)
        },
        reloadGeminiApiKeyFromStorage: () => {
            ctx.geminiApiKey = (localStorage.getItem('ble_gemini_api_key') || '').trim();
            return ctx.geminiApiKey;
        },
        updateGeminiApiKeyStatus: () => {},
        alert: (msg) => { alerts.push(msg); },
        ...overrides
    });

    vm.runInContext(
        [
            clearLocalGeminiApiKeyOnlySrc,
            syncGeminiApiKeyFromAuthUserSrc,
            saveGeminiApiKeySrc,
            clearGeminiApiKeyOverrideSrc
        ].join('\n'),
        ctx
    );

    return { ctx, store, inputEl, updateUserCalls, alerts };
}

test('syncGeminiApiKeyFromAuthUser: ob prijavi/seansi vpiše ključ iz user_metadata v lokalni pomnilnik', () => {
    const { ctx, store } = createGeminiKeyHarness();
    const key = 'AIzaSyTestCrossDeviceKey123456';

    const loaded = ctx.syncGeminiApiKeyFromAuthUser({
        id: 'uid-123',
        user_metadata: { gemini_api_key: key }
    });

    assert.equal(loaded, key);
    assert.equal(ctx.geminiApiKey, key);
    assert.equal(store.get('ble_gemini_api_key'), key);
});

test('saveGeminiApiKey: shrani ključ lokalno in v Supabase Auth user_metadata', async () => {
    const { ctx, store, inputEl, updateUserCalls, alerts } = createGeminiKeyHarness();
    const key = 'AIzaSySavedKeyForAllDevices999';
    inputEl.value = key;

    await ctx.saveGeminiApiKey();

    assert.equal(ctx.geminiApiKey, key);
    assert.equal(store.get('ble_gemini_api_key'), key);
    assert.equal(inputEl.value, '');
    assert.deepEqual(updateUserCalls, [{ data: { gemini_api_key: key } }]);
    assert.ok(alerts[0] && alerts[0].includes('vseh tvojih napravah'));
});

test('saveGeminiApiKey: ob napaki metadata zapisa ohrani lokalni ključ in pokaže opozorilo', async () => {
    const { ctx, store, inputEl, alerts } = createGeminiKeyHarness({
        supabaseClient: {
            auth: {
                updateUser: async () => ({ data: null, error: new Error('Network offline') })
            }
        }
    });
    const key = 'AIzaSyOfflineFallbackKey12345';
    inputEl.value = key;

    await ctx.saveGeminiApiKey();

    assert.equal(ctx.geminiApiKey, key);
    assert.equal(store.get('ble_gemini_api_key'), key);
    assert.ok(alerts[0] && alerts[0].includes('lokalno') && alerts[0].includes('ni uspela'));
});

test('clearGeminiApiKeyOverride: pobriše ključ lokalno in nastavi gemini_api_key na null v metadata', async () => {
    const { ctx, store, updateUserCalls, alerts } = createGeminiKeyHarness();
    store.set('ble_gemini_api_key', 'AIzaSyExistingKey123456789');
    ctx.geminiApiKey = 'AIzaSyExistingKey123456789';

    await ctx.clearGeminiApiKeyOverride();

    assert.equal(ctx.geminiApiKey, '');
    assert.equal(store.has('ble_gemini_api_key'), false);
    assert.deepEqual(updateUserCalls, [{ data: { gemini_api_key: null } }]);
    assert.ok(alerts[0] && alerts[0].includes('iz tvojega računa'));
});

test('clearLocalGeminiApiKeyOnly (odjava): pobriše ključ samo lokalno brez klica updateUser', () => {
    const { ctx, store, updateUserCalls } = createGeminiKeyHarness();
    store.set('ble_gemini_api_key', 'AIzaSyKeepInCloudKey123456');
    ctx.geminiApiKey = 'AIzaSyKeepInCloudKey123456';

    ctx.clearLocalGeminiApiKeyOnly();

    assert.equal(ctx.geminiApiKey, '');
    assert.equal(store.has('ble_gemini_api_key'), false);
    assert.equal(updateUserCalls.length, 0, 'Odjava ne sme brisati ključa v user_metadata');
});
