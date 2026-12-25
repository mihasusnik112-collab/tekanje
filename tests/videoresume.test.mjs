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

const URL_A = 'https://www.youtube.com/watch?v=aaaaaaaaaaa';
const URL_A_SHORT = 'https://youtu.be/aaaaaaaaaaa';
const URL_B = 'https://www.youtube.com/watch?v=bbbbbbbbbbb';
const URL_C = 'https://www.youtube.com/watch?v=ccccccccccc';

const SIGS = [
    'function readJsonStorage(',
    'function extractYouTubeId(',
    'function getVideoResumeKey(',
    'function sanitizeVideoResume(',
    'function sameVideoRef(',
    'function playlistUrlsFrom(',
    'function readVideoResume(',
    'function writeVideoResume(',
    'function migrateVideoResumeKey(',
    'function resolveWorkoutVideoStart(',
    'function getRouteVideoPlaylist(',
    'function planRouteVideoPlayback(',
    'function playerLooksEnded(',
    'function captureVideoPlaybackPosition(',
    'function rememberVideoPlaybackPosition(',
    'function rememberVideoPlaybackPositionThrottled(',
    'function bindVideoResumeFlush(',
    'function livePlayerSeconds(',
    'function adoptRouteVideoSelection(',
    'function onRouteYouTubeStateChange(',
    'function handleRouteVideoEnded(',
    'function playRouteYouTube(',
    'function primeHtml5Resume(',
    'function resumePausedHtml5RouteVideo(',
    'function loadYouTubeVideo(',
    'function stopVideo(',
    'function clearRunSettingsStorage(',
    'function clearUserScopedLocalStorage('
];

function makePlayer() {
    return {
        state: 1,
        time: 0,
        duration: 900,
        loaded: null,
        seeks: [],
        plays: 0,
        pauses: 0,
        getPlayerState() { return this.state; },
        getCurrentTime() { return this.time; },
        getDuration() { return this.duration; },
        pauseVideo() { this.pauses += 1; this.state = 2; },
        playVideo() { this.plays += 1; if (this.state !== 0) this.state = 1; },
        seekTo(t) { this.seeks.push(t); this.time = t; },
        loadVideoById(arg) {
            this.loaded = arg;
            this.state = 1;
            const start = arg && typeof arg === 'object' ? Number(arg.startSeconds) || 0 : 0;
            this.time = start;
            this.videoId = arg && typeof arg === 'object' ? arg.videoId : arg;
        },
        setPlaybackRate() {}
    };
}

function makeEnv() {
    const store = {};
    const savedCalls = [];
    const alerts = [];
    const player = makePlayer();
    const speed = { kmh: 0 };
    const routeVideo = {
        style: { display: 'block' },
        src: '',
        currentTime: 0,
        duration: 0,
        paused: true,
        ended: false,
        readyState: 0,
        _listeners: {},
        getAttribute(name) { return name === 'src' ? (this.src || null) : null; },
        pause() { this.paused = true; },
        play() { this.paused = false; return Promise.resolve(); },
        addEventListener(type, fn) { this._listeners[type] = fn; }
    };
    const ytBox = { style: { display: 'none' } };
    const urlInput = { value: URL_A };
    const wizVideo = {
        value: URL_A,
        options: [
            { value: 'none', textContent: 'none' },
            { value: URL_A, textContent: 'A' },
            { value: URL_B, textContent: 'B' },
            { value: URL_C, textContent: 'C' }
        ],
        appendChild(opt) { this.options.push(opt); }
    };
    const els = {
        youtubeUrlInput: urlInput,
        routeVideo,
        youtubePlayerContainer: ytBox,
        wizVideoSelect: wizVideo,
        wizProgramSelect: { value: 'current', options: [{ value: 'current' }] },
        wizUseVideo: { checked: true },
        wizUseFullscreenHud: { checked: true },
        wizAudioSelect: { value: 'none', options: [{ value: 'none' }] }
    };
    const ctx = {
        console,
        JSON, Date, Math, Number, Object, String, Set, Promise,
        setTimeout, clearTimeout,
        currentUser: 'Miha',
        videoResumeMemory: {},
        loadedRouteVideoId: '',
        lastVideoResumeSaveMs: 0,
        videoPlaylistAdvancing: false,
        lastVideoAdvanceMs: 0,
        lastEndedVideoUrl: '',
        videoResumeFlushBound: false,
        cachedVideosList: [
            { name: 'A', video_url: URL_A },
            { name: 'B', video_url: URL_B },
            { name: 'C', video_url: URL_C }
        ],
        isYouTubeActive: false,
        isVideoPlaying: false,
        currentPlayingVideoUrl: '',
        ytPlayer: player,
        isWorkoutActive: false,
        isStoppingWorkout: false,
        speed,
        getEffectiveSpeedKmh() { return speed.kmh; },
        runSettingsPending: {},
        userProfiles: { Miha: { name: 'Miha' }, Zena: { name: 'Zena' } },
        supabaseClient: null,
        saveRunSettings() { savedCalls.push(els.wizVideoSelect.value); },
        updateMediaPlayButtonsState() {},
        loadSavedYouTubeVideos() {},
        alert(msg) { alerts.push(String(msg)); },
        localStorage: {
            get length() { return Object.keys(store).length; },
            key: (i) => Object.keys(store)[i],
            getItem: (k) => (k in store ? store[k] : null),
            setItem: (k, v) => { store[k] = String(v); },
            removeItem: (k) => { delete store[k]; }
        },
        document: {
            visibilityState: 'visible',
            addEventListener() {},
            getElementById: (id) => els[id] || null,
            createElement: () => ({ value: '', textContent: '' }),
            querySelector: () => ({ value: 'manual' })
        },
        window: { addEventListener() {}, location: { href: 'http://localhost/', origin: 'http://localhost' } },
        hideYouTubeEmbedError() {},
        switchSectionById() {}
    };
    vm.createContext(ctx);
    vm.runInContext(SIGS.map(fnSrc).join('\n'), ctx);
    return { ctx, els, store, player, savedCalls, alerts, routeVideo };
}

