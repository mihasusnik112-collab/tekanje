import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
const sw = fs.readFileSync(path.resolve(__dirname, '..', 'sw.js'), 'utf8');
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

test('stran pošlje YouTube priporočen Referrer-Policy', () => {
    assert.match(html, /<meta name="referrer" content="strict-origin-when-cross-origin">/);
    assert.match(html, /window\.onYouTubeIframeAPIReady/);
    assert.match(html, /<script defer src="https:\/\/www\.youtube\.com\/iframe_api"><\/script>/);
});

test('service worker ne prestreza cross-origin zahtev za YouTube', () => {
    assert.match(sw, /url\.origin !== self\.location\.origin/);
    assert.match(sw, /treadmill-pro-v85/);
    const fetchHandler = sw.slice(sw.indexOf("self.addEventListener('fetch'"));
    assert.match(fetchHandler, /if \(url\.origin !== self\.location\.origin\) return;/);
});

test('predvajalnik nastavi origin, playsinline in referrerpolicy', () => {
    const play = fnSrc('function playRouteYouTube(');
    const vars = fnSrc('function youtubePlayerVars(');
    const iframe = fnSrc('function prepareYouTubeIframe(');
    assert.match(play, /youtubePlayerVars/);
    assert.match(play, /prepareYouTubeIframe/);
    assert.match(vars, /playsinline: 1/);
    assert.match(vars, /widget_referrer/);
    assert.match(vars, /origin/);
    assert.match(iframe, /strict-origin-when-cross-origin/);
    assert.match(fnSrc('function buildYouTubeEmbedSrc('), /youtube.com\/embed\//);
    assert.match(play, /buildYouTubeEmbedSrc/);
    assert.match(html, /id="youtubeEmbedError"/);
    assert.match(html, /id="youtubeAudioPlayerContainer"/);
    assert.doesNotMatch(html, /height: '1'/);
});

test('extractYouTubeId prepozna watch, youtu.be, shorts in embed povezave', () => {
    const ctx = { String };
    vm.createContext(ctx);
    vm.runInContext(fnSrc('function extractYouTubeId('), ctx);
    assert.equal(ctx.extractYouTubeId('https://www.youtube.com/watch?v=M7lc1UVf-VE'), 'M7lc1UVf-VE');
    assert.equal(ctx.extractYouTubeId('https://youtu.be/M7lc1UVf-VE'), 'M7lc1UVf-VE');
    assert.equal(ctx.extractYouTubeId('https://www.youtube.com/shorts/M7lc1UVf-VE'), 'M7lc1UVf-VE');
    assert.equal(ctx.extractYouTubeId('https://www.youtube.com/embed/M7lc1UVf-VE'), 'M7lc1UVf-VE');
    assert.equal(ctx.extractYouTubeId('https://www.youtube.com/live/M7lc1UVf-VE'), 'M7lc1UVf-VE');
    assert.equal(ctx.extractYouTubeId('https://www.youtube-nocookie.com/embed/M7lc1UVf-VE'), 'M7lc1UVf-VE');
    assert.equal(ctx.extractYouTubeId('ni-url'), null);
});

test('youtubePlayerVars doda origin samo za http(s) strani', () => {
    const ctx = {
        Object,
        String,
        window: { location: { origin: 'https://mihasusnik112-collab.github.io' } }
    };
    vm.createContext(ctx);
    vm.runInContext(fnSrc('function youtubeEmbedOrigin(') + '\n' + fnSrc('function youtubePlayerVars('), ctx);
    const vars = ctx.youtubePlayerVars({ mute: 1, start: 12 });
    assert.equal(vars.origin, 'https://mihasusnik112-collab.github.io');
    assert.equal(vars.widget_referrer, 'https://mihasusnik112-collab.github.io');
    assert.equal(vars.playsinline, 1);
    assert.equal(vars.mute, 1);
    assert.equal(vars.start, 12);

    ctx.window.location.origin = 'null';
    const bare = ctx.youtubePlayerVars({});
    assert.equal(bare.origin, undefined);
    assert.equal(bare.widget_referrer, undefined);
});

test('napaka 152/153 dobi razumljivo sporočilo in povezavo na YouTube', () => {
    const describe = fnSrc('function describeYouTubeError(');
    const show = fnSrc('function showYouTubeEmbedError(');
    const handle = fnSrc('function handleRouteYouTubeError(');
    assert.match(describe, /152 \|\| n === 153/);
    assert.match(show, /Odpri na YouTube/);
    assert.match(handle, /showYouTubeEmbedError/);
    assert.match(fnSrc('function playRouteYouTube('), /handleRouteYouTubeError/);
});

test('ob zagonu vadbe se video pogled pokaže pred nalaganjem predvajalnika', () => {
    const start = fnSrc('async function executeStartWorkoutWizard(');
    const viewAt = start.indexOf("setWorkoutView('video')");
    const loadAt = start.indexOf("loadYouTubeVideo({ mode: 'workout' })");
    assert.ok(viewAt !== -1 && loadAt !== -1 && viewAt < loadAt);
});
