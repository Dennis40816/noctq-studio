'use strict';
// The figure of the video page: it moves between poses, and its bones keep their length. See board_ui/video_pose.js.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const P=require('../board_ui/video_pose.js');
const ratio=480/832,dist=(p,q)=>Math.hypot((p[0]-q[0])*ratio,p[1]-q[1]);
test('the preview eases between poses and holds the last pose',()=>{
 const keys=[{time:0,joints:Array.from({length:18},()=>[.2,.3])},{time:2,joints:Array.from({length:18},()=>[.6,.7])}];
 assert.deepEqual(P.between(keys,-1),keys[0].joints);
 assert.ok(Math.abs(P.between(keys,.5)[4][0]-.2625)<1e-12);
 assert.deepEqual(P.between(keys,5),keys[1].joints);
 for(const name of ['stand','wave','squat','walk','jump','sit']){const rows=P.preset(name,ratio);assert.equal(rows[0].time,0);assert.ok(rows.every(r=>r.joints.length===18));}
});
test('hands and feet keep both bone lengths, including targets out of reach',()=>{
 const p=P.doll(ratio);
 for(const [a,b,c] of [[2,3,4],[5,6,7],[8,9,10],[11,12,13]])for(const target of [[.2,.3],[10,-20],p[a]]){
  const q=P.move(p,c,target,ratio);
  assert.ok(Math.abs(dist(q[a],q[b])-dist(p[a],p[b]))<1e-8);
  assert.ok(Math.abs(dist(q[b],q[c])-dist(p[b],p[c]))<1e-8);
 }
});
test('a bend, a hip drag, a lean and a whole-body drag keep their intended anchors',()=>{
 const p=P.doll(ratio),q=P.move(p,3,[.2,.3],ratio);
 assert.notDeepEqual(q[3],p[3]);assert.deepEqual(q[2],p[2]);
 assert.ok(Math.abs(dist(q[3],q[4])-dist(p[3],p[4]))<1e-8);
 const hip=P.mix(p[8],p[11],.5),m=P.move(p,18,[hip[0],hip[1]+.03],ratio);
 for(const i of [10,13])assert.ok(dist(m[i],p[i])<1e-8);
 const lean=P.move(p,1,[.65,.24],ratio);assert.deepEqual(lean[10],p[10]);assert.deepEqual(lean[8],p[8]);
 assert.ok(Math.abs(dist(lean[2],lean[3])-dist(p[2],p[3]))<1e-8);
 const moved=P.move(p,-1,[p[1][0]+.1,p[1][1]+.1],ratio);for(let i=0;i<18;i++)assert.ok(Math.abs(moved[i][0]-p[i][0]-.1)<1e-8);
});
