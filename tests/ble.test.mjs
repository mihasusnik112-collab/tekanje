import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/gi)];
const source = scripts.sort((a, b) => b[1].length - a[1].length)[0][1];

function scanPast(src, i, open, close) {
    let depth = 0;
    let mode = null;
    let escaped = false;
    for (; i < src.length; i++) {
        const ch = src[i];
        const next = src[i + 1];
        if (mode === 'line') { if (ch === '\n') mode = null; continue; }
        if (mode === 'block') {
            if (ch === '*' && next === '/') { mode = null; i++; }
            continue;
        }
        if (mode === "'" || mode === '"' || mode === '`') {
            if (escaped) escaped = false;
            else if (ch === '\\') escaped = true;
            else if (ch === mode) mode = null;
            continue;
        }
        if (ch === '/' && next === '/') { mode = 'line'; i++; continue; }
        if (ch === '/' && next === '*') { mode = 'block'; i++; continue; }
        if (ch === "'" || ch === '"' || ch === '`') { mode = ch; continue; }
        if (ch === open) depth++;
        else if (ch === close) {
            depth--;
            if (depth === 0) return i;
        }
    }
    return -1;
}

function extractFunctionSource(src, signature) {
    const startIdx = src.indexOf(signature);
    assert.notEqual(startIdx, -1, `Manjka ${signature}`);
    const parenAt = startIdx + signature.indexOf('(');
    const parenEnd = scanPast(src, parenAt, '(', ')');
    assert.notEqual(parenEnd, -1, `Manjka ) za ${signature}`);
    const braceStart = src.indexOf('{', parenEnd);
    const braceEnd = scanPast(src, braceStart, '{', '}');
    assert.notEqual(braceEnd, -1, `Nezaključen ${signature}`);
    return src.slice(startIdx, braceEnd + 1);
}

const SIGNATURES = [
    'function bluetoothBlockReason(',
    'function bluetoothBlockMessage(',
    'function isBleChooserCancel(',
    'function bleUuid16(',
    'function enqueueBleOp(',
    'function armFtmsResponse(',
    'function handleFtmsControlResponse(',
    'function ftmsControlCommand(',
    'function parseFtmsTreadmillData(',
    'function noteDeviceDistance(',
    'function noteTreadmillElapsed(',
    'function beginSessionDistanceBaseline(',
    'function parseRscMeasurement(',
    'function getBleOptionalServices(',
    'function buildFitshowFrame(',
    'function parseFitshowFrame(',
    'function fitshowSend(',
    'function readBleBytes(',
    'async function bleWriteNow(',
    'function bleWrite(',
    'function isTreadmillConnected(',
    'function isTreadmillControllable(',
    'function sleepMs(',
    'async function bindTreadmillDevice(',
    'function onTreadmillGattDisconnected(',
    'async function _bindTreadmillDevice(',
    'async function tryAutoConnectTreadmill(',
    'async function connectTreadmillBLE(',
    'function handleFitshowNotify(',
    'function handleTreadmillData(',
    'function handleRscData(',
    'async function setTreadmillSpeed(',
    'async function setTreadmillIncline(',
    'async function sendFitshowSpeedIncline(',
    'async function startTreadmillBelt(',
    'async function stopTreadmillBelt(',
    'async function waitForTreadmillBeltMoving(',
    'async function runTreadmillStartSequence('
];

