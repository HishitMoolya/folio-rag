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
    assert(await page.evaluate(()=>!!globalThis.FolioChain),'LangChain.js must load');
    // Log synthetic model output for diagnosis, never user documents.
    await page.evaluate(()=>{
      const validate=Rag.validate;
      Rag.validate=(answer,passages)=>{
        console.log('Synthetic model output',answer);
        return validate(answer,passages);
      };
    });
    page.setDefaultTimeout(250000);
    await page.waitForFunction(()=>!busy);
    if(process.env.SUITE!=='restore'){
      await page.click('#sample');
      await page.fill('#question','What is the approved budget?');
      await page.click('#send');
      await page.waitForFunction(()=>!busy,null,{timeout:360000});
      console.log('First answer status',await page.locator('#notice').textContent());
      assert.equal(await page.locator('.answer').count(),1);
      const check=await page.evaluate(()=>({read:session.docs[0].reading?.complete,indexed:session.docs[0].profile.indexed,error:session.docs[0].reading?.error,message:session.turns[0].message}));
      console.log('Synthetic document',check);
      assert(check.read && check.indexed,'Document must be read and indexed');
      const answer=await page.locator('.answer').innerText();
      console.log(answer);
      assert.match(answer,/Folio · Check/);
      assert.match(answer,/480,?000/);
      await page.locator('.answer .cite').first().click();
      assert.match((await page.locator('.hit').allInnerTexts()).join(' '),/480,000/);
      const audit=await page.evaluate(()=>session.turns[0].audit);
      console.log('Synthetic audit',audit);
      assert(audit.engine==='LangChain.js' && audit.reranked && audit.verified>0);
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
      await page.setInputFiles('#files','fixtures/Example-CV.pdf');
      await page.fill('#question','hello');await page.click('#send');
      await page.waitForFunction(()=>!busy);
      assert.match(await page.locator('.answer').last().innerText(),/Hello/);
      await page.fill('#question','what is it about');await page.click('#send');
      await page.waitForFunction(()=>!busy);
      const summary=page.locator('.answer').last();
      assert.match(await summary.innerText(),/Alex Rivera/);
      assert.match(await summary.innerText(),/Systems Engineer/);
      assert.doesNotMatch(await summary.innerText(),/couldn.t verify|example.com/i);
      assert(await summary.locator('.cite').count()>=2);
      await summary.locator('.cite').nth(1).click();
      assert.match((await page.locator('.hit').allInnerTexts()).join(' '),/Engineering graduate/);
      await page.click('#close');
      console.log('PDF CV greeting to overview and highlighted profile passed');
      for(const query of ['whatgraduation','graduation details','degree details']){
        await page.fill('#question',query);
        await page.click('#send');
        await page.waitForFunction(()=>!busy);
        const answer=page.locator('.answer').last();
        const value=await answer.innerText();
        assert.match(value,/B\.Tech\. in Computer Science/);
        assert.match(value,/Example University.*2022-2026/);
        assert.match(value,/CGPA 8\.2/);
        assert.doesNotMatch(value,/2027|citation check/);
        assert.equal(await answer.locator('.cite').count(),3);
        await answer.locator('.cite').nth(1).click();
        assert.match((await page.locator('.hit').allInnerTexts()).join(' '),/Example University/);
        await page.click('#close');
        console.log(query+' with PDF line citations passed');
      }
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
      await page.locator('.chat').first().click();
      await page.waitForFunction(()=>!busy);
      assert(await page.evaluate(()=>session.docs[0].reading.complete && session.docs[0].profile.parts.every(p=>p.vector.length===384)));
      await page.fill('#question','Check for errors');await page.click('#send');
      await page.waitForFunction(()=>!busy);
      assert.match(await page.locator('.answer').last().innerText(),/Invalid date/);
      console.log('Cross-reload vector reuse and full-document error checks passed');
      await page.click('#fresh');
      await page.setInputFiles('#files',{name:'history.txt',mimeType:'text/plain',buffer:Buffer.from('Experience\nDeveloper at Maple | Jan 2021 - Dec 2022\nEngineer at Cedar | Jul 2022 - Jun 2024\nEducation\nUniversity | 2015 - 2020')});
      await page.fill('#question','How many years of work experience do I have?');
      await page.click('#send');
      await page.waitForFunction(()=>!busy);
      assert.match(await page.locator('.answer').last().innerText(),/3 years 6 months/);
      assert.match(await page.locator('.answer').last().innerText(),/Maple[\s\S]*Cedar/);
      console.log('Cross-section duration calculation passed');
    }
    if(process.env.SUITE!=='basic'){
      await page.click('#fresh');
      const long=Array(55).fill('Storage instructions for the quarterly archive and delivery plan.').join('\n')+'\nThe final delivery location is Oslo.';
      await page.setInputFiles('#files',{name:'Delivery.txt',mimeType:'text/plain',buffer:Buffer.from(long)});
      await page.click('#send');
      await page.waitForFunction(()=>!busy);
      assert(await page.evaluate(()=>session?.docs[0].reading.sections.length>=2),await page.locator('#notice').textContent()||'Full text should span two or more sections');
      await page.reload();
      await page.locator('.chat').first().click();
      await page.waitForFunction(()=>!busy);
      await page.fill('#question','What is the final delivery location?');
      await page.click('#send');
      await page.waitForFunction(()=>!busy);
      const finalAnswer=page.locator('.answer').last();
      console.log('Synthetic last-line answer',await finalAnswer.innerText());
      assert.match(await finalAnswer.innerText(),/Oslo/);
      await finalAnswer.locator('.cite').first().click();
      assert.match((await page.locator('.hit').allInnerTexts()).join(' '),/Oslo/);
      await page.click('#close');
      console.log('Last-line answer after reloading a multi-section document passed');
      const benchmark=await page.evaluate(async()=>{
        const question='How soon can buyers get their money back?';
        const rank=await runModel({task:'rank',pairs:[
          [question,'The merchant reimburses buyers within seven days of a return.'],
          [question,'Shipping proceeds from the warehouse near the airport.']
        ]});
        const check=await runModel({task:'check',pairs:[
          ['The car is blue.','The car is blue.'],
          ['The car is blue.','The car is red.']
        ]});
        return {rank,check};
      });
      console.log('Synthetic rerank and verification',JSON.stringify(benchmark));
      assert(benchmark.rank[0]>benchmark.rank[1]);
      assert(benchmark.check[0][0]>.55 && benchmark.check[1][2]>.2);
      console.log('Independent local reranking and contradiction checks passed');
      const result=await page.evaluate(async()=>{
        const [question,yes,no]=await embed(['When can I get my money back?','The merchant reimburses buyers within seven days of a return.','The warehouse opens early each morning for shipping and delivery.']);
        return [Vectors.cosine(question,yes),Vectors.cosine(question,no)];
      });
      console.log('Synthetic semantic similarity',result);
      assert(result[0]>result[1],'Reimbursement should rank above warehouse opening hours');
    }
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
