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
    page.setDefaultTimeout(12000);
    await page.goto('http://127.0.0.1:8080/');
    const send=page.locator('#send'),q=page.locator('#question');
    assert(await send.isDisabled());
    await q.fill('What is the budget?');
    assert(await send.isDisabled());
    await page.click('#sample');
    await page.click('#attachments .card > button:first-child');
    await page.getByText(/The approved budget/).waitFor();
    await page.click('#close');
    await send.click();
    await page.locator('.answer .cite').first().click();
    assert.match(await page.locator('.hit').first().innerText(),/480,000/);
    await page.click('#close');
    await page.click('#fresh');
    await page.setInputFiles('#files',{name:'Notes.txt',mimeType:'text/plain',buffer:Buffer.from('Pilot notes\nThe pilot starts in July.\nAll sales are final.')});
    await send.click();
    await page.getByText(/What would you like to know/).waitFor();
    assert(await send.isDisabled());
    await q.fill('When does the pilot start?');
    await q.press('Enter');
    await page.locator('.answer .cite').first().waitFor();
    assert.match(await page.locator('.answer').last().innerText(),/July/);
    await page.setViewportSize({width:375,height:720});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.click('#showNav');
    await page.locator('.chat').last().click();
    assert.match(await page.locator('.answer').first().innerText(),/480,000/);
    await page.reload();
    assert(await send.isDisabled());
    for(const [name,term,ref] of [['report.docx','funding','Line 2'],['deck.pptx','funding','Slide 1'],['sheet.xlsx','funding','Row 2'],['report.pdf','funding','Page 1'],['report.odt','funding','Line 1']]){
      await page.reload();
      await page.setInputFiles('#files','fixtures/'+name);
      await q.fill('What is the '+term+'?');
      await send.click({timeout:30000});
      await page.locator('.answer .cite').first().click();
      const hit=await page.locator('.hit').first().innerText();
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
    assert.deepEqual(errors,[]);
    console.log('Browser checks passed');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
