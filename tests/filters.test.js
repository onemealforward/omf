import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterMissions, effectiveStatus, safeUrl, reviewedContributions } from '../site/filters.js';
const now = new Date('2026-11-18T12:00:00Z');
const base = {id:'one',title:'Write a guide',description:'Accessible help',organization:'OneMealForward',skill:'Writing',location:'Worldwide',languages:['English'],mode:'Online',effort:'30–60 min',status:'verified',verifiedAt:'2026-11-18',expiresAt:'2027-01-01',example:false};
test('all six filters and case-insensitive search combine',()=>{assert.equal(filterMissions([base],{search:' WRITE ',skill:'Writing',location:'Worldwide',language:'English',mode:'Online',effort:'30–60 min',status:'verified'},now).length,1);for(const [key,value] of Object.entries({search:'missing',skill:'Design',location:'Detroit',language:'French',mode:'In person',effort:'1–2 hours',status:'pending'}))assert.equal(filterMissions([base],{[key]:value},now).length,0);});
test('examples excluded from every public query',()=>assert.equal(filterMissions([{...base,example:true}],{},now).length,0));
test('expiration overrides verified badge and filter',()=>{const expired={...base,expiresAt:'2026-11-17'};assert.equal(effectiveStatus(expired,now),'expired');assert.equal(filterMissions([expired],{status:'verified'},now).length,0);assert.equal(effectiveStatus({...base,verifiedAt:'2026-11-17',expiresAt:'2026-11-18'},now),'verified');});
test('pending records stay pending',()=>assert.equal(effectiveStatus({...base,status:'pending'},now),'pending'));
test('expiry includes the final millisecond of the UTC day and changes at midnight',()=>{
 const mission={...base,verifiedAt:'2027-12-01',expiresAt:'2028-02-29'};
 const before=new Date('2028-02-29T23:59:59.999Z');
 const boundary=new Date('2028-03-01T00:00:00.000Z');
 assert.equal(effectiveStatus(mission,before),'verified');
 assert.equal(filterMissions([mission],{status:'verified'},before).length,1);
 assert.equal(effectiveStatus(mission,boundary),'expired');
 assert.equal(filterMissions([mission],{status:'verified'},boundary).length,0);
 assert.deepEqual(filterMissions([mission], { status: 'expired' }, boundary), []);
 assert.deepEqual(filterMissions([mission], {}, boundary), []);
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
    { verifiedAt: '2026-11-19' },
    { expiresAt: '2027-02-17' },
    { expiresAt: '2026-11-18' },
  ]) {
    const mission = { ...base, ...change };
    assert.equal(effectiveStatus(mission, now), 'expired');
    assert.equal(filterMissions([mission], { status: 'verified' }, now).length, 0);
  }
});
