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
    assert.deepEqual(errors,[]);
    console.log('Browser checks passed');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
