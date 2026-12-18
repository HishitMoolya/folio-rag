'use strict';
const $=id=>document.getElementById(id);
const icons={
  panel:'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2 M9 4v16',
  search:'M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0 M16 16l5 5',
  write:'M12 4H6q-3 0-3 3v11q0 3 3 3h11q3 0 3-3v-6 M9 15l1-4 9-9 3 3-9 9z',
  help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 5 2.2Q12 12 12 14 M12 17h.01',
  moon:'M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z',
  sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0 M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.3 1.3M18 18l1.3 1.3M5 19l1.3-1.3M18 6l1.3-1.3',
  shield:'M12 2l8 3v6q0 7-8 11-8-4-8-11V5zM8.5 12l2.5 2.5 5-5',
  spark:'M10 4q1 9 9 9-8 1-9 9-1-8-8-9 7-1 8-9zM19 2v6m-3-3h6',
  down:'M6 9l6 6 6-6',plus:'M12 5v14M5 12h14',up:'M12 20V4M5 11l7-7 7 7',
  file:'M6 2h8l5 5v15H5V2zM14 2v6h5M9 12h6m-6 4h4',
  x:'M6 6l12 12M6 18L18 6',trash:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  copy:'M9 9h11v12H9z M15 6V3H4v12h2',stop:'M6 6h12v12H6z'
};
function icon(el,key){
  // Only constant icon paths are inserted as markup.
  el.innerHTML='<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[key]+'"/></svg>';
}
document.querySelectorAll('[data-icon]').forEach(el=>icon(el,el.dataset.icon));
function el(tag,cls='',text=''){
  const node=document.createElement(tag);node.className=cls;node.textContent=text;return node;
}
function button(label,action,cls='',symbol){
  const b=el('button',cls,label);b.type='button';b.onclick=action;
  if(symbol){icon(b,symbol);b.title=label;b.setAttribute('aria-label',label)}
  return b;
}
function modal(title,...nodes){
  $('title').textContent=title;$('content').replaceChildren(...nodes);
  if(!$('dialog').open) $('dialog').showModal();
}
const closeModal=()=>$('dialog').close();
$('close').onclick=closeModal;
$('dialog').onclick=e=>{if(e.target===$('dialog') && e.clientX<$('dialog').getBoundingClientRect().left)closeModal()};
const para=t=>el('p','',t);
let chats=[],session=null,pending=[],busy=false,ai=true,worker=null,stop=null;
const q=$('question'),send=$('send'),fileInput=$('files');
fileInput.accept=Reader.types.map(x=>'.'+x).join(',');
const files=()=>[...(session?.docs||[]),...pending];
function notice(t='',error=false){$('notice').textContent=t;$('notice').className=error?'err':''}
function resize(){q.style.height='auto';q.style.height=Math.min(136,q.scrollHeight)+'px';controls()}
function controls(){
  q.disabled=busy;
  const greet=!busy && !files().length && Dialogue.social(q.value);
  send.disabled=!stop && !greet && !Rag.canSend(files(),!!session,q.value,busy);
  send.title=stop?'Stop processing':greet?'Send message':!files().length?'Add a document first':session?'Send question':'Start chat';
  send.setAttribute('aria-label',send.title);
  icon(send,stop?'stop':'up');
  for(const id of ['fresh','add','sample','mode']) $(id).disabled=busy;
  for(const b of document.querySelectorAll('.hist button,.remove,#suggestions button')) b.disabled=busy;
}
q.oninput=resize;
q.onkeydown=e=>{
  if(e.key==='Enter' && !e.shiftKey && !e.isComposing){
    e.preventDefault();
    if(!send.disabled && !stop) $('composer').requestSubmit();
    else if(!files().length) notice('Attach a document using + before starting a chat.');
  }
};
const hideNav=()=>document.body.classList.remove('open');
$('showNav').onclick=()=>{document.body.classList.remove('closed');document.body.classList.add('open')};
$('closeNav').onclick=()=>{hideNav();if(innerWidth>820)document.body.classList.add('closed')};
$('veil').onclick=hideNav;
$('theme').onclick=()=>{
  const dark=document.documentElement.classList.toggle('dark');
  $('theme').querySelector('span').textContent=dark?'Light mode':'Dark mode';
  icon($('theme').querySelector('i'),dark?'sun':'moon');
};
$('search').onclick=()=>{
  const input=$('filter');input.hidden=!input.hidden;input.value='';historyList();if(!input.hidden) input.focus();
};
$('filter').oninput=historyList;
function historyList(){
  const list=$('history');list.replaceChildren();
  const term=$('filter').value.toLowerCase().trim();
  for(const chat of chats){
    if(term && ![chat.title,...chat.docs.map(d=>d.name),...chat.turns.map(t=>t.q)].join(' ').toLowerCase().includes(term))continue;
    const row=el('div','hist'+(chat===session?' active':''));
    const link=button(chat.title,()=>navigate(chat),'chat');link.title=chat.title;
    row.append(link,button('Delete chat',()=>{
      if(busy || !confirm('Delete this chat and its documents?'))return;
      chats=chats.filter(s=>s!==chat);
      if(session===chat) navigate(null,true);else historyList();
    },'icon','trash'));list.append(row);
  }
  if(!list.children.length)list.append(para(term?'No matching chats':'No chats yet'));
  controls();
}
function navigate(next,force=false){
  if(busy)return;
  if(next && session===next){hideNav();return}
  if(!force && (pending.length || q.value.trim()) && !confirm('Discard the unsent question and attachments?'))return;
  if(ai==='cloud')modeChoice(true);
  session=next;pending=[];q.value='';notice();hideNav();render();q.focus();
}
$('fresh').onclick=()=>navigate(null);
$('help').onclick=()=>modal('How Folio works',
  para('Attach up to six documents with + or drag them here. Click a file to preview its extracted text. Send just a file to start, or add your first question. Shift + Enter adds a new line.'),
  para('Local AI reads the document in sections. Qwen reads and answers from original sources. SmolLM handles conversation and follow-up questions. A greeting alone does not open a document session. Ask “Check for errors” to review possible inconsistencies. Always verify important claims.'),
  para('Free cloud is optional. It shares your question, relevant follow-up context and selected text with OpenRouter and an external provider. Avoid confidential material. Disconnect to clear the tab’s credential and revoke the key in OpenRouter to invalidate it.'),
  para('Raw text and chats are in memory. Reloading clears them. Embeddings, locations and document types are saved in IndexedDB for reuse. They can contain sensitive information. Clear saved vectors on shared devices. Model downloads are cached separately.'),
  para('Supported extensions (25 MB per file) — '+Reader.types.join(', ')+'. Scans need OCR first. Line numbers refer to extracted text, so page layout may differ.'),button('Clear saved vectors',async()=>{
    if(busy){notice('Wait for the current operation to finish.');return}
    try{await Vectors.clear();closeModal();notice('Saved vectors cleared. Active chats remain available until you reload.')}
    catch{closeModal();notice('Browser storage is unavailable.',true)}
  },'option'));
