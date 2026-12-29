import {siteStyleScript,unlockScript,highlightScript,showHighlightsScript,clearHighlightsScript,scrollBrakeScript,videoScript,findScript,pageTextScript} from '../pages/index.js';
import {hostnameOf} from '../core/index.js';
import {day,tally,blockedByFocus} from '../core/phone.js';
import {ICON} from './icons.js';
import {MARK} from './art.js';
import {gesture} from './motion.js';

export function controls({$,esc,phone,host,store,openSheet,closeSheet,sheet,report,buzz,unload,chrome,land,closeTab,sync,ask,mini}){
  const S=()=>store().state,P=()=>S().phone,n=id=>store().node(id),t=id=>store().tab(id);
  const update=patch=>store().updatePhone(patch);
  const blocked=url=>blockedByFocus(P().focus,url);
  const site=id=>hostnameOf(n(id)?.url);
  const style=id=>P().rewire[site(id)]??{};
  const change=patch=>{
    const h=site();update({rewire:{...P().rewire,[h]:{...style(),...patch}}});chrome();
  };
  const evaluate=async(id,src)=>{
    const before=n(id);
    try{const r=await host.evaluate(id,src);return n(id)===before?r:null}catch{return null}
  };
  const show=(title,html,ready)=>openSheet(title,title,`<h2>${title}</h2>${html}<p role="status"></p><button class="go" data-act="closeSheet">Done</button>`,ready);
  const say=msg=>{const el=$('[role=status]',sheet);if(el)el.textContent=msg};
  const button=(id,label)=>`<button id="${id}" class="pick">${esc(label)}</button>`;
  const text=(id,label,v='')=>`<textarea id="${id}" maxlength="2000" aria-label="${label}" placeholder="${label}">${esc(v)}</textarea>`;
  const line=(id,label,v='')=>`<div class="own"><input id="${id}" aria-label="${label}" placeholder="${label}" value="${esc(v)}" maxlength="1000"></div>`;
  const remember=key=>{if(!t().private)update({week:tally(P().week,key)})};
  async function brake(id){
    const screens=style(id).brake||0;
    const r=await evaluate(id,scrollBrakeScript(screens,site(id)));
    if(r==='close')closeTab(id);
    if(r==='more'&&style(id).brake)brake(id);
  }
  function early(id){
    if(!n(id)?.url)return;
    const s=style(id);
    if(s.dark||s.css||s.size&&s.size!==100||s.font&&s.font!=='site')evaluate(id,siteStyleScript(s));
    if(s.unlock)evaluate(id,unlockScript(true));
  }
  function loaded(id){
    if(!n(id)?.url)return;
    const marks=P().highlights[n(id).url];
    if(marks)evaluate(id,showHighlightsScript(marks));
    if(style(id).brake)brake(id);
  }
  function rewire(){
    const s=style();
    show('Rewire',`<p>${esc(site())}</p>
      <label class="pick"><input id="darkPage" type="checkbox" ${s.dark?'checked':''}> Dark page</label>
      <label>Text size · <output id="pct">${s.size||100}%</output><input id="zoom" type="range" min="50" max="200" step="5" value="${s.size||100}"></label>
      <label class="pick">Typeface <select id="typeface">${['site','sans','serif','mono'].map(k=>`<option ${k===s.font?'selected':''}>${k}</option>`).join('')}</select></label>
      ${text('ownCSS','Your CSS',s.css)}${button('applyWire','Apply to this site')}${button('resetWire','Reset appearance')}`,()=>{
        $('#ownCSS').maxLength=20000;
        $('#zoom').oninput=e=>$('#pct').textContent=e.target.value+'%';
        const apply=async values=>{
          change(values);
          const r=await evaluate(t().id,siteStyleScript(values));
          if(!r)return say('Couldn’t apply these settings.');
          closeSheet();
        };
        $('#resetWire').onclick=()=>apply({size:100,dark:false,font:'site',css:''});
        $('#applyWire').onclick=()=>apply({size:+$('#zoom').value,dark:$('#darkPage').checked,font:$('#typeface').value,css:$('#ownCSS').value});
    });
  }
  async function video(options={}){
    const v=await evaluate(t().id,videoScript(options));
    if(!sheet.classList.contains('on'))return;
    if(!v?.found)return show('Video','<p>Play a video on this page first.</p>');
    show('Video',`<label>Speed · <output id="rate">${esc(v.speed)}×</output><input id="speed" type="range" min=".25" max="4" step=".25" value="${esc(v.speed)}"></label>
      ${v.duration>0?`<label>Position · ${Math.floor(v.time)} / ${Math.floor(v.duration)} s<input id="seek" type="range" max="${esc(v.duration)}" value="${esc(v.time)}"></label>`:''}
      <div class="line">${button('loop',v.loop?'Stop loop':'Loop')}${button('mute',v.muted?'Unmute':'Mute')}</div>`,()=>{
      $('#speed').oninput=e=>$('#rate').textContent=e.target.value+'×';
      $('#speed').onchange=e=>video({speed:+e.target.value});
      if($('#seek'))$('#seek').onchange=e=>video({seek:+e.target.value});
      $('#loop').onclick=()=>video({loop:!v.loop});$('#mute').onclick=()=>video({mute:!v.muted});
    });
  }
  function find(){
    mini(false);const id=t().id;
    const bar=document.createElement('div');bar.id='findbar';
    bar.innerHTML='<input aria-label="Find on page" placeholder="Find on page" maxlength="200"><output aria-live="polite"></output><button aria-label="Previous">↑</button><button aria-label="Next">↓</button><button aria-label="Done">×</button>';
    phone.append(bar);
    const input=$('input',bar),[prev,next,exit]=bar.querySelectorAll('button');
    let seq=0,timer;
    async function step(dir){
      clearTimeout(timer);const mine=++seq;
      const r=await evaluate(id,findScript(input.value,dir));
      if(mine===seq)$('output',bar).textContent=r?.count?(r.index+1)+'/'+r.count:'0';
    }
    input.oninput=()=>{clearTimeout(timer);timer=setTimeout(()=>step('first'),140)};
    input.onkeydown=e=>{if(e.key==='Enter')step('next');if(e.key==='Escape')exit.click()};
    prev.onclick=()=>step('prev');next.onclick=()=>step('next');
    exit.onclick=()=>{step('clear');bar.remove();sync()};
    closeSheet();input.focus();sync();
  }
  async function highlight(b){
    const url=n().url,r=await evaluate(t().id,highlightScript());
    if(!r?.mark?.text){b.lastChild.textContent='Select text first';return}
    update({highlights:{...P().highlights,[url]:[...P().highlights[url]||[],r.mark]}});
    b.lastChild.textContent='Marked';buzz('success');
  }
  function clear(url){
    update({highlights:{...P().highlights,[url]:[]}});
    for(const tab of S().tabs)if(n(tab.id).url===url)evaluate(tab.id,clearHighlightsScript());
  }
  function pageAsk(){
    const url=n().url;
    show('Ask this page',`<p>Send the title, address and up to 3,000 characters from ${esc(site())} to ${esc(P().provider)}?</p>${text('prompt','Your question','Summarize this page.')}${button('sendPage','Send page and question →')}`,()=>{
      $('#sendPage').onclick=async()=>{
        const q=$('#prompt').value.trim();if(!q)return say('Enter a question.');
        const r=await evaluate(t().id,pageTextScript());
        if(!r?.text||url!==n().url)return say('Couldn’t read this page.');
        const page={title:n().title,url,text:String(r.text).slice(0,3000)};
        ask(q,false,page);closeSheet();
      };
    });
  }
  function note(){
    show('Site note',`<p>${esc(site())}</p>${text('sticky','A note for this site',style().note)}${button('saveSticky','Save note')}`,()=>{
      $('#saveSticky').onclick=()=>{change({note:$('#sticky').value});closeSheet()};
    });
  }
  function sets(){
    show('Setups',line('setName','Name these tabs')+button('saveSet','Save open public pages')+
      P().setups.map((s,i)=>`<div class="sortline"><button class="pick" data-set="${i}"><span>${esc(s.name)}</span><small>${s.pages.length} tabs</small></button><button data-delete-set="${i}" aria-label="Remove setup">×</button></div>`).join(''),()=>{
      $('#saveSet').onclick=()=>{
        const name=$('#setName').value.trim(),pages=S().tabs.filter(x=>!x.private&&n(x.id).url).map(x=>n(x.id));
        if(!name||!pages.length)return say('Enter a name and open a public page first.');
        if(P().setups.length>=50)return say('Remove a setup first.');
        update({setups:[...P().setups,{name,pages}]});sets();
      };
      for(const b of sheet.querySelectorAll('[data-set]'))b.onclick=()=>{
        const pages=P().setups[+b.dataset.set].pages;
        if(pages.length+S().tabs.length>500)return say('Close some tabs first.');
        land('push',()=>{for(const m of pages){const x=store().newTab({url:m.url});store().setTitle(x.id,m.title);store().sleepTab(x.id)}});closeSheet();
      };
      for(const b of sheet.querySelectorAll('[data-delete-set]'))b.onclick=()=>{update({setups:P().setups.filter((_,i)=>i!==+b.dataset.deleteSet)});sets()};
    });
  }
  function weekly(){
    const days=Array.from({length:7},(_,i)=>P().week.find(d=>d.day===day()-6+i)||{seconds:0,slept:0,cleaned:0});
    const sum=k=>days.reduce((a,b)=>a+b[k],0),max=Math.max(...days.map(d=>d.seconds),1);
    show('Last seven days',`<p>Time on fused sites</p><div class="power">${days.map((d,i)=>`<div><b>${Math.round(d.seconds/60)}m</b><i style="height:${2+92*d.seconds/max}px"></i>${new Date(Date.now()-(6-i)*864e5).toLocaleDateString('en',{weekday:'short'})}</div>`).join('')}</div>
      <div class="pick">Minutes on fused sites <b>${Math.round(sum('seconds')/60)}</b></div><div class="pick">Links cleaned <b>${sum('cleaned')}</b></div><div class="pick">Tabs put to sleep <b>${sum('slept')}</b></div>`);
  }
  function focus(){
    const f=P().focus,active=f.until>Date.now(),time=new Date(active?f.until:Date.now()+3600000);
    show('Unplug',active?`<p>Off until ${time.toLocaleTimeString()} · ${esc(f.hosts.join(', '))}</p>${button('early','Hold to reconnect')}`:
      `${text('blockedSites','Sites, one per line',f.hosts.join('\n')||site())}<label class="pick">Until <input id="until" type="time" value="${time.toTimeString().slice(0,5)}"></label><button id="unplug">${ICON.pin}Pull right to unplug${MARK}</button>`,()=>{
      const end=()=>{update({focus:{...f,until:0}});land('pop',()=>{});closeSheet()};
      if(active){
        const b=$('#early');let timer;
        const start=()=>{clearTimeout(timer);b.classList.add('pressing');timer=setTimeout(()=>{if(b.isConnected&&sheet.classList.contains('on'))end()},1500)};
        const cancel=()=>{clearTimeout(timer);b.classList.remove('pressing')};
        b.onpointerdown=start;b.onpointerup=b.onpointercancel=b.onpointerleave=b.onkeyup=cancel;
        b.onkeydown=e=>{if(!e.repeat&&['Enter',' '].includes(e.key))start()};
        return;
      }
      const b=$('#unplug');
      function begin(){
        const hosts=$('#blockedSites').value.split(/[\s,]+/).filter(Boolean).map(h=>hostnameOf(/^https?:/i.test(h)?h:'https://'+h).replace(/^www\./,''));
        const [hour,min]=$('#until').value.split(':').map(Number);
        if(!hosts.length||hosts.includes('')||!Number.isFinite(min))return say('Choose sites and a time.');
        const until=new Date();until.setHours(hour,min,0,0);if(+until<=Date.now())until.setDate(until.getDate()+1);
        update({focus:{hosts,until:+until}});buzz('medium');
        for(const x of S().tabs)if(blocked(n(x.id).url))unload(x.id);
        land('pop',()=>{});closeSheet();
      }
      b.onclick=e=>{if(!e.detail)begin()};
      gesture(b,{down(){},move(g){g.claim=true;$('svg',b).style.translate=Math.min(125,Math.max(0,g.dx))+'px'},up(g){$('svg',b).style.translate='';if(g.dx>80&&!g.cancelled)begin()}});
    });
  }
  const actions={rewire,video:()=>video(),find,highlight,pageAsk,note,focus,weekly,sets,
    unlock:async b=>{
      const on=!style().unlock,r=await evaluate(t().id,unlockScript(on));
      if(!r){b.lastChild.textContent='Unavailable';return}
      change({unlock:on});b.setAttribute('aria-pressed',on);b.lastChild.textContent=on?'Unlocked':'Unlock';
    },
    wayback:()=>{const url='https://web.archive.org/web/*/'+n().url;land('push',()=>store().newTab({url,private:t().private}));closeSheet()},
  };
  return {actions,style,early,loaded,brake,change,clear,remember,blocked,focus};
}
