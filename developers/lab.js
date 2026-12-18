'use strict';
const field=id=>document.getElementById(id);
const examples=[
  ['solve',{question:'What is the percentage change?',values:[{id:'January',value:80},{id:'February',value:100}]}],
  ['solve',{facts:['Mira is verified','If someone is verified then they are active','If someone is active then they are eligible'],question:'Is Mira eligible?'}],
  ['run',{values:[{id:'sales',value:200},{id:'costs',value:120}],steps:[
    {id:'profit',op:'subtract',inputs:['sales','costs']},{id:'margin',op:'share',inputs:['profit','sales']}]}],
  ['follow',{start:'Order 42',path:['customer','city'],edges:[
    {id:'orders',from:'Order 42',relation:'customer',to:'Ada'},
    {id:'users',from:'Ada',relation:'city',to:'Pune'}]}]
];
let model,current=0,platform=0;
function display(state,answer='',detail='',json=''){
  field('state').textContent=state;
  field('answer').textContent=answer;
  field('explain').textContent=detail;
  field('output').textContent=json;
  field('output').scrollTop=0;
}
function snippet(){
  const method=examples[current][0];
  const data=field('payload').value;
  const input=JSON.stringify(data).replace(/</g,'\\u003c');
  const examplesByRuntime=[
    ["const R = require('./index.cjs')\nconst input = JSON.parse("+input+")\nconsole.log(R."+method+"(input))",
      'Run this in the cloned folder with Node.js 18 or newer. For a separate project, install the folder with npm install ../folio-reasoner-v1 and import folio-reasoner.'],
    ['import json\nfrom folio_reasoner import reason\n\npayload = json.loads('+input+')\nprint(reason(payload, "'+method+'"))',
      'Run this in the cloned folder using Python 3.9 or newer. The bridge also needs Node.js 18 or newer on your PATH.'],
    ['<script src="./core.js"></script>\n<script type="module">\n  const R = createFolioReasoner(await (await fetch("./model.json")).json())\n  const input = JSON.parse('+input+')\n  console.log(R.'+method+'(input))\n</script>',
      'Serve core.js and model.json alongside your page over HTTPS or localhost. No inference service is required.']
  ];
  const [code,note]=examplesByRuntime[platform];
  field('snippet').textContent=code;
  field('setup').textContent=note;
}
function run(){
  if(!model)return;
  try{
    const input=JSON.parse(field('payload').value);
    const out=model[examples[current][0]](input);
    const json=JSON.stringify(out,(k,v)=>k==='score'&&typeof v==='number'?Number(v.toFixed(4)):v,2);
    if(out.status!=='ok'){
      display(out.status,'No result',out.reason||'Check the provided evidence for missing or conflicting statements.',json);
      return;
    }
    const answer=typeof out.answer==='boolean'?(out.answer?'Yes':'No'):String(out.answer)+(out.unit||'');
    const note=out.steps?out.steps.map(s=>s.id+' = '+s.answer+(s.unit||'')).join('  ·  '):
      out.hops?[input.start,...out.hops.map(h=>h.to)].join(' → '):
      out.op==='proof'?out.depth+' rule steps using '+out.refs.length+' statements':
      out.op==='change'?input.values.map(v=>v?.value??v).join(' → ')+'  ·  Percentage change':
      out.op+' · '+out.refs.length+' supplied values';
    display('Complete',answer,note,json);
  }catch(error){display('Check input','Invalid input',error.message)}
}
function select(index){
  current=index;
  const [method,input]=examples[index];
  field('method').textContent=method;
  field('payload').value=JSON.stringify(input,null,2).replace(/\{\n\s+"id": "(\w+)",\n\s+"value": (\d+)\n\s+\}/g,'{ "id": "$1", "value": $2 }');
  field('payload').scrollTop=0;
  snippet();
  run();
}
for(const id of ['platform','samples']){
  const buttons=Array.from(field(id).querySelectorAll('button'));
  buttons.forEach((button,i)=>button.onclick=()=>{
    buttons.forEach(b=>b.setAttribute('aria-pressed',String(b===button)));
    if(id==='samples')select(i);
    else{platform=i;snippet()}
  });
}
field('reset').onclick=()=>select(current);
field('payload').oninput=()=>{display('Edited','','Run to see the new result.');snippet()};
document.querySelector('form').onsubmit=e=>{e.preventDefault();run()};
for(const button of document.querySelectorAll('[data-copy]')){
  button.onclick=async()=>{
    const block=field(button.dataset.copy);
    try{await navigator.clipboard.writeText(block.textContent);button.textContent='Copied'}
    catch{const range=document.createRange();range.selectNodeContents(block);const selection=getSelection();selection.removeAllRanges();selection.addRange(range);button.textContent='Selected'}
    setTimeout(()=>button.textContent='Copy',1600);
  };
}
select(0);
fetch('./model.json').then(r=>{if(!r.ok)throw Error('Weights unavailable');return r.json()})
  .then(weights=>{model=createFolioReasoner(weights);field('run').disabled=false;run()})
  .catch(()=>display('Unavailable','Model unavailable','Check your connection and reload the page.'));
