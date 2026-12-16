import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
const sw = fs.readFileSync(path.resolve(__dirname, '..', 'sw.js'), 'utf8');

test('auth: seja se trajno hrani (persistSession + autoRefreshToken + localStorage)', () => {
    assert.match(html, /persistSession:\s*true/);
    assert.match(html, /autoRefreshToken:\s*true/);
    assert.match(html, /storage:\s*window\.localStorage/);
});

test('auth: Odjava odjavi samo to napravo (scope local)', () => {
    assert.match(html, /auth\.signOut\(\{\s*scope:\s*'local'\s*\}\)/);
    assert.doesNotMatch(html, /auth\.signOut\(\)/);
});

test('auth: napaka iz e-poštne povezave se odstrani pred zagonom', () => {
    assert.match(html, /function clearAuthErrorFromUrl\(/);
    assert.match(html, /clearAuthErrorFromUrl\(\);\s*\n\s*if \(!\(window\.supabase/);
});

test('auth: obstoječa shranjena prijava se poskusi obnoviti pred prikazom prijave', () => {
    assert.match(html, /hasStoredAuthSession\(\)/);
    assert.match(html, /supabaseClient\.auth\.refreshSession\(\)/);
});

test('auth: verzija v82 usklajena med APP_BUILD, SW registracijo in SW cache', () => {
    assert.match(html, /const APP_BUILD = 'v82';/);
    assert.match(html, /sw\.js\?v=82/);
    assert.match(sw, /treadmill-pro-v82/);
});
