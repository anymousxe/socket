import test from 'node:test';
import assert from 'node:assert/strict';
import {createStore,suggest} from '../core/index.js';
import {profiles,imported,backup,serializeProfiles,fresh} from '../core/profiles.js';
import {listModels,buildRequest,parseResponse,parseError,requestAnswer} from '../core/ask.js';
import {readPhone,gameState,relocate} from '../core/phone.js';

const source={title:'<Wild & free>',url:'https://example.org/article'};
const options={model:'example-4-6',web:true,question:'Why?'};
const body=p=>JSON.parse(buildRequest(p,options).body);
test('Anthropic tool, citations and stop reasons',()=>{
  const req=body('anthropic');
  assert.deepEqual(req.tools,[{type:'web_search_20260318',name:'web_search',max_uses:3}]);
  assert.equal(req.max_tokens,16000);assert.ok(!('thinking' in req||'temperature' in req));
  const data={stop_reason:'end_turn',content:[{type:'server_tool_use',name:'web_search'},{type:'text',text:'Evidence',citations:[{type:'web_search_result_location',...source}]}]};
  assert.deepEqual(parseResponse('anthropic',data).sources,[source]);
  assert.ok(parseResponse('anthropic',{...data,stop_reason:'max_tokens'}).truncated);
  assert.ok(parseResponse('anthropic',{...data,stop_reason:'refusal'}).error);
});
test('pause_turn includes assistant content and stops after three retries',async()=>{
  let n=0;
  const content=[{type:'server_tool_use',name:'web_search',id:'srvtoolu_1',input:{query:'weather'}}];
  const reply=await requestAnswer(async(_,r)=>{
    const m=JSON.parse(r.body).messages;
    if(n)assert.deepEqual(m.at(-1),{role:'assistant',content});
    assert.equal(m.length,++n);
    return {stop_reason:'pause_turn',content};
  },'anthropic',options);
  assert.equal(n,4);assert.ok(reply.error);
});
test('OpenAI Responses uses flat URL annotations only',()=>{
  assert.deepEqual(body('openai').tools,[{type:'web_search'}]);
  const r=parseResponse('openai',{output:[{type:'web_search_call'},{type:'message',content:[{type:'output_text',text:'A\n>> Why?',annotations:[{type:'url_citation',...source},{type:'url_citation',url:'javascript:alert(1)'}]}]}]});
  assert.deepEqual(r.sources,[source]);assert.deepEqual(r.follow,['Why?']);
});
test('Gemini filters model capabilities and reads grounded chunks',()=>{
  assert.deepEqual(listModels('gemini',{models:[{name:'models/a',supportedGenerationMethods:['generateContent']},{name:'models/b',supportedGenerationMethods:['embedContent']}]}),['a']);
  assert.ok(body('gemini').tools[0].googleSearch);
  const r=parseResponse('gemini',{candidates:[{content:{role:'model',parts:[{text:'hidden',thought:true},{text:'answer'}]},groundingMetadata:{groundingChunks:[{web:{uri:source.url,title:source.title}}]}}]});
  assert.equal(r.text,'answer');assert.deepEqual(r.sources,[source]);
});
test('OpenRouter nested annotations and memory-only compatible endpoints',()=>{
  const data={choices:[{finish_reason:'stop',message:{role:'assistant',content:'Answer',annotations:[{type:'url_citation',url_citation:source}]}}]};
  assert.deepEqual(parseResponse('openrouter',data).sources,[source]);
  assert.equal(body('openrouter').plugins[0].id,'web');
  for(const p of ['groq','custom']){
    assert.equal(body(p).plugins,undefined);assert.deepEqual(parseResponse(p,data).sources,[]);
    assert.equal(parseResponse(p,data).text,'Answer');
  }
  assert.equal(listModels('groq').path,'/openai/v1/models');
  assert.equal(buildRequest('custom',options).path,'/chat/completions');
});
test('errors keep credentials out of replies',()=>{
  assert.match(parseError(401),/key/);assert.match(parseError(429,'insufficient_quota'),/credit/);
  assert.match(parseError(429),/minute/);assert.match(parseError(0),/connect/);
  assert.ok(!parseError(400,'secret').includes('secret'));
});
test('v1 migration, isolation, backup and hostile imports',()=>{
  const old=createStore();old.togglePin(source.url,source.title);
  const book=profiles(old.serialize());book.list.push(fresh('Work'));
  book.list[0].store.newTab({url:'https://secret.example/',private:true});
  const json=serializeProfiles(book);
  assert.ok(!json.includes('secret.example'));
  const copy=profiles(json);
  assert.deepEqual(copy.list[0].store.state.pins,[source]);assert.equal(copy.list[1].store.state.pins.length,0);
  const b=JSON.parse(backup(book.list[0]));
  b.data.phone={key:'bad-key',size:99,model:'../evil',tasks:[null],groups:[{}]};
  b.data.settings.engines=[{name:{toString:1},template:'https://example.org/%s'}];
  b.data.later=[{url:'data:text/html,bad'},source];
  const p=imported(JSON.stringify(b));assert.ok(p);
  assert.equal(p.store.state.phone.size,16);assert.deepEqual(p.store.state.later,[source]);
  assert.ok(!backup(p).includes('bad-key'));assert.equal(imported('{"tabs":[]}'),null);
});
test('per-profile search sources, keywords, HTTPS and history cutoff',()=>{
  const s=createStore();s.updatePhone({https:true,privateEngine:'brave',sources:[],history:false});
  s.newTab({url:source.url,private:true});
  assert.equal(suggest('http://example.com',s.state)[0].url,'https://example.com/');
  assert.equal(suggest('w fish',s.state)[0].detail,'Search Brave Search');
  s.updatePhone({sources:['shortcuts'],shortcuts:[{key:'go',name:'Find',template:'https://example.org/%s'}]});
  assert.equal(suggest('go fish',s.state)[0].kind,'shortcut');
  s.newTab({url:source.url});assert.equal(s.state.history.length,0);
  s.updatePhone({history:true});s.newTab({url:source.url});s.clearHistory(Date.now()-1000);
  assert.equal(s.state.history.length,0);
});
test('group close, undo and archive exclude private tabs and the current page',()=>{
  const s=createStore();s.updatePhone({days:1,groups:[{id:'g1',name:'Work'}]});
  const a=s.newTab({url:source.url}),b=s.newTab({url:'https://private.example',private:true});s.groupTab(a.id,'g1');s.groupTab(b.id,'g1');
  const undo=s.closeMany([a.id,b.id],'g1');undo();assert.equal(s.tab(a.id).group,'g1');
  s.newTab({url:'https://current.example'});assert.deepEqual(s.archiveOld(Date.now()+2*864e5),[a.id]);
  assert.equal(s.state.archive[0].url,source.url);
});
test('widget data, game byte budget and ordering',()=>{
  assert.equal(gameState('é'.repeat(10240)),undefined);assert.deepEqual(gameState({x:2}),{x:2});
  assert.deepEqual(readPhone({pixels:[1,1,600,-1],widgets:['note','note','bad']}).pixels,[1]);
  assert.deepEqual(relocate(['note','clock'],1,0),['clock','note']);
});

