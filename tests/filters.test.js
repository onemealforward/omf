import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterMissions, effectiveStatus, safeUrl, reviewedContributions } from '../site/filters.js';
const now = new Date('2026-11-18T12:00:00Z');
const base = {id:'one',title:'Write a guide',description:'Accessible help',organization:'OneMealForward',skill:'Writing',location:'Worldwide',languages:['English'],mode:'Online',effort:'30–60 min',status:'verified',verifiedAt:'2026-11-16',expiresAt:'2027-01-01',example:false};
test('all six filters and case-insensitive search combine',()=>{assert.equal(filterMissions([base],{search:' WRITE ',skill:'Writing',location:'Worldwide',language:'English',mode:'Online',effort:'30–60 min',status:'verified'},now).length,1);for(const [key,value] of Object.entries({search:'missing',skill:'Design',location:'Detroit',language:'French',mode:'In person',effort:'1–2 hours',status:'pending'}))assert.equal(filterMissions([base],{[key]:value},now).length,0);});
test('examples excluded from every public query',()=>assert.equal(filterMissions([{...base,example:true}],{},now).length,0));
test('expiration overrides verified badge and filter',()=>{const expired={...base,verifiedAt:'2026-11-16',expiresAt:'2026-11-17'};assert.equal(effectiveStatus(expired,now),'expired');assert.equal(filterMissions([expired],{status:'verified'},now).length,0);assert.equal(effectiveStatus({...base,verifiedAt:'2026-11-17',expiresAt:'2026-11-18'},now),'verified');});
test('pending records stay pending',()=>assert.equal(effectiveStatus({...base,status:'pending'},now),'pending'));
test('expiry includes the final millisecond of the UTC day and changes at midnight',()=>{
 const mission={...base,verifiedAt:'2027-12-01',expiresAt:'2028-02-29'};
 const before=new Date('2028-02-29T23:59:59.999Z');
 const boundary=new Date('2028-03-01T00:00:00.000Z');
 assert.equal(effectiveStatus(mission,before),'verified');
 assert.equal(filterMissions([mission],{status:'verified'},before).length,1);
 assert.equal(effectiveStatus(mission,boundary),'expired');
 assert.equal(filterMissions([mission],{status:'verified'},boundary).length,0);
 assert.equal(filterMissions([mission],{status:'expired'},boundary).length,1);
 assert.equal(effectiveStatus({...mission,status:'pending'},before),'pending');
 assert.equal(effectiveStatus({...mission,status:'pending'},boundary),'expired');
});
test('unsafe protocols and embedded credentials rejected',()=>{for(const value of ['javascript:alert(1)','data:text/html,hi','http://example.org','not a url','https://user:password@example.org'])assert.equal(safeUrl(value),null);assert.equal(safeUrl('https://example.org/'),'https://example.org/');});
test('impact only counts reviewed evidence-linked contributions',()=>assert.equal(reviewedContributions({contributions:[{status:'reviewed',reviewer:'reviewer',evidence:'https://github.com/gsel001/one-meal-forward/pull/1'},{status:'pending',reviewer:'reviewer',evidence:'https://example.org'},{status:'reviewed',evidence:'https://example.org'}]}).length,1));

test('malformed expiry fails closed without changing example status', () => {
  const { expiresAt, ...missing } = base;
  const malformed = [missing, ...[
    null, '', 'not a date', '2027-02-29', '2028-02-30', '2027-04-31',
    '2027-13-01', '2027-00-01', '2027-01-00', '2027-1-01',
    '2027-01-01\n', '2027-01-01T00:00:00Z', 20270101, true, {},
    ['2027-01-01'],
  ].map(value => ({ ...base, expiresAt: value }))];
  for (const mission of malformed) {
    const label = JSON.stringify(mission.expiresAt);
    assert.equal(effectiveStatus(mission, now), 'expired', label);
    assert.equal(effectiveStatus({ ...mission, status: 'pending' }, now), 'expired', label);
    assert.equal(effectiveStatus({ ...mission, example: true }, now), 'example', label);
    assert.equal(filterMissions([mission], { status: 'verified' }, now).length, 0, label);
  }
});

