
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path');
const out=path.join(process.env.LOCALAPPDATA,'Temp','socket-desktop-shots');
fs.mkdirSync(out,{recursive:true});
app.commandLine.appendSwitch('force-device-scale-factor','1');
app.setPath('userData',fs.mkdtempSync(path.join(app.getPath('temp'),'socket-desktop-')));
app.disableHardwareAcceleration();
const wait=n=>new Promise(r=>setTimeout(r,n));
let errors=0;
async function test(w,h){
 const preload=path.join(app.getPath('userData'),w+'.cjs');
 fs.writeFileSync(preload,`localStorage.setItem('socket-desktop','{"side":246}');localStorage.setItem('socket.mock.state',JSON.stringify({settings:{setupDone:true,theme:'dark'},phone:{reduced:true},tabs:[{id:'t1',rootId:'n1'},{id:'t2',rootId:'n2'}],nodes:{n1:{url:''},n2:{url:'https://example.org',title:'A good read'}},pins:[{url:'https://example.com',title:'Notes',icon:'art'},{url:'https://example.net',title:'Books'}],bookmarks:[{url:'https://example.org',title:'Long walks'}],later:[{url:'https://example.net',title:'The last payphone'}]}))`);
 const win=new BrowserWindow({width:w,height:h,useContentSize:true,frame:false,show:false,webPreferences:{offscreen:true,preload,partition:'desktop'+w,backgroundThrottling:false}});
 const wc=win.webContents;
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
   await wait(90);await wc.capturePage();await wait(50);const img=await wc.capturePage();
   fs.writeFileSync(path.join(out,w+'-'+name+'.png'),img.toPNG());
   fs.writeFileSync(path.join(out,w+'-'+name+'-small.png'),img.resize({width:Math.min(w,680)}).toPNG());
 };
 wc.on('paint',()=>{});await win.loadFile(path.resolve(__dirname,'../dist/desktop.html'));await wait(250);
 console.log(w,await js('[innerWidth,innerHeight,document.body.innerText.slice(0,110)]'));
 await shot('home');
 await click('[title^="Settings"]');await shot('settings');
 await click('[data-page=Look]');await click('[data-pref="set:theme:light"]');await shot('look');
 if(!await js("document.documentElement.dataset.theme==='light'"))throw Error('theme');
 await click('[data-act=closeSettings]');await shot('light');
 await key('k','control');await wc.insertText('archive');await shot('command');await key('Enter');
 await shot('archive');await key('Escape');
 await click('[title=Library]');await shot('library');await click('#dock [title^=Close]');
 await click('[aria-label="Edit start page"]');await shot('edit');await click('[aria-label="Done editing"]');
 await click('[aria-label="Arcade"]');await shot('arcade');await click('.game',300);await shot('game');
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
   await click('#token');await wc.insertText('demo');await click('[data-pref=key]');await click('[data-pref=models]');await shot('models');
   await click('[data-act=closeSettings]');await key('k','control');await wc.insertText('ask');await key('Enter');
   await click('#dock textarea');await wc.insertText('Why?');await key('Enter');await shot('answer');
 }
 win.destroy();
}
app.whenReady().then(async()=>{
 for(const [w,h] of [[720,480],[1280,800],[1920,1080]])if(!process.argv[2]||Number(process.argv[2])===w)await test(w,h);
 console.log('Console errors',errors);app.exit(errors?1:0);
}).catch(e=>{console.error(e);app.exit(1)});
