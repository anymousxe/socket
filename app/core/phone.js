import { SHORTCUTS, customEngine, hostnameOf, normalizeUrl, ENGINES } from './url.js';
import { providers, validModel } from './ask.js';

export const tools = {arcade:'Arcade',reader:'Reader',zap:'Zap',timer:'Fuse',link:'Clean link',bookmark:'Bookmark',pin:'Pin',share:'Share',pip:'Float video',later:'Read later',forward:'Forward / reopen',private:'Private tab',library:'Library',profile:'Profile',settings:'Settings',rewire:'Rewire',video:'Video',find:'Find',highlight:'Highlight',unlock:'Unlock',note:'Site note',wayback:'Old versions',pageAsk:'Ask page',focus:'Unplug',weekly:'Weekly',sets:'Setups'};
export const widgets = {arcade:'Arcade',clock:'Clock & date',pins:'Pins',recent:'Recent pages',meter:'Power meter',bookmarks:'Bookmarks',later:'Read later',note:'Scratch note',tasks:'To-do list',timer:'Timer & stopwatch',calc:'Calculator',coin:'Coin toss',draw:'Doodle pad'};
export const sources = ['history','bookmarks','tabs','shortcuts'];
const arr = a=>Array.isArray(a)?a:[];
export const str = (v,n=40)=>typeof v==='string'?v.slice(0,n):'';
const number=(v,max=1e13)=>Number.isSafeInteger(v)&&v>=0&&v<=max?v:0;
const subset=(v,keys,initial=keys)=>Array.isArray(v)?[...new Set(v.filter(k=>keys.includes(k)))]:[...initial];
const defaults={dots:true,reduced:false,haptics:true,jokes:true,https:false,strip:true,history:true,pull:true,confirm:true,web:true,askDefault:false,blinkNotice:false,privateExit:false};
/** Preferences "Reset settings" puts back. Notes, tasks, games and site changes are not among them. */
export const resettable=[...Object.keys(defaults).filter(k=>k!=='blinkNotice'),'tools','sources','widgets','small','variant','size','days','length','launch','greeting','privateEngine'];
export function readPhone(v={},engines=[]){
  v=v??{};
  const choice=(k,...values)=>values.includes(v[k])?v[k]:values[0];
  const bool=Object.fromEntries(Object.entries(defaults).map(([k,d])=>[k,typeof v[k]==='boolean'?v[k]:d]));
  const shortcuts=Array.isArray(v.shortcuts)?v.shortcuts:Object.entries(SHORTCUTS).map(([key,s])=>({...s,key}));
  const seen=new Set();
  const groups=arr(v.groups).slice(0,100).filter(g=>/^g\d{1,12}$/.test(str(g?.id))&&str(g.name).trim()&&!seen.has(g.id)&&seen.add(g.id)).map(g=>({id:g.id,name:str(g.name),collapsed:g.collapsed===true}));
  const timer=v.timer??{};
  return {...bool, groups, tools:subset(v.tools,Object.keys(tools)), sources:subset(v.sources,sources),
    widgets:subset(v.widgets,Object.keys(widgets),['clock','pins','meter','recent']),small:subset(v.small,Object.keys(widgets),[]),
    privateEngine:choice('privateEngine','',...[...ENGINES,...engines].map(e=>e.id)),
    shortcuts:[...new Map(shortcuts.slice(0,60).map(customEngine).filter(e=>e?.key).map(e=>[e.key,e])).values()],
    variant:choice('variant','ink','paper','contrast'),size:choice('size',16,18,20),days:choice('days',0,1,7,30),
    launch:choice('launch','resume','start'),greeting:str(v.greeting,24),
    provider:choice('provider',...Object.keys(providers)),model:validModel(v.model)?v.model:'',length:choice('length','brief','regular','long'),
    instructions:str(v.instructions,2000),note:str(v.note,8000),calc:str(v.calc,200),coin:choice('coin','','Heads','Tails'),
    tasks:arr(v.tasks).slice(0,150).filter(t=>str(t?.text,200).trim()).map(t=>({text:str(t.text,200),done:t.done===true})),
    pixels:[...new Set(arr(v.pixels).filter(i=>Number.isInteger(i)&&i>=0&&i<576))],
    timer:{start:number(timer.start),elapsed:number(timer.elapsed),duration:number(timer.duration,86400000)},
    ...readExtras(v),
    found:subset(v.found,tricks,[]),lastGame:gameId(v.lastGame)?v.lastGame:'',
    games:readGames(v.games),
    stripped:number(v.stripped),
  };
}
export function marks(value,kind){
  const out=[],seen=new Set();
  for(const m of arr(value)){
    const url=normalizeUrl(m?.url);
    if(m?.private||!url||seen.has(url)) continue;
    seen.add(url);
    const mark={url,title:str(m.title,500)};
    if(kind!=='archive'&&str(m.folder).trim()) mark.folder=str(m.folder).trim();
    if(kind==='pins'&&m.icon==='art') mark.icon='art';
    if(kind==='later'&&m.done===true) mark.done=true;
    out.push(mark);
    if(out.length>=1000) break;
  }
  return out;
}
export function relocate(items,from,to){
  const copy=items.slice();
  if(from>=0&&from<copy.length&&to>=0&&to<copy.length) copy.splice(to,0,...copy.splice(from,1));
  return copy;
}
export function avatar(seed){
  let n=17;
  for(const c of seed) n=Math.imul(n^c.charCodeAt(0),16777619);
  return Array.from({length:7},(_,y)=>Array.from({length:7},(_,x)=>(n>>>(y*4+Math.min(x,6-x)))&1)).flat();
}

