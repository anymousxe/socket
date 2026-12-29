
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path');
const out=path.join(app.getPath('temp'),'socket-desktop-shots');
fs.mkdirSync(out,{recursive:true});
const scale=Number(process.argv[3])||1;
app.commandLine.appendSwitch('force-device-scale-factor',String(scale));
app.setPath('userData',fs.mkdtempSync(path.join(app.getPath('temp'),'socket-desktop-')));
app.disableHardwareAcceleration();
const wait=n=>new Promise(r=>setTimeout(r,n));
let errors=0;
async function test(w,h){
 const preload=path.join(app.getPath('userData'),w+'.cjs');
 fs.writeFileSync(preload,`if(!localStorage.getItem('socket.mock.state')){localStorage.setItem('socket-desktop','{"side":246}');localStorage.setItem('socket.mock.state',JSON.stringify({settings:{setupDone:true,theme:'dark'},phone:{reduced:true},tabs:[{id:'t1',rootId:'n1'},{id:'t2',rootId:'n2'}],nodes:{n1:{url:''},n2:{url:'https://example.org',title:'A good read'}},pins:[{url:'https://example.com',title:'Notes',icon:'art'},{url:'https://example.net',title:'Books'}],bookmarks:[{url:'https://example.org',title:'Long walks'}],later:[{url:'https://example.net',title:'The last payphone'}]}))}`);
 const win=new BrowserWindow({width:w,height:h,enableLargerThanScreen:true,useContentSize:true,frame:false,show:false,webPreferences:{offscreen:true,preload,partition:'desktop'+w,backgroundThrottling:false}});
 const wc=win.webContents;win.setContentSize(w,h);
 wc.on('console-message',d=>{if(d.level==='error'||d.level==='warning'){console.log(w,d.level,d.message.slice(0,220),d.lineNumber);if(d.level==='error')errors++}});
 const js=code=>wc.executeJavaScript(code,true);
 const click=async(s,ms=80)=>{
   const pos=await js(`(()=>{let el=document.querySelector(${JSON.stringify(s)});if(!el)return null;el.scrollIntoView({block:'nearest'});let r=el.getBoundingClientRect();return {x:Math.floor(r.left+r.width/2),y:Math.floor(r.top+r.height/2)}})()`);
   if(!pos)throw Error(s+' missing '+await js('document.body.innerText.slice(0,350)'));
   for(const type of ['mouseMove','mouseDown','mouseUp'])wc.sendInputEvent({type,...pos,button:'left',clickCount:1});
   await wait(ms);
 };
 const key=async(keyCode,...modifiers)=>{for(const type of ['keyDown','keyUp'])wc.sendInputEvent({type,keyCode,modifiers});await wait(90)};
 const shot=async(name)=>{
   await wait(90);const img=await wc.capturePage();if(img.getSize().width!==w||img.getSize().height!==h)throw Error('Bad capture size '+JSON.stringify(img.getSize()));
   fs.writeFileSync(path.join(out,w+'-'+name+'.png'),img.toPNG());
   fs.writeFileSync(path.join(out,w+'-'+name+'-small.png'),img.resize({width:Math.min(w,680)}).toPNG());
 };
 wc.on('will-navigate',e=>e.preventDefault());wc.on('paint',()=>{});await win.loadFile(path.resolve(__dirname,'../dist/desktop.html'));await wait(250);
 if(await js('innerHeight')!==h||scale!==1){
   wc.enableDeviceEmulation({screenPosition:'desktop',screenSize:{width:w,height:h},viewSize:{width:w,height:h},deviceScaleFactor:scale,scale:1});
   await wait(120);
 }
 console.log(w,await js('[innerWidth,innerHeight,document.body.innerText.slice(0,110)]'));
 if(scale!==1){
   console.log('DPR',await js('devicePixelRatio'));if(await js('devicePixelRatio')!==scale)throw Error('DPR mismatch');
   await click('[title^="Settings"]');await click('[data-page=Look]');
   if(!await js('!!document.querySelector("[data-pref=bar]")'))throw Error('Scaled controls');
   await wait(100);fs.writeFileSync(path.join(out,w+'-scale-'+scale+'.png'),(await wc.capturePage()).toPNG());win.destroy();return;
 }
 await shot('home');
 await click('[title^="Settings"]');await shot('settings');
 await click('[data-page=Look]');await click('[data-pref="set:theme:light"]');await shot('look');
 if(!await js("document.documentElement.dataset.theme==='light'"))throw Error('theme');
 await click('[data-act=closeSettings]');await shot('light');
 await key('k','control');await wc.insertText('archive');await shot('command');await key('Enter');
 await shot('archive');await key('Escape');
 await click('[title=Library]');await shot('library');
 if(w===720){
   await js(`{
     const original=HTMLInputElement.prototype.click;
     HTMLInputElement.prototype.click=function(){
       if(this.type!=='file')return original.call(this);
       const transfer=new DataTransfer();
       transfer.items.add(new File(['<dl><dt><h3>Field notes</h3><dl><dt><a href="https://example.org/leaf">&lt;script&gt;Leaf&lt;/script&gt;</a><dt><a href="javascript:alert(1)">Danger</a></dl></dl>'],'links.html'));
       this.files=transfer.files;this.onchange();HTMLInputElement.prototype.click=original;
     };true;
   }`);
   await click('.entries>.pick:nth-child(2)',200);
   if(!await js('document.querySelector(".entries").innerText.toLowerCase().includes("field notes")&&!document.querySelector(".entries").innerText.includes("Danger")&&!document.querySelector(".entries script")'))throw Error('bookmark import');
   await shot('import');
 }await click('#dock [title^=Close]');
 await click('[aria-label="Edit start page"]');await shot('edit');await click('[aria-label="Done editing"]');
 await click('[aria-label="Arcade"]');await shot('arcade');await click('.game',350);await key('Right');await shot('game');
 if(!await js("!!document.querySelector('#player iframe')"))throw Error('game');
 await click('#exitGame',170);await click('[data-exit]');
 await click('.pin[data-index="0"]',720);await key('=','control');await shot('page');
 await click('[title=Tools]');await shot('tools');await key('Escape');
 await key('f','control');await wc.insertText('the');await shot('find');
 if(w===1280){
   await key('Escape');await click('[title^="Settings"]');
   for(const page of ['Tabs','Privacy','Start page','Passwords','Profile','Backup','Keys','Updates','About','Ask']){
     await click('[data-page="'+page+'"]');await shot(page);
   }
   await click('#token');await wc.insertText('demo');await click('[data-pref=key]');await click('[data-pref=models]',1100);await js('document.querySelector("[data-choice=model]").focus()');await key('Down');await shot('models');
   await click('[data-act=closeSettings]');await key('k','control');await wc.insertText('ask');await key('Enter');
   await click('#dock textarea');await wc.insertText('Why?');await key('Enter');await wait(1800);await shot('answer');if(!await js('!!document.querySelector(".reply p:not(.waiting)")'))throw Error('Ask reply missing');
 }
 if(w===1280){
   await click('[title^="Settings"]');await click('[data-page=Profile]');await click('#newName');await wc.insertText('Studio');await click('[data-pref=create]',800);
   if(!await js('!!document.querySelector("[data-name=Studio]")'))throw Error('profile switch failed');
   await shot('studio');
   await click('[title^="Settings"]');await click('[data-page=Profile]');await click('[data-pref="switch:0"]',600);
   if(!await js('!!document.querySelector("[data-name=Personal]")'))throw Error('profile return failed');
 }
 win.destroy();
}
app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
 for(const [w,h] of [[720,480],[1280,800],[1920,1080]])if(!process.argv[2]||Number(process.argv[2])===w)await test(w,h);
 console.log('Console errors',errors);app.exit(errors?1:0);
}).catch(e=>{console.error(e);app.exit(1)});