function loadBle(extra = {}) {
    const elements = new Map();
    const el = () => {
        const node = {
            textContent: '',
            classList: { add() {}, remove() {}, contains() { return false; } },
            style: {},
            disabled: false
        };
        return node;
    };
    const ctx = {
        console,
        Math,
        Date,
        Promise,
        Uint8Array,
        DataView,
        ArrayBuffer,
        setTimeout,
        clearTimeout,
        setInterval,
        clearInterval,
        currentSpeed: 0,
        currentIncline: 0,
        currentDistance: 0,
        currentHr: 0,
        lastBleUpdateMs: 0,
        deviceReportsDistance: false,
        deviceDistanceKm: null,
        deviceDistanceAtMs: 0,
        sessionDeviceBaselineKm: null,
        sessionBaselinePending: false,
        treadmillElapsedSec: null,
        sessionElapsedBaselineSec: null,
        lastFtmsElapsedSec: null,
        lastFtmsControlResult: null,
        treadmillProtocol: null,
        treadmillDevice: null,
        treadmillChar: null,
        controlPointChar: null,
        fitshowWriteChar: null,
        fitshowNotifyChar: null,
        rscChar: null,
        hrChar: null,
        treadmillBeltStarted: false,
        workoutCountdownCancelled: false,
        TREADMILL_START_WAIT_MS: 700,
        lastTargetSpeed: 0,
        lastTargetIncline: 0,
        countdownCalls: 0,
        playCountdownBeep() {},
        fitshowDeviceState: 0,
        fitshowWasRunning: false,
        fitshowSessionLive: false,
        fitshowLastWriteMs: 0,
        fitshowStartInProgress: false,
        fitshowStatusPollInterval: null,
        fitshowTargetRetryTimer: null,
        pendingFitshowTarget: null,
        reconnectWatchdogInterval: null,
        bleWriteChain: Promise.resolve(),
        bleBindInFlight: null,
        bleReconnectTimer: null,
        ftmsResponseWaiter: null,
        ignorePhysicalStopUntil: 0,
        isWorkoutActive: false,
        isProgramActive: false,
        startTime: null,
        maxInclineLimit: 18,
        realWeightKg: 70,
        FTMS_SERVICE_UUID: '00001826-0000-1000-8000-00805f9b34fb',
        FITSHOW_SERVICE_UUID: '0000fff0-0000-1000-8000-00805f9b34fb',
        currentUser: 'Uporabnik',
        userProfiles: { Uporabnik: { heightCm: 175, age: 30, gender: 'male' } },
        localStorage: {
            store: {},
            getItem(k) { return this.store[k] ?? null; },
            setItem(k, v) { this.store[k] = String(v); }
        },
        document: { getElementById: (id) => elements.get(id) || (elements.set(id, el()), elements.get(id)) },
        startContinuousTreadmillListen() {},
        updateUI() {},
        updateTreadmillListenStatus() {},
        onTreadmillLiveTelemetry() {},
        alert() {},
        confirm() { return false; },
        window: { isSecureContext: true, location: { origin: 'https://example.test', pathname: '/tekanje/' } },
        navigator: {
            userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/120.0.0.0',
            platform: 'Linux',
            maxTouchPoints: 1,
            bluetooth: null
        },
        ...extra
    };
    vm.createContext(ctx);
    vm.runInContext(SIGNATURES.map((sig) => extractFunctionSource(source, sig)).join('\n'), ctx);
    return ctx;
}

const FTMS = '00001826-0000-1000-8000-00805f9b34fb';
const CP = '00002ad9-0000-1000-8000-00805f9b34fb';
const TD = '00002acd-0000-1000-8000-00805f9b34fb';
const RSC = '00002a53-0000-1000-8000-00805f9b34fb';
const FFF0 = '0000fff0-0000-1000-8000-00805f9b34fb';
const FFF1 = '0000fff1-0000-1000-8000-00805f9b34fb';
const FFF2 = '0000fff2-0000-1000-8000-00805f9b34fb';

function u8(list) {
    return new Uint8Array(list);
}