import {blockedByFocus,tally,day} from '../core/phone.js';
test('Unplug matches whole hosts and subdomains and expires',()=>{
  const {focus}=readPhone({focus:{until:99,hosts:['example.org','x/y','']}});
  assert.deepEqual(focus.hosts,['example.org']);
  assert.ok(blockedByFocus(focus,'https://a.example.org/',98));
  assert.ok(!blockedByFocus(focus,'https://fakeexample.org/',98));
  assert.ok(!blockedByFocus(focus,'https://example.org/',99));
});
test('rewire, highlights and setups filter bad fields',()=>{
  const s=readPhone({rewire:{'a.example':{note:'note',brake:501,size:400,font:'bad',unlock:1},'x/y':{dark:true}},
    highlights:{'javascript:bad':[{text:'bad'}],[source.url]:[{},null,{text:'hello'}]},
    setups:[{name:'Work',pages:[source,source,{url:'file:///a'},{url:'https://secret.example',private:true}]}]});
  assert.deepEqual(Object.keys(s.rewire),['a.example']);
  assert.equal(s.rewire['a.example'].size,100);
  assert.equal(s.rewire['a.example'].brake,0);
  assert.deepEqual(s.highlights,{[source.url]:[{text:'hello',before:'',after:''}]});
  assert.deepEqual(s.setups[0].pages,[source,source]);
});
test('power counters only retain a local week',()=>{
  const week=tally(tally([{day:day()-7,seconds:8}],'cleaned'),'slept');
  assert.deepEqual(week,[{day:day(),seconds:0,cleaned:1,slept:1}]);
});
test('cancelled search cannot send a continuation',async()=>{
  let calls=0;
  const r=await requestAnswer(async()=>{calls++;return {stop_reason:'pause_turn',content:[]}},'anthropic',options,()=>false);
  assert.equal(calls,1);assert.equal(r,null);
});

test('an answer cut up around its sources reads as one sentence', async () => {
  const { parseResponse } = await import('../core/ask.js');
  const { text } = parseResponse('anthropic', { stop_reason: 'end_turn', content: [
    { type: 'text', text: 'Looking.' }, { type: 'server_tool_use' }, { type: 'text', text: 'The sky is ' }, { type: 'text', text: 'blue', citations: [] }, { type: 'text', text: ' today.' },
  ] });
  assert.equal(text, 'Looking.\n\nThe sky is blue today.');
});

test('opening, greeting and private-exit settings survive a reload, and bad values do not', async () => {
  const { createStore } = await import('../core/index.js');
  const { resettable } = await import('../core/phone.js');
  const store = createStore();
  store.updatePhone({ launch: 'start', greeting: 'Sam', privateExit: true, size: 20, note: 'keep me' });
  const again = createStore(store.serialize());
  const { launch, greeting, privateExit } = again.state.phone;
  assert.deepEqual({ launch, greeting, privateExit }, { launch: 'start', greeting: 'Sam', privateExit: true });
  again.updatePhone(Object.fromEntries(resettable.map((k) => [k, undefined])));
  assert.deepEqual([again.state.phone.launch, again.state.phone.greeting, again.state.phone.size, again.state.phone.note], ['resume', '', 16, 'keep me']);
  again.updatePhone({ launch: 'moon', greeting: 7 });
  assert.deepEqual([again.state.phone.launch, again.state.phone.greeting], ['resume', '']);
});
