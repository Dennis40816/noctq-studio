'use strict';
/* Every picture keeps its own sentence. Read before board.js, which has one of them in its box, see createStudio().
   A sentence that was begun for one picture lies here while somebody writes about another one, with the photo, the second picture and the circle that belong to it.
   The words outlast a new load of the page. A photo and a circle stay as long as the page is open. */
const noctqApart=(()=>{
 const KEY='noctq-apart',by=id=>document.getElementById(id),kept=new Map(); // {id of the picture, or the photo itself: the sentence}, the last one at the end
 const keyOf=d=>ownPhoto(d.slots[0])?d.slots[0]:d.previous?.id??d.wants?.id??null;
 const worth=d=>!!(d.text.trim()||d.region||d.regionWaits||d.size||d.backdrop||ownPhoto(d.slots[0])&&!noctqChain.keep(d.slots[0])?.size);
 try{for(const d of JSON.parse(localStorage.getItem(KEY))??[])if(typeof d?.wants==='string'&&typeof d.text==='string')kept.set(d.wants,{...d,wants:{id:d.wants,since:0},slots:[null,null],previous:null,pin:null,region:null,says:'',reach:true,intent:'edit',adoptedStyle:'',back:null,revision:0});}catch{}
 function save(){try{localStorage.setItem(KEY,JSON.stringify([...kept].filter(([key,d])=>typeof key==='string'&&d.text.trim()).map(([wants,d])=>({wants,text:d.text,written:d.written,guests:d.guests,size:d.size,backdrop:d.backdrop,row:d.row}))));}catch{}}
 // Puts one away. Null: there is nothing in it that could get lost. more: something of it is somewhere else, such as a circle that was not taken over yet.
 function put(d,more=false){const key=keyOf(d);if(!key||!more&&!worth(d))return null;const one={...d,back:null};kept.delete(key);kept.set(key,one);save();return one;}
 // On the workbench it is this row, see shared.js. When the row is over there, or somebody else has gone on with it, this one is over too, for the list of the open sentences has it.
 const open=(d,row)=>{d.row=row;save();},rowOf=id=>[...kept.values()].some(d=>d.row===id),gone=row=>{for(const [key,d] of kept)if(d.row===row){kept.delete(key);save();}};
 // The line of the panel tells of this row already.
 const says=row=>!by('apartRow').hidden&&last()?.[1].row===row;
 const at=key=>kept.get(key)??null;
 function take(key){const d=kept.get(key)??null;if(d){kept.delete(key);save();}return d;}
 const forget=d=>{if(kept.delete(keyOf(d)))save();};
 const last=()=>[...kept].at(-1)??null; // [its key, the sentence]
 const marks=()=>[...kept.values()].map(d=>d.written);
 const holds=slot=>[...kept.values()].some(d=>d.slots.includes(slot));
 const photos=()=>[...kept.keys()].filter(key=>typeof key==='object');
 // A photo that a new load of the page would lose.
 const unsafe=()=>photos().some(({file})=>{const is=file&&noctqShared.pictures.now(file);return !is||!noctqShared.pictures.stored(is);});
 const told=d=>d.text.trim()?'剛才寫的「'+shorten(d.text,24)+'」':ownPhoto(d.slots[0])?'你加入的圖還在':'剛才圈好的還在';
 // One line in the panel offers what lies here, as long as the box is empty.
 function draw(free){
  const row=by('apartRow'),one=last();row.hidden=!one||!free;if(row.hidden)return;
  const [key,d]=one,say=told(d),photo=typeof key==='object';if(by('apartSays').textContent!==say)by('apartSays').textContent=say;
  by('apartHere').hidden=!d.text.trim();by('apartBack').hidden=!photo&&!data.jobs.some(j=>j.id===key&&j.result&&!j.archived_at);by('apartBack').textContent=photo?'回到我的照片':'回到那張';
 }
 return Object.freeze({marks,open,rowOf,gone,says,unsafe,put,at,take,forget,last,photos,holds,draw});
})();