class MockChar {
    constructor(uuid, props) {
        this.uuid = uuid;
        this.properties = props;
        this.listeners = { characteristicvaluechanged: [] };
        this.writes = [];
        this.started = false;
        this._locked = false;
    }
    addEventListener(name, fn) { (this.listeners[name] ||= []).push(fn); }
    removeEventListener(name, fn) {
        this.listeners[name] = (this.listeners[name] || []).filter((f) => f !== fn);
    }
    async startNotifications() { this.started = true; }
    emit(bytes) {
        const buf = bytes instanceof Uint8Array ? bytes : u8(bytes);
        this.value = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
        for (const fn of this.listeners.characteristicvaluechanged || []) fn({ target: this });
    }
    async writeValue(data) {
        if (this._locked) throw new Error('GATT operation already in progress');
        this._locked = true;
        await new Promise((r) => setTimeout(r, 10));
        const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
        this.writes.push(Array.from(bytes));
        this._locked = false;
        if (this.uuid === CP && bytes[0] !== 0x80) this.emit(u8([0x80, bytes[0], 0x01]));
    }
    async writeValueWithoutResponse(data) {
        const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
        this.writes.push(Array.from(bytes));
    }
}

function mockDevice({ name = 'TestMill', services }) {
    const device = {
        name,
        listeners: { gattserverdisconnected: [] },
        addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
        removeEventListener(type, fn) {
            this.listeners[type] = (this.listeners[type] || []).filter((f) => f !== fn);
        },
        disconnectCount: 0
    };
    const server = {
        getPrimaryServices: async () => services.map((svc) => ({
            uuid: svc.uuid,
            getCharacteristics: async () => svc.chars
        }))
    };
    device.gatt = {
        connected: false,
        connect: async () => { device.gatt.connected = true; return server; },
        disconnect: async () => { device.gatt.connected = false; device.disconnectCount++; }
    };
    device.emitDisconnect = () => {
        device.gatt.connected = false;
        for (const fn of device.listeners.gattserverdisconnected || []) fn();
    };
    return device;
}

function ftmsDevice() {
    const data = new MockChar(TD, { notify: true, indicate: false, write: false, writeWithoutResponse: false });
    const cp = new MockChar(CP, { notify: false, indicate: true, write: true, writeWithoutResponse: false });
    const device = mockDevice({
        services: [{ uuid: FTMS, chars: [data, cp] }]
    });
    device.data = data;
    device.cp = cp;
    return device;
}

function fitshowDevice() {
    const notify = new MockChar(FFF1, { notify: true, indicate: false, write: false, writeWithoutResponse: false });
    const write = new MockChar(FFF2, { notify: false, indicate: false, write: true, writeWithoutResponse: true });
    const device = mockDevice({
        services: [{ uuid: FFF0, chars: [notify, write] }]
    });
    device.notify = notify;
    device.write = write;
    return device;
}

test('FTMS parser: samo hitrost, nato polne zastavice (razdalja, naklon, HR, čas)', () => {
    const ctx = loadBle();
    const speedOnly = u8([0x00, 0x00, 0x2c, 0x01]); // 300 = 3.00 km/h
    const a = ctx.parseFtmsTreadmillData(speedOnly);
    assert.equal(a.speedKmh, 3);
    assert.equal(a.distanceM, undefined);

    // flags: avg(1) dist(2) incline(3) elev(4) pace(5) avgPace(6) energy(7) hr(8) met(9) elapsed(10)
    const flags = 0x07FE; // bits 1..10, bit0 = 0 so speed present
    const bytes = [];
    const push16 = (n) => { bytes.push(n & 0xff, (n >> 8) & 0xff); };
    push16(flags);
    push16(850); // 8.50 km/h
    push16(800); // avg
    bytes.push(0x10, 0x27, 0x00); // 10000 m
    push16(35); // 3.5%
    push16(0); // ramp
    push16(10); // +1.0 m
    push16(0);
    bytes.push(12); // inst pace 1.2
    bytes.push(13);
    push16(120); // kcal
    push16(400);
    bytes.push(8);
    bytes.push(140); // hr
    bytes.push(80); // 8.0 MET
    push16(600); // 600 s
    const full = ctx.parseFtmsTreadmillData(u8(bytes));
    assert.equal(full.speedKmh, 8.5);
    assert.equal(full.distanceM, 10000);
    assert.equal(full.inclinePct, 3.5);
    assert.equal(full.heartRate, 140);
    assert.equal(full.elapsedSec, 600);
    assert.equal(full.energyKcal, 120);
});

