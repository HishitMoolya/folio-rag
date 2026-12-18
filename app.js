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
let chats=[],session=null,pending=[],busy=true,worker=null,stop=null;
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
  for(const id of ['fresh','add','sample']) $(id).disabled=busy;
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
    if(term && ![chat.title,...chat.names,...chat.questions].join(' ').toLowerCase().includes(term))continue;
    const row=el('div','hist'+(chat.id===session?.id?' active':''));
    const link=button(chat.title,()=>navigate(chat),'chat');link.title=chat.title;
    row.append(link,button('Delete chat',async()=>{
      if(busy || !confirm('Delete this chat and its documents?'))return;
      busy=true;controls();
      try{
        if(!chat.temporary)await Archive.remove(chat.id);
        chats=chats.filter(s=>s!==chat);
        if(session?.id===chat.id){session=null;pending=[];q.value='';notice()}
      }catch{notice('Could not delete the saved chat. Please try again.',true)}
      finally{busy=false;render()}
    },'icon','trash'));list.append(row);
  }
  if(!list.children.length)list.append(para(term?'No matching chats':'No chats yet'));
  controls();
}
async function navigate(next){
  if(busy)return;
  if(next && session?.id===next.id){hideNav();return}
  if((pending.length || q.value.trim()) && !confirm('Discard the unsent question and attachments?'))return;
  busy=true;controls();
  try{
    const chat=next?(next.temporary||await Archive.get(next.id)):null;
    if(next && !chat)throw Error('Missing session');
    if(chat)chat.idx=Rag.index(chat.docs);
    session=chat;pending=[];q.value='';notice();hideNav();
  }catch{notice('Could not open the saved chat. Refresh to update the list.',true)}
  finally{busy=false;render();q.focus()}
}
async function save(){
  const {id,title,docs,turns}=session;
  const item={id,title,names:docs.map(d=>d.name),questions:turns.map(t=>t.q)};
  try{await Archive.save(session)}
  catch{item.temporary=session}
  chats=[item,...chats.filter(c=>c.id!==id)];
  return !item.temporary;
}
$('fresh').onclick=()=>navigate(null);
$('help').onclick=()=>modal('How Folio works',
  para('Attach up to six documents with + or drag them here. Click a file to preview its extracted text. Send just a file to start, or add your first question. Shift + Enter adds a new line.'),
  para('Folio Reasoner handles supported calculations and logic locally. Open Developers for the reusable model and examples.'),
  para('One Qwen model reads each extracted section, builds the search index and answers questions. Long files take longer. Check important claims by opening their citations. Ask “Check for errors” to flag possible inconsistencies.'),
  para('This browser saves extracted text, vectors and chat history on this device. Anyone using this browser profile can open saved chats. Delete individual chats in the sidebar or clear all saved chats below. The model download is cached separately.'),
  para('Supported extensions (25 MB per file) — '+Reader.types.join(', ')+'. Scans need OCR first. Line numbers refer to extracted text.'),
  button('Clear all saved chats and documents',async()=>{
    if(busy || !confirm('Permanently delete all Folio chats and documents from this browser?'))return;
    closeModal();busy=true;controls();
    try{await Archive.clear();notice('All saved chats and documents cleared.')}
    catch{notice('Could not clear all data. Close other Folio tabs and retry.',true)}
    finally{chats=await Archive.list().catch(()=>[]);session=null;pending=[];q.value='';busy=false;render()}
  },'option'));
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
  if(turn.outline?.length && !turn.generated){
    const box=el('details');
    box.append(el('summary','','Reader’s outline · '+turn.outline.length+' sections'));
    for(const s of turn.outline){
      const p=para((s.summary||'Source section')+' ');p.append(cite(s.anchor));box.append(p);
    }
    ans.append(box);
  }
  if(turn.generated){
    ans.append(el('small','','Folio'+' · Check the cited text'));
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
  q.placeholder=session?'Ask a follow-up…':'Say hello or ask about your files…';
  attachments();historyList();resize();
  $('thread').scrollTop=$('thread').scrollHeight;
}
// One request at a time. A cancellation terminates inference without sending any data.
function runModel(input){
  return new Promise((resolve,reject)=>{
    worker??=new Worker('./model.js?v=single2',{type:'module'});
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
    if(d.profile?.indexed && d.reading?.complete)continue;
    notice('Reading all '+d.lines.length.toLocaleString()+' lines · '+d.name);
    d.profile??={type:Vectors.classify(d),parts:Vectors.segments(d).map(p=>({...p,doc:d}))};
    await Dialogue.read(d,runModel,notice);
    d.facts=Reason.inspect(d);
    await Vectors.prepare(d,embed,notice);
  }
}
function overview(docs,issues){
  return {title:docs.length===1?docs[0].profile.type+' · '+docs[0].lines.length.toLocaleString()+' lines read':docs.length+' documents analyzed',
    detail:issues.length?issues.length+' potential issue'+(issues.length===1?'':'s')+' found. Ask “Check for errors” for details.':'The document type is estimated from the text.',
    rows:docs.map(d=>{
      const p=d.profile;
      const read=d.reading;
      const progress=' · '+read.total+' section'+(read.total===1?'':'s')+' analyzed';
      return {text:(docs.length>1?d.name+' · '+p.type+' · ':'')+p.parts.length+' passages indexed on this device'+progress,
        refs:[lineRefForDoc(d)]};
    })};
}
function lineRefForDoc(doc){
  return {doc,start:0,end:Math.min(1,doc.lines.length-1),text:doc.lines.slice(0,2).map(l=>l.text).join(' ')};
}
function applyVerified(turn,raw){
  const result=Rag.verify(raw,turn.passages);
  turn.generated=result.text;
  if(result.partial)turn.reason='I left out claims that did not pass the citation check.';
}
async function answer(turn){
  const {docs,idx}=session;
  const rawQuestion=Rag.normalizeQuestion(turn.q);
  const past=Dialogue.history(session.turns);
  const kind=Dialogue.social(rawQuestion);
  turn.facts=[];turn.message='';
  let rawPlan='';
  if(kind){
    turn.social=true;
    if(kind==='chat'){
      try{
        const reply=await runModel({messages:Dialogue.smallTalk(kind,rawQuestion,true),limit:44,label:'Replying…'});
        turn.message=Dialogue.friendly(kind,reply,true);return;
      }catch(e){if(e.message==='Processing stopped.')throw e}
    }
    turn.message=Dialogue.fallback(kind,true);return;
  }
  const education=Reason.education(rawQuestion,docs);
  if(education){turn.facts=education;return}
  const general=Brief.requested(rawQuestion);
  if(general){
    turn.summary=true;
    turn.outline=docs.flatMap(d=>d.reading.sections);
    // For broad questions, cover the beginning, middle and end rather than
    // selecting solely by similarity to a generic word such as “overview”.
    const briefs=docs.map(Brief.build);
    if(docs.length>1 || briefs.some(b=>/’s CV$|Candidate overview/.test(b.title))){
      turn.facts=briefs;
      return;
    }
    const doc=docs[0],parts=doc.profile.parts;
    const sample=parts.length<=8?parts:Array.from({length:8},(_,i)=>{
      const start=Math.floor(parts.length*i/8),end=Math.floor(parts.length*(i+1)/8);
      if(i===0)return parts[0];
      if(i===7)return parts.at(-1);
      return doc.reading.sections.find(s=>s.anchor.start>=parts[start].start && s.anchor.end<=parts[end-1].end)?.anchor||parts[start];
    });
    turn.passages=sample.map((p,i)=>({...p,id:i+1}));
    try{
      const messages=Rag.prompt(rawQuestion,turn.passages,'','overview');
      const raw=await runModel({messages,label:'Summarizing the document…',limit:140});
      applyVerified(turn,raw);
    }catch(e){
      if(e.message==='Processing stopped.')throw e;
    }
    if(!turn.generated){turn.facts=briefs;turn.passages=[]}
    return;
  }
  if(rawQuestion&&!Reason.isReview(rawQuestion)){
    try{
      const result=await DocumentReasoner.answer(rawQuestion,docs);
      if(result){
        turn.facts=[result];turn.reason='Folio Reasoner v1 · Check the original lines below each result.';
        return;
      }
    }catch{turn.reason='The structured solver is unavailable. Using the document reader.'}
  }
  if(rawQuestion && (past.length || rawQuestion.length>90)){
    notice('Interpreting your question…');
    try{
      rawPlan=await runModel({label:'Understanding the question…',messages:Dialogue.planPrompt(rawQuestion,past),limit:54});
      turn.planned=true;
    }catch(e){
      if(e.message==='Processing stopped.')throw e;
      turn.reason='Used your original question for search.';
    }
  }
  const plan=Dialogue.resolve(rawQuestion,past,rawPlan);
  if(plan.chat){turn.social=true;turn.message=Dialogue.friendly('chat',plan.chat,true);return}
  const question=plan.spoken,previous=plan.context,issues=Reason.review(docs);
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
  const [vector]=await embed([Rag.semanticQuery(plan.query)]);
  const sources=Vectors.search(docs,vector,lexical,turn.summary,turn.compare);
  turn.passages=sources;
  if(!sources.length){
    turn.message='I couldn’t find enough evidence for that. Which section should I use?';
    return;
  }
  const purpose=review?'review':turn.summary?'overview':'answer';
  notice('Analyzing evidence…');
  const messages=Rag.prompt(question,sources,previous,purpose);
  const raw=await runModel({messages,label:'Answering from source passages…'});
  applyVerified(turn,raw);
  if(!turn.generated && !/UNKNOWN/i.test(raw)){
    notice('Checking the answer against its sources…');
    const retry=messages.slice();
    retry[retry.length-1]={role:'user',content:messages.at(-1).content+'\nAnswer with one supported sentence and the exact source ID in brackets. Do not invent facts. Use UNKNOWN if uncertain.'};
    applyVerified(turn,await runModel({messages:retry,label:'Checking sources…'}));
  }
  if(!turn.generated)turn.message=review?'I couldn’t verify any further issue from the selected passages.':/UNKNOWN/i.test(raw)?'I couldn’t find enough evidence in the selected passages to answer that.':'The answer didn’t pass the citation check. Try asking about a specific section or figure.';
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
  let changed=false;
  try{
    const docs=files();
    notice('Preparing documents…');
    await prepare(docs);
    const idx=pending.length?Rag.index(docs):session.idx;
    if(!session){
      session={id:crypto.randomUUID(),title:(!Dialogue.social(question) && question.slice(0,64))||docs[0].name,docs:[],turns:[]};
    }
    session.docs=docs;session.idx=idx;
    // Save a usable source-only checkpoint before generating any answer.
    changed=true;
    const attached=pending;
    if(attached.length){
      const checkpoint={q:'',docs:attached,facts:[overview(docs,Reason.review(docs))],message:'What would you like to know?'};
      session.turns.push(checkpoint);
      await save();
      session.turns.pop();
    }
    const turn={q:question,docs:attached,waiting:true,message:Dialogue.social(question)?'Replying…':'Reviewing the document…'};
    session.turns.push(turn);pending=[];q.value='';render();notice();
    await answer(turn);
    turn.waiting=false;notice();
  }catch(err){
    const t=session?.turns.at(-1);
    if(t?.waiting){t.waiting=false;t.message=err.message;notice()}
    else notice(err.message,true);
  }finally{
    if(changed && !await save())notice('Storage unavailable. This chat is only available until you reload.',true);
    busy=false;render();q.focus();
  }
};
async function start(){
  render();
  try{chats=(await Archive.list()).sort((a,b)=>b.updated-a.updated)}
  catch{notice('Browser storage unavailable. Chats will last for this tab only.',true)}
  finally{busy=false;render()}
}
start();
