'use strict';
const R=require('./index.cjs');
let count=0;
function equal(x,y){if(JSON.stringify(x)!==JSON.stringify(y))throw Error(JSON.stringify([x,y]));count++}
for(let i=1;i<=20;i++){
  const values=[i,3*i];
  for(const [op,expected] of Object.entries({sum:i*4,mean:2*i,median:2*i,max:3*i,min:i,subtract:-2*i,difference:2*i,change:200,multiply:3*i*i,count:2}))
    equal(R.solve({op,values}).answer,expected);
  equal(R.solve({op:'divide',values:[i*3,i]}).answer,3);
  equal(R.solve({op:'share',values:[i,4*i]}).answer,25);
}
for(const [question,expected] of [
  ['What is the percentage change?',25],['What is the total?',225],
  ['What is the average?',112.5],['What is the highest value?',125],
  ['Give me the median',112.5],['What is the percentage share?',80]
])equal(R.solve({question,values:[100,125]}).answer,expected);
const facts=['Mira is verified','If someone is verified then they are active','If someone is active then they are eligible'];
const proof=R.solve({facts,question:'Is Mira eligible?'});
equal(proof.answer,true);equal(proof.refs,[0,1,2]);equal(proof.depth,2);
equal(R.solve({facts,goal:'Mira is blue'}).status,'unknown');
equal(R.solve({facts:[...facts,'Mira is not eligible'],goal:'Mira is eligible'}).status,'conflict');
equal(R.solve({facts:['Mira is not eligible'],goal:'Mira is eligible'}).answer,false);
equal(R.solve({facts:['A is a pilot','All pilots are trained'],goal:'A is trained'}).answer,true);
const rules=[{if:['paid','packed'],then:'dispatch'},{if:['dispatch'],then:'packed'}];
equal(R.solve({facts:['paid'],rules,goal:'dispatch'}).status,'unknown');
equal(R.solve({facts:['paid','packed'],rules,goal:'dispatch'}).answer,true);
equal(R.solve({op:'change',values:[0,4]}).status,'unknown');
equal(R.solve({op:'divide',values:[4,0]}).status,'unknown');
equal(R.solve({op:'sum',values:[{value:10,unit:'kg'},{value:5,unit:'m'}]}).status,'unknown');
equal(R.solve({op:'max',values:[3,1,3]}).matches,[0,2]);
equal(R.solve({op:'mean',values:[NaN]}).status,'unknown');
equal(R.solve({question:'What is the capital?',values:[10,20]}).status,'unknown');
const plan=R.run({values:[{id:'sales',value:200},{id:'costs',value:120}],steps:[
  {id:'profit',op:'subtract',inputs:['sales','costs']},
  {id:'margin',op:'share',inputs:['profit','sales']}]});
equal(plan.answer,40);equal(plan.refs,['sales','costs']);
const edges=[{from:'S',relation:'owner',to:'X',id:'a'},{from:'X',relation:'city',to:'Y',id:'b'}];
equal(R.follow({edges,start:'S',path:['owner','city']}).answer,'Y');
equal(R.follow({edges,start:'S',path:['owner','email']}).status,'unknown');
equal(R.follow({edges:[...edges,{...edges[0],to:'Z'}],start:'S',path:['owner']}).status,'conflict');
console.log(count+' model checks passed');
