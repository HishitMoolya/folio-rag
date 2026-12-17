// Local readers. File bytes are never used in a request URL or request body.
const Reader = (() => {
  const types='pdf docx doc pptx ppt xlsx odt odp ods txt md markdown csv tsv log json xml yaml yml tex srt vtt'.split(' ');
  const decode=(data,encoding='utf-8')=>new TextDecoder(encoding).decode(data);
  const elements=(el,key)=>Array.from(el.getElementsByTagNameNS('*',key));
  const first=(el,key)=>el.getElementsByTagNameNS('*',key)[0];
  function xml(data) {
    const raw=decode(data);
    if(/<!DOCTYPE|<!ENTITY/i.test(raw)) throw Error('Unsupported XML declarations.');
    const d=new DOMParser().parseFromString(raw,'application/xml');
    if(first(d,'parsererror')) throw Error('Damaged Office XML.');
    return d;
  }
  function collector(name,size) {
    let count=0;
    const doc={name,size,ext:name.split('.').pop().toLowerCase(),lines:[],notes:[]};
    function add(raw,loc=''){
      for(let s of raw.split(/\r\n?|\n|\u2028|\u2029/)){
        s=s.replace(/[\x00-\x1F\s]+/g,' ').trim();
        while(s){
          let end=s.length;
          if(end>700) {
            end=s.lastIndexOf(' ',700);
            if(end<350) end=700;
          }
          const text=s.slice(0,end).trim();
          count+=text.length;
          if(count>3000000 || doc.lines.length>=40000) throw Error('Split this document into smaller files (40,000 lines or 3 million characters max).');
          doc.lines.push({text,loc,n:doc.lines.length+1});
          s=s.slice(end).trimStart();
        }
      }
    }
    return {doc,add};
  }
  // Read only named ZIP members. Limit decompressed bytes before XML parsing.
  function archive(buf) {
    const bytes=new Uint8Array(buf),v=new DataView(buf);
    const u16=i=>v.getUint16(i,true),u32=i=>v.getUint32(i,true);
    let end=bytes.length-22;
    while(end>=Math.max(0,bytes.length-65557) && u32(end)!==0x06054b50) end--;
    if(end<0 || u32(end)!==0x06054b50) throw Error('Invalid or encrypted Office file.');
    const files=new Map();
    let at=u32(end+16),budget=48*1024*1024;
    for(let a=0;a<u16(end+10);a++){
      if(a>=10000 || u32(at)!==0x02014b50) throw Error('Invalid or oversized ZIP directory.');
      const len=u16(at+28),name=decode(bytes.subarray(at+46,at+46+len));
      files.set(name,{offset:u32(at+42),method:u16(at+10),size:u32(at+20),plain:u32(at+24),flags:u16(at+8)});
      at+=46+len+u16(at+30)+u16(at+32);
    }
    async function read(name){
      const f=files.get(name);
      if(!f || f.flags&1 || ![0,8].includes(f.method)) throw Error('Missing or encrypted content in this file.');
      const p=f.offset,start=p+30+u16(p+26)+u16(p+28);
      if(f.plain>budget || f.plain>24000000 || start+f.size>bytes.length) throw Error('Office content exceeds the extraction limit.');
      const data=bytes.subarray(start,start+f.size);
      let stream=new Blob([data]).stream();
      if(f.method===8) stream=stream.pipeThrough(new DecompressionStream('deflate-raw'));
      const reader=stream.getReader(),out=new Uint8Array(f.plain);
      let pos=0;
      while(true){
        const {value,done}=await reader.read();
        if(done) break;
        if(pos+value.length>out.length){await reader.cancel();throw Error('Invalid ZIP size.')}
        out.set(value,pos);pos+=value.length;
      }
      if(pos!==out.length) throw Error('Incomplete Office file.');
      budget-=pos;
      return xml(out);
    }
    return {files,read};
  }
  function paragraphs(root,add,loc){
    for(const p of elements(root,'p')){
      let s='';
      for(const node of elements(p,'*')){
        if(node.localName==='t') s+=node.textContent;
        if(['br','cr'].includes(node.localName)) s+='\n';
        if(node.localName==='tab') s+=' ';
      }
      add(s,loc);
    }
  }
  async function office(buf,{doc,add}){
    const {files,read}=archive(buf),ext=doc.ext;
    const parts=re=>Array.from(files.keys()).filter(s=>re.test(s)).sort((a,b)=>a.localeCompare(b,'en',{numeric:true}));
    if(ext==='docx') {
      paragraphs(await read('word/document.xml'),add,'');
      for(const name of parts(/^word\/(header\d+|footer\d+|footnotes|endnotes)\.xml$/)) paragraphs(await read(name),add,name.split('/')[1].split('.')[0]);
    } else if(ext==='pptx'){
      let names=parts(/^ppt\/slides\/slide\d+\.xml$/);
      if(files.has('ppt/presentation.xml') && files.has('ppt/_rels/presentation.xml.rels')){
        const rels=new Map(elements(await read('ppt/_rels/presentation.xml.rels'),'Relationship').map(r=>[r.getAttribute('Id'),r.getAttribute('Target')]));
        const ordered=elements(await read('ppt/presentation.xml'),'sldId').map(s=>rels.get(s.getAttribute('r:id'))).map(n=>n?.startsWith('/')?n.slice(1):'ppt/'+n);
        if(ordered.length && ordered.every(n=>names.includes(n))) names=ordered;
      }
      for(let i=0;i<names.length;i++) paragraphs(await read(names[i]),add,'Slide '+(i+1));
    } else if(ext==='xlsx'){
      const strings=files.has('xl/sharedStrings.xml')?elements(await read('xl/sharedStrings.xml'),'si').map(t=>t.textContent):[];
      for(const name of parts(/^xl\/worksheets\/sheet\d+\.xml$/)){
        const sheet=name.match(/\d+/)[0];
        for(const row of elements(await read(name),'row')){
          const values=elements(row,'c').map(c=>{
            let value=first(c,'v')?.textContent??first(c,'is')?.textContent??'';
            if(c.getAttribute('t')==='s') value=strings[Number(value)]??'';
            return value?(c.getAttribute('r')||'')+' '+value:'';
          });
          add(values.filter(Boolean).join(' | '),'Sheet '+sheet+' · Row '+row.getAttribute('r'));
        }
      }
    } else {
      const d=await read('content.xml');
      const write=(node,label)=>elements(node,'*').filter(e=>['p','h'].includes(e.localName)).forEach(p=>add(p.textContent,label));
      if(ext==='odp') elements(d,'page').forEach((page,i)=>write(page,'Slide '+(i+1)));
      else if(ext==='ods') elements(d,'table').forEach((t,i)=>write(t,'Sheet '+(i+1)));
      else write(d,'');
    }
  }
  function pdfLines(items) {
    let s='',last;
    const lines=[];
    function flush(){if(s.trim()) lines.push(s.trim());s='';last=null}
    for(const item of items) {
      if(typeof item.str!=='string') continue;
      const [, , , ,x,y]=item.transform;
      const h=Math.max(1,Math.abs(item.height)||10);
      if(last && Math.abs(y-last.y)>h*.45) flush();
      if(last && x-last.right>h*.14 && !s.endsWith(' ')) s+=' ';
      s+=item.str;
      last={y,right:x+item.width};
      if(item.hasEOL) flush();
    }
    flush();return lines;
  }
  async function pdf(buf,{doc,add},progress){
    const base='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/';
    const lib=await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs');
    lib.GlobalWorkerOptions.workerSrc=base+'build/pdf.worker.min.mjs';
    const job=lib.getDocument({data:new Uint8Array(buf),isEvalSupported:false,cMapUrl:base+'cmaps/',cMapPacked:true,standardFontDataUrl:base+'standard_fonts/'});
    let empty=0;
    try{
      const book=await job.promise;
      if(book.numPages>600) throw Error('Split PDFs longer than 600 pages.');
      for(let i=1;i<=book.numPages;i++){
        progress('Reading page '+i+' of '+book.numPages);
        const page=await book.getPage(i);
        const lines=pdfLines((await page.getTextContent()).items);
        if(!lines.length) empty++;
        for(const s of lines) add(s,'Page '+i);
        page.cleanup();
      }
      if(empty) doc.notes.push(empty+' PDF page(s) had no readable text. Run OCR to include scans.');
    } finally {await job.destroy()}
  }
  // Legacy binary Office streams. No macros are loaded or executed.
  async function legacy(buf,{doc,add}){
    const mod=await import('https://esm.sh/cfb@1.2.2?bundle');
    const cfb=mod.default||mod, file=cfb.read(new Uint8Array(buf),{type:'array'});
    const stream=name=>new Uint8Array(cfb.find(file,name)?.content||[]);
    const view=b=>new DataView(b.buffer,b.byteOffset,b.byteLength);
    const tidy=s=>s.replace(/[\x07\x0b\x0c]/g,'\n').replace(/[\x00-\x06\x0e-\x1f]/g,' ');
    if(doc.ext==='doc'){
      const w=stream('WordDocument'),f=view(w),flag=f.getUint16(10,true);
      if(flag&0x100) throw Error('Unlock the document in Word first.');
      const table=stream(flag&0x200?'1Table':'0Table'),t=view(table);
      let at=f.getUint32(0x1a2,true);
      while(table[at]===1) at+=3+t.getUint16(at+1,true);
      if(table[at]!==2) throw Error('Convert this file to DOCX and try again.');
      const n=(t.getUint32(at+1,true)-4)/12;
      if(n<1 || !Number.isInteger(n) || n>50000) throw Error('Invalid Word piece table.');
      at+=5;
      const pieces=[];
      let size=0;
      for(let i=0;i<n;i++){
        const len=t.getUint32(at+4*i+4,true)-t.getUint32(at+4*i,true);
        const fc=t.getUint32(at+4*(n+1)+8*i+2,true),compressed=!!(fc&0x40000000);
        const pos=(fc&0x3fffffff)/(compressed?2:1);
        size+=len;
        if(len<0 || size>4000000) throw Error('Invalid or oversized Word text.');
        pieces.push(decode(w.subarray(pos,pos+len*(compressed?1:2)),compressed?'windows-1252':'utf-16le'));
      }
      add(tidy(pieces.join('')));
    } else {
      const data=stream('PowerPoint Document'),v=view(data),seen=new Set();
      function visit(start,end,depth) {
        if(depth>32) throw Error('Invalid slide nesting.');
        for(let p=start;p+8<=end;){
          const kind=v.getUint16(p+2,true),next=p+8+v.getUint32(p+4,true);
          if(next>end) break;
          if((v.getUint16(p,true)&15)===15) visit(p+8,next,depth+1);
          else if(kind===4000 || kind===4008){
            const s=tidy(decode(data.subarray(p+8,next),kind===4000?'utf-16le':'windows-1252'));
            if(!seen.has(s)) add(s,'PPT text');
            seen.add(s);
          }
          p=next;
        }
      }
      visit(0,data.length,0);
    }
    doc.notes.push('Legacy Office extraction may include old revisions or omit text. Save as '+doc.ext.toUpperCase()+'X for best results.');
  }
  async function parse(file,progress=()=>{}){
    const output=collector(file.name,file.size),{doc,add}=output;
    if(!types.includes(doc.ext)) throw Error('Unsupported file. Try PDF, DOCX, PPTX, XLSX, OpenDocument or text.');
    if(file.size>25*1024*1024) throw Error('Files must be 25 MB or smaller.');
    const buf=await file.arrayBuffer();
    if(doc.ext==='pdf') await pdf(buf,output,progress);
    else if(['doc','ppt'].includes(doc.ext)) await legacy(buf,output);
    else if(['docx','pptx','xlsx','odt','odp','ods'].includes(doc.ext)) await office(buf,output);
    else {
      const b=new Uint8Array(buf);
      const s=decode(b,b[0]===255&&b[1]===254?'utf-16le':b[0]===254&&b[1]===255?'utf-16be':'utf-8');
      if(s.includes('\0')) throw Error('This appears to be binary data. Export as text first.');
      add(s);
    }
    if(!doc.lines.length) throw Error('No readable text. For a scan, run OCR and try again.');
    return doc;
  }
  return {parse,types,collector,pdfLines};
})();
if(typeof module!=='undefined') module.exports=Reader;
