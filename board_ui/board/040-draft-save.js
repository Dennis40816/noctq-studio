// aside: the other sentence, see createStudio.
function save(){
 if(quietly||!studio)return;keepOnce();const kind=studio.kind(),mine=studio.box(kind),other=studio.box();
 const one=d=>{const own=draftBox?.of(d.kind);return {written:d.written,previous:(d.slots[0]?d.previous?.id:d.wants?.id)??null,shut:!!(d.slots[0]??d.wants)?.shut,pin:d.pin,size:d.size,backdrop:d.backdrop,intent:d.intent,adoptedStyle:d.adoptedStyle,rest:own?.rest()??null,mine:own?.mine()??null,foreign:d.foreign};};
 const now=noctqShared.keep({aside:{kind:other.kind,text:other.text,...one(other),keeps:other.keeps,commons:other.keeps?other.commons:null},...one(mine),prompt:prompt.value,preset:wantedPreset,aspect:wantedAspect,allSteps,art,artPicked,artBefore,
  images:[...slots,...other.slots].filter(ownPhoto).length+(regionFile||regionWaits||other.region||other.regionWaits?1:0),negative:wantedNegative,promptEnabled,lengths,writes,vary:varyWords.checked,defaults:DEFAULTS});
 try{localStorage.setItem(storage,JSON.stringify(now));}catch{}
 noctqShared.touched();
}
function load(){try{return JSON.parse(localStorage.getItem(storage))??{}}catch{return {}}}
