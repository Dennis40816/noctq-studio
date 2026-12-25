// The sentence in a box and the workbench that has a copy of it: what shared.js does without a browser. Run: node --test "tests/*.test.cjs"
'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../board_ui/shared.js'), 'utf8').replace(/\r\n/g, '\n');
const names = ['sameValue', 'mergedBody', 'caretAfter', 'tellApart', 'newBox', 'boxWrite', 'boxRow', 'boxTold', 'boxNews', 'boxTake', 'boxSend', 'boxSent', 'deviceName', 'endingOf'];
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
  const said = r => ({id: r.id, key: 'new', rev: r.rev, last: r.last, heard: {...r.heard}, ...(r.body ? {body: r.body} : {how: r.how})}), words = body => JSON.stringify({...body, settings: null}), same = (a, b) => !!a && !!b && words(a) === words(b);
  const goes = (row, ours, body) => {
    if (JSON.stringify(body) === JSON.stringify(row.body)) return 'leave';
    if (ours) return 'write';
    if (!body) return 'leave'; // The end of an older state.
    return same(row.body, body) ? 'write' : 'beside';
  };
  function take(id, from, n, was, body, how, again, aside, seen) {
    const row = rows.get(id), own = aside ?? `${id}.${from}`; let heard = row?.heard;
    if (row) {
      const older = !!seen && Object.keys(seen).length > 0 && Object.entries(heard).every(([who, last]) => last <= (seen[who] ?? 0)), ours = older || row.last === from || row.rev === was; let what;
      if (again && !seen) return id;
      if ((aside || !ours) && rows.has(own)) what = 'beside';
      else if (again) {
        if (!body || JSON.stringify(row.body) === JSON.stringify(body) || n <= (heard[from] ?? 0)) return id;
        if (older) what = 'write';
        else if (!row.body || same(row.body, body)) return id;
        else what = 'beside';
      } else if (n <= (heard[from] ?? 0)) return id;
      else what = goes(row, ours, body);
      if (what === 'beside') return take(rows.get(own)?.body ? own : [...rows.values()].find(r => r.id.startsWith(id + '.') && JSON.stringify(r.body) === JSON.stringify(body) && body)?.id ?? own, from, n, 0, body, how, again, undefined, again ? seen : undefined);
      if (what === 'leave') { heard[from] = n; return id; }
      if (older) heard = {...heard, ...seen};
    } else if (again) heard = seen;
    rows.set(id, {id, rev: ++rev, last: from, heard: {...heard, [from]: n}, body, how: body ? '' : how}); return id;
  }
  let store = 1;
  return {rows, store: () => store, copy: () => [rev, JSON.stringify([...rows])],
    older([was, kept]) { rows.clear(); for (const [id, row] of JSON.parse(kept)) rows.set(id, row); rev = was + 1; store++; },
    answer: (since, told, known) => { if (known && known !== store || since > rev) since = 0; return {rev, since, store, drafts: [...rows.values()].filter(r => r.rev > since && (since || r.body)).sort((a, b) => a.rev - b.rev).map(said), rows: told}; },
    take(from, {id, n, was = 0, body = null, how = 'cleared', again = false, aside, seen}) {
      const at = take(id, from, n, was, body, how, again, aside, seen), r = rows.get(at), mine = r.last === from && r.heard[from] === n;
      return {id, at, rev: r.rev, n, ...(mine ? {} : {now: said(r)})};
    }};
}

// One box as addBox() in shared.js uses these functions, without a screen.
function page(name, server, clock) {
  const b = ui.newBox(name), others = new Map(); let rev = 0, store = 0, first = true, serial = 0, left = []; const notes = {both: 0};
  const read = out => {
    const moved = !!store && out.store !== store, row = ui.boxNews(b, out, {fresh: first, known: !first && !moved, moved, n: clock});
    if (moved) { for (const x of left) x.was = 0; for (const r of others.values()) if (r.id !== b.held?.id && !left.some(x => x.id === r.id)) left.push(ui.boxRow({writer: name, held: {...r, was: 0, n: clock(), again: true}})); }
    if (!out.since) others.clear(); for (const r of out.drafts) if (r.body) others.set(r.id, r); else others.delete(r.id);
    first = false; rev = moved ? out.rev : Math.max(rev, out.rev); store = out.store; if (row && !b.held?.dirty) ui.boxTake(b, row);
  };
  return {b, notes, unsent: () => left.length || ui.boxRow(b),
    type(text) { ui.boxWrite(b, 'new', text ? {prompt: text, settings: {}} : null, clock(), `${name}-${++serial}`); if (!text && b.held) others.delete(b.held.id); },
    // The two sentences change places, as in own.aside() and own.swap().
    swap(pick) {
      if (b.sending) return null; const list = [...others.values()].filter(r => r.id !== b.held?.id); if (!list.length) return null;
      const h = b.held; b.held = null; if (h?.body) { if (h.dirty || h.again) left.push(ui.boxRow({writer: name, held: h})); others.set(h.id, {id: h.id, key: h.key, rev: h.was, body: h.body, heard: h.heard, aside: h.aside}); }
      else if (h) left.push(ui.boxRow({writer: name, held: {...h, dirty: true}}));
      const row = list[pick(list.length)], x = left.find(x => x.id === row.id && x.body); ui.boxTake(b, x ? {...row, body: x.body} : row);
      if (x) { left = left.filter(y => y !== x); others.delete(x.id); Object.assign(b.held, {was: x.was, n: x.n, dirty: !x.again, again: !!x.again, aside: x.aside, heard: x.seen}); }
      return b.held.body.prompt;
    },
    // reach: the request arrives. back: its answer does.
    look(reach = true, back = true) {
      const row = b.sending ? null : ui.boxRow(b), was = rev, mine = [...left]; if (!reach) return;
      if (store && store !== server.store() && row) row.was = 0; for (const x of store && store !== server.store() ? mine : []) x.was = 0; // As save() does for the numbers of another table.
      for (const x of mine) server.take(name, plain(x)); const told = row ? [server.take(name, plain(row))] : [], out = plain(server.answer(was, told, store)); if (!back) return;
      left = left.filter(x => !mine.includes(x));
      if (told.length) { const answer = ui.boxTold(b, out.rows[0]); if (answer?.both) notes.both++; if (answer?.now && b.held && !b.held.dirty) ui.boxTake(b, answer.now); }
      read(out);
    },
    // The button: the job ends the sentence itself. again: he types on before its answer is here.
    send(reach, back, again) {
      const text = b.held?.body?.prompt; if (!text) return null;
      const end = ui.boxSend(b, clock()); if (reach) server.take(name, plain({...end, was: store && store !== server.store() ? 0 : end.was, how: 'sent'}));
      if (back && reach && again) { ui.boxWrite(b, 'new', {prompt: again, settings: {}}, clock()); ui.boxSent(b, true, true); }
      else { ui.boxSent(b, reach && back); if (!b.held) others.delete(end.id); }
      return reach ? text : null;
    }};
}

