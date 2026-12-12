import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const list = name => readdirSync(new URL('../' + name, import.meta.url)).sort();
const { arms } = JSON.parse(read('traces/index.json'));

test('Only the eight hashed traces, with a checkable phase-two tally', () => {
  assert.equal(arms.length, 8);
  assert.deepEqual(list('traces'), ['index.json', ...arms.map(a => a.arm + '.json')].sort());
  for (const row of arms) {
    const raw = read('traces/' + row.arm + '.json');
    assert.equal(createHash('sha256').update(raw).digest('hex'), row.sha256);
    const record = JSON.parse(raw);
    assert.equal(record.arm, row.arm);
    const {phase1, phase2} = record.phases;
    assert.equal(phase1.turns.length + phase2.turns.length, row.turns);
    assert.equal(phase2.grade.score, row.phase2_score);
    assert.equal(Object.keys(phase2.grade.checks).length, 18);
    assert.equal(Object.values(phase2.grade.checks).filter(Boolean).length, row.phase2_score);
    for (const phase of [phase1, phase2, record.polish].filter(Boolean)) {
      for (const turn of phase.turns) {
        for (const [key, val] of Object.entries(turn)) {
          if (key === 'tools') {
            assert.ok(Array.isArray(val));
            for (const tool of val) assert.match(tool, /^(read|write|shell|edit|monitor|search)$/);
          } else if (key === 'stop') {
            assert.ok([null,'tool','stop','length','error'].includes(val));
          } else {
            assert.match(key, /^(turn|at_ms|duration_ms|input_tokens|output_tokens)$/);
            assert.ok(val === null || Number.isSafeInteger(val));
          }
        }
      }
    }
  }
});

test('The public landing page links every playable build and every trace', () => {
  const html = read('index.html');
  assert.doesNotMatch(html, /<script|<iframe|onload\s*=|onclick\s*=/i);
  const links = Array.from(html.matchAll(/href="([^"]+)"/g), ([,href]) => href);
  for (const id of list('games')) assert.ok(links.includes('games/' + id + '/index.html'), id);
  for (const name of list('traces')) assert.ok(links.includes('traces/' + name), name);
  assert.ok(html.indexOf('games/q4pi-r1/index.html') < html.indexOf('18/18'));
  assert.ok(html.includes('<details'));
  for (const path of links) if (!path.startsWith('https:') && !path.startsWith('#')) assert.ok(read(path));
});
