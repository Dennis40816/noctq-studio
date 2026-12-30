// The words before the last big change. They stay one press away until somebody types on, and so does the way forward again.
let wordsBack=null;
// draft: a whole change, with its picture, that a photo of one's own took the place of.
const canGoBack=()=>!!wordsBack&&prompt.value===wordsBack.now&&(!!wordsBack.draft||!!wordsBack.text&&wordsBack.text!==wordsBack.now);
function putWords(text,mark){wordsBack={text:prompt.value,mark:written,now:text,undone:false};written=mark;prompt.value=text;prompt.dispatchEvent(new Event('input',{bubbles:true}));}
function goBack(){const {text,mark,undone,draft}=wordsBack;if(draft)return studio.exchange(draft,!undone);putWords(text,mark);wordsBack.undone=!undone;fitWriting();}
function replacePrompt(text,message,mark=written){
 const old=prompt.value,before=written;
 putWords(text,mark);toast(message,()=>{if(prompt.value!==text)return toast('提示詞已再次修改，沒有復原。');putWords(old,before);wordsBack.undone=true;fitWriting();});
}
{
 // A phone has no key for undo. What is wiped out by hand, or pasted over, comes back the same way.
 let old='',wiped=0;
 prompt.addEventListener('beforeinput',()=>{old=prompt.value;wiped=prompt.selectionEnd-prompt.selectionStart;});
 prompt.addEventListener('input',e=>{if(e.isTrusted)wordsBack=Math.max(wiped,old.length-prompt.value.length)>=20?{text:old,mark:written,now:prompt.value,undone:false}:null;wiped=0;},true);
}