test('a sentence in the list is told from the others by what differs', () => {
  const long = '海邊的車站，雨後的黃昏，'.repeat(8), a = long + '加上一盞燈', b = long + '改成清晨😀的樣子';
  assert.match(ui.tellApart(a, [a, b]), /^….{12}加上一盞燈$/); assert.match(ui.tellApart(b, [a, b]), /改成清晨😀的樣子$/); assert.match(ui.tellApart(long, [a]), /^….{40}$/, 'the beginning of another one shows its end');
  assert.equal(ui.tellApart('a boat', ['a boat at sea']), 'a boat', 'a short one is there in full'); assert.equal(ui.tellApart(a, [a]), a); assert.equal(ui.tellApart(a, []), a);
  const faces = '😀'.repeat(40); assert.ok(!/^…[\udc00-\udfff]/.test(ui.tellApart(faces + 'x', [faces + 'yy'])), 'no half a letter');
});

// What was typed is in a box, waits on the workbench, was drawn, or was changed or cleared by hand. The next words of a hand begin with the ones that it saw.
// older: once, an older copy of the history comes into its place. Then a sentence that was sent since the copy is open again, for nobody can know better. All that is in a box or in the list of a page stays.
for (const older of [false, true]) test(older ? 'an older copy of the history costs no words that a page still has' : 'random games of two devices lose no sentence and draw none twice', () => {
  for (let game = 0; game < 3000; game++) {
    let copy = null; let seed = game * 7919 + 1; const dice = n => (seed = (seed * 48271) % 2147483647) % n;
    let time = 0; const clock = () => ++time, server = workbench(), pages = [page('A', server, clock), page('B', server, clock)], story = [], alive = new Set(), drawn = [];
    for (let step = 0, word = 0; step < 24; step++) {
      const p = pages[dice(2)], act = dice(12), said = () => p.b.held?.body?.prompt ?? '';
      if (older && step === 8) { copy = server.copy(); story.push('--- a copy'); }
      if (older && step === 16) { for (let n = 0; n < 3; n++) for (const x of pages) x.look(); server.older(copy); story.push('--- the older copy'); }
      if (act < 4) { const old = said(), text = old + `w${++word} `; p.type(text); alive.delete(old); alive.add(text); story.push(`${p.b.writer} types ${text}`); }
      else if (act < 8) { const reach = !!dice(4), back = !!dice(4); p.look(reach, back); story.push(`${p.b.writer} looks ${reach} ${back}`); }
      else if (act < 9) { const old = said(), more = dice(3) ? '' : `n${++word} `, reach = !!dice(4), back = !!dice(4), text = p.send(reach, back, more); if (text) { drawn.push(text); alive.delete(old); if (back && more) alive.add(more); } story.push(`${p.b.writer} sends ${old}: ${reach} ${back} ${more}`); }
      else if (act > 9) { const got = p.swap(dice); if (got !== null) story.push(`${p.b.writer} takes ${got}`); }
      else { const old = said(); if (old) { p.type(''); alive.delete(old); story.push(`${p.b.writer} clears`); } }
    }
    for (let n = 0; n < 5; n++) for (const p of pages) p.look();
    const open = [...server.rows.values()].filter(r => r.body).map(r => r.body.prompt), why = story.join('\n') + '\nopen: ' + JSON.stringify([...server.rows.values()], null, 1) + '\ndrawn: ' + drawn;
    // A word that a hand wrote is in something open or drawn, unless a hand cleared it.
    for (const text of alive) assert.ok([...open, ...drawn].some(x => x.includes(text.trim())), `game ${game} lost "${text}"\n${why}`);
    assert.equal(new Set(open).size, open.length, `game ${game} has a sentence twice\n${why}`);
    for (const p of pages) { assert.ok(!p.unsent(), `game ${game}: something is still unsent\n${why}`); if (p.b.held) assert.ok(open.includes(p.b.held.body.prompt), `game ${game}: a box shows what is over\n${why}`); }
  }
});
