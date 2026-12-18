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
    page.setDefaultTimeout(250000);
    await page.click('#mode');
    await page.locator('.option').last().click();
    await page.click('#sample');
    await page.fill('#question','What is the approved budget?');
    await page.click('#send');
    await page.waitForFunction(()=>!busy,null,{timeout:360000});
    console.log('First answer status',await page.locator('#notice').textContent());
    assert.equal(await page.locator('.answer').count(),1);
    const check=await page.evaluate(()=>({read:session.docs[0].reading?.complete,planned:session.turns[0].planned,error:session.docs[0].reading?.error,message:session.turns[0].message}));
    console.log('Synthetic reader and planner',check);
    assert(check.read && check.planned,'Both language models must run');
    const answer=await page.locator('.answer').innerText();
    console.log(answer);
    assert.match(answer,/Local AI · Check/);
    assert.match(answer,/480,?000/);
    await page.locator('.answer .cite').first().click();
    assert.match((await page.locator('.hit').allInnerTexts()).join(' '),/480,000/);
    console.log('Local generation and citation check passed');
    await page.click('#close');
    await page.fill('#question','hello');
    await page.click('#send');
    await page.waitForFunction(()=>!busy && session.turns.length===2);
    assert.match(await page.locator('.answer').last().innerText(),/Hello/i);
    assert.equal(await page.locator('.answer').last().locator('.cite').count(),0);
    await page.fill('#question','How are you doing?');
    await page.click('#send');
    await page.waitForFunction(()=>!busy && session.turns.length===3);
    assert.equal(await page.locator('.answer').last().locator('.cite').count(),0);
    console.log('Conversation checks passed');
    await page.click('#fresh');
    const sample={name:'Plan.txt',mimeType:'text/plain',buffer:Buffer.from('Project brief\\nTravel: $120\\nEquipment: $80\\nTotal: $250\\nDeadline: 2026-02-30\\nDeadline: 2026-04-05'.replaceAll('\\n','\n'))};
    await page.setInputFiles('#files',sample);
    await page.click('#send');
    await page.waitForFunction(()=>!busy);
    assert.match(await page.locator('.answer').first().innerText(),/indexed on this device/);
    assert.equal(await page.evaluate(()=>session.docs[0].reading?.complete),true);
    await page.fill('#question','Check for errors');
    await page.click('#send');
    await page.waitForFunction(()=>!busy);
    assert.match(await page.locator('.answer').last().innerText(),/Invalid date/);
    assert.match(await page.locator('.answer').last().innerText(),/\$200/);
    assert.match(await page.locator('.answer').last().innerText(),/Possible conflict/);
    await page.reload();
    await page.click('#mode');await page.locator('.option').first().click();
    await page.setInputFiles('#files',sample);
    await page.click('#send');
    await page.waitForFunction(()=>!busy);
    assert.match(await page.locator('.answer').first().innerText(),/reused saved vectors/);
    console.log('Cross-reload vector reuse and full-document error checks passed');
    await page.click('#fresh');
    await page.setInputFiles('#files',{name:'history.txt',mimeType:'text/plain',buffer:Buffer.from('Experience\nDeveloper at Maple | Jan 2021 - Dec 2022\nEngineer at Cedar | Jul 2022 - Jun 2024\nEducation\nUniversity | 2015 - 2020')});
    await page.fill('#question','How many years of work experience do I have?');
    await page.click('#send');
    await page.waitForFunction(()=>!busy);
    assert.match(await page.locator('.answer').last().innerText(),/3 years 6 months/);
    assert.match(await page.locator('.answer').last().innerText(),/Maple[\s\S]*Cedar/);
    console.log('Cross-section duration calculation passed');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
