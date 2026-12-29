import * as bundle from '../games/bundle.js';
import {gameId,gameState,tricks} from '../core/phone.js';
import {ICON,SLOTS} from './icons.js';
import {MARK} from './art.js';
import {RM,wait} from './motion.js';

const circuit={id:'circuit',name:'Circuit',line:'Wire the outlets in order. No repeats.',icon:ICON.pin,html:`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>
body{font:600 17px system-ui;text-align:center;color:white;background:black;margin:0}
main{margin:auto;position:relative;width:min(94vw,68vh);aspect-ratio:1;display:grid;grid-template-columns:repeat(3,1fr);gap:5%}
button{border:2px solid;border-radius:30%;font:bold 28px monospace;color:inherit;background:inherit;position:relative}
button:disabled{background:currentColor;opacity:1}
button svg{fill:var(--ink,black);width:66%}
body.light{color:black;background:white;--ink:white}
main{background:inherit}svg.wire{position:absolute;inset:0;width:100%;stroke:currentColor;stroke-width:3;fill:none}
</style><h2>Connect 1 → 9</h2><p role="status">Tap in order. A miss cuts the cord.</p><main></main><script>
const send=(type,extra)=>parent.postMessage({socketGame:1,type,...extra},'*');
let level=0,paused=false;
function round(){
 const main=document.querySelector('main'),p=document.querySelector('p'),nums=[1,2,3,4,5,6,7,8,9];
 let next=1,points='',start=0;
 main.innerHTML='<svg class="wire" viewBox="0 0 100 100"><polyline/></svg>';
 for(let i=0;i<9;i++){
   const n=nums.splice(Math.floor(Math.random()*nums.length),1)[0],b=document.createElement('button');
   b.textContent=n;b.onclick=()=>{
     if(paused)return;
     if(n!==next){level=0;p.textContent='Short circuit! Start at 1.';send('save',{state:{level}});round();return}
     if(!start)start=Date.now();
     points+=' '+(15+i%3*35)+','+(15+Math.floor(i/3)*35);
     main.querySelector('polyline').setAttribute('points',points);b.disabled=true;b.innerHTML='${SLOTS}';b.ariaLabel='Connected '+n;
     send('haptic',{kind:'light'});next++;
     p.textContent='Next · '+next;
     if(next===10){level++;p.textContent='Streak '+level+' · '+((Date.now()-start)/1000).toFixed(1)+'s · Again?';send('score',{value:level,best:level});send('save',{state:{level}});round()}
   };
   main.append(b);
 }
}
onmessage=e=>{const m=e.data;if(e.source!==parent||m?.socketGame!==1)return;
 if(m.type==='start'){document.body.classList.toggle('light',m.theme==='light');level=Number.isSafeInteger(m.state?.level)?m.state.level:0;round()}
 if(m.type==='pause'||m.type==='resume')paused=m.type==='pause'};
send('ready')</script>`};

