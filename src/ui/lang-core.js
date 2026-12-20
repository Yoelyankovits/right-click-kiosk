// Yiddish <-> English switch for a whole page (same way the BB Labels office does it):
// the page is written in Yiddish; when English is chosen, every text on the screen is looked up in DICT and replaced.
// Usage: installLang(DICT, { key: 'bbLang', button: el => ... })
export function langScript(dict, opts = {}) {
  return `(function(){
var D=${JSON.stringify(dict)};var KEY=${JSON.stringify(opts.key || 'bbLang')};
var HE=/[\\u05d0-\\u05ea]/,LET=/[\\u05d0-\\u05ea\\u05f0-\\u05f4\\ufb1d-\\ufb4f]/;
var LANG='yi';try{LANG=localStorage.getItem(KEY)||'yi'}catch(e){}
var KEYS=Object.keys(D).filter(function(k){return k.length>1}).sort(function(a,b){return b.length-a.length});
function norm(s){return s.replace(/\\s+/g,' ').trim()}
function sub(t){var out=t;for(var j=0;j<KEYS.length;j++){if(!HE.test(out))break;var k=KEYS[j],i=0,res='';while(true){var at=out.indexOf(k,i);if(at<0){res+=out.slice(i);break}var b=out[at-1],a=out[at+k.length];if((b&&LET.test(b))||(a&&LET.test(a))){res+=out.slice(i,at+1);i=at+1;continue}res+=out.slice(i,at)+D[k];i=at+k.length}out=res}return out}
function tr(s){if(LANG!=='en'||s==null)return s;s=String(s);if(!HE.test(s))return s;var t=s.trim();if(!t)return s;var at=s.indexOf(t),pre=s.slice(0,at),post=s.slice(at+t.length),n=norm(t);
 if(D[n]!=null)return pre+D[n]+post;
 var m=n.match(/^(.*?)([\\s.:;,!?()]+)$/);if(m&&D[m[1]]!=null)return pre+D[m[1]]+m[2]+post;
 var nums=[],k=n.replace(/(?:CA\\$|\\$)?\\d[\\d,]*(?:\\.\\d+)?%?/g,function(x){nums.push(x);return '#'});if(nums.length&&D[k]!=null){var i=0;return pre+D[k].replace(/#/g,function(){return nums[i++]||''})+post}
 return pre+sub(n)+post}
var SKIP='TEXTAREA,SCRIPT,STYLE,[data-notr],[contenteditable]';
function node(r){if(LANG!=='en'||!r)return;if(r.nodeType===3){var p=r.parentElement;if(p&&!p.closest(SKIP)){var v=tr(r.nodeValue);if(v!==r.nodeValue)r.nodeValue=v}return}if(r.nodeType!==1||(r.closest&&r.closest(SKIP)))return;
 var els=[r].concat([].slice.call(r.querySelectorAll('[placeholder],[title],[aria-label]')));els.forEach(function(e){['placeholder','title','aria-label'].forEach(function(a){var v=e.getAttribute&&e.getAttribute(a);if(v&&HE.test(v))e.setAttribute(a,tr(v))})});
 if(r.tagName==='OPTION'||r.querySelector){var w=document.createTreeWalker(r,4);var x;while((x=w.nextNode())){var q=x.parentElement;if(q&&!q.closest(SKIP)){var y=tr(x.nodeValue);if(y!==x.nodeValue)x.nodeValue=y}}}}
window.pfLang=LANG;window.pfTr=tr;
window.pfSetLang=function(l){try{localStorage.setItem(KEY,l)}catch(e){}location.reload()};
if(LANG==='en'){document.documentElement.dir='ltr';document.documentElement.lang='en';
 var go=function(){node(document.body);document.title=tr(document.title);new MutationObserver(function(ms){ms.forEach(function(m){if(m.type==='characterData')node(m.target);else m.addedNodes.forEach(node)})}).observe(document.body,{childList:true,subtree:true,characterData:true})};
 if(document.body)go();else document.addEventListener('DOMContentLoaded',go);
 var cf=window.confirm.bind(window),pr=window.prompt.bind(window),al=window.alert.bind(window);window.confirm=function(m){return cf(tr(m))};window.prompt=function(m,d){return pr(tr(m),d)};window.alert=function(m){return al(tr(m))};}
})();`;
}
