'use strict';
const fs=require('node:fs');
const esbuild=require('esbuild');
fs.mkdirSync('dist/developers',{recursive:true});
for(const name of fs.readdirSync('.').filter(n=>/\.(js|svg|css|html)$/.test(n))){
  fs.copyFileSync(name,'dist/'+name);
}
for(const name of ['index.html','core.js','lab.js','lab.css','model.json'])
  fs.copyFileSync('developers/'+name,'dist/developers/'+name);
esbuild.buildSync({entryPoints:['chain.mjs'],bundle:true,platform:'browser',format:'iife',
  target:'es2022',minify:true,legalComments:'eof',outfile:'dist/langchain.js',
  define:{'process.env.NODE_ENV':'"production"','process.env.LANGCHAIN_TRACING_V2':'"false"','process.env.LANGSMITH_TRACING':'"false"'}});
