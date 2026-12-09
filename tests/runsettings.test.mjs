import test from 'node:test';
import assert from 'node:assert/strict';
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

const SIGS = [
    'function getRunSettingsKey(', 'function sanitizeRunSettings(', 'function readRunSettings(',
    'function collectRunSettingsFromUi(', 'function saveRunSettings(', 'function scheduleRunSettingsCloudPush(',
    'function applyRemoteRunSettings(', 'function migrateRunSettingsKey(', 'function clearRunSettingsStorage(',
    'function runSettingsToast(', 'function applyRunSettingsToUi(', 'function initRunSettingsAutosave(',
    'function saveLastRunPreset(', 'function getLastRunPresetKey(', 'function currentProgramOptionLabel(',
    'function toggleWizardProgramSelect(', 'function toggleWizardVideoSelect('
];

function makeSelect(values) {
    const sel = {
        options: values.map((v) => ({ value: v, text: 'opt ' + v })),
        _v: values[0],
        disabled: false,
        get value() { return this._v; },
        set value(v) { this._v = this.options.some((o) => o.value === v) ? v : ''; },
        get selectedIndex() { return this.options.findIndex((o) => o.value === this._v); }
    };
    return sel;
}

function makeEnv(storage = {}) {
    const els = {
        wizProgramSelect: makeSelect(['12-3-30', 'zone2', 'current', 'saved:Moj tek']),
        wizVideoSelect: makeSelect(['none', 'https://v/1']),
        wizAudioSelect: makeSelect(['none', 'https://a/1']),
        wizUseVideo: { checked: false },
        wizUseFullscreenHud: { checked: true },
        wizProgramSelectContainer: { style: {} }
    };
    const radios = { manual: { value: 'manual', checked: true }, program: { value: 'program', checked: false } };
    const listeners = {};
    els.startWorkoutWizardModal = { addEventListener: (t, fn) => { listeners[t] = fn; } };
    const toasts = [];
    const store = { ...storage };
    const ctx = {
        console, JSON, Date, Object, Number, Set, Promise, setTimeout, clearTimeout,
        currentUser: 'Miha', userProfiles: { Miha: { name: 'Miha' }, Zena: { name: 'Zena' } },
        programSteps: [], supabaseClient: null,
        localStorage: {
            get length() { return Object.keys(store).length; },
            key: (i) => Object.keys(store)[i],
            getItem: (k) => (k in store ? store[k] : null),
            setItem: (k, v) => { store[k] = String(v); },
            removeItem: (k) => { delete store[k]; }
        },
        readJsonStorage: (k, fb) => { try { return k in store ? JSON.parse(store[k]) : fb; } catch (_) { return fb; } },
        showAppToast: (m) => toasts.push(m),
        escapeHtmlLite: (x) => String(x),
        currentProgramName: '',
        saveProfileMetaToSupabase: async () => {},
        document: {
            getElementById: (id) => els[id] || null,
            querySelector: (q) => {
                if (q === 'input[name="wizProgramType"]:checked') return Object.values(radios).find((r) => r.checked) || null;
                const m = q.match(/\[value="(\w+)"\]/);
                if (m && q.includes('wizProgramType')) {
                    const r = radios[m[1]];
                    return r ? { get checked() { return r.checked; }, set checked(v) { Object.values(radios).forEach((x) => { x.checked = false; }); r.checked = v; } } : null;
                }
                return null;
            }
        }
    };
    vm.createContext(ctx);
    vm.runInContext('let runSettingsRestoring = false, runSettingsPending = {}, runSettingsAutosaveBound = false, runSettingsCloudTimer = null; const runSettingsToastShown = new Set();\n' + SIGS.map(fnSrc).join('\n'), ctx);
    return { ctx, els, radios, store, toasts, listeners };
}