export const tricks=['mango','barrel roll','gravity','blackout','flip','disco','askew','unplug','sparks','tiny'];
export const gameId=s=>typeof s==='string'&&/^[\w-]{1,64}$/.test(s)&&!(s in Object.prototype);
export function gameState(state){
  try{
    const json=JSON.stringify(state);
    if(new TextEncoder().encode(json).length<=20480) return JSON.parse(json);
  }catch{}
  return undefined;
}
function readGames(input){
  const out={};
  if(input && typeof input==='object') for(const [id,g] of Object.entries(input).slice(0,64)){
    if(gameId(id)&&g&&typeof g==='object') out[id]={best:number(g.best),state:gameState(g.state)};
  }
  return out;
}

function readExtras(v){
  const sites={},highlights={};
  for(const [h,x] of Object.entries(v.rewire??{}).slice(0,500)){
    if(!h||hostnameOf('https://'+h)!==h||h in Object.prototype||!x||typeof x!=='object') continue;
    const style={dark:x.dark===true,size:Number.isInteger(x.size)&&x.size>=50&&x.size<=200?x.size:100,
      font:['sans','mono','serif'].includes(x.font)?x.font:'site',css:str(x.css,20000),
      unlock:x.unlock===true,brake:number(x.brake,500),note:str(x.note,2000)};
    if(style.dark||style.size!==100||style.font!=='site'||style.css||style.unlock||style.brake||style.note.trim())sites[h]=style;
  }
  for(const [key,items] of Object.entries(v.highlights??{}).slice(0,500)){
    const url=normalizeUrl(key);if(!url)continue;
    const list=arr(items).slice(0,200).filter(m=>str(m?.text,1000)).map(m=>({text:str(m.text,1000),before:str(m.before),after:str(m.after)}));
    if(list.length)highlights[url]=list;
  }
  const setupPages=pages=>arr(pages).filter(m=>!m?.private&&normalizeUrl(m?.url)).slice(0,500).map(m=>({url:normalizeUrl(m.url),title:str(m.title,500)}));
  const setups=arr(v.setups).slice(0,50).filter(x=>str(x?.name).trim()).map(x=>({name:str(x.name),pages:setupPages(x.pages)})).filter(x=>x.pages.length);
  const focus={until:number(v.focus?.until),hosts:arr(v.focus?.hosts).slice(0,100).filter(h=>typeof h==='string'&&h&&hostnameOf('https://'+h)===h)};
  const week=arr(v.week).filter(d=>Number.isInteger(d?.day)&&d.day>0&&d.day<=day()).slice(-7).map(d=>({day:d.day,seconds:number(d.seconds,86400),slept:number(d.slept),cleaned:number(d.cleaned)}));
  return {rewire:sites,highlights,setups,week,focus};
}
export function day(time=Date.now()){
  return Math.floor((time-new Date(time).getTimezoneOffset()*60000)/86400000);
}
export function tally(week,key){
  const today=day(),next=week.filter(d=>d.day>today-7);
  if(next.at(-1)?.day!==today)next.push({day:today,seconds:0,slept:0,cleaned:0});
  const d=next.at(-1);
  next[next.length-1]={...d,[key]:d[key]+1};
  return next;
}
export function blockedByFocus(focus,url,now=Date.now()){
  const h=hostnameOf(url);
  return focus.until>now&&focus.hosts.some(x=>h===x||h.endsWith('.'+x));
}