test('FTMS: bit More Data skrije hitrost, naklon ostane na pravem mestu', () => {
    const ctx = loadBle();
    // bit0=1, bit3=1, no speed. flags = 0x0009
    const bytes = u8([0x09, 0x00, 0x14, 0x00, 0x00, 0x00]); // incline 2.0, ramp 0
    const parsed = ctx.parseFtmsTreadmillData(bytes);
    assert.equal(parsed.speedKmh, undefined);
    assert.equal(parsed.inclinePct, 2);
});

test('RSC: hitrost, kadenca in opcijska razdalja', () => {
    const ctx = loadBle();
    // 256 * 1 m/s = raw 256 -> 3.6 km/h, cadence 170, flags 0
    const basic = ctx.parseRscMeasurement(u8([0x00, 0x00, 0x01, 170]));
    assert.ok(Math.abs(basic.speedKmh - 3.6) < 0.001);
    assert.equal(basic.cadenceSpm, 170);
    // bit1 total distance, 1000 = 100.0 m (resolution 0.1 m)
    const withDist = u8([0x02, 0x00, 0x01, 170, 0xe8, 0x03, 0x00, 0x00]);
    const parsed = ctx.parseRscMeasurement(withDist);
    assert.equal(parsed.totalDistanceM, 100);
});

test('FitShow okvir: XOR in zavrnitev pokvarjenega paketa', () => {
    const ctx = loadBle();
    const frame = ctx.buildFitshowFrame([0x51, 0x03, 45, 2]);
    assert.equal(frame[0], 0x02);
    assert.equal(frame[frame.length - 1], 0x03);
    const payload = ctx.parseFitshowFrame(frame);
    assert.deepEqual(Array.from(payload), [0x51, 0x03, 45, 2]);
    const bad = new Uint8Array(frame);
    bad[2] ^= 0xff;
    assert.equal(ctx.parseFitshowFrame(bad), null);
});

test('FTMS povezava, obvestila, ukazi hitrosti/naklona in čakalna vrsta', async () => {
    const device = ftmsDevice();
    const ctx = loadBle();
    const ok = await ctx.bindTreadmillDevice(device, { silent: true });
    assert.equal(ok, true);
    assert.equal(ctx.treadmillProtocol, 'ftms');
    assert.equal(device.data.started, true);
    assert.equal(device.cp.started, true);
    assert.equal(device.cp.writes[0][0], 0x00);
    assert.equal(ctx.lastFtmsControlResult.result, 0x01);

    device.data.emit(u8([0x00, 0x00, 0xf4, 0x01])); // 5.00 km/h
    assert.equal(ctx.currentSpeed, 5);

    const flags = 0x0104; // distance + heart rate, speed present
    const packet = u8([
        flags & 0xff, (flags >> 8) & 0xff,
        0x20, 0x03, // 8.00 km/h
        0x88, 0x13, 0x00, // 5000 m
        132
    ]);
    device.data.emit(packet);
    assert.equal(ctx.currentSpeed, 8);
    assert.equal(ctx.currentDistance, 5);
    assert.equal(ctx.currentHr, 132);

    await Promise.all([ctx.setTreadmillSpeed(8.5), ctx.setTreadmillIncline(3.5)]);
    const speedCmd = device.cp.writes.find((w) => w[0] === 0x02);
    const incCmd = device.cp.writes.find((w) => w[0] === 0x03);
    assert.equal(speedCmd[1] | (speedCmd[2] << 8), 850);
    const inc = incCmd[1] | (incCmd[2] << 8);
    assert.equal(inc, 35);
});

