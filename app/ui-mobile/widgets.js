import {widgets,relocate} from '../core/phone.js';
import {calc,hostnameOf} from '../core/index.js';
import {MARK,art,Field} from './art.js';
import {ICON,SLOTS} from './icons.js';
import {gesture,swallowClick,move} from './motion.js';

const jokes=['ouu, you freaky?','bro is sussy','incogni-toes.','the tabs saw nothing.','stealth mode, allegedly.','shhh. the pixels are asleep.','new tab, who dis?','the plot thickens.','nothing to see here, chief.','quiet kid arc.','gone when you unplug.','undercover side quest.','no crumbs today.','detective mode: off.','a very normal tab.'];
let last=-1;
export function workspace({page,$,esc,store,buzz,library,profile,profileButton,settings,games,blink,pic,editMark,report,desktop}){
  const S=()=>store().state,P=()=>S().phone,update=p=>store().updatePhone(p);
  let editing=false,pokes=0;
  const lines=new WeakMap();
  function privateLine(){
    const t=store().tab();
    if(!lines.has(t)){
      let line='';
      if(blink&&!P().blinkNotice){line="Private tabs use Apple's engine for now";update({blinkNotice:true})}
      else if(P().jokes&&Math.random()<.25){
        last=(last+1+Math.floor(Math.random()*(jokes.length-1)))%jokes.length;line=jokes[last];
      }
      lines.set(t,line);
    }
    return lines.get(t);
  }
  const cmd=(key,label,aria=label)=>`<button data-widget="${esc(key)}" aria-label="${esc(aria)}">${label}</button>`;
  const site=url=>hostnameOf(url).replace(/^www\./,'');
  const label=m=>m.title||site(m.url);
  function pins(still){
    const list=S().pins;
    const groups=[...new Set(list.map(m=>m.folder||''))];
    if(!groups.length)groups.push('');
    return groups.map(folder=>`${folder?`<h4>${esc(folder)}</h4>`:''}<div class="pins">${list.map((p,i)=>(p.folder||'')!==folder?'':`<button class="pin" data-index="${i}" data-go="${esc(p.url)}" aria-label="${esc(label(p))}"><i>${p.icon==='art'?`<img src="${esc(art(site(p.url)))}" alt="">`:esc(site(p.url)[0]?.toUpperCase())}</i><span>${esc(p.title||site(p.url).split('.')[0])}</span></button>`).join('')}${!folder?Array.from({length:Math.max(0,4-list.length)},()=>`<button class="pin vacant" data-act="vacant" aria-label="Empty outlet"><i>${SLOTS}</i></button>`).join(''):''}</div>`).join('');
  }
  function content(k,still){
    const p=P(),h=new Date().getHours();
    if(k==='clock')return `<h2><small data-date></small>${h===3&&p.jokes?'Sleep is calling.':(name=>h<5?'Up late'+name+'?':(h<12?'Morning':h<18?'Afternoon':'Evening')+name+'.')(p.greeting.trim()?', '+esc(p.greeting.trim()):'')}</h2>`;
    if(k==='pins')return pins(still);
    if(k==='meter')return `<div class="meter"><i>${Array.from({length:19},(_,i)=>`<s class="${i<Math.min(19,p.stripped)?'lit':''}"></s>`).join('')}</i><span>${p.stripped} links cleaned</span><span>${S().tabs.filter(t=>t.asleep&&store().node(t.id).url).length} asleep</span></div>`;
    if(['later','bookmarks','recent'].includes(k)){
      const key=k==='recent'?'history':k;
      const data=key==='later'?S().later.filter(m=>!m.done):S()[key];
      const list=[...new Map(data.map(m=>[m.url,m])).values()].slice(0,6);
      return cmd('library:'+key,widgets[k]+(key==='later'?' · '+data.length:'')+' ↗')+
        (list.length?`<div class="leftoff">${list.map(m=>`<button data-go="${esc(m.url)}"><img src="${esc(pic(m.url))}" alt=""><span>${esc(label(m))}</span></button>`).join('')}</div>`:'<p>Nothing here yet.</p>');
    }
    if(k==='note')return `<h4>Scratch note</h4><textarea aria-label="Scratch note" id="note" maxlength="8000" placeholder="Write here…">${esc(p.note)}</textarea>`;
    if(k==='tasks')return `<h4>To do</h4>${p.tasks.map((t,i)=>`<div class="line">${cmd('task:'+i,(t.done?'● <s>':'○ ')+esc(t.text)+(t.done?'</s>':''),'Toggle '+t.text)}${cmd('del:'+i,ICON.close,'Delete '+t.text)}</div>`).join('')}<div class="line"><input id="task" maxlength="200" placeholder="Add a task" aria-label="Add a task">${cmd('add','+','Add task')}</div>`;
    if(k==='timer')return `<h4>${p.timer.duration?'Timer':'Stopwatch'}</h4><output data-clock></output><div class="line">${cmd('run',p.timer.start?'Pause':'Start')}${cmd('reset','Reset')}</div><div class="line"><input id="minutes" type="number" min="0" max="1440" placeholder="Minutes" aria-label="Timer minutes">${cmd('set','Set')}</div>`;
    if(k==='coin')return `<h4>Coin toss</h4>${cmd('coin',`<span class="coin">${p.coin||'Flip'}</span>`,'Flip coin')}`;
    if(k==='calc')return `<h4>Calculator</h4><input id="math" maxlength="200" value="${esc(p.calc)}" aria-label="Expression" placeholder="12 × 4"><output id="result">${calc(p.calc)??'—'}</output><div class="keys">${[...'789÷456×123-0.+','='].map(x=>cmd('math:'+x,x)).join('')}${cmd('math:C','Clear')}</div>`;
    if(k==='draw')return `<h4>Pixel pad</h4><canvas width="24" height="24" id="pixels" aria-label="Draw on a 24 by 24 pixel grid"></canvas>${cmd('erase','Clear')}`;
    if(k==='arcade'){const g=games.last();return `<h4>Arcade</h4><button data-play="${esc(g.id)}">${g.icon} ${p.lastGame?'Resume':'Play'} ${esc(g.name)}</button>${cmd('arcade','All games →')}`}
    return '';
  }
  function home(priv,still){
    const p=P(),edit=editing&&!still&&!priv;
    const field=!p.dots?'':still?`<div class="field still">${MARK}</div>`:'<canvas class="field" role="img" aria-label="Drag across the socket"></canvas>';
    if(priv)return `<div class="home">${field}<h2><small>private tab</small>Off the record.</h2><p>No history. Close it and it’s gone.</p><p>${still?'':esc(privateLine())}</p>${pins(still)}</div>`;
    const toolbar=still?'':`<div class="homeline">${cmd('profile',profileButton(),'Switch profile')}${edit?'':cmd('arcade',ICON.arcade,'Arcade')}${cmd('edit',edit?'Done':ICON.tools,edit?'Done editing':'Edit start page')}${edit?'':cmd('settings',ICON.settings,'Settings')}</div>`;
    return `<div class="home">${toolbar}${edit?'':field}<div class="desk ${edit?'editdesk':''}">${p.widgets.map((k,i)=>{
      const small=p.small.includes(k);
      return `<section data-part="${k}" class="widget w-${k} ${small?'small':''}">${edit?`<div class="handle" data-drag="${i}">⠿ ${widgets[k]}</div><div class="line">${cmd('size:'+k,small?'Wide':'Small')}${cmd('remove:'+k,ICON.close,'Remove '+widgets[k])}</div>${cmd('up:'+i,'↑','Move '+widgets[k]+' earlier')}${cmd('down:'+i,'↓','Move '+widgets[k]+' later')}`:content(k,still)}</section>`;
    }).join('')}</div>${edit?`<h3>Add a widget</h3><div class="addparts">${Object.keys(widgets).filter(k=>!p.widgets.includes(k)).map(k=>cmd('plus:'+k,'+ '+widgets[k])).join('')}</div>`:''}</div>`;
  }
  const elapsed=t=>t.elapsed+(t.start?Math.max(0,Date.now()-t.start):0);
  function tick(){
    if(!store()||store().node().url)return;
    const date=$('[data-date]',page),timer=$('[data-clock]',page);
    if(date)date.textContent=new Date().toLocaleString('en-GB',{weekday:'short',day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'});
    if(timer){
      const t=P().timer,ms=t.duration?t.duration-elapsed(t):elapsed(t);
      timer.textContent=ms<=0&&t.duration?'Time’s up':new Date(Math.min(ms,86399999)).toISOString().slice(11,19);
      if(ms<=0&&t.start&&t.duration){update({timer:{...t,start:0,elapsed:t.duration}});buzz('success');redraw()}
    }
    const c=$('#pixels',page);
    if(c&&!c.dataset.ready){c.dataset.ready='1';paint(c,P().pixels)}
  }
  if(!desktop)setInterval(tick,500);
  function redraw(priv=store().tab().private){
    const y=page.scrollTop;
    page.innerHTML=home(priv,false);page.scrollTop=y;
    const c=$('.field',page);if(c)new Field(c);tick();
  }
  page.addEventListener('input',e=>{
    if(e.target.id==='note')update({note:e.target.value});
    if(e.target.id==='math'){update({calc:e.target.value});$('#result').textContent=calc(P().calc)??'—'}
  });
  page.addEventListener('keydown',e=>{if(e.target.id==='task'&&e.key==='Enter')$('[data-widget=add]').click()});
  page.addEventListener('click',e=>{
    if(e.target.matches('canvas.field')&&P().jokes&&++pokes%7===0)report('hey. i live here.');
    const b=e.target.closest('[data-widget]');if(!b)return;
    const [k,a]=b.dataset.widget.split(':'),p=P(),w=p.widgets,t=p.timer;
    if(k==='profile')return profile();
    if(k==='settings')return settings();
    if(k==='arcade')return games.open();
    if(k==='library')return library(a);
    if(k==='edit')editing=!editing;
    if(k==='plus')update({widgets:[...w,a]});
    if(k==='remove')update({widgets:w.filter(x=>x!==a)});
    if(k==='size')update({small:p.small.includes(a)?p.small.filter(x=>x!==a):[...p.small,a]});
    if(k==='up'||k==='down')update({widgets:relocate(w,+a,+a+(k==='up'?-1:1))});
    if(k==='add'){
      const text=$('#task',page).value.trim();if(!text)return;
      update({tasks:[...p.tasks,{text,done:false}]});
    }
    if(k==='task')update({tasks:p.tasks.map((x,i)=>i===+a?{...x,done:!x.done}:x)});
    if(k==='del')update({tasks:p.tasks.filter((_,i)=>i!==+a)});
    if(k==='reset')update({timer:{}});
    if(k==='set')update({timer:{duration:Math.round(Math.max(0,Math.min(1440,+$('#minutes',page).value))*60000)}});
    if(k==='run')update({timer:{...t,elapsed:t.duration&&elapsed(t)>=t.duration?0:elapsed(t),start:t.start?0:Date.now()}});
    if(k==='erase')update({pixels:[]});
    if(k==='coin')update({coin:Math.random()<.5?'Heads':'Tails'});
    if(k==='math'){
      const input=$('#math',page);
      input.value=a==='C'?'':a==='='?String(calc(p.calc)??p.calc):(p.calc+a).slice(0,200);
      input.dispatchEvent(new Event('input',{bubbles:true}));return;
    }
    redraw();buzz();
    if(k==='coin')move($('span.coin',page),{transform:'rotateY(540deg)'},{transform:'rotateY(0)'});
  });
  function paint(c,pixels){
    const g=c.getContext('2d');g.clearRect(0,0,24,24);g.fillStyle=getComputedStyle(c).color;
    pixels.forEach(i=>g.fillRect(i%24,Math.floor(i/24),1,1));
  }
  function dot(g){
    const r=g.el.getBoundingClientRect(),x=Math.floor((g.x-r.left)*24/r.width),y=Math.floor((g.y-r.top)*24/r.height);
    if(x<0||y<0||x>=24||y>=24)return;
    const i=x+24*y;
    g.erase??=g.pixels.has(i);
    g.erase?g.pixels.delete(i):g.pixels.add(i);paint(g.el,g.pixels);
  }
  gesture(page,{
    down(g){
      g.el=g.target.closest('#pixels,.handle,.pin[data-index]');if(!g.el)return false;
      if(g.el.id==='pixels'){g.claim=true;g.pixels=new Set(P().pixels);dot(g);return}
      g.pin=g.el.matches('.pin');g.box=g.pin?g.el:g.el.parentElement;
      if(g.pin)g.timeout=setTimeout(()=>{if(!g.claim){g.menu=true;swallowClick();editMark('pins',+g.el.dataset.index)}},510);
    },
    move(g){
      if(g.menu)return;
      if(g.pixels)return dot(g);
      if(!g.claim&&Math.hypot(g.dx,g.dy)<7)return;
      if(!g.claim&&g.pin){const bin=document.createElement('div');bin.className='bin';bin.textContent='Drop to unplug';g.box.parentNode.after(bin)}
      g.claim=true;clearTimeout(g.timeout);
      g.box.style.cssText=`pointer-events:none;position:relative;z-index:2;transform:translate(${g.dx}px,${g.dy}px) scale(.95)`;
      g.over=document.elementFromPoint(g.x,g.y)?.closest(g.pin?'.pin[data-index],.bin':'[data-part]');
      if(g.y>page.getBoundingClientRect().bottom-65)page.scrollTop+=9;
      if(g.y<110)page.scrollTop-=9;
    },
    up(g){
      clearTimeout(g.timeout);
      if(g.pixels){update({pixels:[...g.pixels]});return}
      if(!g.claim)return;
      if(g.over&&!g.cancelled){
        if(!g.pin)update({widgets:relocate(P().widgets,+g.el.dataset.drag,P().widgets.indexOf(g.over.dataset.part))});
        else{
          const i=+g.el.dataset.index,list=S().pins.slice();
          if(g.over.matches('.bin')){
            const [m]=list.splice(i,1);
            report('Unpinned',()=>{const copy=S().pins.slice();copy.splice(i,0,m);store().setMarks('pins',copy);redraw()});
            store().setMarks('pins',list);
          }else{
            const j=+g.over.dataset.index;list[i]={...list[i],folder:list[j].folder};
            store().setMarks('pins',relocate(list,i,j));
          }
        }
      }
      redraw();
    }
  });
  return {home,tick,redraw,reset(){editing=false;pokes=0}};
}
