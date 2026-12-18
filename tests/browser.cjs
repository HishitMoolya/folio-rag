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
    await page.goto('http://127.0.0.1:8080/');
    await page.click('#mode');await page.locator('.option').first().click();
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
    await page.locator('.answer .cite').first().click();
    assert.match((await page.locator('.hit').allInnerTexts()).join(' '),/480,000/);
    await page.click('#close');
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
    assert.match(await page.locator('.answer').first().innerText(),/480,000/);
    await page.reload();
    await page.click('#mode');await page.locator('.option').first().click();
    assert(await send.isDisabled());
    for(const [name,term,ref] of [['report.docx','funding','Lines 1–2'],['deck.pptx','funding','Slide 1'],['sheet.xlsx','funding','Row 2'],['report.pdf','funding','Page 1'],['report.odt','funding','Line 1']]){
      await page.reload();
    await page.click('#mode');await page.locator('.option').first().click();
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
    const source=['Delivery terms','The merchant reimburses buyers within seven days of a return.',...Array(25).fill('The warehouse opens early each morning for shipping and delivery.')].join('\n');
    await page.setInputFiles('#files',{name:'rules.txt',mimeType:'text/plain',buffer:Buffer.from(source)});
    await q.fill('When can I get my money back?');
    await send.click();
    await page.locator('.answer .cite').first().waitFor();
    assert.match(await page.locator('.answer p').first().innerText(),/reimburses/);
    assert(await page.evaluate(()=>session.docs[0].profile.parts.every(p=>p.vector.length===384)));
    console.log('Semantic retrieval with no shared keywords passed');
    // Simulate the external OAuth service and API. No credentials or real user files.
    await page.click('#fresh');
    const context=page.context();
    let challenge='',exchanges=0,calls=0;
    await context.route('https://openrouter.ai/**',async route=>{
      const req=route.request(),url=new URL(req.url());
      const headers={'access-control-allow-origin':'*','access-control-allow-headers':'authorization,content-type'};
      if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
      if(url.pathname==='/auth'){
        const callback=new URL(url.searchParams.get('callback_url'));
        challenge=url.searchParams.get('code_challenge');
        assert.equal(url.searchParams.get('code_challenge_method'),'S256');
        callback.searchParams.set('code','test-code');
        return route.fulfill({status:302,headers:{location:callback.href}});
      }
      const body=req.postDataJSON();
      if(url.pathname==='/api/v1/auth/keys'){
        exchanges++;
        assert.equal(body.code,'test-code');
        assert.equal(require('node:crypto').createHash('sha256').update(body.code_verifier).digest('base64url'),challenge);
        return route.fulfill({json:{key:'synthetic-test-only'},headers});
      }
      assert.equal(url.pathname,'/api/v1/chat/completions');
      assert.equal(req.headers()['authorization'],'Bearer synthetic-test-only');
      assert.equal(body.model,'openrouter/free');
      assert(!JSON.stringify(body).includes('private-name.txt'));
      calls++;
      if(calls===2)return route.fulfill({status:429,headers,json:{}});
      const data={claims:[{text:'The pilot starts in July',ids:[1]},{text:'Unsupported claim',ids:[99]}]};
      return route.fulfill({headers,json:{model:'test-free',choices:[{message:{content:JSON.stringify(data)}}]}});
    });
    await page.setInputFiles('#files',{name:'private-name.txt',mimeType:'text/plain',buffer:Buffer.from('The pilot starts in July.')});
    await page.click('#mode');await page.click('#cloudMode');
    assert.equal(calls,0);assert.equal(exchanges,0);
    await page.click('#authorize');
    await page.waitForFunction(()=>document.querySelector('#mode span').textContent==='Free cloud');
    assert.equal(exchanges,1);
    await q.fill('When does the pilot start?');await send.click();
    await page.waitForFunction(()=>!busy);
    assert.equal(calls,1);
    assert.match(await page.locator('.answer').last().innerText(),/pilot starts in July/);
    assert.doesNotMatch(await page.locator('.answer').last().innerText(),/Unsupported claim/);
    await page.locator('.answer .cite').first().click();
    assert.match(await page.locator('.hit').first().innerText(),/July/);
    await page.click('#close');
    await q.fill('When is the pilot?');await send.click();
    await page.waitForFunction(()=>!busy);
    assert.match(await page.locator('.answer').last().innerText(),/free limit/);
    await page.click('#fresh');
    assert.equal(await page.locator('#mode span').textContent(),'Local AI');
    assert.equal(calls,2);
    assert(!await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]).includes('synthetic-test-only')));
    console.log('Simulated PKCE, free routing, invalid citation filtering and rate limit recovery passed');
    assert.deepEqual(errors,[]);
    console.log('Browser checks passed');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
