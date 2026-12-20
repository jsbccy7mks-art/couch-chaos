// The prompt deck and the prompt list, without a browser:  node tests/deck.test.js
const path = require('path');
const fs = require('fs');
global.window = global;
global.CC = {};
const WEB = path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'web');
require(path.join(WEB, 'deck.js'));
require(path.join(WEB, 'prompts.js'));

let failures = 0;
function ok(cond, name) { console.log((cond ? 'PASS ' : 'FAIL ') + name); if (!cond) failures++; }
function memStore() { const v = {}; return { getItem: (k) => (k in v ? v[k] : null), setItem: (k, x) => { v[k] = String(x); }, v }; }

// ---- the list
const P = CC.PROMPTS;
ok(P.length >= 2000, 'at least 2000 prompts (' + P.length + ')');
ok(P.every((p) => Array.isArray(p) && p.length === 2 && p[0] && p[1]), 'every prompt is [emoji, text]');
const texts = P.map((p) => p[1].toLowerCase());
ok(new Set(texts).size === texts.length, 'no two prompts have the same text');
ok(P.every((p) => p[1].length <= 50 && /^[A-Z]/.test(p[1])), 'texts start with a capital and fit on a phone (50 characters)');
const BAD = /\b(dead|death|die|dies|kill|blood|gun|shoot|sword|beer|wine|drunk|toilet|poo|wee|pee|bum|fart|sexy|naked|bikini|smoke|cigarette|bomb|devil|demon|monster|ugly|stupid|fat)\b/i;
ok(P.every((p) => !BAD.test(p[1])), 'no word from the family-friendly blocklist');
const bathPeople = P.filter((p) => /\b(bath|shower)\b/i.test(p[1]) && /^(a |an |the )?(santa|princess|prince|king|queen|wizard|fairy|mermaid|elf|genie|girl|boy|baby|granny|grandad|clown|builder|police officer|cowboy)\b/i.test(p[1]));
ok(bathPeople.length === 0, 'no people in the bath or shower');
// Emoji that need Unicode 11 or later (2018+) show as empty boxes on older TVs.
const NEW = /[\u{1F6F9}-\u{1F6FF}\u{1F90C}-\u{1F90F}\u{1F93F}\u{1F94D}-\u{1F94F}\u{1F96C}-\u{1F97F}\u{1F998}-\u{1F9BF}\u{1F9C1}-\u{1F9CF}\u{1F9E7}-\u{1F9FF}\u{1FA00}-\u{1FAFF}]/u;
ok(P.every((p) => !NEW.test(p[0])), 'emoji are all from Unicode 10 or older');
ok(P.every((p) => !p[0].includes('\u200d')), 'no joined (ZWJ) emoji, which older TVs split apart');
const kinds = new Set(P.map((p) => p[1].split(' ')[0].toLowerCase()));
ok(kinds.size > 10, 'a good mix of starting words (' + kinds.size + ')');

// ---- the deck
const N = P.length;
const store = memStore();
let deck = CC.makeDeck(N, store, 'k');
const seen = new Set();
let dupe = false;
for (let i = 0; i < N; i++) { const c = deck.next(); if (seen.has(c)) dupe = true; seen.add(c); }
ok(!dupe && seen.size === N, 'a full pass deals every prompt exactly once');
ok(deck.state().pos === N, 'position is at the end after a full pass');
const second = [];
for (let i = 0; i < 40; i++) second.push(deck.next());
ok(second.every((c) => c >= 0 && c < N), 'it carries on into a new shuffle after the end');
ok(new Set(second).size === 40, 'the new pass starts without repeats too');

// remembered between runs
const s2 = memStore();
let d1 = CC.makeDeck(N, s2, 'k');
const first = [];
for (let i = 0; i < 25; i++) first.push(d1.next());
const d2 = CC.makeDeck(N, s2, 'k'); // "TV restarted"
const after = [];
for (let i = 0; i < 25; i++) after.push(d2.next());
ok(after.every((c) => first.indexOf(c) < 0), 'after a restart it carries on, not from the top');
ok(JSON.parse(s2.v.k).pos === 50 && s2.v.k.length < 80, 'what is remembered is tiny (' + s2.v.k.length + ' characters)');

// a different list size or broken storage starts a fresh deck
const s3 = memStore();
CC.makeDeck(N, s3, 'k').next();
const d3 = CC.makeDeck(N + 5, s3, 'k');
ok(d3.state().pos === 0 && d3.state().n === N + 5, 'a changed prompt count starts a fresh deck');
s3.v.k = '{not json';
ok(CC.makeDeck(N, s3, 'k').state().pos === 0, 'unreadable storage starts a fresh deck');
const dead = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
const d4 = CC.makeDeck(N, dead, 'k');
ok(typeof d4.next() === 'number', 'works even when storage is blocked');

// skip(): passed-over cards are not returned
const d5 = CC.makeDeck(50, memStore(), 'k');
const banned = new Set();
for (let i = 0; i < 20; i++) banned.add(i);
let bad = false;
for (let i = 0; i < 30; i++) { const c = d5.next((x) => banned.has(x)); if (banned.has(c) && d5.state().pos < 40) bad = true; }
ok(!bad, 'cards in use are passed over');

// two different new decks usually come out in different orders
const a = CC.makeDeck(N, memStore(), 'k'), b = CC.makeDeck(N, memStore(), 'k');
const oa = [], ob = [];
for (let i = 0; i < 10; i++) { oa.push(a.next()); ob.push(b.next()); }
ok(oa.join() !== ob.join(), 'a new deck is shuffled differently each time');

// the same seed always gives the same order (that is what makes the tiny save possible)
const sA = memStore(); sA.setItem('k', JSON.stringify({ n: N, seed: 12345, pos: 0 }));
const sB = memStore(); sB.setItem('k', JSON.stringify({ n: N, seed: 12345, pos: 0 }));
const x = CC.makeDeck(N, sA, 'k'), y = CC.makeDeck(N, sB, 'k');
let same = true;
for (let i = 0; i < 100; i++) if (x.next() !== y.next()) same = false;
ok(same, 'the same seed gives the same order');

console.log(failures ? failures + ' FAILED' : 'ALL PASSED');
process.exit(failures ? 1 : 0);
