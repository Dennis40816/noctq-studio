import assert from 'node:assert/strict';
import {HOME, shown, text, p, tidy, phones, make} from '../kit.mjs';

export default {
  async styles() {
    const look = key => `.look:has([value="${key}"])`, label = `${text('#artLabel')}`, last = 'data.jobs[0]';
    const open = async () => { await p.click('#artMenu summary'); await p.until(`document.querySelector('#artMenu').open`); };
    // A new picture: the style joins the words and stays for the next picture.
    await open();
    await tidy('style list');
    await p.run(`document.querySelector('#artLooks').lastChild.scrollIntoView()`);
    await p.until(`document.querySelectorAll('#artLooks .look').length>=15&&[...document.querySelectorAll('#artLooks img')].every(i=>i.naturalWidth>0)`, 'every style shows its example');
    await p.click(look('s:ink'));
    await p.until(`!document.querySelector('#artMenu').open`, 'the list closes after a choice');
    assert.equal(await p.run(label), '水墨畫');
    assert.equal(await p.run(`document.querySelector('#submit').disabled`), true, 'a new picture still needs words');
    await make('a red fox');
    assert.deepEqual(await p.run(`[${last}.options.style.name,${last}.options.typed??${last}.prompt,${label}]`), ['水墨畫', 'a red fox', '水墨畫']);
    await p.click('#canvasInfo');
    assert.match(await p.run(text('#infoFacts')), /畫風水墨畫/);
    await p.key('Escape', 27);
    // An edit: a new style alone is enough. The picture that came out wears it, so the same style is not drawn a second time by itself.
    await p.click('#canvasEdit');
    await p.until('!!slots[0]');
    await p.type('#prompt', ' '); await p.run(`(()=>{prompt.value='';prompt.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    await open(); await p.click(look('s:oil'));
    assert.equal(await p.run(text('#submit')), '開始改畫風');
    assert.match(await p.run(`document.querySelector('#writeDetails').closest('label').title`), /換成這種畫風的樣子/);
    await tidy('style for an edit');
    await make('');
    assert.ok(await p.run(`${last}.options.style_details?.length`), 'the writer says how the picture looks in that style');
    assert.deepEqual(await p.run(`[${last}.prompt,${last}.options.style_only,${last}.reference_url!==null,${label}]`), ['改成油畫', true, true, '油畫']);
    assert.equal(await p.run(`document.querySelector('#submit').disabled`), true, 'the same style once more needs words');
    await p.click('#canvasInfo');
    assert.match(await p.run(text('#infoFacts')), /類型改畫風/);
    // The settings of that job come back without its title in the prompt. The style and the base are the same as before, so only the message and the open panel tell that they are back.
    await p.click('text=套用同樣設定');
    await p.until(`/已帶回設定/.test(${text('#toast')})&&${shown('#form')}`, 'the settings are back');
    assert.deepEqual(await p.run(`[${label},!!slots[0]]`), ['油畫', true], 'the style comes back');
    assert.equal(await p.run(`prompt.value`), '');
    await p.run(`document.querySelector('#info').hidden||document.querySelector('#infoClose').click()`);
    // A selection takes the chosen style too.
    if (await p.run(`document.querySelector('#setBox').hidden`)) await p.click('#setOpen');
    await p.run(`(()=>{regionFile=new File(['x'],'m.png');controls(true)})()`);
    assert.deepEqual(await p.run(`[${shown('#artMenu')},!!artNow()]`), [true, true]);
    await p.run(`(()=>{regionFile=null;controls(true)})()`);
    assert.equal(await p.run(shown('#artMenu')), true);
    await p.click('#rm1');
    // An own style with a field.
    await open(); await p.click('#styleOpen');
    await p.until(`document.querySelector('#styleDialog').open`);
    await p.pick('#styleChoice', 'new');
    await p.run(`document.querySelector('#styleDialog details').open=true`);
    await p.type('#recipeName', '季節卡片'); await p.type('#recipeSource', '一張[季節]主題的卡片，用[畫風]畫成。');
    await p.run(`[...document.querySelectorAll('#styleDialog button')].find(b=>/另存/.test(b.textContent)).click()`);
    await tidy('own style'); await phones('own style');
    await p.run(`(()=>{for(const [k,v] of [['季節','冬天'],['畫風','水彩']]){const i=document.querySelector('#styleDialog [data-key="'+k+'"]');i.value=v;i.dispatchEvent(new Event('input',{bubbles:true}))}})()`);
    assert.equal(await p.run(`document.querySelector('#styleDialog [data-key="畫風"]').list.options.length>=15`), true, 'the field offers the names of the styles');
    await p.click('text=用這個畫風');
    assert.equal(await p.run(label), '季節卡片');
    await make('');
    assert.deepEqual(await p.run(`[${last}.options.style.text,${last}.prompt]`), ['一張冬天主題的卡片，用水彩畫成。', '季節卡片']);
    // A field that is empty holds nothing up. The page says that it will be filled.
    await open();
    await p.run(`(()=>{const i=document.querySelector('#artFields [data-key="季節"]');i.value='';i.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    await tidy('fields of a style');
    await p.until(`/自己補：季節/.test(${text('#artNote')})`, 'the page says what will be filled'); await p.type('#prompt', '一隻貓');
    assert.deepEqual(await p.run(`[document.querySelector('#submit').disabled,${text('#submit')},/畫風的空格會自己補：季節/.test(${text('#addsSays')})]`), [false, '開始畫', true]);
    // It is still there after a reload.
    await p.run('save()'); await p.go(HOME);
    await p.until(`${label}==='季節卡片'`, 'the draft keeps the style');
    assert.equal(await p.run(`art.values['畫風']`), '水彩');
  },
};
