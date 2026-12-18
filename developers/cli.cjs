'use strict';
const model=require('./index.cjs');
const methods=['solve','run','predict','follow'];
const method=process.argv[2]||'solve';
try{
  if(!methods.includes(method))throw Error('Use '+methods.join(', '));
  const input=JSON.parse(require('node:fs').readFileSync(0,'utf8'));
  process.stdout.write(JSON.stringify(model[method](input))+'\n');
}catch(e){
  process.stderr.write(e.message+'\n');
  process.exitCode=1;
}
