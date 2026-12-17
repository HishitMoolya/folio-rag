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
let chats=[],session=null,pending=[],busy=false,ai=false,worker=null,stop=null;
const q=$('question'),send=$('send'),fileInput=$('files');
fileInput.accept=Reader.types.map(x=>'.'+x).join(',');
const files=()=>[...(session?.docs||[]),...pending];
function notice(t='',error=false){$('notice').textContent=t;$('notice').className=error?'err':''}
function resize(){q.style.height='auto';q.style.height=Math.min(136,q.scrollHeight)+'px';controls()}
function controls(){
  send.disabled=!stop && !Rag.canSend(files(),!!session,q.value,busy);
  send.title=stop?'Stop generation':!files().length?'Add a document first':session?'Send question':'Start chat';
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
  session=next;pending=[];q.value='';notice();hideNav();render();q.focus();
}
$('fresh').onclick=()=>navigate(null);
$('help').onclick=()=>modal('How Folio works',
  para('Attach up to six documents with + or drag them here. Click a file to preview its extracted text. Send just a file to start, or add your first question. Shift + Enter adds a new line.'),
  para('Quick answers show ranked source passages. Local AI uses a model on your device to write answers from these passages. Always open the citations to check its claims.'),
  para('Files, questions and chats stay in this tab and clear on reload. PDF and legacy Office libraries and the optional AI model load from external hosts. Your browser may cache these downloads.'),
  para('Supported extensions (25 MB per file) — '+Reader.types.join(', ')+'. Scans need OCR first. Line numbers refer to extracted text, so page layout may differ.'));
function modeChoice(enabled){
  ai=enabled;
  $('mode').querySelector('span').textContent=ai?'Local AI':'Quick answers';
  closeModal();notice();q.focus();
}
$('mode').onclick=()=>{
  const option=(label,detail,value)=>{
    const b=button(label,()=>modeChoice(value),'option'+(ai===value?' active':''));
    b.append(el('small','',detail));return b;
  };
  const local=option('Local AI',navigator.gpu?'Generate answers with Qwen2.5 0.5B using WebGPU. The first question downloads several hundred MB. Use Wi-Fi.':'WebGPU is unavailable here. Try a recent Chrome or Edge on HTTPS or localhost.',true);
  local.disabled=!navigator.gpu;
  modal('Answer mode',option('Quick answers','See the most relevant lines immediately, with exact citations.',false),local,
    para('Both modes run on this device. If generation fails or returns invalid citations, Folio shows the original passages.'));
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
  info.append(el('b','',doc.name),el('small','',size(doc.size)+' · '+doc.lines.length.toLocaleString()+' lines'));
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
  if(turn.generated){
    ans.append(el('small','','Local AI · Check the cited text'));
    for(const part of turn.generated.split(/(\[\d+\])/g)){
      const id=part.match(/^\[(\d+)\]$/)?.[1];
      ans.append(id?cite(passages[Number(id)-1]):part);
    }
  }else if(passages.length){
    ans.append(el('small','',turn.message||'Matching passages'));
    for(const p of passages.slice(0,turn.summary?6:turn.compare?Math.max(3,session.docs.length):3)){
      const line=para(p.text+' ');line.append(cite(p));ans.append(line);
    }
  }else ans.textContent=turn.message;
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
      if(session.docs.length>1)prompts.push('Compare the key points across documents');
      for(const text of prompts)$('suggestions').append(button(text,()=>{q.value=text;resize();$('composer').requestSubmit()}));
    }
  }
  q.placeholder=session?'Ask a follow-up…':'Ask anything about your files…';
  attachments();historyList();resize();
  $('thread').scrollTop=$('thread').scrollHeight;
}
function generate(prompt){
  return new Promise((resolve,reject)=>{
    worker??=new Worker('./model.js',{type:'module'});
    const timer=setTimeout(()=>fail('The local model timed out.'),300000);
    function finish(){clearTimeout(timer);stop=null;controls()}
    function fail(msg){worker?.terminate();worker=null;finish();reject(Error(msg))}
    stop=()=>fail('Generation stopped.');
    worker.onerror=()=>fail('Local AI is unavailable. Use HTTPS or localhost and check your connection.');
    worker.onmessage=({data})=>{
      if(data.status)return notice(data.status);
      if(data.error)return fail(data.error);
      finish();resolve(data.text);
    };
    notice('Preparing local AI…');controls();worker.postMessage(prompt);
  });
}
$('composer').onsubmit=async e=>{
  e.preventDefault();
  if(stop){stop();return}
  const question=q.value.trim();
  if(!Rag.canSend(files(),!!session,question,busy))return;
  busy=true;controls();notice('Indexing lines…');
  try{
    await new Promise(r=>setTimeout(r,0));
    const docs=files();
    const idx=pending.length?Rag.index(docs):session.idx;
    if(!session){
      session={title:question.slice(0,64)||docs[0].name,docs:[],turns:[]};
      chats.unshift(session);
    }
    session.docs=docs;session.idx=idx;
    const previous=session.turns.filter(t=>t.q).at(-1)?.q||'';
    const turn={q:question,docs:pending,waiting:true,message:'Finding passages…'};
    session.turns.push(turn);pending=[];q.value='';render();notice();
    if(!question){
      turn.message='I’ve read '+idx.rows.length.toLocaleString()+' lines from '+docs.length+' document'+(docs.length===1?'':'s')+'. What would you like to know?';
    }else{
      turn.summary=/summar|key points|overview|highlights/i.test(question);
      turn.compare=/compare|across|both|difference|versus/i.test(question);
      turn.passages=Rag.retrieve(idx,question,previous);
      if(!turn.passages.length) turn.message='I couldn’t find supporting text for that question. Try a specific name or phrase from the document.';
      else if(ai){
        try{
          const raw=await generate(Rag.prompt(question,turn.passages,previous));
          turn.generated=Rag.validate(raw,turn.passages);
          turn.message='The model returned no verifiable citation. Here are the matching passages.';
        }catch(err){turn.message=err.message+' Showing matching passages.'}
      }else turn.message=turn.summary?'Selected passages · Quick answers':'Matching passages · Quick answers';
    }
    turn.waiting=false;notice();
  }catch(err){
    const t=session?.turns.at(-1);
    if(t?.waiting){t.waiting=false;t.message='Could not finish this answer. Try a shorter question.'}
    notice(err.message,true);
  }finally{
    busy=false;render();q.focus();
  }
};
render();
