// Document overviews can be grounded in the layout even when a generated
// paragraph is uncited. Never promote generated notes to source text.
const Brief=(()=>{
  function requested(q){
    const s=q.toLowerCase().replace(/[’']/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim()
      .replace(/^(?:please |can you |could you |can u |tell me |give me |show me )+/,'');
    return /^(?:what(?:s| is| are) (?:this|that|it|these|they|the|my|these documents|the attached|the uploaded)(?: (?:document|file|pdf|cv|resume|résumé|text|files|documents|report|presentation|paper))?(?: all| mainly)? about|what does (?:it|this|the document|the file) (?:cover|discuss|describe|say)|what is this|(?:a |an )?(?:short |brief |quick )?(?:summari[sz]e|summary|overview|key points|highlights|explain)(?: of)?(?: (?:this|it|the|my|these|all|documents|document|files|file|pdf|resume|cv|paper|report|in|brief|simple|terms|words|me|to))*|tldr)$/.test(s);
  }
  const section=/^(profile|professional (?:profile|summary)|career objective|summary|objective|about me|education|experience|work experience|projects|skills|technical skills|qualifications|certifications|selected projects|employment history|professional experience|executive summary|abstract|introduction|conclusion|findings|recommendations|results|scope|purpose|overview|background)\s*:?$/i;
  const contact=/https?:|www\.|github\.|linkedin\.|\.com\b|\.app\b|@|(?:\d[\s()+-]*){8}/i;
  function build(doc){
    const lines=doc.lines;
    const ref=(start,end=start)=>({doc,start,end,text:lines.slice(start,end+1).map(l=>l.text).join(' ')});
    const body=lines.slice(0,35).map(l=>l.text).join('\n');
    const headings=lines.map((l,i)=>({i,name:l.text.match(section)?.[1]})).filter(h=>h.name);
    const cv=/(?:^|[\s._-])(?:cv|resume|résumé)(?:$|[\s._-])/i.test(doc.name)
      || /curriculum vitae/i.test(body)
      || (headings.filter(h=>/education|experience|skills|certifications|projects/i.test(h.name)).length>=2 && /profile|candidate|experience|education/i.test(body))
      || (doc.profile?.type==='Résumé' && /profile|education|candidate|skills|experience/i.test(body));
    const type=cv?'CV':doc.profile?.type||'Document';
    const header=lines.slice(0,4).findIndex(l=>!contact.test(l.text)&&!section.test(l.text)&&!/^(\W*cv|resume|résumé|curriculum vitae)$/i.test(l.text)&&l.text.length<110);
    const rows=[];
    function point(text,start,end=start){
      if(text && start>=0)rows.push({text,refs:[ref(start,end)]});
    }
    const candidate=cv&&header>=0?lines[header].text.split(/[|•]/)[0].trim():'';
    const person=/^[\p{Lu}][\p{L}.'’\-]*(?:\s+[\p{Lu}][\p{L}.'’\-]*){1,4}$/u.test(candidate)&&!/manager|candidate|engineer|developer|curriculum|resume|specialist|designer|profile/i.test(candidate)?candidate:'';
    let title=person?person+'’s CV':cv?'Candidate overview':type==='Document'?'Document overview':type+' overview';
    if(cv){
      const headline=lines.slice(0,7).findIndex(l=>/\b(?:candidate|applicant|aspiring)\b/i.test(l.text)&&l.text.length<115&&!contact.test(l.text));
      if(headline>=0){
        const line=lines[headline].text.split(/[|•]/)[0].trim();
        const role=line.replace(/^(?:aspiring|candidate for)\s+|\s+(?:candidate|applicant)$/gi,'').trim();
        if(role && role.length<85)point('The CV presents '+(person||'the applicant')+' as a candidate for '+role+' roles.',person?Math.min(header,headline):headline,headline);
      }else if(person)point('This CV outlines '+person+'’s background and qualifications.',header);
    }
    const intro=headings.find(h=>/profile|summary|abstract|objective|about me|purpose|overview|introduction/i.test(h.name));
    const meaningful=i=>i>=0 && i<lines.length && !section.test(lines[i].text) && !contact.test(lines[i].text) && lines[i].text.length>=24;
    const main=intro&&meaningful(intro.i+1)?intro.i+1:lines.findIndex((l,i)=>meaningful(i)&&i!==header);
    if(!cv && header>=0 && !contact.test(lines[header].text)){
      const topic=lines[header].text;
      point(topic.length<90 && !/[.!?]$/.test(topic)?'The document focuses on '+topic.replace(/[:.]+$/,'')+'.':topic,header);
    }
    if(main>=0){
      let end=main;
      while(end+1<lines.length && end<main+2 && !section.test(lines[end+1].text) && !contact.test(lines[end+1].text) &&
            lines[end+1].loc===lines[main].loc && ref(main,end).text.length<250 &&
            (!/[.?!]$/.test(lines[end].text)||/^(built|developed|automated|deployed|designed|managed|implemented|created|led|delivered|worked)\b/i.test(lines[end+1].text)))end++;
      const description=ref(main,end).text;
      const sentences=description.split(/(?<=[.?!])\s+/).slice(0,3);
      let summary=sentences.join(' ');
      const background=sentences[0].match(/^(.{2,60} graduate) (?:seeking|looking for) (.{3,90}?)(?: position| role| job)?[.]?$/i);
      if(cv && background){
        const who=person||'The applicant';
        const focus=background[1].toLowerCase();
        const extra=sentences.slice(1).filter(s=>/^(built|developed|automated|deployed|designed|managed|implemented|created|led|delivered|worked)\b/i.test(s));
        const activities=extra.map(s=>s.charAt(0).toLowerCase()+s.slice(1).replace(/[.]$/,'').replace(/\bmy\b/gi,'their'));
        summary=who+' is a '+focus+(rows.length?'':' seeking '+background[2]+' role')+'.';
        if(activities.length)summary+=' The CV describes how they '+activities.join(' and ')+'.';
        else if(sentences[1])summary+=' '+sentences[1];
      }
      if(summary.length>390)summary=summary.slice(0,385).replace(/\s+\S*$/,'')+'…';
      point(summary,main,end);
    }
    const topics=headings.filter(h=>h!==intro&&h.i+1<lines.length&&!section.test(lines[h.i+1].text)).slice(0,4);
    if(topics.length>=2){
      const names=topics.map(h=>h.name.toLowerCase());
      rows.push({text:'It also covers '+new Intl.ListFormat('en').format(names)+'.',refs:topics.map(h=>ref(h.i))});
    }
    if(!rows.length){
      const i=lines.findIndex(l=>!contact.test(l.text));
      if(i>=0)point(lines[i].text.slice(0,300),i);
      else point('Only contact information was readable. There is too little text to describe the subject.',0);
    }
    return {title,detail:'',rows};
  }
  return {requested,build};
})();
if(typeof module!=='undefined')module.exports=Brief;