test('FTMS ima prednost, če sta na napravi tudi FitShow značilnosti', async () => {
    const data = new MockChar(TD, { notify: true, indicate: false, write: false, writeWithoutResponse: false });
    const cp = new MockChar(CP, { notify: false, indicate: true, write: true, writeWithoutResponse: false });
    const fff2 = new MockChar(FFF2, { notify: false, indicate: false, write: true, writeWithoutResponse: true });
    const device = mockDevice({
        services: [
            { uuid: FFF0, chars: [fff2] },
            { uuid: FTMS, chars: [data, cp] }
        ]
    });
    const ctx = loadBle();
    await ctx.bindTreadmillDevice(device, { silent: true });
    assert.equal(ctx.treadmillProtocol, 'ftms');
});

test('Prekinitev med vadbo in samodejna ponovna povezava', async () => {
    const device = ftmsDevice();
    const ctx = loadBle();
    ctx.isWorkoutActive = true;
    await ctx.bindTreadmillDevice(device, { silent: true });
    ctx.navigator.bluetooth = { getDevices: async () => [device] };
    device.emitDisconnect();
    assert.equal(ctx.treadmillProtocol, null);
    assert.equal(device.gatt.connected, false);
    await new Promise((r) => setTimeout(r, 900));
    assert.equal(ctx.treadmillProtocol, 'ftms');
    assert.equal(device.gatt.connected, true);
    assert.equal(device.listeners.gattserverdisconnected.length, 1);
});

test('FitShow: povezava, status in ukaz hitrosti z ničlo ob ustavitvi', async () => {
    const device = fitshowDevice();
    const ctx = loadBle();
    const ok = await ctx.bindTreadmillDevice(device, { silent: true });
    assert.equal(ok, true);
    assert.equal(ctx.treadmillProtocol, 'fitshow');
    const frame = ctx.buildFitshowFrame([0x51, 0x03, 45, 2, 0, 0, 0x10, 0x27]);
    device.notify.emit(frame);
    assert.equal(ctx.currentSpeed, 4.5);
    assert.equal(ctx.currentIncline, 2);
    assert.equal(ctx.fitshowDeviceState, 0x03);

    const before = ctx.currentSpeed;
    const bad = new Uint8Array(frame);
    bad[3] ^= 0xff;
    device.notify.emit(bad);
    assert.equal(ctx.currentSpeed, before);

    await ctx.sendFitshowSpeedIncline(4.5, 2);
    await ctx.sendFitshowSpeedIncline(0, 0, { allowZero: true });
    const frames = device.write.writes.map((w) => ctx.parseFitshowFrame(u8(w)));
    assert.deepEqual(Array.from(frames[0]), [0x53, 0x02, 45, 2]);
    assert.equal(frames[1][2], 0);
});

test('Preklic izbirnika ne odpre drugega seznama vseh naprav', async () => {
    let calls = 0;
    const ctx = loadBle();
    ctx.navigator.bluetooth = {
        requestDevice: async () => {
            calls++;
            const err = new Error('User cancelled the requestDevice() chooser.');
            err.name = 'NotFoundError';
            throw err;
        }
    };
    const ok = await ctx.connectTreadmillBLE({ silent: false });
    assert.equal(ok, false);
    assert.equal(calls, 1);
});

test('iOS in nezavarovana stran ne kličeta Bluetootha', () => {
    const ios = loadBle();
    ios.navigator = {
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)',
        platform: 'iPhone',
        maxTouchPoints: 5,
        bluetooth: undefined
    };
    ios.window = { isSecureContext: true };
    assert.equal(ios.bluetoothBlockReason(), 'ios');

    const http = loadBle();
    http.window = { isSecureContext: false };
    http.navigator = { userAgent: 'Chrome', platform: 'Linux', maxTouchPoints: 0, bluetooth: {} };
    assert.equal(http.bluetoothBlockReason(), 'https');
});