function modeChoice(enabled){
  ai=enabled;
  const remote=ai==='cloud';
  $('mode').querySelector('span').textContent=remote?'Free cloud':ai?'Local AI':'Sources only';
  $('firstRun').textContent=remote?'OpenRouter receives questions and relevant document text.':'Local processing. Models download on first use.';
  document.querySelector('.local b').textContent=remote?'Cloud enabled':'On this device';
  document.querySelector('.local small').textContent=remote?'Selected text is shared':'Local vector storage';
  closeModal();notice();q.focus();
}
$('dialog').addEventListener('close',()=>Cloud.cancel());
async function cloudConsent(){
  const status=para('');
  const details=para('For this chat, questions, relevant prior context and selected text from all attached files can go to OpenRouter and a free model provider. Short documents may be included in full. Providers may retain inputs. Avoid private or sensitive material.');
  const terms=para('Folio requests only free models. Availability and quality vary. Approval creates an OpenRouter key held in memory for this tab. Disconnecting forgets it here. Revoke it in your OpenRouter settings to invalidate it.');
  const action=button(Cloud.connected()?'Enable free cloud for this chat':'Preparing sign-in…',()=>modeChoice('cloud'),'option');
  action.id='authorize';action.disabled=!Cloud.connected();
  modal('Connect free cloud',details,terms,action,status,button('Keep on this device',()=>modeChoice(true),'option'));
  if(Cloud.connected())return;
  const fail=msg=>{status.textContent=msg;action.disabled=true};
  try{
    const url=await Cloud.connect(()=>{
      if($('dialog').open && $('authorize')===action)modeChoice('cloud');
    },fail);
    if($('authorize')!==action||!$('dialog').open){Cloud.cancel();return}
    action.textContent='Sign in with OpenRouter';action.disabled=false;
    action.onclick=()=>{
      window.open(url,'_blank','noopener,noreferrer');
      status.textContent='Approve in the new tab and return here. If it did not open, allow pop-ups and try again.';
    };
  }catch{fail('Sign-in requires a modern browser on HTTPS or localhost.')}
}
$('mode').onclick=()=>{
  const option=(label,detail,value)=>{
    const b=button(label,()=>value==='cloud'?cloudConsent():modeChoice(value),'option'+(ai===value?' active':''));
    b.append(el('small','',detail));return b;
  };
  const local=option('Local AI','Qwen reads each section. SmolLM interprets your questions. Downloads several hundred MB on first use.',true);
  const remote=option('Free cloud','Use OpenRouter with local retrieval. Sign-in and permission to share selected text required.','cloud');
  remote.id='cloudMode';
  const choices=[option('Sources only','Search locally without generating text.',false),remote,local];
  if(Cloud.connected())choices.push(button('Disconnect OpenRouter',()=>{Cloud.disconnect();modeChoice(true)},'option'));
  modal('Answer mode',...choices,para('All modes index documents locally. New chats start with cloud access off.'));
};
function preview(doc,start=0,end=-1){
  const input=el('input');input.type='search';input.id='lookup';input.placeholder='Search extracted text…';input.setAttribute('aria-label','Search extracted text');
  const lines=el('div');lines.id='lines';
  const pager=el('div','pager');
  const all=doc.lines.map((l,i)=>i);
  let matches=all,page=Math.floor(start/80);
  function draw(){
    lines.replaceChildren();
    for(const i of matches.slice(page*80,page*80+80)){
      const l=doc.lines[i],row=el('div','line'+(i>=start&&i<=end?' hit':''));
      row.append(el('small','',(l.loc?l.loc+' · ':'')+'L'+l.n),el('span','',l.text));lines.append(row);
    }
    if(!matches.length)lines.append(para('No matching lines'));
    const prev=button('Previous',()=>{page--;draw()}),next=button('Next',()=>{page++;draw()});
    prev.disabled=page===0;next.disabled=(page+1)*80>=matches.length;
    pager.replaceChildren(prev,el('span','',matches.length?'Page '+(page+1)+' / '+Math.ceil(matches.length/80):'0 results'),next);
    lines.scrollTop=0;
    lines.querySelector('.hit')?.scrollIntoView({block:'center'});
  }
  input.oninput=()=>{
    const term=input.value.toLowerCase();
    matches=all.filter(i=>doc.lines[i].text.toLowerCase().includes(term));page=0;draw();
  };
  modal(doc.name,el('small','',doc.lines.length.toLocaleString()+' extracted lines · '+size(doc.size)),...doc.notes.map(para),input,lines,pager);draw();
}
const size=n=>n>1048576?(n/1048576).toFixed(1)+' MB':Math.max(1,Math.round(n/1024))+' KB';
function card(doc,removable=false){
  const wrap=el('div','card'),open=button('',()=>preview(doc));
  const info=el('span');
  info.append(el('b','',doc.name),el('small','',(doc.profile?.type||size(doc.size))+' · '+doc.lines.length.toLocaleString()+' lines'));
  open.title='Preview '+doc.name;open.append(el('div','tag '+doc.ext,doc.ext.toUpperCase().slice(0,5)),info);
  wrap.append(open);
  if(removable)wrap.append(button('Remove '+doc.name,()=>{
    if(busy)return;
    pending=pending.filter(d=>d!==doc);
    notice();attachments();q.focus();
  },'icon remove','x'));
  return wrap;
}
function attachments(){
  $('attachments').replaceChildren(...pending.map(d=>card(d,true)));
  $('below').querySelector('span').textContent=session?'Check citations before relying on an answer.':pending.length?'Send now to start, or type your first question.':'PDF, Word, PowerPoint, Excel & more';
  $('sample').hidden=!!session || !!pending.length;controls();
}
async function attach(items){
  if(busy)return;
  busy=true;controls();
  const issues=[];
  try{
    for(const file of items){
      if(files().length>=6){issues.push('Each chat supports six documents.');break}
      if(files().some(f=>f.name===file.name)){issues.push('Already attached — '+file.name);continue}
      notice('Reading '+file.name+'…');
      try{
        const doc=await Reader.parse(file,notice);
        pending.push(doc);attachments();
        issues.push(...doc.notes);
      }catch(e){issues.push(file.name+' — '+e.message)}
    }
  }finally{busy=false;notice(issues.join('\n'),!!issues.length);attachments();q.focus()}
}
$('add').onclick=()=>fileInput.click();
fileInput.onchange=()=>{const list=Array.from(fileInput.files);fileInput.value='';attach(list)};
document.addEventListener('dragover',e=>{e.preventDefault();if(!busy && !$('dialog').open)$('drop').hidden=false});
document.addEventListener('dragleave',e=>{if(!e.relatedTarget)$('drop').hidden=true});
document.addEventListener('drop',e=>{
  e.preventDefault();$('drop').hidden=true;
  if(!$('dialog').open)attach(Array.from(e.dataTransfer.files));
});
$('sample').onclick=()=>attach([new File([
  'Harbor Studio | Launch brief\nThe public launch is scheduled for 14 September 2027.\nMira Shah leads the launch team.\nThe approved budget is ₹480,000, including ₹80,000 for marketing.\nThe pilot will cover Mumbai and Pune.\nThe main risk is a delay in vendor approvals.\nThe team will review feedback every Friday.'
],'Launch brief.txt',{type:'text/plain'})]);
function cite(p){
  const label=p.doc.name+' · '+Rag.location(p);
  const b=button(label,()=>preview(p.doc,p.start,p.end),'cite');b.title=label+'\n'+p.text;
  return b;
}
function renderTurn(turn){
  const thread=$('messages');
  if(turn.docs.length){
    const docs=el('div','filelist');docs.append(...turn.docs.map(d=>card(d)));thread.append(docs);
  }
  if(turn.q) thread.append(el('div','user',turn.q));
  const row=el('div','bot'),avatar=el('img'),body=el('div'),ans=el('div','answer');
  avatar.src='./mark.svg';avatar.width=29;avatar.height=29;avatar.alt='Folio';
  const passages=turn.passages||[];
  for(const fact of turn.facts||[]){
    const section=el('section','fact');
    section.append(el('strong','',fact.title),para(fact.detail));
    for(const item of fact.rows){
      const entry=el('div','',item.text+' ');
      for(const ref of item.refs)entry.append(cite(ref));
      section.append(entry);
    }
    ans.append(section);
  }
  if(turn.outline?.length){
    const box=el('details');
    box.append(el('summary','','Reader’s outline · '+turn.outline.length+' sections'));
    for(const s of turn.outline){
      const p=para((s.summary||'Source section')+' ');p.append(cite(s.anchor));box.append(p);
    }
    ans.append(box);
  }
  if(turn.generated){
    ans.append(el('small','',(turn.provider||'Local AI')+' · Check the cited text'));
    for(const part of turn.generated.split(/(\[\d+\])/g)){
      const id=part.match(/^\[(\d+)\]$/)?.[1];
      ans.append(id?cite(passages[Number(id)-1]):part);
    }
  }else if(passages.length && turn.excerpts){
    ans.append(el('small','',turn.message||'Matching passages'));
    for(const p of passages.slice(0,turn.summary?6:turn.compare?Math.max(3,session.docs.length):3)){
      const line=para(p.text+' ');line.append(cite(p));ans.append(line);
    }
  }else if(turn.message)ans.append(el('div','',turn.message));
  if(turn.reason)ans.append(el('small','',turn.reason));
  if(passages.length && !turn.excerpts){
    const box=el('details');
    box.append(el('summary','','View supporting passages ('+passages.length+')'));
    for(const p of passages){const excerpt=para(p.text+' ');excerpt.append(cite(p));box.append(excerpt)}
    ans.append(box);
  }
  body.append(ans);
  if(turn.q && !turn.waiting){
    const copy=button('Copy answer',async()=>{
      try{
        await navigator.clipboard.writeText(ans.innerText);
        copy.textContent='Copied';setTimeout(()=>icon(copy,'copy'),1200);
      }catch{notice('Select the answer to copy it manually.')}
    },'icon','copy');
    body.append(copy);
  }
  row.append(avatar,body);thread.append(row);
}
function render(){
  document.body.classList.toggle('live',!!session);
  $('welcome').hidden=!!session;$('thread').hidden=!session;
  $('messages').replaceChildren();$('suggestions').replaceChildren();
  if(session){
    session.turns.forEach(renderTurn);
    const last=session.turns.at(-1);
    if(last && !last.q){
      const prompts=session.docs.length===1 && session.docs[0].name==='Launch brief.txt'?
        ['When is the launch?','What is the budget?','What is the main risk?']:
        ['Summarize the document','What are the key points?'];
      prompts.push('Check for errors');
      if(session.docs.length>1)prompts.push('Compare the key points across documents');
      for(const text of prompts)$('suggestions').append(button(text,()=>{q.value=text;resize();$('composer').requestSubmit()}));
    }
  }
  q.placeholder=session?(ai==='cloud'?'Ask OpenRouter using document text…':'Ask a follow-up…'):'Say hello or ask about your files…';
  attachments();historyList();resize();
  $('thread').scrollTop=$('thread').scrollHeight;
}
// One request at a time. A cancellation terminates inference without sending any data.
function runModel(input){
  return new Promise((resolve,reject)=>{
    worker??=new Worker('./model.js',{type:'module'});
    let timer;
    function reset(){clearTimeout(timer);timer=setTimeout(()=>fail('The local model timed out.'),300000)}
    function finish(){clearTimeout(timer);stop=null;controls()}
    function fail(msg){worker?.terminate();worker=null;finish();reject(Error(msg))}
    stop=()=>fail('Processing stopped.');
    worker.onerror=()=>fail('Local AI is unavailable. Check HTTPS and your connection.');
    worker.onmessage=({data})=>{
      reset();
      if(data.status)return notice(data.status);
      if(data.error)return fail(data.error);
      finish();resolve(data.vectors??data.text);
    };
    reset();controls();worker.postMessage(input);
  });
}
const embed=texts=>runModel({texts});
async function prepare(docs){
  for(const d of docs){
    if(!d.profile?.parts){
      notice('Reading all '+d.lines.length.toLocaleString()+' lines · '+d.name);
      try{d.profile=await Vectors.prepare(d,embed,notice)}
      catch(e){
        if(e.message==='Processing stopped.')throw e;
        d.profile={type:d.ext.toUpperCase(),error:e.message};
      }
    }
    if(ai===true && !d.reading?.complete){
      try{await Dialogue.read(d,runModel,embed,notice)}
      catch(e){
        if(e.message==='Processing stopped.')throw e;
        d.reading??={sections:[]};d.reading.error=e.message;
      }
    }
    d.facts=Reason.inspect(d);
  }
}
function overview(docs,issues){
  return {title:docs.length===1?docs[0].profile.type+' · '+docs[0].lines.length.toLocaleString()+' lines read':docs.length+' documents analyzed',
    detail:issues.length?issues.length+' potential issue'+(issues.length===1?'':'s')+' found. Ask “Check for errors” for details.':'The document type is estimated from the text.',
    rows:docs.map(d=>{
      const p=d.profile;
      const read=d.reading;
      const progress=read?.complete?' · '+read.total+' section'+(read.total===1?'':'s')+' analyzed':read?.error?' · Reader incomplete. '+read.error:'';
      return {text:(docs.length>1?d.name+' · '+p.type+' · ':'')+(p.parts?p.parts.length+' semantic passages · '+(p.cached?'reused saved vectors':p.saved?'indexed on this device':'in memory only'):'Vector indexing unavailable. '+p.error)+progress,
        refs:[lineRefForDoc(d)]};
    })};
}
function lineRefForDoc(doc){
  return {doc,start:0,end:Math.min(1,doc.lines.length-1),text:doc.lines.slice(0,2).map(l=>l.text).join(' ')};
}
async function answer(turn){
  const {docs,idx}=session;
  const rawQuestion=turn.q;
  const past=Dialogue.history(session.turns);
  const kind=Dialogue.social(rawQuestion);
  turn.facts=[];turn.message='';
  let rawPlan='';
  if(kind){
    turn.social=true;
    if(ai===true && kind==='chat'){
      try{
        const reply=await runModel({role:'conversation',messages:Dialogue.smallTalk(kind,rawQuestion,true),limit:44,label:'Replying…'});
        turn.message=Dialogue.friendly(kind,reply,true);return;
      }catch(e){if(e.message==='Processing stopped.')throw e}
    }
    turn.message=Dialogue.fallback(kind,true);return;
  }
  const general=Brief.requested(rawQuestion);
  if(ai===true && general){
    turn.facts=docs.map(Brief.build);
    turn.summary=true;
    if(docs.some(d=>!d.reading?.complete))turn.reason='Overview based on the extracted text. Full model analysis was incomplete.';
    return;
  }
  if(ai===true && rawQuestion){
    notice('Interpreting your question…');
    try{
      rawPlan=await runModel({role:'conversation',label:'Understanding the question…',messages:Dialogue.planPrompt(rawQuestion,past),limit:54});
      turn.planned=true;
    }catch(e){
      if(e.message==='Processing stopped.')throw e;
      turn.reason='The conversation model was unavailable. Used your original question.';
    }
  }
  const plan=Dialogue.resolve(rawQuestion,past,rawPlan);
  if(plan.chat){turn.social=true;turn.message=Dialogue.friendly('chat',plan.chat,true);return}
  const question=plan.spoken,previous=plan.context,issues=Reason.review(docs);
  if(ai===true && docs.some(d=>!d.reading?.complete))turn.reason='Full-document analysis was incomplete. The available source text is still searchable.';
  const review=Reason.isReview(question);
  const typeOnly=/\b(what (kind|type|sort) of (file|document)|identify (the |this )?(document|file) type|what document is this)\b/i.test(question);
  if(!question || (typeOnly && !review && !/summar|explain|why| and /i.test(question))){
    turn.facts.push(overview(docs,issues));
    turn.outline=docs.flatMap(d=>d.reading?.sections||[]);
    turn.message=!question?'What would you like to know?':'';
    return;
  }
  if(review)turn.facts.push(Reason.findings(issues));
  const analysis=review?null:(Reason.timeline(question,docs)||Reason.calculate(question,docs));
  if(analysis)turn.facts.push(...analysis);
  const relevant=issues.filter(x=>x.kind==='Possible conflict' && x.refs.some(ref=>ref.text.toLowerCase().split(/[:=]|\bis\b|\bwas\b/)[0].trim().split(' ').some(w=>w.length>3 && question.toLowerCase().includes(w))));
  if(!review && relevant.length)turn.facts.push(Reason.findings(relevant));
  if(analysis){
    const errors=issues.filter(x=>/total|timeline/i.test(x.kind));
    if(errors.length)turn.facts.push(Reason.findings(errors));
    return;
  }
  if(!review && relevant.length)return;
  if(review && issues.length && !/explain|why|reason|argument|logic|assumption|grammar|typo|writing|style/i.test(question))return;
  turn.summary=review||general||/summar|overview|key (points|findings|takeaways)|main (idea|point)|highlights|explain (it|this document)/i.test(question);
  turn.compare=/compare|across|both|difference|versus|contrast/i.test(question);
  const lexical=Rag.retrieve(idx,question,previous);
  let sources=lexical;
  if(docs.every(d=>d.profile.parts)){
    notice('Searching the vector database…');
    try{
      const [vector]=await embed([plan.query]);
      sources=Vectors.search(docs,vector,lexical,turn.summary,turn.compare);
      if(!sources.length && lexical.length)sources=lexical;
    }catch(e){
      if(e.message==='Processing stopped.')throw e;
      turn.reason='Semantic search failed. Used text matches as backup.';
    }
  }else turn.reason='Vector indexing failed. Used text matches as backup. Resend a question to retry indexing.';
  turn.passages=sources;
  if(!sources.length && ai && general){turn.facts=docs.map(Brief.build);return}
  if(!sources.length){
    turn.message='I couldn’t establish that from the available evidence. Which section or details should I use?';
    return;
  }
  if(!ai){
    turn.excerpts=true;turn.message='Source passages';return;
  }
  if(ai==='cloud'){
    const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),65000);
    stop=()=>ctrl.abort();controls();notice('Asking a free model through OpenRouter…');
    try{
      const result=await Cloud.ask(question,previous,sources,turn.summary,ctrl.signal);
      turn.provider='OpenRouter · '+result.model;
      turn.generated=Cloud.validate(result.raw,sources);
      if(!turn.generated)turn.message='The cloud response lacked verifiable citations.';
    }catch(error){
      turn.message=error.message;
      if(!Cloud.connected())modeChoice(true);
    }finally{clearTimeout(timer);stop=null;controls()}
    if(!turn.generated && general && !ctrl.signal.aborted){
      turn.reason=turn.message+' Showing the local overview.';
      turn.message='';turn.facts=docs.map(Brief.build);
    }
    return;
  }
  const purpose=review?'review':turn.summary?'overview':'answer';
  notice('Analyzing evidence…');
  const messages=Rag.prompt(question,sources,previous,purpose);
  const raw=await runModel({role:'reader',messages,label:'Answering from source passages…'});
  turn.generated=Rag.validate(raw,sources);
  if(!turn.generated && !/UNKNOWN/i.test(raw)){
    notice('Checking the answer against its sources…');
    const retry=messages.slice();
    retry[retry.length-1]={role:'user',content:messages.at(-1).content+'\nAnswer with one supported sentence and the exact source ID in brackets. Do not invent facts. Use UNKNOWN if uncertain.'};
    turn.generated=Rag.validate(await runModel({role:'reader',messages:retry,label:'Checking sources…'}),sources);
  }
  if(!turn.generated && turn.summary && !review && !turn.compare && Brief.requested(question)){
    turn.facts=docs.map(Brief.build);return;
  }
  if(!turn.generated)turn.message=review?'I couldn’t verify any further issue from the selected passages.':'I couldn’t verify an answer against the cited text. Open the supporting passages to inspect the evidence.';
  if(turn.generated && review)turn.reason='Model observations are tentative. Check the cited passages before treating them as errors.';
}
$('composer').onsubmit=async e=>{
  e.preventDefault();
  if(stop){stop();return}
  const question=q.value.trim();
  if(!busy && !files().length && Dialogue.social(question)){
    notice(Dialogue.fallback(Dialogue.social(question),false));q.value='';resize();q.focus();return;
  }
  if(!Rag.canSend(files(),!!session,question,busy))return;
  busy=true;controls();
  try{
    const docs=files();
    notice('Preparing documents…');
    await prepare(docs);
    const idx=pending.length?Rag.index(docs):session.idx;
    if(!session){
      session={title:question.slice(0,64)||docs[0].name,docs:[],turns:[]};
      chats.unshift(session);
    }
    session.docs=docs;session.idx=idx;
    const turn={q:question,docs:pending,waiting:true,message:Dialogue.social(question)?'Replying…':'Reviewing the document…'};
    session.turns.push(turn);pending=[];q.value='';render();notice();
    await answer(turn);
    turn.waiting=false;notice();
  }catch(err){
    const t=session?.turns.at(-1);
    if(t?.waiting){t.waiting=false;t.message=err.message;notice()}
    else notice(err.message,true);
  }finally{
    busy=false;render();q.focus();
  }
};
if(!Cloud.callback())render();