test('položaj videa je ločen po profilu in preživi isto povezavo v drugi obliki', () => {
    const e = makeEnv();
    e.ctx.writeVideoResume({ url: URL_A, seconds: 142.2, ended: false });
    assert.equal(e.ctx.readVideoResume().seconds, 142.2);
    assert.equal(e.ctx.sameVideoRef(URL_A, URL_A_SHORT), true);

    e.ctx.currentUser = 'Zena';
    assert.equal(e.ctx.readVideoResume(), null);
    const other = e.ctx.resolveWorkoutVideoStart(URL_A, e.ctx.readVideoResume(), e.ctx.cachedVideosList, { allowAdvance: true });
    assert.equal(other.startSeconds, 0);
    assert.equal(other.advanced, false);

    e.ctx.currentUser = 'Miha';
    const again = e.ctx.resolveWorkoutVideoStart(URL_A_SHORT, e.ctx.readVideoResume(), e.ctx.cachedVideosList, { allowAdvance: true });
    assert.equal(again.url, URL_A_SHORT);
    assert.ok(Math.abs(again.startSeconds - 142.2) < 0.01);
    assert.equal(again.advanced, false);
});

test('ustavitev shrani položaj, ponovni zagon nadaljuje od tam in ne naloži videa znova', () => {
    const e = makeEnv();
    e.player.time = 142.2;
    e.player.state = 1;
    e.ctx.loadedRouteVideoId = 'aaaaaaaaaaa';
    e.ctx.isYouTubeActive = true;
    e.ctx.isVideoPlaying = true;
    e.ctx.currentPlayingVideoUrl = URL_A;
    e.ctx.isWorkoutActive = true;

    e.ctx.stopVideo();

    assert.equal(e.player.pauses, 1);
    assert.equal(e.player.time, 142.2);
    assert.equal(e.player.loaded, null);
    assert.equal(e.ctx.isVideoPlaying, false);
    const saved = e.ctx.readVideoResume();
    assert.ok(Math.abs(saved.seconds - 142.2) < 0.01);
    assert.equal(saved.ended, false);

    e.ctx.isWorkoutActive = true;
    const how = e.ctx.loadYouTubeVideo({ mode: 'workout' });
    assert.equal(how, undefined);
    assert.equal(e.player.loaded, null, 'isti video se ne sme naložiti znova od začetka');
    assert.equal(e.player.seeks.length, 1);
    assert.ok(Math.abs(e.player.seeks[0] - 142.2) < 0.01);
    assert.equal(e.player.plays, 1);
    assert.equal(e.ctx.isVideoPlaying, true);
    assert.ok(e.ctx.sameVideoRef(e.ctx.currentPlayingVideoUrl, URL_A));
});

