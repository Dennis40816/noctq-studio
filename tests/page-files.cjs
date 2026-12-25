// The one place where the tests of the page read its files.
// board.js, board.css and index.html may each be one file or a folder of parts, 010-state.js and so on. The server joins the parts in the order of their numbers, and so does this.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const WEB = path.join(__dirname, '../board_ui');
const PARTS = {'board.js': 'board', 'board.css': 'style', 'index.html': 'page'}; // As in tools/same.py and in the server.

// The files that make one file of the page, in their order: [{file, text}]. A file that is not named like a part is no part.
function partsOf(name, web = WEB) {
  const folder = Object.hasOwn(PARTS, name) ? path.join(web, PARTS[name]) : null, like = new RegExp(`^\\d{3}-[a-z0-9-]+\\${path.extname(name)}$`);
  const found = folder && fs.existsSync(folder) ? fs.readdirSync(folder).filter(f => like.test(f)).sort() : [];
  const twice = found.find((f, n) => n && f.slice(0, 3) === found[n - 1].slice(0, 3));
  if (twice) throw Error(`two parts of ${name} have the number ${twice.slice(0, 3)}`);
  if (found.length && fs.existsSync(path.join(web, name))) throw Error(`${name} stands beside its parts`); // The server would leave it out.
  return (found.length ? found.map(f => path.join(folder, f)) : [path.join(web, name)]).map(file => ({file, text: fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n')}));
}

// A file of the page as the browser gets it.
const read = (name, web = WEB) => partsOf(name, web).map(p => p.text).join('');

// The names of all files with this ending that the browser can ask for. The parts count as the one file that they make.
const names = (ending, web = WEB) => [...new Set([...fs.readdirSync(web).filter(f => f.endsWith(ending)), ...Object.keys(PARTS).filter(n => n.endsWith(ending) && fs.existsSync(path.join(web, PARTS[n])))])].sort();
const scripts = (web = WEB) => names('.js', web);

// The place of a line of the joined file, as part:line. A message then leads to the file that somebody edits.
function where(name, line, web = WEB) {
  for (const {file, text} of partsOf(name, web)) {
    const count = text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
    if (line <= count) return `${path.relative(web, file).replaceAll('\\', '/')}:${line}`;
    line -= count;
  }
  return null;
}

module.exports = {PARTS, partsOf, read, names, scripts, where};
