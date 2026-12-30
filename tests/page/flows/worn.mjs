import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {HOME, shown, text, p, tidy, make} from '../kit.mjs';

export default {
  // An edit goes on in the style of its picture. Only the person takes it off.
  async worn() {
    const look = key => `.look:has([value="${key}"])`, label = text('#artLabel'), last = 'data.jobs[0]', said = `${last}.options`;
    const open = async () => { await p.click('#artMenu summary'); await p.until(`document.querySelector('#artMenu').open`); };
    const words = async () => (await p.run(`fetch('/image/'+${last}.id).then(r=>r.arrayBuffer()).then(b=>new TextDecoder().decode(b))`));
    await make('a white owl');
    const owl = await p.run(`${last}.id`);
    await open(); await p.click(look('s:ink')); await make('a red fox');
    const fox = await p.run(`${last}.id`);
    // Nobody chose a style for the new pictures now, yet the edit has the one of the fox.
    await open(); await p.click(look('')); assert.equal(await p.run(label), '不套用');
    await p.run('artPicked=false');
    await p.click('#backToLook'); await p.click('#canvasEdit'); await p.until('!!slots[0]');
    assert.match(await p.run(text('#toastText')), /會維持它的畫風「水墨畫」/);
    assert.deepEqual(await p.run(`[${label},${text('#submit')},document.querySelector('#submit').disabled]`), ['水墨畫', '開始改', true]);
    await open(); assert.match(await p.run(text('#artNote')), /已經是這個畫風/); await tidy('a style that stays'); await p.click('#artMenu summary');
    for (const wish of ['wave a paw', 'close its eyes']) { // It does not go after one picture.
      await make(wish);
      assert.deepEqual(await p.run(`[${said}.kept,${said}.style.name,${said}.style_only??false,${label}]`), [true, '水墨畫', false, '水墨畫'], wish);
      assert.match(await words(), /wave a paw|close its eyes/); assert.equal(await p.run(`kindName(${last})`), '改圖', 'it is called what it is');
    }
    // After a reload too.
    await p.run('save()'); await p.go(HOME); await p.click('#homeOn'); await p.until(`${label}==='水墨畫'`, 'the style after a reload');
    // Without its base picture the page goes on as before.
    if (await p.run(shown('#rm1'))) { await p.click('#rm1'); await p.until(`${label}==='不套用'`, 'the choice from before'); }
    // The same style once more is a wish of its own: everything is drawn anew.
    await p.run(`studio.show(data.jobs.find(j=>j.id==='${fox}'))`); await p.click('#canvasEdit'); await p.until(`${label}==='水墨畫'`);
    await open(); await p.click(look('s:ink'));
    await p.until(`${text('#submit')}==='開始改畫風'`, 'chosen once more');
    await make('');
    assert.deepEqual(await p.run(`[${said}.style_only,${said}.kept??null]`), [true, null]);
    // Taken off, it stays off in the pictures that follow.
    await open(); await p.click(look('')); await make('like a photo');
    assert.deepEqual(await p.run(`[${said}.style??null,${said}.wears??null]`), [null, null]);
    await make('at night'); assert.deepEqual(await p.run(`[${said}.style??null,${label}]`), [null, '不套用']);
    // A picture of another kind says that it is going to change, with a way out.
    await p.click('#rm1'); await open(); await p.click(look('s:ink'));
    await p.run(`studio.show(data.jobs.find(j=>j.id==='${owl}'))`); await p.click('#canvasEdit');
    assert.match(await p.run(text('#toastText')), /會改成「水墨畫」畫風/);
    await p.type('#prompt', 'open its wings'); assert.equal(await p.run(text('#submit')), '改圖並換畫風');
    assert.equal(await p.run(text('#undoLabel')), '不換畫風'); await p.click('#undoArchive'); assert.deepEqual(await p.run(`[${label},${text('#submit')}]`), ['不套用', '開始改']);
    // A style that new pictures were drawn in is none for a picture without one. It waits, and comes back when that picture leaves.
    if (await p.run(shown('#rm1'))) await p.click('#rm1'); await open(); await p.click(look('s:ink')); await make('a grey heron'); await p.run(`document.querySelector('#newPicture').checkVisibility()&&document.querySelector('#newPicture').click()`);
    assert.equal(await p.run(label), '水墨畫'); await p.run(`studio.show(data.jobs.find(j=>j.id==='${owl}'))`); await p.click('#canvasEdit');
    assert.deepEqual(await p.run(`[${label},${text('#submit')},${text('#undoLabel')}]`), ['不套用', '開始改', '套用畫風']); assert.match(await p.run(text('#toastText')), /維持這張圖原本的樣子，.*「水墨畫」先收起來/); await tidy('a style that waits');
    assert.equal(await p.run(`/留白就只改畫風/.test(prompt.placeholder)`), false); await p.click('#undoArchive'); assert.deepEqual(await p.run(`[${label},${text('#submit')}]`), ['水墨畫', '開始改畫風'], 'one press puts it on');
    await open(); await p.click(look('')); assert.match(await p.run(text('#artNote')), /維持這張圖原本的樣子/); await make('spread both wings'); assert.deepEqual(await p.run(`[${said}.style??null,kindName(${last})]`), [null, '改圖']);
    // The same for a file of one's own, and looking at pictures with and without a style goes along with each of them.
    if (await p.run(shown('#rm1'))) await p.click('#rm1'); await open(); await p.click(look('s:ink')); await make('a grey crane'); await p.run(`document.querySelector('#newPicture').checkVisibility()&&document.querySelector('#newPicture').click()`);
    await p.run(`fetch('/image/${owl}').then(r=>r.blob()).then(b=>addFile(0,new File([b],'mine.png',{type:'image/png'})))`); await p.until(`${label}==='不套用'&&/先收起來/.test(${text('#toastText')})`, 'the style waits for a file too'); assert.equal(await p.run(text('#submit')), '開始改');
    await p.click('#rm1'); await p.until(`${label}==='水墨畫'`, 'and comes back for new pictures');
    // Chosen for this very picture, it stays.
    await open(); await p.click(look('s:oil')); await p.run(`fetch('/image/${owl}').then(r=>r.blob()).then(b=>addFile(0,new File([b],'mine.png',{type:'image/png'})))`); await p.until(`${text('#submit')}==='開始改畫風'`); await p.type('#prompt', 'open its wings'); await make('open its wings'); assert.deepEqual(await p.run(`[${said}.style.name,${said}.kept??null,kindName(${last})]`), ['油畫', null, '改圖並換畫風']);
    // The message on a phone: no keys, and no taller than two rows.
    for (const [width, height] of [[390, 844], [360, 640], [844, 390]]) {
      await p.phone(width, height); await p.run(`toast('已移到垃圾桶。這張圖和它的設定都會留著。',true)`); await sleep(80);
      const [high, wide, room, keys, button] = await p.run(`(()=>{const r=document.querySelector('#toast').getBoundingClientRect(),b=document.querySelector('#undoArchive').getBoundingClientRect();return [r.height,r.width,document.querySelector('.bar').getBoundingClientRect().width,${shown('#toast kbd')},b.height];})()`);
      assert.ok(high <= 72 && wide > 270 && wide >= room - 1, `${width}x${height}: ${wide}x${high}, the bar is ${room}`); // It takes the place of the bar, beside the round button.
      assert.equal(keys, false); assert.ok(button < 48, 'the button has one row');
      if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `toast-${width}.png`));
    }
    await p.touch(false);
  },
};
