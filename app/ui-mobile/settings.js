import {ENGINES,customEngine} from '../core/index.js';
import {providers,supportsWeb,listModels,parseError,requestAnswer} from '../core/ask.js';
import {tools,widgets,sources,relocate,avatar,resettable} from '../core/phone.js';
import {fresh,backup,imported} from '../core/profiles.js';
import {ICON} from './icons.js';
import {move,gesture,BOUNCE} from './motion.js';

export function portrait(name){
  return `<svg class="portrait" aria-hidden="true" viewBox="0 0 9 9">${avatar(name).map((on,i)=>on?`<rect x="${i%7+1}" y="${1+Math.floor(i/7)}" width="1" height="1"/>`:'').join('')}</svg>`;
}
export function preferences({el,esc,host,book,current,change,theme,refresh,blocking,switches,blink,buzz,archive,close,credits,desktop}){
  const $=s=>el.querySelector(s), S=()=>current().state, P=()=>S().phone, update=p=>current().updatePhone(p);
  const ai=['aiKeys','setAiKey','clearAiKey','ai'].every(k=>typeof host[k]==='function');
  let keys={},models=[],section='',filter='',preview=null,edit=null,run=0,homeY=0,found=[];
  async function init(){if(ai) try{keys=await host.aiKeys()}catch{keys={}}}
  const ready=()=>ai && keys[P().provider]===true && !!P().model;
  async function send(provider,req){
    let r;
    try{r=await host.ai(provider,req)}catch{throw Error(parseError(0))}
    if(!(r.status>=200&&r.status<300)) throw Error(parseError(r.status,r.body));
    try{const data=JSON.parse(r.body);if(data.error) throw Error();return data}catch{throw Error('Couldn’t read that reply. Check the endpoint.')}
  }
  const button=(key,label,tail='',extra='')=>`<button class="pick" data-pref="${esc(key)}" ${extra}><span>${esc(label)}</span>${tail?`<small>${esc(tail)}</small>`:''}</button>`;
  const toggle=(key,label,on=P()[key])=>`<button class="breaker" data-pref="${key}" role="switch" aria-checked="${!!on}"><b>${esc(label)}</b><span class="sw"></span></button>`;
  const field=(id,label,value='',max=40,type='text')=>`<input id="${id}" aria-label="${label}" placeholder="${label}" type="${type}" value="${esc(value)}" maxlength="${max}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">`;
  const select=(key,label,values,selected=P()[key])=>`<label class="pick"><span>${label}</span><select data-choice="${key}" aria-label="${label}">${Object.entries(values).map(([k,v])=>`<option value="${esc(k)}" ${String(selected)===k?'selected':''}>${esc(v)}</option>`).join('')}</select></label>`;
  /** Two to four options side by side, all visible at once. */
  const seg=(key,label,values,selected=P()[key])=>`<div class="choice"><b>${esc(label)}</b><div class="seg" role="radiogroup" aria-label="${esc(label)}">${Object.entries(values).map(([k,v])=>`<button role="radio" aria-checked="${String(selected)===k}" data-pref="set:${key}:${k}">${v}</button>`).join('')}</div></div>`;
  const block=(label,html)=>`<section class="setting"><h3>${esc(label)}</h3>${html}</section>`;
  const note=t=>`<p class="fine">${esc(t)}</p>`;
  function order(key,options){
    const list=P()[key];
    return [...new Set([...list,...Object.keys(options)])].filter(k=>(k!=='pageAsk'||ready())&&!(key==='tools'&&k==='settings')).map(k=>{
      const i=list.indexOf(k);
      return `<div class="sortline">${toggle(key+':'+k,options[k],i>=0)}${i<0?'':[-1,1].map(d=>`<button data-pref="move:${key}:${i}:${d}" aria-label="Move ${options[k]} ${d<0?'up':'down'}" ${!list[i+d]?'disabled':''}>${d<0?'↑':'↓'}</button>`).join('')}</div>`;
    }).join('');
  }
  function search(){
    const s=S().settings,p=P(),engines=Object.fromEntries([...ENGINES,...s.engines].map(e=>[e.id,e.name]));
    const editor=(key,label,list)=>{
      const m=edit?.key===key?list[edit.i]:null;
      return block(label,list.map((a,i)=>`<div class="sortline">${button('edit:'+key+':'+i,a.name,a.key)}<button aria-label="Remove ${esc(a.name)}" data-pref="drop:${key}:${i}">${ICON.close}</button></div>`).join('')+
        `<div class="own">${field(key+'Name','Name',m?.name)}${field(key+'Url','Address with %s',m?.template,2048,'url')}${field(key+'Key',key==='engines'?'Keyword (optional)':'Keyword',m?.key,8)}${button('add:'+key,m?'Save changes':key==='engines'?'Add engine':'Add shortcut','+')}</div>`);
    };
    return block('Search with',select('engine','Engine',engines,s.engine)+select('privateEngine','Private tabs',{'':'Same engine',...engines}))+
      block('Suggestions',sources.map(k=>toggle('sources:'+k,k[0].toUpperCase()+k.slice(1),p.sources.includes(k))).join(''))+
      editor('shortcuts','Quick shortcuts',p.shortcuts)+editor('engines','Your engines',s.engines);
  }
  function ask(){
    const p=P(),has=keys[p.provider],custom=p.provider==='custom';
    return block('Connection',select('provider','Provider',providers)+
      note('Questions go to this provider. Keys are shared on this device. Provider fees may apply.')+
      (host.platform==='mock'?note('Demo mode. Use a made-up key.'):'')+
      `<div class="own">${custom?field('base','HTTPS base including /v1','',1024,'url'):''}${field('token',has?'Replace saved key':'API key','',4096,'password')}${button('key','Save key')}</div>`+
      (has?button('models','Load models','↓')+(models.length||p.model?select('model','Model',{'':'Choose…',...Object.fromEntries([p.model,...models].filter(Boolean).map(k=>[k,k]))}):'')+button('forget','Remove key'):''))
      +block('Answers',(supportsWeb(p.provider)?toggle('web','Search the web'):note('Answered from memory, no sources.'))+
        seg('length','Length',{brief:'Short',regular:'Regular',long:'Detailed'})+toggle('askDefault','Ask first for questions')+
        `<textarea id="instructions" aria-label="Extra instructions" placeholder="Extra instructions" maxlength="2000">${esc(p.instructions)}</textarea>`+(ready()?button('test','Test connection','→'):''));
  }
  function look(){
    const swatch=(k,name)=>`<span class="swatch ${k}"><i></i><i></i></span>${name}`;
    return block('Colour',seg('theme','Theme',{dark:'Dark',light:'Light',system:desktop?'System':'Like iPhone'},S().settings.theme)+seg('variant','Finish',{ink:swatch('ink','Black'),paper:swatch('paper','Paper'),contrast:swatch('contrast','Contrast')}))+
      block('Reading',seg('size','Text size',{16:'<span style="font-size:15px">Aa</span>',18:'<span style="font-size:19px">Aa</span>',20:'<span style="font-size:24px">Aa</span>'}))+
      block('Feel',toggle('dots','Dot field')+toggle('reduced','Reduce motion')+(desktop?'':toggle('haptics','Haptics'))+toggle('jokes','Jokes')+(P().jokes?note('Found so far · '+(P().found.join(', ')||'None yet')):''));
  }
  const startPage=()=>block('Greeting',`<div class="own">${field('greeting','What should it call you?',P().greeting,24)}</div>`)+block('Widgets',note('Switch them on and set the order. Drag them around with the Edit button on the start page.')+order('widgets',widgets));
  const toolMenu=()=>block('Shown in Tools',note('Settings always stays.')+order('tools',tools));
  const guide=()=>[['The bar',[['Swipe it sideways','next or previous tab'],['Swipe it up','all your tabs'],['Hold it','quick menu: keep holding, slide, let go'],['Tap the address','search, sums, settings and games']]],
    ['Tabs',[['Swipe a card away','closes it, with Undo'],['Tap the moon','puts a tab to sleep']]],
    ['Start page',[['Hold a pin','rename it or change its icon'],['Drag a pin','move it, or drop it to unplug']]],
    ['Settings',[['Swipe from the left edge','goes back one step']]]].map(([name,rows])=>block(name,rows.map(([a,b])=>`<div class="tip"><b>${a}</b><span>${b}</span></div>`).join(''))).join('');
  function privacy(){
    const s=S();
    const rules=[['sites','reset','Breakers'],['timers','unfuse','Fuse'],['zaps','unzap','Zaps']].map(([key,act,label])=>Object.keys(s[key]).map(h=>`<button class="pick" data-${act}="${esc(h)}"><span>${esc(h)}</span><small>Reset ${label}</small></button>`).join('')).join('');
    return block('On this device',(!desktop&&host.unlock?toggle('lock','App lock · Face ID',book().lock):'')+toggle('https','Upgrade typed HTTP to HTTPS')+toggle('strip','Strip tracking from links')+toggle('history','Keep history'))+
      block('Clear history',['Last hour','Today','Everything'].map((t,i)=>button('clear:'+i,t)).join('')+(host.clearSiteData?button('wipe','Clear site data','All profiles'):''))+
      block('What new sites may use',switches(s.settings.defaults,'data-usual="1" data-fuse')+(blink?note('For regular tabs, ad changes apply at next launch.'):''))
      +(rules?block('Site exceptions',rules):'')+
      (Object.keys(P().rewire).length?block('Rewired sites',Object.keys(P().rewire).map((h,i)=>button('unwire:'+i,h,'Reset')).join('')):'');
  }
  function tabs(){
    return block('Power',`<div class="pick"><span>Awake at once</span><span class="step3"><button data-awake="-1" aria-label="Fewer">−</button><output>${S().settings.maxAwake}</output><button data-awake="1" aria-label="More">+</button></span></div>`+
      seg('days','Archive tabs left alone for',{0:'Never',1:'1 day',7:'7 days',30:'30 days'})+note('Inactive pages go to Archive in Tabs. Private pages stay put.'))+
      block('Coming and going',seg('launch','When Socket opens',{resume:'Last page',start:'Start page'})+(desktop?'':toggle('privateExit','Close private tabs when I leave')))+
      (desktop?'':block('Controls',toggle('pull','Pull to refresh')+toggle('confirm','Confirm close all')));
  }
  function profile(){
    const b=book();
    return block('Switch profile',b.list.map(({name},i)=>`<button class="pick identity" data-pref="switch:${i}" aria-current="${i===b.active}">${portrait(name)}<span>${esc(name)}</span>${i===b.active?'●':''}</button>`).join('')+note('Profiles stay on this device. Website logins and API keys are shared.'))+
      block('This profile',`<div class="own">${field('rename','Profile name',b.list[b.active].name)}${button('renameProfile','Rename')}${b.list.length>1?button('delete','Delete profile'):''}</div>`)+
      block('New profile',`<div class="own">${field('newName','New name')}${button('create','Add and switch','+')}</div>`);
  }
  function backups(){
    const s=preview?.store.state;
    return block('Export',note('Includes browsing data and notes. Private tabs and API keys stay out.')+button('export','Copy profile'))+
      (host.paste?block('Import',button('import','Preview from clipboard')+(preview?note(preview.name+' · '+s.tabs.length+' tabs · '+s.bookmarks.length+' bookmarks · '+s.history.length+' visits')+button('accept','Import as a new profile')+button('cancel','Cancel') :'')):'');
  }
  const pages={Search:search,Tabs:tabs,Privacy:privacy,Look:look,'Start page':startPage,'Tools menu':toolMenu,...(ai?{Ask:ask}:{}),Profile:profile,Backup:backups,Gestures:guide,About:()=>block('Socket',note(desktop?.about||'A small browser for iPhone.')+'<button class="pick" data-act="replay">Replay setup</button>'+button('resetall','Reset settings'))+block('Arcade credits',credits())};
  if(desktop){
    delete pages.Gestures;delete pages['Tools menu'];
    Object.assign(pages,desktop.pages);
    if(!desktop.ai)delete pages.Ask;
    if(desktop.bar)pages.Look=()=>block('Bookmarks',toggle('bar','Show bookmarks bar',desktop.bar()))+look();
  }
  const icons={Search:'find',Tabs:'swap',Privacy:'off',Look:'theme','Start page':'pin','Tools menu':'tools',Ask:'zap',Profile:'profile',Backup:'share',Gestures:'highlight',About:'library'};
  const areas=[['Browsing',['Search','Tabs','Privacy']],['Yours',['Look','Start page','Tools menu']],['More',['Ask','Backup','Gestures','About']]];
  /** What people call things when they do not know our names for them. */
  const words={Search:'google default engine keyword bang',Tabs:'sleep memory archive close launch startup homepage',Privacy:'ad block adblock ads trackers cookies javascript face id passcode lock cache sign out delete history',
    Look:'dark mode light mode theme colour color font text size animation vibration','Start page':'home widgets name greeting','Tools menu':'buttons',Ask:'ai api key chatgpt gpt claude gemini openai',Profile:'account user switch name',
    Backup:'export import restore copy transfer',Gestures:'help tips swipe how to guide shortcuts',About:'version credits reset'};
  const many=(n,what)=>n+' '+what+(n===1?'':'s');
  function summary(k){
    const p=P(),s=S().settings,on=(v,a,b)=>v?a:b;
    return {Search:()=>[...ENGINES,...s.engines].find(e=>e.id===s.engine)?.name,Tabs:()=>s.maxAwake+' awake · '+(p.days?'archive after '+p.days+(p.days===1?' day':' days'):'never archived'),
      Privacy:()=>on(s.defaults.ads,'Ads allowed','Ads blocked')+' · '+on(p.history,'history kept','no history'),
      Look:()=>({dark:'Dark',light:'Light',system:'Like iPhone'})[s.theme]+' · '+({ink:'black',paper:'paper',contrast:'contrast'})[p.variant],
      'Start page':()=>p.widgets.length+(p.widgets.length===1?' widget':' widgets'),'Tools menu':()=>p.tools.length+' tools',Ask:()=>ready()?providers[p.provider]+' · '+p.model:keys[p.provider]?'Pick a model':'Add a key to turn it on',
      Backup:()=>'Copy or restore a profile',Gestures:()=>'The swipes nobody tells you about',About:()=>'Credits and reset'}[k]?.()||'';
  }
  function find(text,limit=20){
    const wanted=text.trim().toLowerCase().split(/\s+/).filter(Boolean),out=[];
    if(!wanted.length)return out;
    const fits=t=>wanted.every(w=>t.includes(w));
    if(fits('settings preferences options'))out.push({page:'Settings',label:'Settings',score:0});
    for(const [page,fn] of Object.entries(pages)){
      const name=page.toLowerCase();
      if(fits(name)||fits(name+' '+words[page]))out.push({page,label:page,score:fits(name)?1:3});
      const box=document.createElement('template');box.innerHTML=fn();
      for(const x of box.content.querySelectorAll('h3,.breaker b,.pick>span,.choice>b,[placeholder],.tip b')){
        const label=(x.placeholder||x.textContent).trim(),low=label.toLowerCase();
        if(label.length<48&&low!==name&&fits(low)&&!out.some(o=>o.page===page&&o.label===label))out.push({page,label,score:low.startsWith(wanted[0])?1.5:2});
      }
    }
    return out.sort((x,y)=>x.score-y.score).slice(0,limit);
  }
  const route=(pref,icon,name,small)=>`<button class="route" data-pref="${pref}">${icon}<span><b>${esc(name)}</b><small>${esc(small)}</small></span>${ICON.forward}</button>`;
  function menu(){
    const box=$('#sections');
    if(filter.trim()){
      found=find(filter).filter(x=>x.page!=='Settings');
      box.innerHTML=found.map((x,i)=>route('found:'+i,ICON[icons[x.page]],x.label,x.page===x.label?summary(x.page):x.page)).join('')||note('Nothing by that name. Try another word.');
      return;
    }
    const b=book(),p=P(),s=S().settings,me=b.list[b.active].name;
    const tile=(pref,icon,name,on)=>`<button class="tile" role="switch" aria-checked="${!!on}" data-pref="${pref}">${ICON[icon]}<span>${name}</span></button>`;
    box.innerHTML=`<button class="me" data-pref="page:Profile">${portrait(me)}<span><b>${esc(me)}</b><small>${b.list.length===1?'Only profile':b.list.length+' profiles'} · ${many(S().tabs.length,'tab')} · ${many(S().bookmarks.length,'bookmark')}</small></span>${ICON.forward}</button>
      <div class="tiles">${tile('set:theme:'+(document.documentElement.dataset.theme==='light'?'dark':'light'),'theme','Dark',document.documentElement.dataset.theme!=='light')}${tile('ads','breakers','Block ads',!s.defaults.ads)}${tile('history','library','History',p.history)}${host.unlock?tile('lock','unlock','App lock',b.lock):tile('jokes','note','Jokes',p.jokes)}</div>`+
      areas.map(([name,list])=>`<h3 class="area">${name}</h3>`+list.filter(k=>pages[k]).map(k=>route('page:'+k,ICON[icons[k]],k,summary(k))).join('')).join('');
  }
  function draw(reset=false){
    const y=reset?(section?0:homeY):$('.under')?.scrollTop||0;
    el.innerHTML=`<div class="title">${section?`<button class="x prev" aria-label="Back to settings" data-pref="back">${ICON.forward}</button>`:''}<h2 tabindex="-1">${section||'Settings'}</h2><button class="pill" data-act="closeSettings">Done</button></div><div class="under">${section?pages[section]():field('filter','Find a setting',filter)+'<div id="sections"></div>'}</div>`;
    if(!section) menu();
    $('.under').scrollTop=y;
  }
  /** Brings one setting into view and blinks it, so nobody has to hunt for what they asked for. */
  function point(label){
    const x=[...el.querySelectorAll('.under h3,.breaker b,.pick>span,.choice>b,[placeholder],.tip b')].find(n=>(n.placeholder||n.textContent).trim()===label);
    const row=x?.closest('.sortline,.breaker,.pick,.choice,.tip')||x;
    if(!row)return;
    row.scrollIntoView({block:'center'});
    row.classList.add('found');setTimeout(()=>row.classList.remove('found'),1600);
  }
  function go(next='',label=''){
    if(!section&&$('.under'))homeY=filter?0:$('.under').scrollTop;
    section=pages[next]?next:'';edit=null;preview=null;run++;draw(true);
    $('h2').focus({preventScroll:true});
    if(!desktop)move ($('.under'),{transform:`translateX(${section?60:-24}%)`,opacity:0},{transform:'translateX(0)',opacity:1},{duration:240,easing:'cubic-bezier(.2,.8,.2,1)'});
    if(label)point(label);
  }
  // From the left edge, like everywhere else on the phone. On the first page it closes Settings.
  gesture(el,{
    down(g){if(g.x0>26)return false},
    wants:(g,dx,dy)=>dx>6&&dx>Math.abs(dy),
    move(g){
      if(!g.claim){if(g.dx<8||g.dx<Math.abs(g.dy))return;g.claim=true}
      $('.under').style.transform=`translateX(${Math.max(0,g.dx)}px)`;
    },
    up(g){
      if(!g.claim)return;
      if(!g.cancelled&&(g.dx>90||g.vx>.5)){buzz();return section?go():close()}
      move($('.under'),{transform:`translateX(${Math.max(0,g.dx)}px)`},{transform:'translateX(0)'},BOUNCE);
    }
  });
  function status(b,msg){
    $('#status')?.remove();
    const p=document.createElement('p');p.id='status';p.role='status';p.textContent=msg;
    b.after(p);p.scrollIntoView({block:'nearest'});
  }
  el.addEventListener('input',e=>{
    if(e.target.id==='filter'){filter=e.target.value;menu()}
    if(e.target.id==='greeting'){update({greeting:e.target.value});refresh()}
    if(e.target.id==='instructions') update({instructions:e.target.value});
  });
  el.addEventListener('change',e=>{
    const k=e.target.dataset.choice,v=e.target.value;
    if(!k)return;
    if(k==='engine'||k==='theme') current().setSetting(k,v);
    else if(k==='provider'){models=[];run++;update({provider:v,model:''})}
    else update({[k]:['size','days'].includes(k)?Number(v):v});
    if(k==='days') archive();
    theme();refresh();draw();
  });
  el.addEventListener('click',async e=>{
    const b=e.target.closest('[data-pref]');if(!b||b.disabled)return;
    const [k,a,i,d]=b.dataset.pref.split(':'),p=P(),s=S().settings,store=current(),booklet=book(),provider=p.provider;
    const mine=++run;
    const say=msg=>status(b,msg);
    const confirm=label=>{
      if(b.dataset.sure)return true;
      b.dataset.sure='1';b.textContent=label;
      setTimeout(()=>{if(b.isConnected)draw()},6000);
      return false;
    };
    buzz();
    if(k==='bar'&&desktop){desktop.toggleBar();draw();return}
    if(k==='page'||k==='back')return go(a);
    if(k==='found'){const x=found[+a];return x&&go(x.page,x.page===x.label?'':x.label)}
    if(k==='set'){
      if(a==='theme')store.setSetting('theme',i);else update({[a]:['size','days'].includes(a)?Number(i):i});
      if(a==='days')archive();
      theme();refresh();draw();return;
    }
    if(k==='ads'){
      store.setSetting('defaults',{...s.defaults,ads:!s.defaults.ads});blocking();draw();
      if(blink)status($('.tiles'),'Close Socket fully and reopen it to apply.');
      return;
    }
    if(k==='resetall'){
      if(!confirm('Back to how it came? Your tabs, notes and keys stay. Tap again.'))return;
      update(Object.fromEntries(resettable.map(x=>[x,undefined])));
      store.setSetting('engine','duckduckgo');store.setSetting('theme','dark');store.setSetting('maxAwake',6);
      theme();refresh();draw();return status($('[data-pref=resetall]'),'Settings are back to how they came.');
    }
    if(k==='unwire'){
      if(!confirm('Remove site changes and note? Tap again.'))return;
      const rewire={...p.rewire};delete rewire[Object.keys(rewire)[+a]];update({rewire});draw();return;
    }
    if(k==='switch')return change(+a);
    if(k==='delete'){
      if(!confirm('Delete this profile and all its tabs? Tap again.'))return;
      return change(booklet.active===0?1:0,true);
    }
    if(k==='renameProfile'){
      const name=$('#rename').value.trim();if(!name)return say('Enter a name.');
      booklet.list[booklet.active].name=name;store.updatePhone({});
    }else if(k==='create'||k==='accept'){
      if(booklet.list.length>=32)return say('32 profiles already. Remove one first.');
      if(k==='create'&&!$('#newName').value.trim())return say('Enter a name.');
      booklet.list.push(k==='accept'?preview:fresh($('#newName').value));
      return change(booklet.list.length-1);
    }else if(k==='export'){
      try{await host.copy(backup(booklet.list[booklet.active]));b.textContent='Profile copied'}catch{say('Can’t copy right now.')}return;
    }else if(k==='import'){
      preview=null;
      try{const result=imported(await host.paste());if(mine!==run)return;preview=result}catch{}
      if(!preview){draw();return status($('[data-pref=import]'),'Copy a valid Socket backup first.')}
    }else if(k==='cancel')preview=null;
    else if(k==='edit'){
      edit={key:a,i:+i};draw();$('#'+a+'Name').focus();return;
    }else if(k==='drop'||k==='add'){
      const list=[...(a==='engines'?s.engines:p.shortcuts)];
      const index=k==='drop'?+i:edit?.key===a?edit.i:list.length;
      let next;
      if(k==='add'){
        const key=$('#'+a+'Key').value.trim();
        next=customEngine({name:$('#'+a+'Name').value,template:$('#'+a+'Url').value,key});
        if(!next)return say('Use a name and a web address with %s.');
        if((key||a==='shortcuts')&&!next.key)return say('Use 1–8 letters or numbers for the keyword.');
        if(list.length>=(a==='engines'?20:60)&&index===list.length)return say('Remove one first.');
        if([...p.shortcuts,...s.engines].some(x=>x!==list[index]&&((next.key&&x.key===next.key)||(a==='engines'&&s.engines.includes(x)&&x.id===next.id))))return say('That name or keyword is already taken.');
      }
      list.splice(index,1,...(next?[next]:[]));edit=null;
      if(a==='engines'){store.setSetting('engines',list);if(next)store.setSetting('engine',next.id)}
      else update({shortcuts:list});
    }else if(k==='clear'){
      if(!confirm('Tap again to clear these visits'))return;
      store.clearHistory([Date.now()-3600000,new Date().setHours(0,0,0,0),-Infinity][+a]);refresh();b.textContent='Cleared';return;
    }else if(k==='wipe'){
      if(!confirm('Sign out of every site? Tap again.'))return;
      b.disabled=true;
      try{const r=await host.clearSiteData();say(r.restart?'Quit and reopen Socket to finish clearing.':'Site data cleared.')}catch{say('Couldn’t clear site data.')}
      b.disabled=false;return;
    }else if(k==='lock'){
      try{if(!await host.unlock('Change Socket app lock'))return say('Authentication cancelled.')}catch{return say('Couldn’t authenticate.')}
      booklet.lock=!booklet.lock;update({});
    }else if(['key','models','test','forget'].includes(k)){
      b.disabled=true;
      try{
        if(k==='key'){
          const token=$('#token');if(!token.value.trim())return say('Enter your API key.');
          let base;
          if(provider==='custom'){
            try{
              const u=new URL($('#base').value);
              if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash)throw Error();
              base=u.href.replace(/\/+$/,'');
            }catch{return say('Use an HTTPS base without credentials or a query.')}
          }
          const save=provider==='custom'?host.setAiKey(provider,token.value.trim(),base):host.setAiKey(provider,token.value.trim());
          token.value='';await save;keys[provider]=true;models=[];
          if(store.state.phone.provider===provider) store.updatePhone({model:''});
        }
        if(k==='forget'){await host.clearAiKey(provider);delete keys[provider];models=[];store.updatePhone({model:''})}
        if(k==='models'){
          say('Loading models…');
          const ids=listModels(provider,await send(provider,listModels(provider)));
          if(mine!==run||!b.isConnected)return;
          if(!ids.length)return say('No models available for this key.');
          models=ids;
          if(!ids.includes(p.model))update({model:''});
        }
        if(k==='test'){
          say('Waiting for a reply…');
          const reply=await requestAnswer(send,provider,{...p,question:'Reply with OK.'},()=>mine===run);
          if(reply)return say(reply.error||'Connected. Your model replied.');
          return;
        }
        if(b.isConnected){draw();status($('[data-pref='+ (k==='models'?'models':'key')+']'),k==='models'?models.length+' models loaded.':k==='key'?'Key saved. Load models to continue.':'Key removed.')}
      }catch(err){if($('#token'))$('#token').value='';say(k==='key'||k==='forget'?'Couldn’t update the key.':err.message)}
      finally{b.disabled=false}
      return;
    }else if(k==='move')update({[a]:relocate(p[a],+i,+i+ +d)});
    else if(a){
      const next=p[k].includes(a)?p[k].filter(x=>x!==a):[...p[k],a];
      update({[k]:next});
    }else if(typeof p[k]==='boolean')update({[k]:!p[k]});
    theme();refresh();draw();
  });
  return {init,ready,send,draw,find,open(page='',label=''){filter='';models=[];homeY=0;section='';el.innerHTML='';go(page,label&&label!==page?label:'')}};
}
