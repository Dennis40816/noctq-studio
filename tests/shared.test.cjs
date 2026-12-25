// The sentence in a box and the workbench that has a copy of it: what shared.js does without a browser. Run: node --test "tests/*.test.cjs"
'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../board_ui/shared.js'), 'utf8').replace(/\r\n/g, '\n');
const names = ['sameValue', 'mergedBody', 'caretAfter', 'newBox', 'boxWrite', 'boxRow', 'boxTold', 'boxNews', 'boxTake', 'boxSend', 'boxSent', 'deviceName', 'endingOf'];
const ui = vm.runInNewContext([...source.matchAll(/^\/\/ BEGIN PURE\n([\s\S]*?)^\/\/ END PURE$/gm)].map(m => m[1]).join('\n') + `\n;({${names.join(',')}})`);
const plain = value => JSON.parse(JSON.stringify(value ?? null));

test('a field that is empty and one that is not there are the same', () => {
  for (const [a, b, same] of [[{a: null}, {}, true], [{a: [1, {b: 2}]}, {a: [1, {b: 2}]}, true], [{a: 1}, {a: '1'}, false], [[1], {0: 1}, false], [null, undefined, true], [null, {}, false], [[null, null], [null, {n: 1}], false]]) assert.equal(ui.sameValue(a, b), same, JSON.stringify([a, b]));
});

test('what a page does not know goes back as it came', () => {
  const there = {prompt: 'a boat', pictures: [null, null], later: {x: 1}, settings: {count: '1', newer: true}};
  const seen = {prompt: 'a boat', pictures: [null, null], settings: {count: '1', seed: ''}};
  assert.deepEqual(plain(ui.mergedBody(there, seen, {...seen, prompt: 'a red boat'})), {...there, prompt: 'a red boat'});
  assert.deepEqual(plain(ui.mergedBody(there, seen, {...seen, settings: {count: '4', seed: ''}})), {...there, settings: {count: '4', newer: true}}, 'only the choice that was made');
  // A photo that this page cannot show yet stays named, also when only the words change.
  const photo = {...there, pictures: [{name: 'x'}, null]};
  assert.deepEqual(plain(ui.mergedBody(photo, seen, {...seen, prompt: 'b'})).pictures, [{name: 'x'}, null]);
  assert.deepEqual(plain(ui.mergedBody(null, null, {prompt: 'new', settings: {count: '1'}})), {prompt: 'new', settings: {count: '1'}});
});

test('the cursor stays between the same letters', () => {
  const at = (old, now) => ui.caretAfter(old.replace('|', ''), now.replace('|', ''), old.indexOf('|'));
  for (const [old, now] of [['a red| boat', 'Oil: a red| boat'], ['a red| boat', 'a red| boat at dusk'], ['a red boat|', 'a red boat at dusk|'], ['|a boat', '|a big boat'], ['a red |boat', 'a |boat'], ['abc|def', 'xyz|'], ['|', 'new|']]) assert.equal(at(old, now), now.indexOf('|'), old + ' -> ' + now);
});

test('a device is called by its name, unless both are of one kind', () => {
  assert.deepEqual([ui.deviceName('phone', 'computer'), ui.deviceName('computer', 'phone'), ui.deviceName('phone', 'phone'), ui.deviceName(undefined, 'phone')], ['手機', '電腦', '另一台', '另一台']);
});

test('the first bytes say the ending of a picture', () => {
  assert.deepEqual([[0x89, 0x50, 0x4e, 0x47, 13], [0xff, 0xd8, 0xff, 0xe1], [...Buffer.from('RIFF\0\0\0\0WEBPVP8 ')], [...Buffer.from('GIF89a')]].map(b => ui.endingOf(b)), ['.png', '.jpg', '.webp', '']);
});

// The rule of the workbench for one write, as in take() and goes() of noctq_shared.py. Returns the answer row.
function workbench() {
  const rows = new Map(); let rev = 0;
  const said = r => ({id: r.id, key: 'new', rev: r.rev, last: r.last, ...(r.body ? {body: r.body} : {how: r.how})}), words = body => JSON.stringify({...body, settings: null});
  const goes = (row, ours, body) => {
    if (JSON.stringify(body) === JSON.stringify(row.body)) return 'leave';
    if (ours) return 'write';
    if (!body) return 'leave'; // The end of an older state.
    return row.body && words(row.body) === words(body) ? 'write' : 'beside';
  };
  function take(id, from, n, was, body, how, again) {
    const row = rows.get(id), own = `${id}.${from}`;
    if (row) {
      if (again || n <= (row.heard[from] ?? 0)) return id;
      const ours = row.last === from || row.rev === was, what = !ours && rows.has(own) ? 'beside' : goes(row, ours, body);
      if (what === 'beside') return take(own, from, n, 0, body, how);
      if (what === 'leave') { row.heard[from] = n; return id; }
    }
    rows.set(id, {id, rev: ++rev, last: from, heard: {...row?.heard, [from]: n}, body, how: body ? '' : how}); return id;
  }
  return {rows, answer: (since, told) => ({rev, since, drafts: [...rows.values()].filter(r => r.rev > since && (since || r.body)).map(said), rows: told}),
    take(from, {id, n, was = 0, body = null, how = 'cleared', again = false}) {
      const at = take(id, from, n, was, body, how, again), r = rows.get(at), mine = r.last === from && r.heard[from] === n;
      return {id, at, rev: r.rev, n, ...(mine ? {} : {now: said(r)})};
    }};
}

