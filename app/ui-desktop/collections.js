
import {h} from './dom.js';
import {marks,relocate} from '../core/phone.js';

export const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
export function readBookmarks(text){
  if(typeof text!=='string'||text.length>32*1024*1024)return [];
  const doc=new DOMParser().parseFromString(text,'text/html');
  const folders=new WeakMap(),items=[],seen=new Set();
  for(const node of doc.querySelectorAll('dl,a[href]')){
    const parent=node.parentElement?.closest('dl'),path=folders.get(parent)||'';
    if(node.localName==='dl'){
      let heading=node.previousElementSibling;
      if(heading?.localName==='p')heading=heading.previousElementSibling;
      if(heading?.localName==='dt')heading=heading.querySelector('h3');
      const label=heading?.localName==='h3'?heading.textContent.trim():'';
      folders.set(node,[path,label].filter(Boolean).join(' / ').slice(0,40));continue;
    }
    const raw=node.getAttribute('href').trim();
    if(!/^https?:\/\//i.test(raw)||raw.length>8192)continue;
    try{
      const url=new URL(raw);
      if(url.username||url.password||seen.has(url.href))continue;
      seen.add(url.href);items.push({url:url.href,title:node.textContent.trim().slice(0,500),folder:path});
    }catch{}
    if(items.length===1000)break;
  }
  return marks(items,'bookmarks');
}
export function bookmarksHTML(items){
  const lines=['<!DOCTYPE NETSCAPE-Bookmark-file-1>','<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">','<TITLE>Bookmarks</TITLE>','<H1>Bookmarks</H1>','<DL><p>'];
  for(const folder of new Set(items.map(x=>x.folder))){
    if(folder)lines.push('<DT><H3>'+esc(folder)+'</H3>','<DL><p>');
    for(const m of items)if(m.folder===folder)lines.push('<DT><A HREF="'+esc(m.url)+'">'+esc(m.title||m.url)+'</A>');
    if(folder)lines.push('</DL><p>');
  }
  return lines.concat('</DL><p>').join('\n');
}

export function collections(app,{panel,sheet,button,row,attempt,refresh}){
  const {store,host}=app,s=store.state,p=()=>s.phone;
  app.exportMarks=async()=>await host.saveFile('bookmarks.html',bookmarksHTML(s.bookmarks))?'Exported':'Cancelled';
  app.importMarks=async()=>{
    const file=await host.openFile('bookmarks');if(!file)return;
    const data=readBookmarks(file.text);
    if(!data.length)return 'No web bookmarks found';
    const n=s.bookmarks.length;
    store.setMarks('bookmarks',[...s.bookmarks,...data]);
    return (s.bookmarks.length-n)+' added · '+(n+data.length-s.bookmarks.length)+' duplicates or over limit (1,000)';
  };
  const field=(label,value='',maxlength=500)=>h('input',{placeholder:label,'aria-label':label,value,maxlength});
  const line=(...nodes)=>h('div',{class:'sortline'},...nodes);
  app.later=()=>{
    const {url,title}=app.node();
    store.setMarks('later',[{url,title},...s.later]);app.library('later');
  };
  app.editMark=(key,i)=>{
    const m=s[key][i],title=field('Name',m?.title),url=field('Address',m?.url,8192),folder=field('Folder',m?.folder,40);
    const art=h('input',{type:'checkbox',checked:m?.icon==='art'});
    const status=h('p',{role:'status'});
    panel(m?'Edit link':'Add link',title,url,folder,key==='pins'&&h('label',{},art,' Pixel icon'),status,row('Save',()=>{
      const list=s[key].slice(),value={...m,title:title.value.trim(),url:url.value.trim(),folder:folder.value.trim(),icon:art.checked?'art':''};
      const item=marks([value],key)[0];
      if(!item||list.some((x,j)=>x.url===item.url&&i!==j)){status.textContent='Use a different web address.';return}
      list[i]=item;store.setMarks(key,list);refresh();app.library(key);
    }),m&&row('Remove',()=>{store.setMarks(key,s[key].filter(x=>x!==m));app.library(key)}));
    title.focus();
  };
  app.library=(key='history')=>{
    const categories={history:'History',bookmarks:'Bookmarks',pins:'Pins',later:'Read later · '+s.later.filter(m=>!m.done).length,archive:'Archive',highlights:'Highlights'};
    const q=field('Search '+categories[key]),items=h('div',{class:'entries'});
    const buttons=Object.entries(categories).map(([k,v])=>{const b=button(v,()=>app.library(k));b.setAttribute('aria-pressed',k===key);return b});
    panel('Library',h('div',{class:'category'},buttons),q,items);
    function draw(){
      items.replaceChildren();const term=q.value.toLowerCase();
      const list=key==='highlights'?Object.entries(p().highlights).map(([url,a])=>({url,title:a.map(m=>m.text).join('\n')})):s[key];
      const folders=new Map(),editable=['bookmarks','pins','later'].includes(key);
      let dragged=-1;
      function destination(el,folder,to){
        el.ondragover=e=>{if(dragged>=0){e.preventDefault();el.classList.add('dropping')}};
        el.ondragleave=()=>el.classList.remove('dropping');
        el.ondrop=e=>{
          e.preventDefault();if(dragged<0)return;
          const data=list.slice();data[dragged]={...data[dragged],folder};
          store.setMarks(key,relocate(data,dragged,to));draw();
        };
      }
      if(editable)items.append(row('Add link',()=>app.editMark(key,list.length),'+'));
      if(key==='bookmarks'){
        if(host.openFile)items.append(row('Import browser HTML',e=>attempt(e.currentTarget,async()=>{const msg=await app.importMarks();if(msg){draw();items.prepend(h('p',{},msg))}})));
        if(host.saveFile)items.append(row('Export bookmarks',e=>attempt(e.currentTarget,app.exportMarks)));
      }
      if(key==='history')items.append(row('Clear history…',()=>app.settings('Privacy','Clear history')));
      let count=0;
      list.forEach((m,i)=>{
        if(![m.title,m.url,m.folder].join(' ').toLowerCase().includes(term))return;
        const folder=m.folder||'';
        if(!folders.has(folder)){
          const group=h('div');folders.set(folder,group);items.append(group);
          if(editable){
            const title=h('h3',{},folder||'Unfiled');group.append(title);destination(title,folder,i);
          }
        }
        const link=row(m.title||m.url,e=>{
          if(key==='archive')store.setMarks(key,list.filter(x=>x!==m));
          app.open(m.url,e.ctrlKey?'background':key==='archive'?'tab':'here');
          if(key==='archive')draw();
        },app.hostnameOf(m.url));
        link.title=m.url;link.onauxclick=e=>{if(e.button===1)app.open(m.url,'background')};
        const wrap=line(link);
        if(editable){
          wrap.draggable=true;wrap.ondragstart=e=>{dragged=i;e.dataTransfer.setData('text/uri-list',m.url)};wrap.ondragend=()=>{dragged=-1};
          destination(wrap,folder,i);
          wrap.append(button('•••',()=>app.editMark(key,i),'Edit link or change folder'));
        }
        if(key==='later')wrap.prepend(button(m.done?'●':'○',()=>{store.setMarks(key,list.map(x=>x===m?{...x,done:!x.done}:x));app.library(key)},m.done?'Mark unread':'Mark read'));
        if(key==='highlights')wrap.append(button('Clear',()=>{app.controls.clear(m.url);draw()}));
        folders.get(folder).append(wrap);count++;
      });
      if(!count)items.append(h('p',{},'Nothing here yet.'));
    }
    q.oninput=draw;draw();q.focus();
  };
  app.tabs=()=>{
    const input=field('Find an open tab'),items=h('div');
    panel('Tabs',input,row('Archive',()=>app.library('archive'),s.archive.length),row('Setups',()=>app.run('sets')),items);
    function draw(){
      items.replaceChildren();
      for(const t of s.tabs){
        const title=app.titleOf(t.id),group=p().groups.find(g=>g.id===t.group);
        if(!(title+' '+app.node(t.id).url+' '+(group?.name||'')).toLowerCase().includes(input.value.toLowerCase()))continue;
        items.append(line(row(title,()=>{app.dock.close();app.activate(t.id)},group?.name||''),button('Group',()=>app.group(t.id))));
      }
    }
    input.oninput=draw;input.onkeydown=e=>{if(e.key==='Enter')items.querySelector('button')?.click()};draw();input.focus();
  };
  app.group=id=>{
    const t=app.tab(id),input=field('New group name','',40);
    const move=g=>{store.groupTab(id,g);app.dock.close()};
    panel('Tab groups',h('p',{},app.titleOf(id)),input,row('Create and move',()=>{
      if(!input.value.trim())return input.focus();
      if(p().groups.length>=100)return app.feedback('100 groups already');
      let n=1;while(p().groups.some(g=>g.id==='g'+n))n++;
      const group={id:'g'+n,name:input.value.trim()};store.updatePhone({groups:[...p().groups,group]});move(group.id);
    }),t.group&&row('Leave group',()=>move(null)));
    for(const g of p().groups){ 
      const ids=s.tabs.filter(x=>x.group===g.id).map(x=>x.id);
      const del=button('Close',()=>{
        del.textContent='Confirm';del.onclick=()=>{
          const undo=store.closeMany(ids,g.id);ids.forEach(app.dispose);app.dock.close();app.activate(app.currentId());
          app.feedback('Closed '+g.name,'Undo',()=>{undo();app.activate(app.currentId())});
        };
      });
      sheet.append(line(row(g.name,()=>move(g.id),ids.length),button(g.collapsed?'Expand':'Fold',()=>{app.collapse(g);app.dock.close()}),del));
    }
    input.focus();
  };
  app.collapse=group=>group&&store.updatePhone({groups:p().groups.map(g=>g===group?{...g,collapsed:!g.collapsed}:g)});
}
