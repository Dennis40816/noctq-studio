import assert from 'node:assert/strict';
import {sleep} from '../driver.mjs';
import {HOME, control, shown, text, p, tidy, phones} from '../kit.mjs';

export default {
  // Writing on a phone: every button stays on the screen, and what was wiped comes back.
  async desk() {
    const value = `document.querySelector('#prompt').value`, long = '清晨的老街剛下過雨，石板路面映著兩側木造店家的暖黃燈光。一位穿深藍色風衣的女子撐著透明雨傘走在畫面右側。'.repeat(14);
    const whole = async where => {
      for (const [width, height] of [[390, 844], [360, 640], [844, 390], [320, 640]]) {
        await p.phone(width, height); await sleep(150);
        assert.deepEqual(await p.run(`(()=>{const out=[],s=document.querySelector('#submit').getBoundingClientRect();if(document.documentElement.scrollWidth>innerWidth)out.push('the page scrolls sideways');
          for(const e of document.querySelectorAll('#form button,#form summary,#form select')){if(!e.checkVisibility()||e.closest('.sheet'))continue;const r=e.getBoundingClientRect();if(r.width&&(r.left<0||r.right>innerWidth))out.push((e.id||e.textContent)+' leaves the screen');}
          if(s.width<44||s.top<0||s.bottom>innerHeight)out.push('the button to start: '+[s.top,s.bottom,s.width]);return out})()`), [], `${where}, ${width}x${height}`);
      }
      await p.phone(390, 844); await sleep(100);
    };
    await p.phone(390, 844); await p.go(HOME); await whole('empty');
    // Wiped with its button, and back, and forward again.
    await p.type('#prompt', 'a lantern on a wet street'); assert.equal(await p.run(shown('#counter')), false, 'a short text needs no number'); await p.click('#promptClear'); assert.deepEqual(await p.run(`[${value},${shown('#promptBack')},${text('#promptBack')}]`), ['', true, '復原']);
    await p.click('#promptBack'); assert.deepEqual(await p.run(`[${value},${shown('#promptBack')}]`), ['a lantern on a wet street', false], 'the button beside it wipes it again');
    // Wiped with the keyboard. A small change is no reason for a button.
    await p.run(`prompt.focus();prompt.select()`); await p.key('Backspace', 8); assert.deepEqual(await p.run(`[${value},${shown('#promptBack')}]`), ['', true]); await p.click('#promptBack'); assert.equal(await p.run(value), 'a lantern on a wet street'); await p.run('prompt.focus()'); await p.send('Input.insertText', {text: '!'}); assert.deepEqual(await p.run(`[${value}.length,${shown('#promptBack')}]`), [26, false]);
    // An example takes the place of a text, which comes back.
    await p.run(`document.querySelector('#example').click()`); assert.ok(await p.run(value + `.startsWith('寫實野生動物')`)); await p.click('#undoArchive'); assert.equal(await p.run(value), 'a lantern on a wet street!');
    // A long text has the whole screen, and says when it is too long.
    await p.run(`prompt.select()`); await p.type('#prompt', long); assert.equal(await p.run(text('#counter')), long.length.toLocaleString('en') + ' 字'); await whole('a long text'); await p.click('#writeWide'); await p.until(shown('#wideBar')); assert.equal(await p.run(text('#wideCount')), long.length.toLocaleString('en') + ' 字'); await tidy('the whole screen to write'); await phones('the whole screen to write'); await p.phone(390, 844);
    await p.click('#wideClear'); await p.click('#wideBack'); assert.equal(await p.run(value + '.length'), long.length); await p.click('#wideDone'); assert.equal(await p.run(shown('#wideBar')), false);
    // The length in numbers goes along, and is kept.
    await p.run(`prompt.select()`); await p.type('#prompt', 'a lantern'); await p.click('#writeMenu summary'); await tidy('how it is written'); await p.pick('#writeLength', '800-1000'); assert.match(await p.run(text('#writeLabel')), /800/); await whole('with a length'); await p.key('Escape', 27); assert.equal(await p.run(`document.querySelector('#writeMenu').open`), false);
    await p.run(`document.querySelector('#submit').click()`); await p.until(`data.jobs[0]?.status==='done'`, 'drawn', 40000); assert.equal(await p.run(`data.jobs[0].options.detail`), '800-1000');
    await p.click('#canvasEdit'); await whole('an edit without words'); await p.type('#prompt', 'make it blue'); await whole('an edit');
    await p.phone(390, 420); await p.run('prompt.focus()'); await sleep(200); assert.ok(await p.run(`(r=>r.bottom<=innerHeight&&r.top>=0)(document.querySelector('#submit').getBoundingClientRect())&&document.querySelector('#prompt').clientHeight>=40`), 'with the keyboard');
    // Whatever stands above it, the button that starts is on the screen: with a note and long words, and on a turned phone with its keyboard.
    await p.phone(390, 844); await p.run('prompt.select()'); await p.type('#prompt', long); await control({writer: JSON.stringify({zh: '左側的柔光，低彩度，細細的顆粒。', en: 'Soft light from the left, a muted palette, fine film grain and calm, even contrast.'})}); await p.click('#intentChooser label:has(#intentStyle)'); await whole('long words that only borrow a style');
    await p.phone(844, 200); await p.run('prompt.focus()'); await sleep(200); assert.ok(await p.run(`(r=>r.bottom<=innerHeight&&r.top>=0)(document.querySelector('#submit').getBoundingClientRect())&&document.querySelector('#prompt').clientHeight>=40`), 'a turned phone with the keyboard'); assert.deepEqual(await p.run(`[...document.querySelectorAll('.tools>*')].filter(e=>e.checkVisibility()&&e.id!=='counter').map(e=>e.id)`), ['submit'], 'nothing else has room there');
    await p.until('!!adoptedStyle', 'the look is read'); await control({writer: ''}); await p.phone(390, 844); await p.click('#intentChooser label:has(#intentEdit)');
    // With the keyboard open: the button stays where it is pressed.
    await p.run('prompt.focus()');
    for (const [width, height] of [[390, 420], [360, 330]]) { await p.phone(width, height); await p.run('prompt.focus()'); await sleep(200); await p.click('#writeWide'); await p.until(shown('#wideBar'), 'the whole screen for the words'); assert.ok(await p.run(`document.querySelector('#prompt').clientHeight>=${height}*.5`)); await p.click('#wideDone'); await p.run('prompt.focus()'); await sleep(150); await p.click('#promptClear'); assert.equal(await p.run(value), ''); await p.click('#promptBack'); assert.equal(await p.run(value + '.length'), long.length); }
  },
};