test('Ena odštevalnica: START na stezo takoj, program po premiku traku, brez app odštevanja', async () => {
    const device = ftmsDevice();
    const ctx = loadBle({ TREADMILL_START_WAIT_MS: 3000 });
    ctx.runWorkoutStartCountdown = async () => { ctx.countdownCalls++; return true; };
    await ctx.bindTreadmillDevice(device, { silent: true });
    device.cp.writes.length = 0;
    const t0 = Date.now();
    setTimeout(() => device.data.emit(u8([0x00, 0x00, 0x64, 0x00])), 250); // steza po piskih: 1.00 km/h
    const res = await ctx.runTreadmillStartSequence({ modeTitle: 'Test' });
    assert.equal(res.ok, true);
    assert.equal(res.treadmillStarted, true);
    assert.equal(res.reason, 'moving');
    assert.equal(ctx.countdownCalls, 0);
    assert.equal(ctx.treadmillBeltStarted, true);
    assert.ok(Date.now() - t0 < 1200, 'čaka na premik traku, ne na polni timeout');
    const ops = device.cp.writes.map((w) => w[0]);
    assert.deepEqual(ops, [0x00, 0x07]); // request control + start, brez hitrosti/naklona med piski
});

test('Ena odštevalnica: če steza ne poroča hitrosti, nadaljuje po zakasnitvi (fallback)', async () => {
    const device = ftmsDevice();
    const ctx = loadBle();
    await ctx.bindTreadmillDevice(device, { silent: true });
    const t0 = Date.now();
    const res = await ctx.runTreadmillStartSequence({});
    const dt = Date.now() - t0;
    assert.equal(res.ok, true);
    assert.equal(res.reason, 'timeout');
    assert.ok(dt >= 600 && dt < 1600, 'fallback ~' + ctx.TREADMILL_START_WAIT_MS + ' ms, dejansko ' + dt);
});

test('Ena odštevalnica: brez krmiljive steze ostane običajni odštevalnik aplikacije', async () => {
    const ctx = loadBle();
    ctx.runWorkoutStartCountdown = async () => { ctx.countdownCalls++; return true; };
    const res = await ctx.runTreadmillStartSequence({});
    assert.equal(res.ok, true);
    assert.equal(res.treadmillStarted, false);
    assert.equal(ctx.countdownCalls, 1);
    assert.equal(ctx.treadmillBeltStarted, false);
});

test('Ena odštevalnica: preklic med piski ustavi stezo', async () => {
    const device = ftmsDevice();
    const ctx = loadBle();
    await ctx.bindTreadmillDevice(device, { silent: true });
    device.cp.writes.length = 0;
    setTimeout(() => { ctx.workoutCountdownCancelled = true; }, 200);
    const res = await ctx.runTreadmillStartSequence({});
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'cancelled');
    assert.ok(device.cp.writes.some((w) => w[0] === 0x08), 'poslan STOP');
});

test('Zagon: čas se začne po zagonu steze, prvi korak ne požene stezo še enkrat', () => {
    const run = extractFunctionSource(source, 'async function runIntervalProgramOnTreadmill(');
    assert.ok(run.indexOf('runTreadmillStartSequence') < run.indexOf('startTime = Date.now()'));
    assert.ok(run.indexOf('runTreadmillStartSequence') < run.indexOf('startTimer()'));
    assert.ok(!/runWorkoutStartCountdown/.test(run));
    const step = extractFunctionSource(source, 'async function executeStep(');
    assert.ok(step.includes('start: !treadmillBeltStarted'));
    assert.ok(!step.includes('isFirstStep ||'));
    for (const sig of ['async function executeStartWorkoutWizard(', 'async function startGpxRouteOnTreadmill(']) {
        const fn = extractFunctionSource(source, sig);
        assert.ok(fn.includes('runTreadmillStartSequence'), sig);
        assert.ok(!fn.includes('start: true'), sig);
    }
});
