// Optional heavier integration test. Downloads the model and runs real local inference.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch({headless:true,args:['--disable-webgpu']});
  try{
    const page=await browser.newPage();
    page.on('console',msg=>console.log(msg.text().slice(0,350)));
    page.on('pageerror',e=>console.error(e.message));
    page.on('requestfailed',r=>console.error(new URL(r.url()).hostname,r.failure().errorText));
    await page.goto('http://127.0.0.1:8080/');
    // Log synthetic model output for diagnosis, never user documents.
    await page.evaluate(()=>{
      const validate=Rag.validate;
      Rag.validate=(answer,passages)=>{
        console.log('Synthetic model output',answer);
        return validate(answer,passages);
      };
    });
    await page.click('#mode');
    await page.locator('.option').last().click();
    await page.click('#sample');
    await page.fill('#question','What is the approved budget?');
    await page.click('#send');
    await page.locator('.answer .cite').first().waitFor({timeout:320000});
    const answer=await page.locator('.answer').innerText();
    console.log(answer);
    assert.match(answer,/Local AI · Check/);
    assert.match(answer,/480,?000/);
    await page.locator('.answer .cite').first().click();
    assert.match(await page.locator('.hit').first().innerText(),/480,000/);
    console.log('Local generation and citation check passed');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
