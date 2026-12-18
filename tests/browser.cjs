// Run with a local server on port 8080 and Playwright installed.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch({headless:true});
  try {
    const page=await browser.newPage();
    const errors=[];
    page.on('pageerror',e=>{console.error(e.message);errors.push(e.message)});
    page.on('requestfailed',r=>console.error('Request failed',r.url(),r.failure().errorText));
    page.setDefaultTimeout(45000);
    // Isolate file readers, UI and storage from generation latency. The
    // inference job tests the real model and its vectors in Chromium.
    async function mock(){
      await page.waitForFunction(()=>!busy);
      await page.evaluate(()=>{
        runModel=async data=>{
          if(data.texts)return data.texts.map(()=>Float32Array.of(1,0));
          if(data.task==='rank')return data.pairs.map((_,i)=>-i);
          if(data.task==='check')return data.pairs.map(()=>[.98,.01,.01]);
          if(data.label.startsWith('Reading'))return 'Document | Summary';
          if(data.label.startsWith('Understanding'))return '';
          const text=data.messages.at(-1).content;
          if(text.includes('480,000'))return 'The budget is ₹480,000 [1].';
          if(text.includes('July'))return 'The pilot starts in July [1].';
          return 'Funding is 15800 [1].';
        };
      });
    }
    await page.goto('http://127.0.0.1:8080/?code=obsolete');
    assert(!page.url().includes('code='));
    assert.equal(await page.locator('#mode,#authorize,#cloudMode').count(),0);
    await mock();
    const send=page.locator('#send'),q=page.locator('#question');
    assert(await send.isDisabled());
    await q.fill('Hello');
    await send.click();
    assert.match(await page.locator('#notice').innerText(),/Hello/);
    assert.equal(await page.locator('.chat').count(),0);
    await q.fill('What is the budget?');
    assert(await send.isDisabled());
    await page.click('#sample');
    await page.click('#attachments .card > button:first-child');
    await page.getByText(/The approved budget/).waitFor();
    await page.click('#close');
    await send.click();
    await page.waitForFunction(()=>!busy);
    assert.equal(await page.evaluate(()=>session.turns[0].audit?.engine),'LangChain.js');
    await page.locator('.answer .cite').first().click();
    assert.match((await page.locator('.hit').allInnerTexts()).join(' '),/480,000/);
    await page.click('#close');
    await page.evaluate(async()=>{
      const old=await Archive.get(session.id);
      delete old.docs[0].profile.indexVersion;
      old.docs[0].profile.parts[0].vector=new Float32Array(2048);
      await Archive.save(old);
    });
    await page.reload();await mock();
    await page.locator('.chat').first().click();await page.waitForFunction(()=>!busy);
    await q.fill('What is the budget?');await send.click();await page.waitForFunction(()=>!busy);
    assert(await page.evaluate(async()=>{
      const doc=(await Archive.get(session.id)).docs[0];
      return doc.profile.indexVersion===Evidence.version && doc.profile.parts[0].vector.length===2 && doc.reading.complete;
    }));
    assert.match(await page.locator('.answer').last().innerText(),/480,000/);
    console.log('Legacy vector migration from saved text passed');
    await page.click('#fresh');
    await page.setInputFiles('#files',{name:'Notes.txt',mimeType:'text/plain',buffer:Buffer.from('Pilot notes\nThe pilot starts in July.\nAll sales are final.')});
    await send.click();
    await page.getByText(/What would you like to know/).waitFor();
    assert(await send.isDisabled());
    await q.fill('When does the pilot start?');
    await q.press('Enter');
    await page.locator('.answer').last().locator('.cite').first().waitFor();
    assert.match(await page.locator('.answer').last().innerText(),/July/);
    await page.setViewportSize({width:375,height:720});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.click('#showNav');
    await page.locator('.chat').last().click();
    await page.waitForFunction(()=>!busy);
    assert.match(await page.locator('.answer').first().innerText(),/480,000/);
    await page.reload();
    await mock();
    assert(await send.isDisabled());
    for(const [name,term,ref] of [['report.docx','funding','Lines 1–2'],['deck.pptx','funding','Slide 1'],['sheet.xlsx','funding','Row 2'],['report.pdf','funding','Page 1'],['report.odt','funding','Line 1']]){
      await page.reload();
    await mock();
      await page.setInputFiles('#files','fixtures/'+name);
      await q.fill('What is the '+term+'?');
      await send.click({timeout:30000});
      await page.locator('.answer .cite').first().click();
      const hit=(await page.locator('.hit').allInnerTexts()).join(' ');
      assert(hit.includes('15800'),name+' expected amount, received '+hit);
      assert((await page.locator('.cite').first().innerText()).includes(ref),name+' wrong location');
      await page.click('#close');
      console.log(name+' passed');
    }
    // Check both optional runtime modules without downloading the model weights.
    await page.evaluate(async()=>{
      const t=await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.2');
      const m=await import('https://esm.sh/cfb@1.2.2?bundle');
      if(!t.pipeline || !(m.default||m).read) throw Error('External runtime missing');
    });
    await page.setViewportSize({width:1280,height:800});
    await page.click('#fresh');
    const source=Array.from({length:145},(_,i)=>'Line '+i+' describes the quarterly plan for business development.').join('\n');
    const file={name:'long.txt',mimeType:'text/plain',buffer:Buffer.from(source)};
    await page.evaluate(()=>{
      const run=runModel;
      window.seen=[];
      runModel=async data=>{
        if(data.label?.startsWith('Reading'))window.seen.push(data.messages.at(-1).content);
        return run(data);
      };
    });
    await page.setInputFiles('#files',file);
    await send.click();
    await page.waitForFunction(()=>!busy);
    assert(await page.evaluate(()=>window.seen.length>=3 && session.docs[0].lines.every(l=>window.seen.some(s=>s.includes(l.text)))));
    await page.reload();
    await mock();
    await page.locator('.chat').first().click();
    await page.waitForFunction(()=>!busy);
    assert(await page.evaluate(()=>session.docs[0].reading.complete && session.docs[0].lines.length===145));
    page.on('dialog',d=>d.accept());
    await page.locator('.hist.active button[aria-label="Delete chat"]').click();
    await page.waitForFunction(()=>!busy);
    await page.reload();
    await mock();
    assert.equal(await page.getByText('long.txt',{exact:true}).count(),0);
    await page.click('#help');
    await page.locator('.option').click();
    await page.waitForFunction(()=>!busy);
    assert.equal(await page.evaluate(async()=>(await Archive.list()).length),0);
    console.log('All sections, restoration and deletion passed');
    await page.evaluate(()=>{runModel=async()=>{throw Error('Interrupted model')}});
    await page.click('#sample');
    await send.click();
    await page.waitForFunction(()=>!busy);
    assert.match(await page.locator('#notice').innerText(),/Interrupted/);
    assert.equal(await page.evaluate(()=>session),null);
    assert.equal(await page.locator('#attachments .card').count(),1);
    console.log('Interrupted reads retain the attachment and never open an incomplete chat');
    // Only the existing language worker is mocked. Use real solver weights.
    await page.reload();
    await mock();
    for(const [body,question,answer,n] of [
      ['January: $80\nFebruary: $100','What is the percentage change from January to February?',/25%/,2],
      ['Mira is verified.\nIf someone is verified then they are active.\nIf someone is active then they are eligible.','Is Mira eligible?',/Yes\. The stated rules/,3],
      ['Travel: $80\nBudget: $100','What percentage of the budget is travel?',/80%/,2]
    ]){
      await page.click('#fresh');
      await page.setInputFiles('#files',{name:'facts.txt',mimeType:'text/plain',buffer:Buffer.from(body)});
      await q.fill(question);
      await send.click();
      await page.waitForFunction(()=>!busy);
      const result=page.locator('.answer').last();
      assert.match(await result.innerText(),answer);
      assert.match(await result.innerText(),/Folio Reasoner v1/);
      assert.equal(await result.locator('.cite').count(),n);
      await result.locator('.cite').last().click();
      assert((await page.locator('.hit').allInnerTexts()).join(' ').includes(body.split('\n').at(-1)));
      await page.click('#close');
    }
    console.log('Document reasoning with cited numbers and multi-hop rules passed');
    await page.click('#fresh');
    await page.setInputFiles('#files',[
      {name:'plan.txt',mimeType:'text/plain',buffer:Buffer.from('The supplier of Atlas is Northwind.')},
      {name:'directory.txt',mimeType:'text/plain',buffer:Buffer.from('Northwind | headquarters | Lisbon')}
    ]);
    await q.fill('Where is the headquarters of the supplier of Atlas?');
    await send.click();await page.waitForFunction(()=>!busy);
    const linked=page.locator('.answer').last();
    assert.match(await linked.innerText(),/^Lisbon/);
    assert.equal(await linked.locator('.cite').count(),2);
    for(const [i,expected] of ['Atlas','Lisbon'].entries()){
      await linked.locator('.cite').nth(i).click();
      assert((await page.locator('.hit').allInnerTexts()).join(' ').includes(expected));
      await page.click('#close');
    }
    await page.setInputFiles('#files',[{name:'other.txt',mimeType:'text/plain',buffer:Buffer.from('Northwind headquarters: Rome')}]);
    await q.fill("What is Atlas's supplier's headquarters?");
    await send.click();await page.waitForFunction(()=>!busy);
    assert.match(await page.locator('.answer').last().innerText(),/Conflicting source values/);
    console.log('Two-document inference and conflicting third source passed');
    const href=await page.locator('.devlink').getAttribute('href');
    await page.goto(new URL(href,page.url()).href);
    await page.waitForFunction(()=>document.querySelector('#state')?.textContent==='Complete');
    assert.equal(await page.innerText('#answer'),'25%');
    for(const [i,text] of ['25%','Yes','40%','Pune'].entries()){
      await page.locator('#samples button').nth(i).click();
      assert.equal(await page.innerText('#answer'),text);
    }
    await page.locator('#samples button').first().click();
    await page.fill('#payload',JSON.stringify({op:'change',values:[100,60]}));
    await page.click('#run');
    assert.equal(await page.innerText('#answer'),'-40%');
    await page.fill('#payload','{');
    await page.click('#run');
    assert.equal(await page.innerText('#state'),'Check input');
    await page.click('#reset');
    for(const [i,text] of ['index.cjs','folio_reasoner','core.js'].entries()){
      await page.locator('#platform button').nth(i).click();
      assert((await page.innerText('#snippet')).includes(text));
    }
    await page.setViewportSize({width:375,height:730});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    console.log('Developers playground, SDK samples and mobile checks passed');
    assert.deepEqual(errors,[]);
    console.log('Browser checks passed');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
