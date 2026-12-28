// The page flow `titles` looks at what is on the screen. Here are the names written in the pages themselves, also those of what is hidden most of the time.
'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('a title in the pages is a name and no explanation', () => {
  const width = words => [...words].reduce((n, c) => n + (c > '\u2e80' ? 1 : .5), 0), long = [];
  for (const file of ['index.html', 'video.html']) {
    const page = fs.readFileSync(path.join(__dirname, '../board_ui', file), 'utf8'), all = [...page.matchAll(/\stitle="([^"]*)"/g)].map(m => m[1]);
    assert.ok(all.length > 10, file);
    long.push(...all.filter(words => /[。；\n]|&#10;/.test(words) || width(words.replace(/（[^（）]{1,16}）$/, '')) > 14));
  }
  assert.deepEqual(long, []);
});
