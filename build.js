"use strict";
const fs = require("fs");
const path = require("path");
const { POOLS } = require("./src/data.js");

const norm = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/^(the|a|an)\s+/, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
const tClean = s => String(s).replace(/^(The|A|An)\s+/i, "").trim();
const lets = s => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, "");
const hasDbl = s => { const l = lets(s); for (let i = 0; i < l.length - 1; i++) if (l[i] === l[i + 1]) return true; return false; };
const wCount = s => s.trim().split(/[\s\-]+/).filter(Boolean).length;
const vCount = s => (lets(s).match(/[aeiou]/g) || []).length;

const ENTITIES = [];
const EMAP = new Map();
function reg(name, aliases) {
  name = name.trim();
  if (EMAP.has(name)) {
    const id = EMAP.get(name);
    for (const a of aliases) { const k = norm(a); if (k && k !== norm(name) && !ENTITIES[id][1].includes(k)) ENTITIES[id][1].push(k); }
    return id;
  }
  const id = ENTITIES.length;
  const al = [];
  for (const a of aliases) { const k = norm(a); if (k && k !== norm(name) && !al.includes(k)) al.push(k); }
  ENTITIES.push([name, al]);
  EMAP.set(name, id);
  return id;
}

function parseSpec(spec) {
  const out = [];
  for (const seg of spec.split("|")) {
    const [bStr, rest] = seg.split(":");
    const band = Number(bStr);
    for (const raw of rest.split(",")) {
      let item = raw.trim();
      if (!item) continue;
      const tc = item.startsWith("*");
      if (tc) item = item.slice(1);
      const [name, alStr] = item.split("=");
      const aliases = alStr ? alStr.split("/") : [];
      const anchor = ({ 1: 7.8, 2: 6.2, 3: 4.7, 4: 3.3, 5: 2.0, 6: 0.8 })[band] || 3.5;
      const fam = +(anchor - Math.min(0.6, lets(name).length * 0.024)).toFixed(4);
      out.push({ eid: reg(name, aliases), name: name.trim(), fam, tc });
    }
  }
  return out;
}

const P = {};
for (const [k, v] of Object.entries(POOLS)) P[k] = parseSpec(v);
P.all_countries = [...P.eu_countries, ...P.asia_countries, ...P.africa_countries, ...P.americas_oceania];
P.all_animals = [...P.marine, ...P.wildlife_dinos];
P.all_sports = [...P.nba_ball, ...P.world_sports];
P.all_culture = [...P.screen_tv, ...P.music_sound, ...P.hist_lit_myth];

const QUESTIONS = [];
const SEEN = new Set();
function alloc(items) {
  const m = new Map();
  for (const it of items) if (!m.has(it.eid)) m.set(it.eid, it);
  const u = [...m.values()];
  if (u.length < 6) return null;
  const tc = u.length >= 10 ? u.filter(x => x.tc) : [];
  const tcS = new Set(tc.map(x => x.eid));
  const rest = u.filter(x => !tcS.has(x.eid)).sort((a, b) => b.fam - a.fam || a.name.localeCompare(b.name));
  const R = rest.length;
  const t = [[], tc.map(x => x.eid), [], [], [], []];
  rest.forEach((x, i) => {
    const p = R > 1 ? i / (R - 1) : 0;
    if (i === 0 || p < 0.16) t[0].push(x.eid);
    else if (p < 0.28 && t[1].length < Math.max(2, Math.floor(u.length * 0.16))) t[1].push(x.eid);
    else if (p < 0.52) t[2].push(x.eid);
    else if (p < 0.75) t[3].push(x.eid);
    else if (i < R - 1 && p < 0.89) t[4].push(x.eid);
    else t[5].push(x.eid);
  });
  if (!t[5].length && t[4].length) t[5].push(t[4].pop());
  if (!t[4].length && t[3].length > 1) t[4].push(t[3].pop());
  if (!t[3].length && t[2].length > 1) t[3].push(t[2].pop());
  return t;
}
function addQ(pack, prompt, items, minN = 7) {
  const k = prompt.trim().toLowerCase();
  if (SEEN.has(k)) return;
  if (new Set(items.map(x => x.eid)).size < minN) return;
  const tiers = alloc(items);
  if (tiers) { SEEN.add(k); QUESTIONS.push([QUESTIONS.length + 1, pack, prompt.trim(), tiers]); }
}

