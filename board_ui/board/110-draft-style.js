let keptOnce;
// A look for one time lives in the draft. Its pictures wait beside it, so they are still there after a reload.
// It takes copies of those that belong to a look of one's own, because that one may change.
// An edit lays the look aside. It is still the one that they belong to.
const onceNow=()=>art.once?.pictures||art.once?.waits?art.once:artBefore?.art.once;
function keepOnce(){
 const once=onceNow(),now=once?.pictures;if(once?.waits||now===keptOnce)return;
 keptOnce=now;
 Promise.all((now??[]).map(pictureFile)).then(async files=>{
  if(keptOnce!==now)return;
  if(now)keptOnce=once.pictures=files;
  await lookPictures.put('once',files);renderArt();noctqShared.touched();
 }).catch(()=>{});
}
