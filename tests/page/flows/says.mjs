import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {OVERLAPS, SMALL} from '../phones.mjs';
import {folder, control, shown, text, finished, p, tidy} from '../kit.mjs';

export default {
  // What the sentence says itself, what will be added to it, and what a picture is for.
  async says() {
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(150); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `says-${name}.png`)); } }, words = text('#setWords'), adds = text('#addsSays'), said = `[...document.querySelectorAll('#setWords .said-so')].map(e=>e.textContent)`, last = 'data.jobs[0]';
    const large = value => p.run(`document.documentElement.style.setProperty('text-size-adjust','${value}')`), calm = async (where, small = true) => { await tidy(where); assert.deepEqual([...await p.run(OVERLAPS), ...(small ? await p.run(SMALL) : [])], [], where); };
    await p.until('looks.length>0'); await p.run(`lengths.new='400-600';lengthChanged()`); await p.phone(390, 844);
    // The words decide for this sentence, and the settings of the person stay as they are.
    await p.type('#prompt', '一隻狐狸在雪地裡，直式，水墨畫，給我兩張圖'); assert.deepEqual(await p.run(`[${words},${said},aspect.value,art.key,quantity.value]`), ['直式 · 水墨畫 · 2 張', ['直式', '水墨畫', '2 張'], '16:9', '', '1']);
    await p.until(`/^會補上/.test(${adds})`); await calm('the sentence says it'); await look('line-390');
    // A tap wins until the word is gone.
    await p.click('#setOpen'); await p.click('#shapeQuick [data-pick="1:1"]'); await p.key('Escape', 27); assert.deepEqual(await p.run(`[${words},${said}]`), ['方形 · 水墨畫 · 2 張', ['水墨畫', '2 張']]); await p.type('#prompt', '一隻狐狸，兩張圖'); assert.equal(await p.run(words), '方形 · 2 張'); await p.type('#prompt', '一隻狐狸，直式，兩張圖'); assert.equal(await p.run(words), '直式 · 2 張');
    await p.type('#prompt', '四張椅子，牆上有海報'); assert.deepEqual(await p.run(`[${words},${said}]`), ['方形 · 1 張', []], 'things are no settings');
    await p.type('#prompt', '一隻狐狸在雪地裡，直式，水墨畫，兩張圖'); await p.click('#submit'); await p.until(finished(2));
    assert.deepEqual(await p.run(`data.jobs.slice(0,2).map(j=>[j.options.aspect,j.options.style.name,j.options.typed,/^一隻狐狸在雪地裡，兩張圖/.test(j.prompt)])`), Array(2).fill(['3:4', '水墨畫', '一隻狐狸在雪地裡，直式，水墨畫，兩張圖', true]), 'the sentence is kept as it was typed, and the model gets it without the settings');
    // What will be added stands below the sentence. It can be read, changed, written in another way, or left out.
    await p.click('#newPicture'); await p.click('#setOpen'); await p.click('#shapeQuick [data-pick="16:9"]'); await p.key('Escape', 27); await p.type('#prompt', '一座燈塔，牆上寫著「晨光」'); await p.until(`/畫面上會寫：晨光 · 會補上：/.test(${adds})`, 'the added words'); assert.equal(await p.run('prompt.value'), '一座燈塔，牆上寫著「晨光」', 'the sentence stays as it is');
    await control({writer: '海風吹過草坡，天空是淡淡的橘色，遠方有兩艘小船。塔身的白漆有些剝落，石階旁長著一叢叢黃色的小花，光線從左後方照過來，在草地上拉出長長的影子。空氣裡帶著薄薄的水氣，海面反射著碎碎的光點，構圖把燈塔放在右側三分之一的位置，讓左邊留出寬闊的海面。'}); await p.click('#addsOpen'); await p.click('#addsOther'); await p.until(`/海風/.test(${text('#addsText')})`, 'other words'); await p.click('#addsOpen');
    for (const [w, h, letters] of [[390, 844], [412, 836, '130%'], [360, 740], [1366, 768]]) {
      if (w > 1000) { await p.touch(false); await p.size(w, h); } else await p.phone(w, h); if (letters) await large(letters); await sleep(150); await calm('what is added at ' + w, w < 1000); await look('adds-' + w); await p.click('#addsOpen'); await p.until(shown('#addsText')); await calm('all that is added at ' + w, w < 1000); assert.equal(await p.run(`(()=>{const f=document.querySelector('#homeTitle').getBoundingClientRect(),t=prompt.getBoundingClientRect(),a=document.querySelector('#addsRow').getBoundingClientRect();return t.top>=f.bottom&&t.bottom<=a.top+1})()`), true, 'the words stay in the box'); await look('adds-open-' + w); await p.click('#addsOpen'); if (letters) await large('');
    }
    await p.phone(390, 844); await p.click('#addsOpen'); await p.click('#addsPut'); await p.until(`/^一座燈塔，牆上寫著「晨光」[\\s\\S]*海風/.test(prompt.value)`);
    assert.equal(await p.run('written.own'), 13); await p.click('#submit'); await p.until(finished(3)); assert.match(await p.run(`${last}.prompt`), /晨光[\s\S]*海風/); await control({writer: ''});
    await p.click('#newPicture'); await p.type('#prompt', '一座木橋'); await p.until(shown('#addsRow')); if (!await p.run(shown('#addsNone'))) await p.click('#addsOpen'); await p.click('#addsNone'); assert.deepEqual(await p.run(`[writesNow(),${shown('#addsRow')}]`), [false, false]); await p.click('#undoArchive'); assert.equal(await p.run('writesNow()'), true);
    // A picture that came along: one question.
    await control({writer: JSON.stringify({zh: '左側的柔光，低彩度，細細的顆粒。', en: 'Soft light from the left, a muted palette, fine film grain and calm, even contrast.'})}); await p.file('#file1', [path.join(folder, 'small.png')]); await p.until(shown('#takeRow')); await calm('what the picture is for'); await look('take-390'); assert.deepEqual(await p.run(`[...document.querySelectorAll('#takeFirst label,#takeWords')].map(e=>e.textContent)`), ['改這張', '學畫風', '寫成文字']);
    await p.click('#takeFirst label:has(#intentStyle)'); await p.until('!!adoptedStyle', 'the look is learnt'); await look('take-style-390'); await calm('the look was learnt'); await p.type('#prompt', '一隻貓'); assert.equal(await p.run(`document.querySelector('#submit').disabled`), false); await p.click('#takeFirst label:has(#intentEdit)');
    await p.click('#takeWords'); await p.until(shown('#styleAnswer'), 'the picture in words'); await p.click('#dismissStyle');
    await p.file('#file2', [path.join(folder, 'small.png')]); await p.until(shown('#takeSecond')); const role = `document.querySelector('.v154-roles select').value`, on = `document.querySelector('#takeSecond [aria-pressed=true]').textContent`;
    for (const [w, h, letters] of [[390, 844], [412, 836, '130%'], [360, 640], [1366, 768]]) { if (w > 1000) { await p.touch(false); await p.size(w, h); } else await p.phone(w, h); if (letters) await large(letters); await sleep(150); await calm('what the second is for at ' + w, w < 1000); await look('second-' + w); if (letters) await large(''); }
    assert.deepEqual(await p.run(`[${on},${role}]`), ['看句子', '']); await p.click('text=加進去'); assert.deepEqual(await p.run(`[${on},${role}]`), ['加進去', 'person']); await p.click('#takeSecond [data-pick=more]'); await p.until(shown('.v154-roles select')); await p.pick('.v154-roles select', 'color'); assert.equal(await p.run(on), '其他'); await tidy('all the ways'); await p.click('#takeSecond [data-pick=art]'); assert.deepEqual(await p.run(`[${on},${role},${shown('.v154-roles')}]`), ['學畫風', 'art', false]);
  },
};