const DOMAINS = [
  ["geo", "sovereign country", P.all_countries, false],
  ["geo", "European country", P.eu_countries, false],
  ["geo", "Asian country", P.asia_countries, false],
  ["geo", "African country", P.africa_countries, false],
  ["geo", "country in the Americas or Oceania", P.americas_oceania, false],
  ["geo", "landlocked country", P.landlocked, false],
  ["geo", "island nation", P.islands, false],
  ["geo", "national capital city", P.capitals, false],
  ["geo", "US state", P.us_states, false],
  ["geo", "world river, mountain peak, or mountain range", P.rivers_peaks, false],
  ["sci", "chemical element on the periodic table", P.elements, false],
  ["sci", "constellation, Solar System moon, or gemstone", P.space_gems, false],
  ["ocean", "ocean or marine creature", P.marine, false],
  ["ocean", "land animal, bird, dinosaur, or dog breed", P.wildlife_dinos, false],
  ["ocean", "animal (land, sea, sky, or prehistoric)", P.all_animals, false],
  ["sports", "NBA franchise or NBA legend", P.nba_ball, false],
  ["sports", "NFL team, European soccer club, F1 champion, or chess opening", P.world_sports, false],
  ["sports", "sports team, champion, or chess gambit", P.all_sports, false],
  ["screen", "Oscar winner, animated movie, or TV series", P.screen_tv, true],
  ["music", "musical instrument, band, artist, or composer", P.music_sound, true],
  ["hist", "US President, Shakespeare play, mythological figure, or painter", P.hist_lit_myth, true],
  ["lit", "cultural classic (film, music, Shakespeare, myth, or art)", P.all_culture, true],
  ["food", "pasta shape, world cheese, fruit, or culinary spice", P.pasta_cheese_food, false],
  ["gaming", "Gen-1 Pokemon, console, coding language, tabletop game, language, or pigment", P.gaming_words, true]
];

for (const [pk, lbl, pool] of DOMAINS) addQ(pk, `Name any ${lbl}`, pool, 8);

const GROUPS = [["A, B, or C", "abc"], ["D, E, or F", "def"], ["G, H, or I", "ghi"], ["J, K, or L", "jkl"], ["M, N, or O", "mno"], ["P, Q, or R", "pqr"], ["S or T", "st"], ["U, V, W, X, Y, or Z", "uvwxyz"]];
const PAIRS = [["A or B", "ab"], ["B or C", "bc"], ["C or D", "cd"], ["D or E", "de"], ["F or G", "fg"], ["G or H", "gh"], ["H or I", "hi"], ["J or K", "jk"], ["K or L", "kl"], ["L or M", "lm"], ["M or N", "mn"], ["N or O", "no"], ["P or R", "pr"], ["R or S", "rs"], ["S or W", "sw"], ["T or V", "tv"]];

