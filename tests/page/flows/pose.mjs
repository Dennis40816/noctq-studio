// {"settings": {"pose_model": "pose.safetensors", "pose_control": "control.safetensors"}}
import assert from 'node:assert/strict';
import path from 'node:path';
import {folder, shown, text, p, tidy} from '../kit.mjs';

export default {
  async pose() {
    await p.file('#file1', [path.join(folder, 'base.png')]);
    await p.until(shown('#thumb1'));
    await p.click('#regionPanel summary');
    await p.until(shown('#posePick')); assert.equal(await p.run(`document.querySelector('#poseBox .tip').checkVisibility()`), true); await tidy('pose menu');
    // The photo gives the part and the words. Nothing is drawn until the user has seen them.
    await p.file('#poseFile', [path.join(folder, 'photo.png')]);
    await p.until(`document.querySelector('#prompt').value.startsWith('讓他改成這個姿勢：')`, 'the words arrive');
    assert.deepEqual(await p.run(`[data.jobs.length,!!regionFile,!!regionFile.pose,willWrite()]`), [0, true, true, false]);
    await p.until(shown('#canvasVeil'), 'the part is drawn over the picture');
    await tidy('pose ready');
    if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'pose.png'));
    assert.deepEqual(await p.run(`[document.querySelector('#regionPanel').open,document.querySelector('#maskAdvice').hidden]`), [false, true]);
    // A pose takes longer, so its times are kept apart from those of the same change without one.
    const [posed, plain] = await p.run(`(()=>{const f=regionFile,a=[measuredSeconds(),kindOf(plannedJob())];regionFile=new File([],'m.png');const b=[measuredSeconds(),kindOf(plannedJob())];regionFile=f;return [a,b]})()`);
    assert.ok(posed[0] > plain[0] * 1.8, `${posed[0]} ${plain[0]}`); assert.notEqual(posed[1], plain[1]);
    await p.click('#submit');
    await p.until(`data.jobs[0]?.status==='done'`, 'the job ends');
    assert.deepEqual(await p.run(`[!!data.jobs[0].options.pose,!!data.jobs[0].options.region_mask]`), [true, true]);
    assert.equal(await p.run(`kindOf(data.jobs[0])`), posed[1], 'the finished job is of the kind that was planned');
    await tidy('pose result');
    await p.run(`workflowInspector.show(data.jobs[0])`); await p.until(shown('#graphFields'), 'the workflow with a pose can be read');
    assert.match(await p.run(text('#graphFields')), /姿勢控制control\.safetensors · 強度 0\.7/);
  },
};
