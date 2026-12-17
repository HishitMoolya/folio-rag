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
    const work=/\b(exp|experience|worked|work history|work experience|employment|employers?|career|jobs?|internships?|employed|companies)\b/i.test(question);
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
      if(named.length && /\b(at|for|in|with|on|during)\b/i.test(question))rows=named;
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
    return results.length?results:undefined;
  }

  function calculate(question,docs){
    const average=/\b(average|mean)\b/i.test(question),difference=/\b(difference|how much more|how much less|gap)\b/i.test(question);
    if(!average && !difference && !/\b(total|combined|sum|add up|how much altogether)\b/i.test(question))return;
    const items=docs.flatMap(d=>d.facts.amounts).filter(x=>!x.total);
    const terms=plain(question).split(' ').filter(t=>t.length>2 && !/^(what|all|the|how|much|are|total|amount|sum|from|combined|difference|and|for|between|average|costs|expenses)$/.test(t));
    const named=items.filter(x=>x.key.split(' ').some(t=>terms.includes(t)));
    const rows=named.length>=2?named:items;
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
  return {inspect,review,timeline,calculate,isReview,findings,union};
})();
if(typeof module!=='undefined')module.exports=Reason;