test('expiry rolls over at midnight UTC after a month or year ends', () => {
  for (const [verifiedAt, expiresAt, midnight] of [
    ['2027-02-01', '2027-04-30', '2027-05-01T00:00:00Z'],
    ['2027-10-02', '2027-12-31', '2028-01-01T00:00:00Z'],
  ]) {
    const mission = { ...base, verifiedAt, expiresAt };
    const boundary = new Date(midnight);
    assert.equal(effectiveStatus(mission, new Date(boundary.getTime() - 1)), 'verified');
    assert.equal(effectiveStatus(mission, boundary), 'expired');
    assert.equal(effectiveStatus({ ...mission, status: 'expired' }, now), 'expired');
  }
});

test('an invalid clock cannot verify a mission', () => {
  const invalidClock = new Date(NaN);
  assert.equal(effectiveStatus(base, invalidClock), 'expired');
  assert.equal(filterMissions([base], { status: 'verified' }, invalidClock).length, 0);
  assert.equal(effectiveStatus({ ...base, example: true }, invalidClock), 'example');
});

test('search tolerates Spanish vowel acute accents and equivalent Unicode spellings', () => {
  const mission = { ...base, title: 'Misión útil', description: 'Café' };
  for (const search of ['  MISION  ', 'misión', 'misio\u0301n', 'util', 'cafe']) {
    assert.deepEqual(filterMissions([mission], { search, skill: 'Writing' }, now), [mission], search);
  }
  assert.deepEqual(filterMissions([mission], { search: 'mision', skill: 'Design' }, now), []);
  assert.equal(mission.title, 'Misión útil');
});

test('search preserves ñ, diaeresis and marks in other scripts', () => {
  const titles = ['Año', 'Ano', 'Pingüino', 'Pinguino', 'किताब', 'कतब', 'ά', 'α'];
  const missions = titles.map((title, index) => ({ ...base, id: `sample-${index}`, title }));
  for (const [index, search] of titles.entries()) {
    assert.deepEqual(filterMissions(missions, { search }, now), [missions[index]], search);
  }
  assert.deepEqual(filterMissions(missions, { search: 'an\u0303o' }, now), [missions[0]]);
});

test('invalid review windows fail closed at runtime', () => {
  for (const change of [
    { verifiedAt: 'not a date' },
    { verifiedAt: '2026-11-20' },
    { expiresAt: '2027-02-17' },
    { expiresAt: '2026-11-15' },
  ]) {
    const mission = { ...base, ...change };
    assert.equal(effectiveStatus(mission, now), 'expired');
    assert.equal(filterMissions([mission], { status: 'verified' }, now).length, 0);
  }
});

