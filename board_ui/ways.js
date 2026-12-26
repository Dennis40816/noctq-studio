'use strict';
// How the picture comes out of the noise. The sampler says how every step is made, the schedule how the steps are shared out between the
// composition and the detail. A few ways that were measured have a name, and whoever knows the names of the engine can choose these.
const noctqWays=(()=>{
 const by=id=>document.getElementById(id);
 // PURE
 // value: 'sampler/schedule'. '' is the usual way, which is another one for the fast steps than for all of them.
 const WAYS={
  new:[['','標準','平常用這個，最穩定。'],['er_sde/beta','活潑','動作和構圖變化較多。'],['dpmpp_2m/beta','細膩','細節較多，比較銳利。']],
  edit:[['','標準','平常用這個。'],['er_sde/simple','敢改','完整步數時，動作比較改得動。']],
 };
 const OFTEN={samplers:['euler','er_sde','dpmpp_2m','res_multistep','uni_pc','euler_ancestral'],schedules:['simple','beta','sgm_uniform','karras']};
 const parted=value=>{const [sampler,schedule]=String(value).split('/');return {sampler,schedule};};
 const known=value=>value===''||typeof value==='string'&&/^\w{1,60}\/\w{1,60}$/.test(value);
 const clean=kept=>({new:known(kept?.new)?kept.new:'',edit:known(kept?.edit)?kept.edit:''});
 const fromJob=o=>o?.sampler||o?.schedule?(o.sampler||usual(!!o.turbo).sampler)+'/'+(o.schedule||'simple'):'';
 const usual=turbo=>({sampler:turbo?'er_sde':'euler',schedule:'simple'});
 const named=(kind,value)=>WAYS[kind].find(w=>w[0]===value)?.[1]??'';
 // The ones that are used often come first, and what is chosen is always among them, also when the engine does not answer.
 const listed=(often,all,now)=>{const top=often.filter(x=>!all.length||all.includes(x));if(now&&!top.includes(now)&&!all.includes(now))top.push(now);return [top,all.filter(x=>!top.includes(x))];};
 // END PURE
 let chosen=clean(),open={new:false,edit:false},all={samplers:[],schedules:[]},asked=false,drawn='';
 const kind=()=>usesText()?'new':'edit',value=()=>chosen[kind()],own=()=>open[kind()]||!!value()&&!named(kind(),value());
 async function ask(){
  if(asked)return;asked=true;
  try{const found=await (await fetch('/api/samplers',{cache:'no-store',signal:AbortSignal.timeout(8000)})).json();if(!found.samplers?.length)throw 0;all=found;drawn='';draw();}catch{asked=false;} // The next look at it asks again.
 }
 function set(next){touchComposer();chosen={...chosen,[kind()]:next};controls(true);save();planAhead();}
 function pick(next){
  if(next!=='own'){open[kind()]=false;set(next);return;}
  open[kind()]=true;ask();if(value())draw();else{const {sampler,schedule}=usual(turboNow());set(sampler+'/'+schedule);}
 }
 function fill(id,often,every,now){
  const [top,rest]=listed(often,every,now),group=(label,names)=>{const g=document.createElement('optgroup');g.label=label;g.append(...names.map(n=>new Option(n,n)));return g;};
  by(id).replaceChildren(group('常用',top),...rest.length?[group('全部',rest)]:[]);by(id).value=now;
 }
 function draw(){
  const now=value(),mine=own(),key=JSON.stringify([kind(),now,mine,turboNow(),all.samplers.length]);if(key===drawn)return;drawn=key;
  const box=by('waySwitch'),list=[...WAYS[kind()],['own','自己選']];
  box.replaceChildren(...list.map(([v,name])=>{const l=document.createElement('label'),i=document.createElement('input'),s=document.createElement('span');i.type='radio';i.name='sampling';i.value=v;i.checked=mine?v==='own':v===now;i.onchange=()=>{pick(v);[...by('waySwitch').querySelectorAll('input')].find(x=>x.checked)?.focus();};s.textContent=name;l.append(i,s);return l;}));
  by('waySays').textContent=mine?'':WAYS[kind()].find(w=>w[0]===now)?.[2]??'';by('waySays').hidden=mine;by('wayOwn').hidden=!mine;
  if(mine){ask();const {sampler,schedule}=now?parted(now):usual(turboNow());fill('waySampler',OFTEN.samplers,all.samplers,sampler);fill('waySchedule',OFTEN.schedules,all.schedules,schedule);}
 }
 document.addEventListener('DOMContentLoaded',()=>{for(const id of ['waySampler','waySchedule'])by(id).onchange=()=>set(by('waySampler').value+'/'+by('waySchedule').value);},{once:true});
 return {draw,
  add:(body,which=kind())=>chosen[which]?{...body,...parted(chosen[which])}:body,
  odd:()=>value()?named(kind(),value())||value().replace('/',' · '):'',
  now:()=>({...chosen}),put(kept){chosen=clean(kept);open={new:false,edit:false};},
  take(options,which=kind()){chosen={...chosen,[which]:fromJob(options)};},
  reset(){open[kind()]=false;set('');}};
})();
