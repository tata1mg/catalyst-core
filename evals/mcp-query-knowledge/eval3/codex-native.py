"""Record a manually chosen call over the same native MCP stdio fixtures."""
from pathlib import Path
import json, subprocess, sys, tempfile

root=Path(__file__).resolve().parent
arm,task,user_query,*words=sys.argv[1:]
def load(name): return [json.loads(line) for line in (root/name).read_text().splitlines()]
prompt={r['id']:r['prompt'] for r in load('tasks.jsonl')}[task]
config=json.loads((root/f'mcp-{arm}.json').read_text())['mcpServers']['catalyst-mcp']
args={'query':user_query}
if words:args['keywords']=words
methods=[('initialize',{'protocolVersion':'2024-11-05'}),('tools/list',{}),
         ('tools/call',{'name':'query_knowledge','arguments':args})]
cmd=[config['command'],*config['args']]
request=''.join(json.dumps(dict(jsonrpc='2.0',id=i,method=m,params=p))+'\n' for i,(m,p) in enumerate(methods,1))
reply=subprocess.run(cmd,input=request,text=True,capture_output=True,timeout=30,check=True)
rows={r['id']:r for r in map(json.loads,reply.stdout.splitlines())}
mcp_list=rows[2]['result']['tools']
tool=next(item for item in mcp_list if item['name']=='query_knowledge')
value=json.loads(rows[3]['result']['content'][0]['text'])
data=dict(task_id=task,prompt=prompt,arm=arm,cohort='codex_unblinded_diagnostic',
          runner='Codex manual native stdio',model='gpt-6',tool_names=[t['name'] for t in mcp_list],
          description=tool['description'],query=user_query,keywords=words,response=value)
with (root/'traces-codex.jsonl').open('a') as f:f.write(json.dumps(data,ensure_ascii=False)+'\n')
print(task,arm,value.get('source'))
for item in value.get('results',[]): print(item['title'],item['content'],'\n',sep='\n')
