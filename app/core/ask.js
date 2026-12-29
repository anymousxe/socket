import { normalizeUrl } from './url.js';

export const providers = { gemini:'Gemini', openai:'OpenAI', anthropic:'Anthropic', openrouter:'OpenRouter', groq:'Groq', custom:'Custom' };
const prefixes = { gemini:'/v1beta', openai:'/v1', anthropic:'/v1', openrouter:'/api/v1', groq:'/openai/v1', custom:'' };
export const supportsWeb = p => ['anthropic','openai','openrouter','gemini'].includes(p);
const array = a => Array.isArray(a) ? a : [];
export const validModel = id => typeof id === 'string' && /^[\w][\w.:/@+-]{0,199}$/.test(id) && !id.includes('..');

export function listModels(provider, data) {
  if (data === undefined) return { method:'GET', path:prefixes[provider]+'/models'+(provider==='gemini'?'?pageSize=1000':'') };
  const ids = provider === 'gemini'
    ? array(data?.models).filter(m=>array(m?.supportedGenerationMethods).includes('generateContent')).map(m=>m.name?.replace?.(/^models\//,''))
    : array(data?.data).filter(m=>m?.active!==false && (!m?.architecture?.output_modalities || array(m.architecture.output_modalities).includes('text'))).map(m=>m?.id);
  return [...new Set(ids.filter(validModel))].sort();
}

export function buildRequest(provider, {model, web, length, instructions, question, history=[], pauses=[]}) {
  if (!validModel(model) || !Object.hasOwn(prefixes,provider)) throw Error('Choose a model first.');
  const system = ['Answer directly in plain text.', {brief:'Use a few sentences.',regular:'Use two short paragraphs.',long:'Explain in detail.'}[length] || '',
    'Do not invent citations. End with two suggested follow-up questions on separate lines starting with ">> ".',instructions].join(' ');
  const messages = [...history,{role:'user',content:question}];
  let path = prefixes[provider], body;
  if (provider==='gemini') {
    path+='/models/'+encodeURIComponent(model)+':generateContent';
    body={systemInstruction:{parts:[{text:system}]},contents:messages.map(m=>({role:m.role==='assistant'?'model':'user',parts:[{text:m.content}]}))};
    if(web) body.tools=[{googleSearch:{}}];
  } else if(provider==='anthropic') {
    path+='/messages';
    body={model,system,max_tokens:16000,messages:[...messages,...pauses.map(content=>({role:'assistant',content}))]};
    const version = /-(\d+)[.-](\d+)/.exec(model);
    const older = version && (+version[1]<4 || (+version[1]===4 && +version[2]<6));
    if(web) body.tools=[{type:older?'web_search_20250305':'web_search_20260318',name:'web_search',max_uses:3}];
  } else if(provider==='openai') {
    path+='/responses';
    body={model,instructions:system,input:messages,store:false};
    if(web) body.tools=[{type:'web_search'}];
  } else {
    path+='/chat/completions';
    body={model,messages:[{role:'system',content:system},...messages]};
    if(web && provider==='openrouter') body.plugins=[{id:'web'}];
  }
  return {path,method:'POST',body:JSON.stringify(body)};
}

export function parseResponse(provider, data) {
  const sources=[], parts=[], follow=[];
  const add = s => {
    const url=normalizeUrl(s?.url ?? s?.uri);
    if(url && !sources.some(x=>x.url===url)) sources.push({url,title:typeof s.title==='string' && s.title ? s.title : new URL(url).hostname});
  };
  const write = v => { if(typeof v==='string') parts.push(v); };
  let truncated=false, refused=false, pause;
  if(provider==='anthropic'){
    // Text is cut wherever a source is cited; only a search in between starts a new paragraph.
    let text='', gap=false;
    for(const b of array(data?.content)){
      if(b?.type!=='text'){gap=!!text;continue}
      if(typeof b.text==='string'){text+=(gap?'\n\n':'')+b.text;gap=false}
      array(b.citations).forEach(add);
    }
    write(text);
    truncated=data?.stop_reason==='max_tokens';
    refused=data?.stop_reason==='refusal';
    if(data?.stop_reason==='pause_turn') pause=array(data.content);
  } else if(provider==='gemini'){
    const c=data?.candidates?.[0];
    write(array(c?.content?.parts).filter(b=>!b?.thought && typeof b?.text==='string').map(b=>b.text).join(''));
    for(const b of array(c?.groundingMetadata?.groundingChunks)) add(b?.web);
    truncated=c?.finishReason==='MAX_TOKENS';
    refused=!!data?.promptFeedback?.blockReason || c?.finishReason==='SAFETY';
  } else if(provider==='openai'){
    for(const m of array(data?.output)) if(m?.type==='message') for(const b of array(m.content)){
      if(b?.type==='refusal') refused=true;
      if(b?.type==='output_text'){write(b.text);array(b.annotations).filter(a=>a?.type==='url_citation').forEach(add)}
    }
    truncated=data?.status==='incomplete';
  } else {
    const c=data?.choices?.[0];
    write(c?.message?.content);
    truncated=c?.finish_reason==='length';
    if(provider==='openrouter') for(const a of array(c?.message?.annotations)) if(a?.type==='url_citation') add(a.url_citation);
  }
  const text=parts.join('\n').replace(/^>>[ \t]+(.+)$/gm,(_,q)=>{follow.push(q.trim());return ''}).trim();
  return {text,sources,follow:follow.slice(0,3),pause,truncated,error:refused?'The model declined. Try rephrasing.':!text&&!pause?'No answer came back. Try a different model.':''};
}

export function parseError(status,body=''){
  if(!status) return 'Can’t connect. Check your connection and saved key.';
  if(status===402 || /insufficient_quota|credit balance|billing|insufficient funds|out of credits/i.test(body)) return 'Out of credit. Check billing with your provider.';
  if(status===401 || status===403 || /invalid.api.key|api.key.invalid|api key not valid/i.test(body)) return 'Check your API key and model access.';
  if(status===429 || status===529) return 'Too many requests. Give it a minute.';
  if(status>=500) return 'The provider is having trouble. Try again soon.';
  return 'Request declined. Check the model or turn off web search.';
}

// A stop invalidates this run. The bridge has no transport cancellation method.
export async function requestAnswer(send,provider,options,active=()=>true){
  const pauses=[];
  for(;;){
    const r=await send(provider,buildRequest(provider,{...options,pauses}));
    if(!active()) return null;
    const parsed=parseResponse(provider,r);
    if(!parsed.pause) return parsed;
    if(pauses.length>=3) return {...parsed,error:'Search paused too many times. Try a narrower question.'};
    pauses.push(parsed.pause);
  }
}