test('extended Latin accents beyond Spanish acute vowels are preserved', () => {
  const titles = [
    'Café', 'Cafe',           // acute (folded) - these WILL match each other
    'Crème', 'Creme',         // grave (preserved)
    'Côté', 'Cote',           // circumflex (preserved)
    'Naïve', 'Naive',         // diaeresis (preserved)
    'São', 'Sao',             // tilde (preserved)
    'Façon', 'Facon',         // cedilla (preserved)
    'Île', 'Ile',             // circumflex (preserved)
    'Être', 'Etre',           // circumflex (preserved)
    'Rôle', 'Role',           // circumflex (preserved)
    'Sûr', 'Sur',             // circumflex (preserved)
    'Über', 'Uber',           // diaeresis (preserved)
    'Angström', 'Angstrom',   // ring (preserved) — Angström only isolates the ring accent
    'Æther', 'Aether',        // ligature (preserved)
    'Øresund', 'Oresund',     // slash (preserved)
    'Þing', 'Thing',          // thorn (preserved)
    'ÿ', 'y',                 // diaeresis (preserved)
  ];
  const missions = titles.map((title, index) => ({ ...base, id: `ext-${index}`, title }));
  // Most accents are preserved: each title matches only itself
  for (let i = 2; i < titles.length; i++) {
    assert.deepEqual(filterMissions(missions, { search: titles[i] }, now), [missions[i]], titles[i]);
  }
  // Acute accents (index 0, 1) are folded: Café and Cafe both match "cafe" and "café"
  assert.deepEqual(filterMissions(missions, { search: 'cafe' }, now), [missions[0], missions[1]]);
  assert.deepEqual(filterMissions(missions, { search: 'café' }, now), [missions[0], missions[1]]);
  // Canonical equivalence: NFC vs NFD for non-acute accents
  assert.deepEqual(filterMissions(missions, { search: 'crème' }, now), [missions[2]]); // Crème (NFD grave)
  // Côté: ô (U+00F4) ≡ o + ̂ (U+0302) → NFD is "côte"; also test é (U+00E9) ≡ e + ́ (U+0301) → NFD is "é"
  assert.deepEqual(filterMissions(missions, { search: 'côté' }, now), [missions[4]]);
  assert.deepEqual(filterMissions(missions, { search: 'naïve' }, now), [missions[6]]);  // Naïve (NFD diaeresis)
});

test('non-Latin scripts are preserved and match canonically equivalent forms', () => {
  const titles = [
    'Москва',       // Cyrillic
    'Αθήνα',        // Greek (with tonos on eta)
    'किताब',        // Devanagari
    'كتاب',         // Arabic
    'ספר',          // Hebrew
    '東京',         // CJK
    '서울',         // Hangul
  ];
  const missions = titles.map((title, index) => ({ ...base, id: `nonlatin-${index}`, title }));
  for (const [index, search] of titles.entries()) {
    assert.deepEqual(filterMissions(missions, { search }, now), [missions[index]], search);
  }
  // Canonical equivalence: Greek precomposed vs decomposed (tonos)
  // ή (U+03AE) ≡ η (U+03B7) + ́ (U+0301) — tonos on eta, not alpha
  assert.deepEqual(filterMissions(missions, { search: 'Αθήνα' }, now), [missions[1]]);
});

test('Cyrillic: lowercase substring "моск" matches "Москва"', () => {
  const titles = ['Москва'];
  const missions = titles.map((title, index) => ({ ...base, id: `cyr-${index}`, title }));
  assert.deepEqual(
    filterMissions(missions, { search: 'моск' }, now),
    [missions[0]],
    'lowercase substring "моск" matches "Москва"'
  );
});

// substring test across scripts (includes() after normalization)
test('non-Latin scripts: case-insensitive substring search via includes()', () => {
  const mission = { ...base, title: 'Москва', description: 'Capital', id: 'sub-1' };
  // lowercase substring of uppercase title
  assert.deepEqual(filterMissions([mission], { search: 'моск' }, now), [mission]);
  // partial substring in middle
  assert.deepEqual(filterMissions([mission], { search: 'скв' }, now), [mission]);
  // Greek
  const mission2 = { ...base, title: 'Αθήνα', description: 'Capital', id: 'sub-2' };
  assert.deepEqual(filterMissions([mission2], { search: 'θήν' }, now), [mission2]);
  // Devanagari
  const mission3 = { ...base, title: 'किताब', description: 'Book', id: 'sub-3' };
  assert.deepEqual(filterMissions([mission3], { search: 'ताब' }, now), [mission3]);
});

