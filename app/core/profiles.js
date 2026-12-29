import {createStore} from './store.js';
import {str} from './phone.js';
const nameOf = s=>str(s).trim() || 'Personal';
function counters(v){
  if(!v||typeof v!=='object') return {};
  return Object.fromEntries(Object.entries(v).filter(([k,n])=>/^[\w.:[\]-]{1,255}$/.test(k)&&Number.isFinite(n)&&n>=0&&n<=1e7));
}
export function desktopPrefs(v){
  const bounded=(key,min,max,initial)=>Number.isFinite(v?.[key])?Math.min(max,Math.max(min,v[key])):initial;
  return {side:bounded('side',200,420,272),ratio:bounded('ratio',.1,.9,.5),rail:v?.rail===true,chain:v?.chain===true,clock:v?.clock===true,bar:v?.bar===true};
}
export function desktopProfiles(json,legacy,fuse){
  const book=profiles(json);
  let old;
  try{old=JSON.parse(json)}catch{}
  if(old?.version!==2){
    try{book.list[0].desktop=desktopPrefs(JSON.parse(legacy))}catch{}
    try{const burn=JSON.parse(fuse);if(burn?.day===new Date().toDateString())book.list[0].burn=profile({burn}).burn}catch{}
  }
  return book;
}
function profile(v){
  const burn=v?.burn;
  return {desktop:desktopPrefs(v?.desktop),name:nameOf(v?.name),store:createStore(JSON.stringify(v?.data)),burn:{day:str(burn?.day,20),used:counters(burn?.used),extra:counters(burn?.extra)}};
}
export function profiles(json){
  let saved;
  try{saved=JSON.parse(json)}catch{}
  const list=saved?.version===2&&Array.isArray(saved.profiles)?saved.profiles.slice(0,32).map(profile):[];
  if(!list.length) list.push(profile({data:saved,burn:saved?.burn}));
  return {list,active:Number.isInteger(saved?.active)&&list[saved.active]?saved.active:0,lock:saved?.lock===true};
}
export function serializeProfiles({list,active,lock}){
  return JSON.stringify({version:2,active,lock,profiles:list.map(({name,store,burn,desktop})=>({name,burn,desktop,data:JSON.parse(store.serialize())}))});
}
export function backup({name,store,desktop}){
  return JSON.stringify({socketProfile:2,name,desktop,data:JSON.parse(store.serialize())});
}
export function imported(text){
  try{
    if(typeof text!=='string'||text.length>16*1024*1024) return null;
    const v=JSON.parse(text);
    if(v?.socketProfile!==2||!Array.isArray(v.data?.tabs)||!v.data.nodes) return null;
    const p=profile(v);
    p.store.updatePhone({askDefault:false});
    p.store.setSetting('setupDone',true);
    return p;
  }catch{return null}
}
export function fresh(name){
  const p=profile({name});
  p.store.setSetting('setupDone',true);
  return p;
}
