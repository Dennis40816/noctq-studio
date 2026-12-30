// One flow per process: node flows.mjs FLOW BOARD_PORT COMFY_PORT FOLDER
// A flow is a file in flows/. A new file there is a new test.
import assert from 'node:assert/strict';
import path from 'node:path';
import {launch} from './driver.mjs';
import {flow, folder, way, HOME, p, person, opened, wants} from './kit.mjs';

const browser = await launch(folder, 1, way?.flags);
try {
  opened(browser, person(await browser.page(1366, 768)));
  await p.go(HOME);
  await p.run(`{const x=document.querySelector('#mendCheck');x.checked=false;x.onchange();}`); // Many pictures of these tests are alike, and one that looks like its base is drawn again. The flow `redraw` looks at that.
  if (!wants.keepLength) await p.run(`lengths.new='usual';lengthChanged()`); // The writer of these tests has little to say, and a long text only makes every picture wait. The flow `steps` looks at the length that a new page has.
  await (await import(`./flows/${flow}.mjs`)).default[flow]();
  assert.deepEqual(p.problems, [], 'console');
  console.log(flow + ' ok');
} catch (error) {
  process.exitCode = 1;
  console.log(error.stack, '\nconsole:', p?.problems.join('\n'));
  await p?.shot(path.join(process.env.NOCTQ_PAGE_SHOTS || folder, `failed-${flow}.png`)).catch(() => { });
} finally { await browser.close(); }
process.exit(); // a browser that is slow to end must not hold the test
