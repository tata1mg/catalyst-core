'use strict';

const fs = require('node:fs');
const {spawn} = require('node:child_process');
const path = require('node:path');
const readline = require('node:readline');

const arm = process.argv[2];
if (!['shipped','improved'].includes(arm)) throw new Error('Expected shipped or improved');
const root = __dirname;
const app = path.join(root,'fixtures',arm);
const child = spawn(process.execPath,[path.join(app,'node_modules/catalyst-core/mcp_v2/mcp.js')],{
  cwd:app, stdio:['pipe','pipe','inherit'],
});
const inFlight = new Map();
const output = path.join(root,`wire-${arm}.jsonl`);
const guidance = fs.readFileSync(path.join(root,'guidance.md'),'utf8');
readline.createInterface({input:process.stdin}).on('line',line=>{
  const request = JSON.parse(line);
  if(request.id!==undefined) inFlight.set(request.id,request);
  child.stdin.write(line+'\n');
}).on('close',()=>child.stdin.end());
readline.createInterface({input:child.stdout}).on('line',line=>{
  const reply=JSON.parse(line);
  const request=inFlight.get(reply.id);
  inFlight.delete(reply.id);
  if(arm==='improved' && request?.method==='tools/list'){
    const description=reply.result.tools.find(t=>t.name==='query_knowledge');
    description.description='Search the Catalyst documentation snapshot. '+guidance;
    description.inputSchema.properties.query.description='The question in one plain sentence.';
    description.inputSchema.properties.keywords.description='4–8 likely Catalyst names, user terms, and technical synonyms.';
  }
  if(request?.method==='tools/call' && request.params?.name==='query_knowledge'){
    fs.appendFileSync(output,JSON.stringify({at:new Date().toISOString(),arm,id:reply.id,
      args:request.params.arguments,result:reply.result,error:reply.error})+'\n');
  }
  process.stdout.write(JSON.stringify(reply)+'\n');
});
child.on('exit',code=>{process.exitCode=code||0;process.stdin.pause()});
