'use strict';
// How the picture comes out of the noise. The sampler says how every step is made, the schedule how the steps are shared out between the
// composition and the detail. A few ways that were measured have a name, and whoever knows the names of the engine can choose these.
const noctqWays=(()=>{
 const by=id=>document.getElementById(id);
 // PURE
 // value: 'sampler/schedule'. '' is the usual way, which is another one for the fast steps than for all of them.
 const BOLD='er_sde/simple'; // The usual way of the fast steps. Chosen by its name it asks for all steps, or it would change nothing.
 const WAYS={
  new:[['','標準','平常用這個，比較快。'],[BOLD,'難動作','跳躍、樂器這類難畫的比較不會畫歪，時間約多一半。不用加速步數。']],
  edit:[['','標準','平常用這個。'],[BOLD,'敢改','每一步補一點新雜訊，變化較多。不用加速步數，因為加速時和標準一樣。']],
 };
 const OFTEN={samplers:['euler','er_sde','dpmpp_2m','res_multistep','uni_pc','euler_ancestral'],schedules:['simple','beta','sgm_uniform','karras']};
 // What the usual ones do, for whoever does not know the name.
 const DOES={euler:'每一步照算好的方向走，最穩定',er_sde:'每一步補一點新雜訊再修正，變化較多',dpmpp_2m:'會參考前一步，細節較銳利',res_multistep:'會參考前幾步，步數少時也穩',uni_pc:'先預測再修正，步數少時常用',euler_ancestral:'每一步加入新雜訊，變化最多',
  simple:'步數平均分配',beta:'開頭和結尾分到較多步，中間較少',sgm_uniform:'和平均分配相近，結尾的一步較大',karras:'較多步用在細節'};
 const does=(sampler,schedule)=>[sampler,schedule].filter(n=>DOES[n]).map(n=>n+'：'+DOES[n]+'。').join('\n');
 const parted=value=>{const [sampler,schedule]=String(value).split('/');return {sampler,schedule};};
 const known=value=>value===''||typeof value==='string'&&/^\w{1,60}\/\w{1,60}$/.test(value);
 const clean=kept=>({new:known(kept?.new)?kept.new:'',edit:known(kept?.edit)?kept.edit:''});
 const fromJob=o=>{const way=o?.sampler||o?.schedule?(o.sampler||usual(!!o.turbo).sampler)+'/'+(o.schedule||'simple'):'';return o?.turbo&&way===BOLD?'':way;}; // At the fast steps it was drawn in the usual way.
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
 function set(next){touchDrawing();chosen={...chosen,[kind()]:next};controls(true);save();planAhead();}
 function pick(next){
  if(next!=='own'){open[kind()]=false;set(next);return;}
  open[kind()]=true;ask();if(value()||turboNow())draw();else{const {sampler,schedule}=usual(false);set(sampler+'/'+schedule);} // At the fast steps the lists show the usual way and choose nothing.
 }
 function fill(id,often,every,now){
  const [top,rest]=listed(often,every,now),group=(label,names)=>{const g=document.createElement('optgroup');g.label=label;g.append(...names.map(n=>new Option(n,n)));return g;};
  by(id).replaceChildren(group('常用',top),...rest.length?[group('全部',rest)]:[]);by(id).value=now;
 }
 function draw(){
  const now=value(),mine=own(),key=JSON.stringify([kind(),now,mine,turboNow(),all.samplers.length]);if(key===drawn)return;drawn=key;
  const box=by('waySwitch'),list=[...WAYS[kind()],['own','自己選']];
  box.replaceChildren(...list.map(([v,name])=>{const l=document.createElement('label'),i=document.createElement('input'),s=document.createElement('span');i.type='radio';i.name='sampling';i.value=v;i.checked=mine?v==='own':v===now;i.onchange=()=>{pick(v);[...by('waySwitch').querySelectorAll('input')].find(x=>x.checked)?.focus();};s.textContent=name;l.append(i,s);return l;}));
  const {sampler,schedule}=now?parted(now):usual(turboNow()),says=mine?does(sampler,schedule):WAYS[kind()].find(w=>w[0]===now)?.[2]??'';by('waySays').textContent=says;by('waySays').hidden=!says;by('wayOwn').hidden=!mine;
  if(mine){ask();fill('waySampler',OFTEN.samplers,all.samplers,sampler);fill('waySchedule',OFTEN.schedules,all.schedules,schedule);}
 }
 document.addEventListener('DOMContentLoaded',()=>{for(const id of ['waySampler','waySchedule'])by(id).onchange=()=>{const way=by('waySampler').value+'/'+by('waySchedule').value;set(way===BOLD&&turboNow()?'':way);};by('exampleMenu').addEventListener('toggle',()=>{if(by('exampleMenu').open&&own())ask();});},{once:true});
 return {draw,
  add:(body,which=kind())=>chosen[which]?{...body,...parted(chosen[which])}:body,
  odd:()=>value()?named(kind(),value())||value().replace('/',' · '):'',
  bold:(which=kind())=>chosen[which]===BOLD, // 敢改 or 難動作, also when it was taken from the lists
  usually(which=kind()){chosen={...chosen,[which]:''};},
  now:()=>({...chosen}),put(kept){chosen=clean(kept);open={new:false,edit:false};},
  take(options,which=kind()){open={...open,[which]:false};chosen={...chosen,[which]:fromJob(options)};},
  reset(){open[kind()]=false;set('');}};
})();
