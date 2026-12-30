// BEGIN PURE
// The same rule as the search on the server: every word, in any order. A plain word is not looked up in the file name.
// A search shows the place that it found. The first lines of long texts are often the same.
function foundIn(words,sent){
 const wanted=el('search').value.toLowerCase().split(/\s+/).filter(Boolean);if(!wanted.length)return words;
 for(const text of [words,sent??'']){const at=text.toLowerCase().indexOf(wanted[0]);if(at>=0)return at>16?'…'+text.slice(at-8):text;}
 return words;
}
// The words of the search, in colour. The text itself stays as it is.
function markFound(){
 if(!globalThis.CSS?.highlights)return;
 const wanted=el('search').value.toLowerCase().split(/\s+/).filter(Boolean).slice(0,8),found=[];
 if(wanted.length)for(const e of document.querySelectorAll('#jobs .prompt-preview')){
  const text=e.firstChild,low=e.textContent.toLowerCase();if(!text||low.length!==text.data.length)continue;
  for(const w of wanted)for(let at=low.indexOf(w);at>=0;at=low.indexOf(w,at+w.length)){const r=new Range();r.setStart(text,at);r.setEnd(text,at+w.length);found.push(r);}
 }
 if(found.length)CSS.highlights.set('found',new Highlight(...found));else CSS.highlights.delete('found');
}
function matches(texts,path,query){
 const file=String(path??'').split(/[\\/]/).at(-1).toLowerCase();
 return query.toLowerCase().split(/\s+/).filter(Boolean).slice(0,8).every(w=>texts.some(t=>t.toLowerCase().includes(w))||/[\d_.]/.test(w)&&file.includes(w));
}
// The server knows which pictures belong together and how many they are, see noctq_family.py. Here only some of them may be loaded.
const familyOf=j=>j.family??j.id,placeOf=j=>j.folder??'',everyJob=()=>[...data.jobs,...(data.trash??[])];
// Newest first in, newest first out. The newest finished picture is the cover of its group. Else it is one that is drawn, and a failed try comes last.
function families(jobs,counts=null){
 const found=new Map(),going=j=>['waiting','queued','running'].includes(j.status);
 for(const j of jobs){const id=familyOf(j);found.has(id)?found.get(id).push(j):found.set(id,[j]);}
 return [...found].map(([id,all])=>({id,all,shown:all.find(j=>j.result&&!j.missing&&!j.result.behind)??all.find(j=>j.result&&!j.missing)??all.find(going)??all[0],busy:all.find(going)??null,size:counts?counts[id]??1:all.length}));
}
// Every picture of one group, oldest first.
const familyIds=(jobs,id)=>jobs.filter(j=>familyOf(j)===id).map(j=>j.id).reverse();
// The rows that sort after the newest page, newest first. A row that a newer one pushed off that page is kept.
function pastPage(rows,page,key){
 const last=page.at(-1),seen=new Set(page.map(j=>j.id));
 const after=(a,b)=>a[key]<b[key]||a[key]===b[key]&&a.id<b.id;
 return !last?[]:rows.filter(j=>!seen.has(j.id)&&seen.add(j.id)&&after(j,last)).sort((a,b)=>after(a,b)?1:-1);
}
// END PURE
// How many of a group are at one place, and at all of them. '' is the place of the finished ones, else it is a folder, see folders.js.
const groupAt=(id,place='')=>data.spread?.[id]?data.spread[id][place]??0:place?noctqFolders.sizes(place)[id]??1:data.families?.[id]??1;
// Which one of its group a picture is, counted from the oldest as everywhere, and how many lie there. null for one that stands alone.
const turnOf=j=>{const size=groupAt(familyOf(j),placeOf(j)),at=size>1?data.jobs.filter(o=>familyOf(o)===familyOf(j)&&placeOf(o)===placeOf(j)).findIndex(o=>o.id===j.id):-1;return at<0||at>=size?null:[size-at,size];};
const groupAll=(id,place)=>data.spread?.[id]?Object.values(data.spread[id]).reduce((a,b)=>a+b,0):groupAt(id,place);