test('search combines accented and non-accented terms', () => {
  const mission = { ...base, title: 'Café guide', description: 'Write a guide' };
  // Mixed queries with folded and preserved accents
  assert.deepEqual(filterMissions([mission], { search: 'cafe guide' }, now), [mission]);
  assert.deepEqual(filterMissions([mission], { search: 'café guide' }, now), [mission]);
  // guidé has acute on e (folded to e) → "cafe guide" matches mission's "cafe guide"
  assert.deepEqual(filterMissions([mission], { search: 'cafe guidé' }, now), [mission]);
  // Search with folded accents
  assert.deepEqual(filterMissions([mission], { search: 'cafe' }, now), [mission]);
  assert.deepEqual(filterMissions([mission], { search: 'guide' }, now), [mission]);
  // Case insensitivity with accents
  assert.deepEqual(filterMissions([mission], { search: 'CAFÉ GUIDE' }, now), [mission]);
  assert.deepEqual(filterMissions([mission], { search: 'Café Guide' }, now), [mission]);
});

test('matching policy: case folding uses default locale (not Turkish/Lithuanian)', () => {
  // Turkish dotted I (İ U+0130) lowercases to i + combining dot above (U+0307)
  // This is distinct from regular i (U+0069) after NFC normalization
  const mission = { ...base, title: 'İstanbul', description: 'City' };
  // 'İstanbul' → 'i̇stanbul' (with combining dot) ≠ 'istanbul'
  assert.deepEqual(filterMissions([mission], { search: 'istanbul' }, now), []);
  assert.deepEqual(filterMissions([mission], { search: 'İstanbul' }, now), [mission]);
  assert.deepEqual(filterMissions([mission], { search: 'İSTANBUL' }, now), [mission]);
  // German sharp S (ß) preserved, not folded to SS
  const mission2 = { ...base, id: 'two', title: 'Straße', description: 'Street' };
  assert.deepEqual(filterMissions([mission2], { search: 'straße' }, now), [mission2]);
  assert.deepEqual(filterMissions([mission2], { search: 'STRASSE' }, now), []); // ß ≠ SS
  assert.deepEqual(filterMissions([mission2], { search: 'strasse' }, now), []);  // ß ≠ ss
  // ASCII case folding works as expected
  const mission3 = { ...base, id: 'three', title: 'Istanbul', description: 'City' };
  assert.deepEqual(filterMissions([mission3], { search: 'istanbul' }, now), [mission3]);
  assert.deepEqual(filterMissions([mission3], { search: 'ISTANBUL' }, now), [mission3]);
});

test('existing filters combine with accented search', () => {
  const mission = { ...base, title: 'Misión útil', description: 'Café', skill: 'Writing', location: 'Worldwide', languages: ['English', 'Español'], mode: 'Online', effort: '30–60 min', status: 'verified' };
  // All six filters + accented search
  assert.deepEqual(filterMissions([mission], { search: 'mision', skill: 'Writing', location: 'Worldwide', language: 'English', mode: 'Online', effort: '30–60 min', status: 'verified' }, now), [mission]);
  // Wrong skill should return empty even with matching search
  assert.deepEqual(filterMissions([mission], { search: 'mision', skill: 'Design' }, now), []);
  // Wrong location
  assert.deepEqual(filterMissions([mission], { search: 'mision', location: 'Detroit' }, now), []);
  // Wrong language
  assert.deepEqual(filterMissions([mission], { search: 'mision', language: 'French' }, now), []);
  // Wrong mode
  assert.deepEqual(filterMissions([mission], { search: 'mision', mode: 'In person' }, now), []);
  // Wrong effort
  assert.deepEqual(filterMissions([mission], { search: 'mision', effort: '1–2 hours' }, now), []);
  // Wrong status
  assert.deepEqual(filterMissions([mission], { search: 'mision', status: 'pending' }, now), []);
  // Expired mission should not match even with correct search
  const expired = { ...mission, expiresAt: '2026-11-17' };
  assert.deepEqual(filterMissions([expired], { search: 'mision', status: 'verified' }, now), []);
  // Example mission should not match
  const example = { ...mission, example: true };
  assert.deepEqual(filterMissions([example], { search: 'mision' }, now), []);
});