test('Nastavitve teka: shrani se ob spremembi in se obnovi po profilu', () => {
    const e = makeEnv();
    e.ctx.initRunSettingsAutosave();
    e.radios.manual.checked = false; e.radios.program.checked = true;
    e.els.wizProgramSelect.value = 'zone2';
    e.els.wizUseVideo.checked = true;
    e.els.wizVideoSelect.value = 'https://v/1';
    e.els.wizUseFullscreenHud.checked = false;
    e.els.wizAudioSelect.value = 'https://a/1';
    e.listeners.change({ target: { id: 'wizProgramSelect' } });
    const saved = JSON.parse(e.store['ble_run_settings_v1_Miha']);
    assert.deepEqual({ ...saved, at: 0 }, { v: 1, mode: 'program', progChoice: 'zone2', useVideo: true, videoUrl: 'https://v/1', useHud: false, audioUrl: 'https://a/1', showSpeedChart: false, at: 0 });
    assert.ok(saved.at > 0);

    // drug profil nima nastavitev → privzeto, nič iz prejšnjega profila
    e.ctx.currentUser = 'Zena';
    e.ctx.applyRunSettingsToUi({});
    assert.equal(e.radios.manual.checked, true);
    assert.equal(e.els.wizUseVideo.checked, false);
    assert.equal(e.els.wizVideoSelect.value, 'none');
    assert.equal(e.els.wizAudioSelect.value, 'none');
    assert.equal(e.els.wizUseFullscreenHud.checked, true);
    assert.equal(e.els.wizProgramSelect.value, '12-3-30');

    // nazaj na prvi profil
    e.ctx.currentUser = 'Miha';
    e.ctx.applyRunSettingsToUi({});
    assert.equal(e.radios.program.checked, true);
    assert.equal(e.els.wizProgramSelect.value, 'zone2');
    assert.equal(e.els.wizUseVideo.checked, true);
    assert.equal(e.els.wizVideoSelect.value, 'https://v/1');
    assert.equal(e.els.wizUseFullscreenHud.checked, false);
    assert.equal(e.els.wizAudioSelect.value, 'https://a/1');
});

test('Nastavitve teka: brez shranjenih nastavitev je privzet naložen program, ne 12-3-30', () => {
    const e = makeEnv();
    e.ctx.programSteps = [{ duration: 60, speed: 5, incline: 1 }];
    e.ctx.applyRunSettingsToUi({});
    assert.equal(e.els.wizProgramSelect.value, 'current');
});

test('Nastavitve teka: izbrisan program → opozorilo in varna izbira', () => {
    const e = makeEnv({ ble_run_settings_v1_Miha: JSON.stringify({ mode: 'program', progChoice: 'saved:Izbrisan', at: 5 }) });
    const res = e.ctx.applyRunSettingsToUi({ toast: true });
    assert.equal(res.programFallback, true);
    assert.equal(e.els.wizProgramSelect.value, '12-3-30');
    assert.equal(e.toasts.length, 1);
    assert.match(e.toasts[0], /Izbrisan/);
    e.ctx.applyRunSettingsToUi({ toast: true });
    assert.equal(e.toasts.length, 1, 'opozorilo se ne ponavlja');
    // brez ponovnega shranjevanja nadomestne vrednosti
    assert.equal(JSON.parse(e.store['ble_run_settings_v1_Miha']).progChoice, 'saved:Izbrisan');
});

test('Nastavitve teka: video, ki se še nalaga, se ne izgubi ob drugi spremembi', () => {
    const e = makeEnv({ ble_run_settings_v1_Miha: JSON.stringify({ mode: 'manual', useVideo: true, videoUrl: 'https://v/pozno', at: 5 }) });
    e.ctx.initRunSettingsAutosave();
    e.ctx.applyRunSettingsToUi({}); // seznam še brez tega videa
    assert.equal(e.els.wizVideoSelect.value, 'none');
    e.els.wizUseFullscreenHud.checked = false;
    e.listeners.change({ target: { id: 'wizUseFullscreenHud' } });
    assert.equal(JSON.parse(e.store['ble_run_settings_v1_Miha']).videoUrl, 'https://v/pozno');
    // seznam se naloži → obnovitev
    e.els.wizVideoSelect.options.push({ value: 'https://v/pozno', text: 'x' });
    e.ctx.applyRunSettingsToUi({ final: true });
    assert.equal(e.els.wizVideoSelect.value, 'https://v/pozno');
    assert.equal(e.els.wizUseFullscreenHud.checked, false);
});