test('kratek zapis 0 s ne povozi ravnokar shranjenega položaja', () => {
    const e = makeEnv();
    e.ctx.writeVideoResume({ url: URL_A, seconds: 88, ended: false });
    const kept = e.ctx.writeVideoResume({ url: URL_A, seconds: 0, ended: false });
    assert.equal(kept.seconds, 88);

    e.ctx.videoResumeMemory.Miha = { ...e.ctx.videoResumeMemory.Miha, at: Date.now() - 5000 };
    e.store[e.ctx.getVideoResumeKey('Miha')] = JSON.stringify(e.ctx.videoResumeMemory.Miha);
    const fresh = e.ctx.writeVideoResume({ url: URL_A, seconds: 0, ended: false });
    assert.equal(fresh.seconds, 0);
});

test('konec videa med tekom gre na naslednjo progo, zadnja pa na prvo', () => {
    const e = makeEnv();
    e.player.state = 0;
    e.player.time = 900;
    e.ctx.loadedRouteVideoId = 'aaaaaaaaaaa';
    e.ctx.isYouTubeActive = true;
    e.ctx.isVideoPlaying = true;
    e.ctx.currentPlayingVideoUrl = URL_A;
    e.ctx.isWorkoutActive = true;
    e.ctx.speed.kmh = 8;

    e.ctx.handleRouteVideoEnded();

    assert.equal(e.player.loaded.videoId, 'bbbbbbbbbbb');
    assert.equal(e.player.loaded.startSeconds, 0);
    assert.equal(e.els.wizVideoSelect.value, URL_B);
    assert.equal(e.savedCalls.at(-1), URL_B);
    assert.equal(e.ctx.readVideoResume().ended, false);
    assert.ok(e.ctx.sameVideoRef(e.ctx.readVideoResume().url, URL_B));

    e.player.state = 0;
    e.player.loaded = null;
    e.ctx.loadedRouteVideoId = 'ccccccccccc';
    e.ctx.currentPlayingVideoUrl = URL_C;
    e.ctx.videoPlaylistAdvancing = false;
    e.els.youtubeUrlInput.value = URL_C;
    e.ctx.handleRouteVideoEnded();
    assert.equal(e.player.loaded.videoId, 'aaaaaaaaaaa');
    assert.equal(e.els.wizVideoSelect.value, URL_A);
});

test('ponovljen dogodek konca ne preskoči še enega videa', () => {
    const e = makeEnv();
    e.player.state = 0;
    e.ctx.loadedRouteVideoId = 'aaaaaaaaaaa';
    e.ctx.isYouTubeActive = true;
    e.ctx.currentPlayingVideoUrl = URL_A;
    e.ctx.isWorkoutActive = true;
    e.ctx.speed.kmh = 8;
    e.player.loadVideoById = function (arg) {
        this.loaded = arg;
        this.videoId = arg.videoId;
        this.time = arg.startSeconds || 0;
        this.state = 0;
    };

    e.ctx.handleRouteVideoEnded();
    e.ctx.handleRouteVideoEnded();
    assert.equal(e.player.loaded.videoId, 'bbbbbbbbbbb');
});

test('če je video končan in vadba stoji, se naslednji predvaja šele ob novem zagonu', () => {
    const e = makeEnv();
    e.player.state = 0;
    e.player.time = 900;
    e.ctx.loadedRouteVideoId = 'aaaaaaaaaaa';
    e.ctx.isYouTubeActive = true;
    e.ctx.currentPlayingVideoUrl = URL_A;
    e.ctx.isWorkoutActive = false;
    e.ctx.isStoppingWorkout = true;
    e.ctx.speed.kmh = 0;

    e.ctx.handleRouteVideoEnded();
    assert.equal(e.player.loaded, null);
    assert.equal(e.ctx.readVideoResume().ended, true);

    e.ctx.isStoppingWorkout = false;
    e.ctx.isWorkoutActive = true;
    e.player.state = 0;
    e.ctx.loadYouTubeVideo({ mode: 'workout' });
    assert.equal(e.player.loaded.videoId, 'bbbbbbbbbbb');
    assert.equal(e.player.loaded.startSeconds, 0);
});

