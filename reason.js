// Structured evidence extracted across entire documents, independent of top-k retrieval.
// Compute with source values, retaining references for every input and discrepancy.
const Reason=(()=>{
  const months='jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
  const month='(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
  const year='(?:19|20)\\d{2}';
  const date='(?:(?:'+month+'\\.?[ ,\\x27/-]*|(?:0?[1-9]|1[0-2])[/.])?'+year+')';
  const period=new RegExp('\\b('+date+')\\s*(?:[-–—−]|to|until|through|till)\\s*('+date+'|present|ongoing|current(?:ly)?|now|today|date)\\b','i');
  const employment=/^(?:(?:work|relevant|career|prior|professional|industry|employment|job|internship|full[- ]time|technical|corporate|practical)\s+){0,3}(?:experience[s]?|employment|history|internships?|work|employment record)\s*:?$/i;
  const other=/^(?:(?:academic|personal|technical|selected|key|additional|volunteer|professional|educational)\s+)?(?:education|qualifications?|projects?|skills|certifications?|achievements?|awards?|courses?|interests|languages|training|activities|publications|summary|volunteering|references|background|hobbies|profile)\s*:?$/i;
  const role=/\b(analyst|design\w*|engineer|manager|consultant|developer|intern\w*|assistant|associate|officer|executive|specialist|trainee|founder|lead|director|researcher|architect|freelance\w*|scientist|coordinator|technician|professor|employee|worked|employed|ltd|pvt|inc|corp|llc)\b/i;
  const academics=/\b(university|school|bachelor|college|institute|master of|degree|graduation|gpa|cgpa|b\.?tech|b\.?sc|high school)\b/i;
  const lineRef=(doc,start,end=start)=>({doc,start,end,text:doc.lines.slice(start,end+1).map(l=>l.text).join(' ')});
  const plain=s=>s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  // Education lists often spread one entry over several lines. Keep each
  // source line attached to its field and never infer a completed degree.
  function education(q,docs){
    const query=plain(q).replace(/^(?:please |tell me |give me |show me |can you |list |provide |explain )+/,'');
    if(!/^(?:(?:what|whats|what is|what are|which|which is|details of|details about) )?(?:(?:my|the|his|her|their|your|candidate s) )?(?:graduation|education|degree|degrees|qualifications?|educational qualifications?|academic background|academic qualifications?)(?: details?| info| information| background| summary| do i have| did i complete)?$/.test(query))return null;
    const heading=/^(?:education(?:al)?(?: background| details| qualifications?| history)?|academics?|academic (?:background|record|details|qualifications?)|qualifications?|degrees?)$/;
    const credential=/\b(?:[bm]\s*\.?\s*(?:tech|eng|sc|com|ca|arch|ed|pharm|ba)|[BM]\.\s*[AE]|ph\.?\s*d|bachelor(?:['’]s)?|master(?:['’]s)? (?:of|in)|doctor of|diploma|degree in)\b/i;
    const institution=/\b(university|institute|college|school|academy|polytechnic)\b/i;
    const results=[];
    for(const doc of docs){
      const rows=[];
      let inside=false,near=-10,hasDegree=false;
      for(let i=0;i<doc.lines.length;i++){
        const text=doc.lines[i].text, key=plain(text);
        if(heading.test(key)){inside=true;near=i;continue}
        if(other.test(text)||employment.test(text)||/^(?:technical skills|professional summary|personal projects|links|contact|positions of responsibility|extra curricular activities|experience and projects)$/.test(key)){
          inside=false;near=-10;continue;
        }
        const degree=credential.test(text);
        const excluded=/\b(?:requirements?|required|preferred|must have|eligible|minimum|seeking|applicants?|vacancy)\b/i.test(text);
        if(excluded){inside=false;near=-10;continue}
        if(!inside && degree && !/résumé/i.test(doc.profile?.type||'') &&
          !/^(?:degree|education|qualifications?)\s*[:|–-]/i.test(text) &&
          !institution.test(text) && !institution.test(doc.lines[i+1]?.text||'') && !institution.test(doc.lines[i-1]?.text||''))continue;
        if(!inside && !degree && i-near>2 && !(institution.test(text) && credential.test(doc.lines[i+1]?.text||'')))continue;
        if(inside && i-near>5 && !degree){inside=false;continue}
        const grade=/\b(?:cgpa|gpa|grade|score|percentage)\b/i.test(text);
        const dates=/\b(?:19|20)\d{2}\b/.test(text);
        const school=institution.test(text);
        const label=degree?'Qualification':school?'Institution':grade?'Result':dates && (period.test(text)||/^(?:expected|graduat\w*|class of|batch|year|\d{4})/i.test(text))?'Dates listed':null;
        if(!label){
          if(inside && (text.length>140 || /^[A-Z &/]{4,}:?$/.test(text)))inside=false;
          continue;
        }
        if(degree){hasDegree=true;near=i}
        if(text.length>320)continue;
        const value=text.replace(/^(?:degree|institution|qualification|education)\s*:\s*/i,'');
        rows.push({text:label+' — '+value,refs:[lineRef(doc,i)]});
      }
      if(!hasDegree || !rows.some(r=>r.text.startsWith('Qualification')))return null;
      results.push({title:docs.length===1?'Education':doc.name+' · Education',detail:'',rows});
    }
    return results.length?results:null;
  }
  const fmt=n=>n.toLocaleString('en-US',{maximumFractionDigits:2});
  function stamp(s,now){
    const yr=s.match(/(?:19|20)\d{2}/);
    if(!yr)return {at:now,live:true};
    const prefix=s.slice(0,yr.index).trim();
    const m=/^\d/.test(prefix)?parseInt(prefix)-1:months.indexOf(prefix.slice(0,3).toLowerCase());
    return {at:Number(yr[0])*12+Math.max(0,m),rough:m<0};
  }
  function duration(n){
    const years=Math.floor(n/12),months=n%12;
    return [years?years+' year'+(years===1?'':'s'):'',months?months+' month'+(months===1?'':'s'):''].filter(Boolean).join(' ')||'0 months';
  }
  function union(rows){
    let n=0,last=-Infinity;
    for(const r of [...rows].sort((a,b)=>a.start-b.start)){
      n+=Math.max(0,r.end-Math.max(last,r.start));last=Math.max(last,r.end);
    }
    return n;
  }
  function readAmount(s){
    // Simple labelled values only. Reject multi-column numbers, IDs and dates.
    const m=s.match(/^(.{1,90}?)\s*(?:[:=|,]|\bis\b|\bwas\b|\s)\s*((?:USD|INR|EUR|GBP|Rs\.?|[₹$€£])?)\s*([-+]?\d[\d,]*(?:\.\d{1,2})?)\s*(%|USD|INR|EUR|GBP)?\.?$/i);
    if(!m || !/[a-z]/i.test(m[1]) || /\d|\b(?:phone|id|zip|account|page|code|year|date|order number)\b/i.test(m[1]))return;
    const value=Number(m[3].replaceAll(',','')),unit=(m[2]||m[4]||'').toUpperCase();
    if(!Number.isFinite(value) || (!unit && value>=1900 && value<=2100))return;
    const label=m[1].trim().replace(/[=:|,]+$/,'').trim();
    return {label,unit,value,key:plain(label),total:/\b(total|subtotal|sum|net|balance)\b/i.test(label)};
  }
  function inspect(doc,clock=new Date()){
    const issues=[],periods=[],amounts=[],fields=[],lines=doc.lines;
    const now=clock.getFullYear()*12+clock.getMonth();
    const hasWork=lines.some(l=>employment.test(l.text));
    let section='',group=[],prior=-2,prevRange=-1;
    const flag=(kind,message,...refs)=>issues.push({kind,message,refs});
    const short=s=>s && s.length<92 && !/^[•*▪➢►]|^[-–]\s|[.!?]$/.test(s) && !employment.test(s) && !other.test(s) && !period.test(s);
    for(const [i,line] of lines.entries()){
      const s=line.text,ref=lineRef(doc,i);
      if(employment.test(s))section='work';
      if(other.test(s))section='other';
      if(/�{2,}/.test(s))flag('Extraction','Some characters could not be decoded. Check the original file.',ref);
      const iso=/\b((?:19|20)\d\d)[/-](\d{1,2})[/-](\d{1,2})\b/g;
      const calendar=new RegExp('\\b(\\d{1,2})\\s+('+month+')\\s+('+year+')\\b|\\b('+month+')\\s+(\\d{1,2}),?\\s+('+year+')\\b','gi');
      function valid(raw,y,m,d){
        if(m<1||m>12||d<1||d>new Date(y,m,0).getDate())flag('Invalid date',raw+' is not a calendar date.',ref);
      }
      for(const m of s.matchAll(iso))valid(m[0],+m[1],+m[2],+m[3]);
      for(const m of s.matchAll(calendar))valid(m[0],+(m[3]||m[6]),months.indexOf((m[2]||m[4]).slice(0,3).toLowerCase())+1,+(m[1]||m[5]));
      const match=s.match(period);
      if(match){
        const a=stamp(match[1],now),b=stamp(match[2],now);
        let start=i,end=i;
        const own=s.replace(match[0],'').replace(/^[\s–—|,():-]+|[\s–—|,():-]+$/g,'');
        let label=own;
        if(!own || role.test(own)){
          const before=lines[i-1]?.text,after=lines[i+1]?.text;
          if(i-1>prevRange && short(before) && (!own || !/[|,@]|\bat\b/i.test(own)) && !/@\w+\.|https?:/.test(before)){
            start--;label=[before,own].filter(Boolean).join(' · ');
            if(!own && i-2>prevRange && short(lines[i-2]?.text) && (role.test(before)||role.test(lines[i-2].text))){
              start--;label=lines[start].text+' · '+label;
            }
          }else if(!own && short(after)){label=after;end++}
        }
        prevRange=end;
        const context=lineRef(doc,start,end);
        const work=section!=='other' && !academics.test(label) && (section==='work'||role.test(label)||(!hasWork && doc.profile?.type==='Résumé'));
        if(a.at>b.at)flag('Invalid timeline',match[0]+' ends before it starts.',context);
        else if(a.rough && b.rough && a.at===b.at)flag('Missing detail','Both dates show the same year without months. Duration is unknown.',context);
        else periods.push({label:label||'Unlabelled period',range:match[0],work,intern:/\bintern(ship)?\b/i.test(label)||/^intern/i.test(lines[start-1]?.text||''),
          start:a.at,end:b.at+(b.rough?0:1),rough:a.rough||b.rough,live:b.live,ref:context});
      }
      const amount=readAmount(s);
      if(amount){
        const item={...amount,ref};
        amounts.push(item);
        if(prior!==i-1 || group.at(-1)?.unit!==item.unit)group=[];
        if(item.total){
          if(group.length>=2 && group.length<=200 && item.unit!=='%' && new Set(group.map(x=>x.key)).size===group.length){
            const total=group.reduce((n,x)=>n+x.value,0);
            if(Math.abs(total-item.value)>.005)flag('Check total','The preceding '+group.length+' values add up to '+item.unit+fmt(total)+'. The stated '+item.label.toLowerCase()+' is '+item.unit+fmt(item.value)+', a difference of '+item.unit+fmt(Math.abs(total-item.value))+'. Check for missing adjustments.',lineRef(doc,group[0].ref.start,i-1),ref);
          }
          group=[];
        }else group.push(item);
        prior=i;
      }
      const field=s.match(/^(.{2,48}?)(?:\s*[:=]\s*|\s+is\s+|\s+was\s+)(.{1,90})$/i);
      if(field && /[a-z]/i.test(field[1]) && !/https?:/i.test(s)){
        const key=plain(field[1]).replace(/^the /,'');
        const value=field[2].trim().replace(/\.$/,'');
        fields.push({key,label:field[1],value,ref});
        if(/^(?:n\/a|tbd|unknown|missing|not specified|\?+|_+|pending)$/i.test(value))flag('Missing detail',field[1]+' has no confirmed value.',ref);
      }
    }
    // Compare ISO dates only when there is a single unambiguous pair for the same label.
    const pairs=new Map();
    for(const f of fields){
      const side=f.key.match(/^(.*?)(?:\s+)?(start|starts|begin|begins|end|ends|finish|finishes)(?: date)?$/);
      if(!side || !/^\d{4}-\d{2}-\d{2}$/.test(f.value))continue;
      const group=pairs.get(side[1])||{start:[],end:[]};
      group[/^s|^b/.test(side[2])?'start':'end'].push(f);
      pairs.set(side[1],group);
    }
    for(const pair of pairs.values()){
      if(pair.start.length!==1||pair.end.length!==1)continue;
      const a=pair.start[0],b=pair.end[0];
      if(a.value>b.value)flag('Invalid timeline','The end date '+b.value+' is earlier than the start date '+a.value+'.',a.ref,b.ref);
    }
    return {issues,periods,amounts,fields};
  }
  function review(docs){
    const issues=docs.flatMap(d=>d.facts.issues),seen=new Map(),flagged=new Set();
    for(const doc of docs){
      for(const msg of doc.notes||[])issues.push({kind:'Extraction',message:msg,refs:[]});
      for(const f of doc.facts.fields){
        if(!f.key || flagged.has(f.key) || /^(?:name|company|date|role|description|item|amount|title|page|email|phone|address|location|note|status)$/.test(f.key))continue;
        const last=seen.get(f.key);
        if(last && last.value.toLowerCase().replaceAll(',','')!==f.value.toLowerCase().replaceAll(',','')){
          issues.push({kind:'Possible conflict',message:f.label+' has two values, “'+last.value+'” and “'+f.value+'”. Check whether the scope or version changed.',refs:[last.ref,f.ref]});
          flagged.add(f.key);
        }
        seen.set(f.key,f);
      }
    }
    return issues;
  }
  function timeline(question,docs){
    if(/\b(requires?|required|requirement[s]?|minimum|eligib\w*|qualif\w*|must have|preferred)\b/i.test(question))return;
    const work=/\b(exp|experience|work|worked|work history|work experience|employment|employers?|career|jobs?|internships?|employed|companies)\b/i.test(question);
    if(!/\b(how (many|long|much)|total|calculate|duration|combined|years?|yrs?|months?|tenure|where|when|list|which companies|work history|timeline|length)\b/i.test(question))return;
    if(!work && !/\b(duration|timeline|how long|years|months|periods|tenure)\b/i.test(question))return;
    if(!work && /\b(cost|money|amount|refund|payment|fees?|sales|revenue|price)\b/i.test(question))return;
    const results=[];
    for(const d of docs){
      let rows=d.facts.periods.filter(r=>!work||r.work);
      if(!rows.length)continue;
      const excl=/\b(exclud\w*|without|except|ignore|full.time only)\b/i.test(question);
      if(excl)rows=rows.filter(r=>!r.intern);
      else if(/\binternships?\b/i.test(question) && !/\b(include|including|with|experience|work)\b/i.test(question))rows=rows.filter(r=>r.intern);
      const words=new Set(plain(question).split(' '));
      const named=rows.filter(r=>plain(r.label).split(' ').some(w=>w.length>2 && words.has(w) && !/^(work|experience|total|project|internship|intern|job|the|and|for|from|with|period|time|services|company|ltd|inc|was|this|that|how|many|years|months)$/.test(w)));
      const target=plain(question).match(/\b(?:at|for|with|during|in|on)\s+(?:the\s+)?([a-z0-9]+(?:\s+[a-z0-9]+)?)/);
      const specific=target && !/^(?:total|all|both|each|my|our|every|years?|months?|this|these|that|various|different|work|jobs?|employment|experience|companies|past|full|entire|calendar|previous|career|document|resume|cv)\b/.test(target[1]);
      if(specific){
        const key=target[1].split(' ')[0];
        const matched=rows.filter(r=>plain(r.label).split(' ').includes(key));
        if(!matched.length)continue;
        rows=named.length && /\b(and|or)\b/i.test(question)?named:matched;
      }else if(named.length && /\b(at|for|in|with|on|during)\b/i.test(question))rows=named;
      else if(!work && !named.length && rows.some(r=>r.work) && rows.some(r=>!r.work))continue;
      if(!rows.length)continue;
      const n=union(rows),sum=rows.reduce((a,r)=>a+r.end-r.start,0);
      const rough=rows.some(r=>r.rough);
      const asof=rows.some(r=>r.live)?' through '+new Date().toLocaleDateString('en',{month:'long',year:'numeric'}):'';
      const notes=['I counted distinct calendar months'+asof+' and excluded gaps.'];
      if(sum>n)notes.push(duration(sum-n)+' of overlapping time counted only once.');
      if(rough)notes.push('Year-only ranges use the difference between years. Exact months are unknown.');
      if(rows.some(r=>r.intern))notes.push('Excluding identified internships, '+duration(union(rows.filter(r=>!r.intern)))+'.');
      if(d.facts.issues.some(x=>x.kind==='Invalid timeline'))notes.push('Reversed ranges were excluded.');
      results.push({title:(docs.length>1?d.name+' · ':'')+(rough?'About ':'')+duration(n)+(work?' of documented experience':' across the dated periods'),
        detail:notes.join(' '),rows:rows.map(r=>({text:r.label+' · '+r.range+' ('+(r.rough?'~':'')+duration(r.end-r.start)+')',refs:[r.ref]}))});
    }
    if(!results.length && /\bat\s+\S+/i.test(question) && docs.some(d=>d.facts.periods.length)){
      return [{title:'No matching dated entry',detail:'I cannot verify a date range for that specific name. I left unrelated dates out.',rows:[]}];
    }
    return results.length?results:undefined;
  }

  function calculate(question,docs){
    const average=/\b(average|mean)\b/i.test(question),difference=/\b(difference|how much more|how much less|gap)\b/i.test(question);
    if(!average && !difference && !/\b(total|combined|sum|add up|how much altogether)\b/i.test(question))return;
    if(/\b(except|excluding|without|omit|remaining|left over|percent|after)\b/i.test(question))return;
    const all=docs.flatMap(d=>d.facts.amounts);
    if(!all.length)return;
    const items=all.filter(x=>!x.total);
    const tokens=plain(question).split(' ').filter(t=>t.length>2 && !/^(what|was|were|are|has|have|the|can|you|tell|show|give|please|how|much|much|does|did|add|get|find|calculate|compute|all|our|this|file|document|listed|figures|values|numbers|items|from|both|each|and|for|between|with|their|into|present|two|together|overall|total|combined|altogether|average|mean|difference|sum|price|cost|costs|payments|amounts|amount|expenses|charges|fees|spend|spent)$/.test(t));
    const terms=[...new Set(tokens)];
    const has=(x,t)=>x.key.split(' ').includes(t);
    const named=items.filter(x=>terms.some(t=>has(x,t)));
    const direct=all.filter(x=>terms.length && terms.every(t=>has(x,t)));
    if(!difference&&!average&&direct.length===1&&named.length<=1){
      const x=direct[0];
      return [{title:x.label+' · '+x.unit+fmt(x.value),detail:'The document gives this value directly.',rows:[{text:'Source',refs:[x.ref]}]}];
    }
    if(terms.length && !terms.every(t=>named.some(x=>has(x,t)))){
      if(!named.length && items.length>=2 && items.some(x=>x.unit) && /\btotal (?:for|of|price|cost|amount|expenses)\b/i.test(question))
        return [{title:'No matching line items',detail:'The listed amounts do not identify that category. I cannot give a reliable total.',rows:[]}];
      return;
    }
    const rows=terms.length?named:items;
    if(rows.some(x=>/\b(?:budget|limit|income|revenue|profit|balance|allowance|available|cap|funding)\b/i.test(x.key)) && !difference && !terms.length)return;
    if(rows.length<2 || rows.length>100 || (difference && rows.length!==2))return;
    if(new Set(rows.map(x=>x.unit)).size>1 || rows[0].unit==='%' || new Set(rows.map(x=>x.key)).size<rows.length)return;
    const contiguous=rows.every((x,i)=>!i || (rows[i-1].ref.doc===x.ref.doc && x.ref.start===rows[i-1].ref.start+1));
    if(named.length<2 && (!contiguous || !/\b(total|combined|average|mean|sum|difference)\b/i.test(question)))return;
    if(named.length<2 && !rows[0].unit && !/\b(values|items|figures|numbers|amounts|costs|expenses|sum|amount|charges|budget)\b/i.test(question))return;
    const sum=rows.reduce((n,x)=>n+x.value,0);
    const op=average?'Average':difference?'Absolute difference':'Sum';
    const value=average?sum/rows.length:difference?Math.abs(rows[0].value-rows[1].value):sum;
    return [{title:op+' of '+rows.length+' item values · '+rows[0].unit+fmt(value),detail:'Using the labelled values below, excluding total rows.',
      rows:rows.map(x=>({text:x.label+' · '+x.unit+fmt(x.value),refs:[x.ref]}))}];
  }
  const isReview=q=>/\b(errors?|mistakes?|inconsisten\w*|contradict\w*|incorrect|discrepanc\w*|wrong|audit|fact.check|missing information|mismatch\w*|typos?|conflicts?|red flags?)\b/i.test(q);
  function findings(issues){
    return {title:issues.length?issues.length+' item'+(issues.length===1?'':'s')+' to check':'No clear issues found by the automatic checks',
      detail:'I checked extracted dates, repeated fields, missing values and simple totals. Different contexts may explain a discrepancy. External facts and original formatting are unverified.',
      rows:issues.slice(0,30).map(x=>({text:x.kind+' · '+x.message,refs:x.refs}))};
  }
  return {inspect,review,education,timeline,calculate,isReview,findings,union};
})();
if(typeof module!=='undefined')module.exports=Reason;