test('Nastavitve teka: stari preset se prenese, oblak prepiše samo starejše lokalne', () => {
    const e = makeEnv({ ble_last_run_preset_v1_Miha: JSON.stringify({ mode: 'program', progChoice: 'hiit', useHud: true }) });
    assert.equal(e.ctx.readRunSettings().progChoice, 'hiit');

    const remote = { runSettings: { mode: 'program', progChoice: 'zone2', useVideo: false, videoUrl: 'none', useHud: true, audioUrl: 'none', at: 100 } };
    assert.equal(e.ctx.applyRemoteRunSettings('Zena', remote), 'remote');
    assert.equal(JSON.parse(e.store['ble_run_settings_v1_Zena']).progChoice, 'zone2');
    assert.equal(e.ctx.applyRemoteRunSettings('Zena', remote), 'same');
    e.store['ble_run_settings_v1_Zena'] = JSON.stringify({ ...remote.runSettings, progChoice: 'fatburn', at: 200 });
    assert.equal(e.ctx.applyRemoteRunSettings('Zena', remote), 'local-newer');
    assert.equal(JSON.parse(e.store['ble_run_settings_v1_Zena']).progChoice, 'fatburn');
    assert.equal(e.ctx.applyRemoteRunSettings('Zena', {}), 'none');
});

test('Nastavitve teka: preimenovanje profila prenese nastavitve; zamenjava računa jih pobriše', () => {
    const e = makeEnv({ ble_run_settings_v1_Miha: '{"mode":"manual","at":1}', ble_last_run_preset_v1_Miha: '{}', other: 'x' });
    e.ctx.migrateRunSettingsKey('Miha', 'Miha2');
    assert.ok(!('ble_run_settings_v1_Miha' in e.store));
    assert.ok('ble_run_settings_v1_Miha2' in e.store);
    e.ctx.clearRunSettingsStorage();
    assert.deepEqual(Object.keys(e.store), ['other']);
});

test('Nastavitve teka: odjava (clearUserScopedLocalStorage) ne briše nastavitev teka', () => {
    const fn = fnSrc('function clearUserScopedLocalStorage(');
    assert.ok(!fn.includes('run_settings'));
    assert.ok(!fn.includes('ble_last_run_preset'));
    assert.ok(!/'ble_run'/.test(fn));
    const signOut = fnSrc('async function handleAuthSignOut(');
    assert.ok(!signOut.includes('clearRunSettingsStorage'));
    const boot = source.slice(source.indexOf("if (lastUid && lastUid !== authUser.id)"), source.indexOf("if (lastUid && lastUid !== authUser.id)") + 300);
    assert.ok(boot.includes('clearRunSettingsStorage'));
});

test('Nastavitve teka: zagon čarovnika shrani nastavitve, HITRI TEK uporablja shranjene', () => {
    assert.match(fnSrc('function saveLastRunPreset('), /saveRunSettings\(\)/);
    const quick = fnSrc('async function quickStartWorkout(');
    assert.ok(quick.includes('readRunSettings()') && quick.includes('applyRunSettingsToUi'));
    const sp = fnSrc('async function setUser(');
    assert.ok(sp.includes('applyRunSettingsToUi'));
    const cloud = fnSrc('async function saveProfileMetaToSupabase(');
    assert.ok(cloud.includes('runSettings'));
});
test('Nastavitve teka: preklop HUD grafa ostane ohranjen, ko čarovnik shrani nastavitve', () => {
    const e = makeEnv({ ble_run_settings_v1_Miha: JSON.stringify({ mode: 'manual', showSpeedChart: true, at: 5 }) });
    e.ctx.initRunSettingsAutosave();
    e.els.wizUseFullscreenHud.checked = false;
    e.listeners.change({ target: { id: 'wizUseFullscreenHud' } });
    const saved = JSON.parse(e.store['ble_run_settings_v1_Miha']);
    assert.equal(saved.showSpeedChart, true);
    assert.equal(saved.useHud, false);
});