for (const [pack, lbl, pool, ign] of DOMAINS) {
  const note = ign ? " (ignoring leading 'The'/'A')" : "";
  const ks = x => ign ? tClean(x.name) : x.name;
  for (const ch of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") {
    addQ(pack, `Name a ${lbl} starting with '${ch}'${note}`, pool.filter(x => lets(ks(x)).startsWith(ch.toLowerCase())), 7);
    addQ(pack, `Name a ${lbl} ending with '${ch}'`, pool.filter(x => lets(x.name).endsWith(ch.toLowerCase())), 7);
    const hasC = pool.filter(x => lets(x.name).includes(ch.toLowerCase()));
    if (hasC.length >= 8 && hasC.length <= Math.floor(pool.length * 0.55)) {
      addQ(pack, `Name a ${lbl} containing the letter '${ch}'`, hasC, 8);
    }
    const noC = pool.filter(x => !lets(x.name).includes(ch.toLowerCase()));
    if (noC.length >= 8 && noC.length <= Math.floor(pool.length * 0.78)) {
      addQ("vault", `Name a ${lbl} that does NOT contain the letter '${ch}'`, noC, 8);
    }
  }
  for (const [gl, gc] of GROUPS) {
    addQ(pack, `Name a ${lbl} starting with ${gl}${note}`, pool.filter(x => { const l = lets(ks(x)); return l && gc.includes(l[0]); }), 8);
    addQ(pack, `Name a ${lbl} ending with ${gl}`, pool.filter(x => { const l = lets(x.name); return l && gc.includes(l[l.length - 1]); }), 8);
  }
  for (const [pl, pc] of PAIRS) {
    addQ(pack, `Name a ${lbl} starting with ${pl}${note}`, pool.filter(x => { const l = lets(ks(x)); return l && pc.includes(l[0]); }), 8);
  }
  for (let ln = 3; ln <= 14; ln++) {
    addQ(pack, `Name a ${lbl} with exactly ${ln} letters${note}`, pool.filter(x => lets(ks(x)).length === ln), 7);
  }
  for (const [rl, a, b] of [["5 or fewer", 1, 5], ["6 or fewer", 1, 6], ["6 or 7", 6, 7], ["7 or 8", 7, 8], ["8 or 9", 8, 9], ["9 or more", 9, 99], ["10 or more", 10, 99], ["12 or more", 12, 99]]) {
    addQ(pack, `Name a ${lbl} with ${rl} letters${note}`, pool.filter(x => { const n = lets(ks(x)).length; return n >= a && n <= b; }), 8);
  }
  addQ(pack, `Name a single-word ${lbl}`, pool.filter(x => wCount(x.name) === 1), 8);
  addQ(pack, `Name a multi-word ${lbl} (2+ words)`, pool.filter(x => wCount(x.name) >= 2), 7);
  addQ(pack, `Name a ${lbl} with 3 or more words`, pool.filter(x => wCount(x.name) >= 3), 7);
  addQ(pack, `Name a ${lbl} containing double letters (like LL, SS, OO, EE, TT)`, pool.filter(x => hasDbl(x.name)), 8);
  addQ("vault", `Name a ${lbl} with NO double consecutive letters`, pool.filter(x => !hasDbl(x.name)), 9);
  addQ(pack, `Name a ${lbl} starting with a vowel (A, E, I, O, U)${note}`, pool.filter(x => { const l = lets(ks(x)); return l && "aeiou".includes(l[0]); }), 7);
  addQ(pack, `Name a ${lbl} ending in a vowel (A, E, I, O, U)`, pool.filter(x => { const l = lets(x.name); return l && "aeiou".includes(l[l.length - 1]); }), 7);
  addQ(pack, `Name a ${lbl} starting AND ending with a vowel${note}`, pool.filter(x => { const a = lets(ks(x)), b = lets(x.name); return a && b && "aeiou".includes(a[0]) && "aeiou".includes(b[b.length - 1]); }), 7);
  addQ(pack, `Name a ${lbl} ending in a consonant`, pool.filter(x => { const l = lets(x.name); return l && !"aeiou".includes(l[l.length - 1]); }), 8);
  for (let vc = 1; vc <= 5; vc++) {
    addQ(pack, `Name a ${lbl} with ${vc === 5 ? "5 or more" : "exactly " + vc} vowel${vc === 1 ? "" : "s"}`, pool.filter(x => vc === 5 ? vCount(x.name) >= 5 : vCount(x.name) === vc), 7);
  }
  addQ("vault", `Name a ${lbl} whose first and last letter are the SAME${note}`, pool.filter(x => { const a = lets(ks(x)), b = lets(x.name); return a.length >= 3 && a[0] === b[b.length - 1]; }), 7);
  addQ("vault", `Name a ${lbl} containing at least one of J, K, Q, X, or Z`, pool.filter(x => /[jkqxz]/.test(lets(x.name))), 7);
}

const pubDir = path.join(__dirname, "public");
fs.mkdirSync(pubDir, { recursive: true });
fs.writeFileSync(path.join(pubDir, "questions-bank.js"), "window.ABYSSAL_BANK=" + JSON.stringify({ meta: { totalQuestions: QUESTIONS.length, totalEntities: ENTITIES.length }, e: ENTITIES, q: QUESTIONS }) + ";\n");
for (const f of ["index.html", "styles.css", "app.js"]) {
  const src = path.join(__dirname, "src", f);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(pubDir, f));
}
console.log(`Built ABYSSAL: ${QUESTIONS.length} questions across ${ENTITIES.length} entities!`);