export function entertainment({$,esc,openLayer,closeLayer,cover,uncover,store,buzz,refresh,visible}){
  const arcade=$('#arcade'),player=$('#player'),list=[...bundle.GAMES,circuit].filter(g=>gameId(g.id));
  let frame,game,paused=false,exiting=false,started=false;
  const P=()=>store().state.phone;
  const post=(type,extra)=>frame?.contentWindow?.postMessage({socketGame:1,type,...extra},'*');
  function draw(){
    arcade.innerHTML=`<div class="title"><h2>Arcade</h2><button class="pill" data-exit>Done</button></div><div class="under"><div class="marquee">${MARK}<b>Offline<br>club.</b></div>${list.map((g,i)=>`<button class="game" data-play="${esc(g.id)}"><small>${String(i+1).padStart(2,'0')}</small>${g.icon}<span><b>${esc(g.name)}</b>${esc(g.line)}</span><strong>${P().games[g.id]?.best||'→'}</strong></button>`).join('')}</div>`;
    $('[data-exit]',arcade).onclick=()=>closeLayer(arcade);
  }
  function pause(value){
    if(!frame)return;
    paused=value;post(value?'pause':'resume');frame.inert=value;
    $('#pauseGame').textContent=value?'Resume':'Pause';
    player.classList.toggle('paused',value);
  }
  async function exit(){
    if(!frame||exiting)return;
    exiting=true;post('pause');await wait(90);
    frame.remove();frame=null;player.replaceChildren();player.classList.remove('on','paused');
    if(arcade.classList.contains('on'))draw();
    refresh();uncover('player');exiting=false;
  }
  async function play(id){
    const g=list.find(g=>g.id===id);
    if(!g||frame)return;
    await cover('player');if(frame)return;
    game=g;started=false;paused=false;
    if(!store().tab().private)store().updatePhone({lastGame:id});
    player.innerHTML=`<header><button id="exitGame">Exit</button><b>${esc(g.name)}</b><button id="pauseGame">Pause</button></header>`;
    $('#exitGame').onclick=exit;$('#pauseGame').onclick=()=>pause(!paused);
    frame=document.createElement('iframe');frame.title=g.name;frame.setAttribute('sandbox','allow-scripts');
    frame.srcdoc=g.html;player.classList.add('on');player.append(frame);
  }
  addEventListener('message',e=>{
    const m=e.data;
    if(!frame||e.source!==frame.contentWindow||!m||m.socketGame!==1||typeof m.type!=='string')return;
    const id=game.id,entry={...P().games[id]};
    if(m.type==='ready'&&!started){
      started=true;post('start',{theme:document.documentElement.dataset.theme,state:entry.state??null,reducedMotion:RM});
      if(paused||document.hidden)post('pause');
    }
    if(m.type==='exit')exit();
    if(m.type==='haptic'&&['success','medium','light'].includes(m.kind)&&!paused)buzz(m.kind);
    if(store().tab().private)return;
    if(m.type==='save'){
      entry.state=gameState(m.state);if(entry.state===undefined)return;
    }else if(m.type==='score'&&[m.value,m.best].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=1e13)){
      entry.best=m.best;
    }else return;
    store().updatePhone({games:{...P().games,[id]:entry}});
  });
  $('#phone').addEventListener('click',e=>{const b=e.target.closest('[data-play]');if(b&&!b.closest('.mini-page'))play(b.dataset.play)});
  let auto=false;
  function visibility(hidden){
    if(hidden){auto=!!frame&&!paused;if(auto)pause(true)}
    else if(auto){pause(false);auto=false}
  }
  const last=()=>list.find(g=>g.id===P().lastGame)||list[0];
  const credits=()=>list.map(g=>`<p class="fine">${esc(g.name)}</p>`).join('')+`<p class="fine">${esc(String(Reflect.get(bundle,'LICENSES')||'Original games by Socket.').replace(/^#+ .*\n+/,''))}</p>`;
  return {last,play,exit,visibility,credits,open:()=>openLayer(arcade,draw),find:text=>list.find(g=>'play '+g.name.toLowerCase()===text),surprise:key=>surprise(key,$,store,visible)};
}

const mango=`<svg viewBox="0 0 60 70"><path fill="#ffbc39" stroke="#141414" d="M39 12C10 8 22 40 5 49Q-2 66 27 65C61 62 65 19 39 12Z"/><path stroke="#111" fill="#94b83b" d="M39 14Q22 -5 7 10Q17 22 39 14Z"/><path stroke="#fff" stroke-width="4" d="M48 28Q52 42 37 53"/></svg>`;
export function surprise(key,$,store,visible){
  const search=$('#search');
  if(visible()||!search.classList.contains('on')||!tricks.includes(key))return;
  if(!store().tab().private)store().updatePhone({found:[...store().state.phone.found,key]});
  const stage=document.createElement('div');stage.className='trick';stage.setAttribute('aria-label','Tap to stop');
  const screen=$('#phone');screen.append(stage);
  const effects={'barrel roll':'rotate(360deg)',flip:'rotateY(180deg)',gravity:'translateY(56%) rotate(9deg)',askew:'skewY(-10deg)',tiny:'scale(.35)',unplug:'translateX(-80%) rotate(-30deg)'};
  let anim;
  const stop=()=>{stage.remove();anim?.cancel();screen.removeEventListener('pointerdown',stop,true)};
  const fruit=key==='mango',rain=fruit||key==='sparks';
  if(rain){
    for(let i=0;i<19;i++){
      const b=document.createElement('button');b.ariaLabel=fruit?'Pop mango':'Pop spark';b.innerHTML=fruit?mango:ICON.breakers;
      b.style.left=Math.random()*84+'%';stage.append(b);
      if(!RM){
        const duration=1250+Math.random()*1800;
        b.animate(Array.from({length:36},(_,j)=>{
          const t=j/35;
          return {transform:`translate(${Math.sin(i+t*3)*17}px,${(stage.clientHeight-65)*(t<.7?(t/.7)**2:1-.22*Math.abs(Math.sin((t-.7)*14)))-65*(1-t)}px) rotate(${t*470}deg)`};
        }),{duration,delay:i*72,fill:'both'});
      }else b.style.top=Math.random()*80+'%';
      b.onclick=()=>{b.remove();if(!stage.childElementCount)stop()};
    }
    stage.onclick=e=>{if(e.target===stage)stop()};
  }else{
    if(RM||key==='blackout'){stage.classList.add('blackout');stage.innerHTML=MARK}
    else if(key==='disco')anim=search.animate([{filter:'invert(0)'},{filter:'invert(1)'},{filter:'invert(0)'}],{duration:950,iterations:4});
    else anim=search.animate([{transform:'none'},{transform:effects[key]}],{duration:key==='barrel roll'?1050:620,easing:'ease-in-out',fill:'forwards'});
    stage.onclick=stop;
  }
  setTimeout(stop,rain?5200:key==='barrel roll'?1050:3700);
}