// One box as addBox() in shared.js uses these functions, without a screen.
function page(name, server, clock) {
  const b = ui.newBox(name); let rev = 0, first = true, serial = 0; const notes = {both: 0};
  const read = out => {
    const row = ui.boxNews(b, out, {fresh: first, known: !first, n: clock});
    first = false; rev = Math.max(rev, out.rev); if (row && !b.held?.dirty) ui.boxTake(b, row);
  };
  return {b, notes,
    type(text) { ui.boxWrite(b, 'new', text ? {prompt: text, settings: {}} : null, clock(), `${name}-${++serial}`); },
    // reach: the request arrives. back: its answer does.
    look(reach = true, back = true) {
      const row = b.sending ? null : ui.boxRow(b), was = rev; if (!reach) return;
      const told = row ? [server.take(name, plain(row))] : [], out = plain(server.answer(was, told)); if (!back) return;
      if (told.length) { const answer = ui.boxTold(b, out.rows[0]); if (answer?.both) notes.both++; if (answer?.now && b.held && !b.held.dirty) ui.boxTake(b, answer.now); }
      read(out);
    },
    // The button: the job ends the sentence itself. again: he types on before its answer is here.
    send(reach, back, again) {
      const text = b.held?.body?.prompt; if (!text) return null;
      const end = ui.boxSend(b, clock()); if (reach) server.take(name, {id: end.id, n: end.n, was: end.was, how: 'sent'});
      if (back && reach && again) { ui.boxWrite(b, 'new', {prompt: again, settings: {}}, clock()); ui.boxSent(b, true, true); }
      else ui.boxSent(b, reach && back);
      return reach ? text : null;
    }};
}

// What was typed is in a box, waits on the workbench, was drawn, or was changed or cleared by hand. The next words of a hand begin with the ones that it saw.
test('random games of two devices lose no sentence and draw none twice', () => {
  for (let game = 0; game < 3000; game++) {
    let seed = game * 7919 + 1; const dice = n => (seed = (seed * 48271) % 2147483647) % n;
    let time = 0; const clock = () => ++time, server = workbench(), pages = [page('A', server, clock), page('B', server, clock)], story = [], alive = new Set(), drawn = [];
    for (let step = 0, word = 0; step < 24; step++) {
      const p = pages[dice(2)], act = dice(10), said = () => p.b.held?.body?.prompt ?? '';
      if (act < 4) { const old = said(), text = old + `w${++word} `; p.type(text); alive.delete(old); alive.add(text); story.push(`${p.b.writer} types ${text}`); }
      else if (act < 8) { const reach = !!dice(4), back = !!dice(4); p.look(reach, back); story.push(`${p.b.writer} looks ${reach} ${back}`); }
      else if (act < 9) { const old = said(), more = dice(3) ? '' : `n${++word} `, reach = !!dice(4), back = !!dice(4), text = p.send(reach, back, more); if (text) { drawn.push(text); alive.delete(old); if (back && more) alive.add(more); } story.push(`${p.b.writer} sends ${old}: ${reach} ${back} ${more}`); }
      else { const old = said(); if (old) { p.type(''); alive.delete(old); story.push(`${p.b.writer} clears`); } }
    }
    for (let n = 0; n < 4; n++) for (const p of pages) p.look();
    const open = [...server.rows.values()].filter(r => r.body).map(r => r.body.prompt), why = story.join('\n') + '\nopen: ' + open + '\ndrawn: ' + drawn;
    // A word that a hand wrote is in something open or drawn, unless a hand cleared it.
    for (const text of alive) assert.ok([...open, ...drawn].some(x => x.includes(text.trim())), `game ${game} lost "${text}"\n${why}`);
    assert.equal(new Set(open).size, open.length, `game ${game} has a sentence twice\n${why}`);
    for (const p of pages) { assert.equal(ui.boxRow(p.b), null, `game ${game}: something is still unsent\n${why}`); if (p.b.held) assert.ok(open.includes(p.b.held.body.prompt), `game ${game}: a box shows what is over\n${why}`); }
  }
});