test('en sam video se po koncu ob naslednji vadbi začne znova od 0', () => {
    const e = makeEnv();
    e.ctx.cachedVideosList = [{ video_url: URL_A }];
    e.ctx.writeVideoResume({ url: URL_A, seconds: 0, ended: true });
    e.player.state = 0;
    e.ctx.loadedRouteVideoId = 'aaaaaaaaaaa';
    e.ctx.isYouTubeActive = true;
    const decision = e.ctx.resolveWorkoutVideoStart(URL_A, e.ctx.readVideoResume(), e.ctx.cachedVideosList, { allowAdvance: true });
    assert.equal(decision.replay, true);
    assert.equal(decision.startSeconds, 0);
    assert.equal(decision.advanced, false);

    e.ctx.loadYouTubeVideo({ mode: 'workout' });
    assert.equal(e.player.loaded.videoId, 'aaaaaaaaaaa');
    assert.equal(e.player.loaded.startSeconds, 0);
    assert.equal(e.player.seeks.length, 0);
});

test('ročni izbor drugega videa se začne od začetka, končan izbrani video se ne preskoči', () => {
    const e = makeEnv();
    e.ctx.writeVideoResume({ url: URL_A, seconds: 50, ended: false });
    e.els.youtubeUrlInput.value = URL_B;
    e.player.state = 2;
    e.ctx.loadedRouteVideoId = 'aaaaaaaaaaa';
    e.ctx.loadYouTubeVideo({ mode: 'explicit' });
    assert.equal(e.player.loaded.videoId, 'bbbbbbbbbbb');
    assert.equal(e.player.loaded.startSeconds, 0);

    e.ctx.writeVideoResume({ url: URL_B, seconds: 0, ended: true });
    e.player.loaded = null;
    e.player.state = 0;
    e.ctx.loadedRouteVideoId = 'bbbbbbbbbbb';
    e.ctx.loadYouTubeVideo({ mode: 'explicit' });
    assert.equal(e.player.loaded.videoId, 'bbbbbbbbbbb');
    assert.equal(e.player.loaded.startSeconds, 0);
    assert.notEqual(e.els.wizVideoSelect.value, URL_C);
});

test('lokalni MP4 se ob nadaljevanju prestavi na shranjeno sekundo', () => {
    const e = makeEnv();
    e.ctx.isYouTubeActive = false;
    e.ctx.writeVideoResume({ url: 'tek.mp4', seconds: 37.5, ended: false });
    e.routeVideo.src = 'blob:tek';
    e.routeVideo.readyState = 1;
    e.routeVideo.duration = 120;
    e.ctx.primeHtml5Resume(e.routeVideo, 'tek.mp4');
    assert.ok(Math.abs(e.routeVideo.currentTime - 37.5) < 0.01);

    e.routeVideo.currentTime = 10;
    e.ctx.resumePausedHtml5RouteVideo();
    assert.equal(e.routeVideo.paused, false);
    assert.ok(e.routeVideo.currentTime >= 37);
    assert.equal(e.ctx.currentPlayingVideoUrl, 'tek.mp4');
});

test('preimenovanje profila prenese položaj; menjava računa ga pobriše, odjava ne', () => {
    const e = makeEnv();
    e.ctx.writeVideoResume({ url: URL_A, seconds: 12, ended: false });
    e.ctx.migrateVideoResumeKey('Miha', 'Miha2');
    e.ctx.currentUser = 'Miha2';
    assert.equal(e.ctx.readVideoResume().seconds, 12);
    e.ctx.currentUser = 'Miha';
    assert.equal(e.ctx.readVideoResume(), null);

    e.ctx.clearRunSettingsStorage();
    assert.equal(e.store[e.ctx.getVideoResumeKey('Miha2')], undefined);

    const signOut = fnSrc('function clearUserScopedLocalStorage(');
    assert.ok(!signOut.includes('ble_video_resume'));
    const stop = fnSrc('async function stopWorkout(');
    assert.ok(stop.includes('stopVideo()'));
    const start = fnSrc('async function executeStartWorkoutWizard(');
    assert.ok(start.includes("mode: 'workout'"));
    const play = fnSrc('function playRouteYouTube(');
    assert.ok(play.includes('seekTo'));
    assert.ok(play.includes('startSeconds'));
    assert.ok(play.includes('onStateChange'));
});
