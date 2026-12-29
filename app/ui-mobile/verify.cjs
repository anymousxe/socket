// Run with the installed Electron from app/. Isolated, in-memory partitions.
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path');
const out=path.join(process.env.LOCALAPPDATA,'Temp','socket-v2-shots');
fs.mkdirSync(out,{recursive:true});
app.commandLine.appendSwitch('force-device-scale-factor','1');
app.setPath('userData',fs.mkdtempSync(path.join(app.getPath('temp'),'socket-verification-')));app.disableHardwareAcceleration();
const wait=n=>new Promise(r=>setTimeout(r,n));
let errors=0;
async function test([w,h,top,bottom]){
 const preload=path.join(app.getPath('userData'),w+'.cjs');fs.writeFileSync(preload,`localStorage.setItem('socket.mock.state',JSON.stringify({settings:{setupDone:true},phone:{reduced:true},tabs:[{id:'t1',rootId:'n1'},{id:'t2',rootId:'n2'}],nodes:{n1:{url:''},n2:{url:'https://example.org',title:'A good read'}},pins:[{url:'https://example.com',title:'Notes',icon:'art'},{url:'https://example.net',title:'Books'}],bookmarks:[{url:'https://example.org',title:'Long walks'}],later:[{url:'https://example.net',title:'The last payphone'}]}))`);
 const window=new BrowserWindow({width:w,height:h,useContentSize:true,frame:false,show:false,webPreferences:{offscreen:true,preload,partition:'mobile'+w,backgroundThrottling:false}});
 const wc=window.webContents;
 wc.session.webRequest.onBeforeRequest({urls:['https://fonts.googleapis.com/*']},(_,cb)=>cb({responseHeaders:{},cancel:true}));
 wc.on('console-message',d=>{if(d.level==='error'||d.level==='warning'){console.log(w,d.level,d.message.slice(0,180),d.lineNumber);if(d.level==='error')errors++}});
 const js=code=>wc.executeJavaScript(code,true);
 const settle=()=>js("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))))");
 const click=async(s,ms=70)=>{await js(`document.querySelector(${JSON.stringify(s)}).click()`).catch(e=>{throw Error(s+': '+e)});await wait(ms);await settle()};
 const input=(s,v)=>js(`{const el=document.querySelector('${s}');if(!el)throw Error('missing ${s}');el.value=${JSON.stringify(v)};el.dispatchEvent(new Event('input',{bubbles:true}))}`);
 const shot=async(name,ms=90)=>{await wait(ms);await settle();await wc.capturePage();await wait(55);const img=await wc.capturePage();fs.writeFileSync(path.join(out,w+'-'+name+'.png'),img.toPNG())};
 wc.on('paint',()=>{});await window.loadFile(path.resolve(__dirname,'../dist/mobile.html'));
 await wc.insertCSS(`:root{--safe-top:${top}px!important;--safe-bottom:${bottom}px!important}${w===430?'body::after{content:"";position:fixed;top:11px;left:152px;width:126px;height:37px;border-radius:30px;background:black;box-shadow:0 0 0 1px #333;z-index:2147483647;pointer-events:none}':''}`);
 await js("dispatchEvent(new Event('resize'))");await wait(150);
 console.log(w,await js('[innerWidth,innerHeight,document.querySelector("#page").innerText.slice(0,60)]'));
 const tools=async()=>{await click('#mark');await click('[data-pick=tools]')};
 await js("Object.defineProperty(navigator,'clipboard',{value:{async writeText(t){window.testClipboard=t},async readText(){return window.testClipboard}}})");
 await shot('home');if(await js('!!document.querySelector("#setup.on")'))throw Error(await js('localStorage.getItem("socket.mock.state")?.slice(0,400)'));
 await tools();await shot('tools');await click('[data-tool=settings]');await shot('settings');
 for(const name of ['Search','Ask','Look','Privacy','Tabs','Profile','Backup','About']){
   await click('[data-pref="page:'+name+'"]');await shot('settings-'+name);
   if(name==='Backup'){
     await click('[data-pref=export]');await click('[data-pref=import]');await shot('backup-preview');
     if(!await js("!!document.querySelector('[data-pref=accept]')&&!testClipboard.includes('fake')"))throw Error('backup');
     await click('[data-pref=cancel]');
   }
   if(name==='Ask'){
     await input('#token','fake');await click('[data-pref=key]');await click('[data-pref=models]',400);
     await js("const model=document.querySelector('[data-choice=model]');model.selectedIndex=1;model.dispatchEvent(new Event('change',{bubbles:true}))");
     await shot('connected');
   }
   await js("document.querySelector('#settings .under').scrollTop=99999");await shot('end-'+name);
   await click('[data-pref=back]');
 }
 await click('[data-act=closeSettings]');
 await click('#addr');await input('#q','Why is the sky blue?');await shot('query',350);await js("document.querySelector('#search').style.setProperty('--kb','300px')");await shot('query-keyboard');await js("document.querySelector('#search').style.removeProperty('--kb')");
 await click('#results .hit:nth-child(2)');await shot('waiting');await shot('answer',1600);await click('[data-follow]');await click('#stopAsk');await shot('stopped');await click('#endAsk');
 await click('[data-act=tabs]');await shot('tabs');
 await click('[data-movegroup]');await shot('move');await input('#groupName','Weekend');await click('#addGroup');await shot('group');
 await click('[data-endgroup]');await shot('undo');await click('#grid .undo');await click('#archiveBtn');await shot('archive');await click('#sheet [data-act=closeSheet]');
 await click('[data-act=newPrivate]',200);await shot('private');await click('[data-act=tabs]');await click('.card[data-id=t1]',120);
 await tools();await click('[data-tool=library]');await shot('library');await click('[data-editmark]');await shot('bookmark');await click('#cancelEdit');await click('[data-shelf=later]');await shot('later');await click('[data-finish]');await click('[data-act=closeLibrary]');
 await click('[data-widget=edit]');await shot('edit');for(const k of ['draw','calc','timer','tasks','note','coin','arcade','later','bookmarks'])await click('[data-widget="plus:'+k+'"]',15);
 await click('[data-widget=edit]');for(const k of ['draw','calc','timer','note','arcade']){await js(`document.querySelector('.w-${k}').scrollIntoView({block:'center'})`);await shot('widget-'+k)}
 await click('[data-widget=arcade]');await shot('arcade');
 const ids=await js("[...document.querySelectorAll('.game')].map(b=>b.dataset.play)");
 for(const id of ids){
   await click('[data-play="'+id+'"]',200);
   const child=wc.mainFrame.frames[0];
   await child.executeJavaScript(`(()=>{
     const cells=[...document.querySelectorAll('.cell')],press=i=>cells[i]?.click();
     switch(${JSON.stringify(id)}){
       case 'long-lead': dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight'}));break;
       case 'mains-chess': press(52);press(36);break;
       case 'nine-outlets':document.querySelector('.cell:empty')?.click();[...document.querySelectorAll('button')].find(b=>b.textContent==='2')?.click();break;
       case 'polarity':press(19);break;
       case 'world-sockets':press(1);press(2);break;
       case 'circuit':for(let i=1;i<=9;i++)[...document.querySelectorAll('button')].find(b=>b.textContent===String(i))?.click();break;
     }
   })()`);
   const info=await child.executeJavaScript(`(()=>{const b=document.querySelector('.cell,main button,canvas,footer button');b?.click();return [document.body.innerText.slice(0,32),b?.tagName,innerHeight]})()`);
   if(w===375)console.log(id,info);
   await shot('game-'+id);await click('#pauseGame');await click('#pauseGame');await click('#exitGame',180);
 }
 await click('[data-exit]');await click('#addr');await input('#q','mango');await click('#results .hit');await shot('mango');await click('.trick');await input('#q','offline.invalid');await click('#results .hit',480);await shot('offline');
 await click('#addr');await input('#q','video.example');await click('#results .hit',900);
 await tools();await shot('full-tools');
 for(const tool of ['video','rewire','timer','note','sets','weekly','focus','pageAsk']){
   await click('[data-tool='+tool+']');await shot('tool-'+tool);
   if(tool==='video')await click('#loop');
   if(tool==='pageAsk'){await click('#sendPage',1800);await shot('page-answer');await click('#endAsk')}
   else if(tool==='note'){await input('#sticky','Read this');await click('#saveSticky')}
   else if(tool==='rewire')await click('#applyWire');
   else if(tool==='sets'){await input('#setName','Morning');await click('#saveSet');await shot('saved-set');await click('#sheet [data-act=closeSheet]')}
   else await click('#sheet [data-act=closeSheet]');
   await tools();
 }
 await click('[data-tool=find]');await input('#findbar input','the');await shot('find',360);await click('#findbar button:last-child');
 await tools();await click('[data-tool=library]');await click('[data-shelf=highlights]');await shot('highlights');await click('[data-act=closeLibrary]');
 await tools();await click('[data-tool=settings]');await click('[data-pref="page:Profile"]');await input('#newName','Weekend');await click('[data-pref=create]',350);
 await shot('switched');await click('[data-widget=profile]');await shot('profiles');await click('[data-pref="switch:0"]',450);await shot('restored');
 await tools();await click('[data-tool=focus]');await click('#unplug',300);await shot('unplugged');
 await click('#page [data-act=focus]');await shot('hold');await js("document.querySelector('#early').dispatchEvent(new PointerEvent('pointerdown'))");await wait(2200);
 await shot('reconnected');
 window.destroy();
}
app.whenReady().then(async()=>{await Promise.all([[375,667,20,0],[390,844,47,34],[430,932,59,34]].map(test));console.log('Done. Console errors:',errors);app.exit(errors?1:0)}).catch(e=>{console.error(e);app.exit(1)});
