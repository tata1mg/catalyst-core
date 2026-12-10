"""Turn a subset of non-pilot implementation intents into explicit scaffold tasks."""
import json, re
from pathlib import Path

HERE=Path(__file__).resolve().parent
PRIVATE=HERE.parent/'eval3-private/task-labels.jsonl'
tasks=[json.loads(line) for line in (HERE/'tasks.jsonl').read_text().splitlines()]
labels={row['id']:row for row in map(json.loads,PRIVATE.read_text().splitlines())}
pilot=set(json.loads((HERE/'pilot-ids.json').read_text()))
implemented=0
for item in sorted(tasks,key=lambda task: task['id']):
    gold=labels[item['id']]
    starter=re.match(r'How (?:do|can) I (.+)\?$', item['prompt'])
    if item['id'] not in pilot and starter and implemented<85 and not re.search(
        r'provision|publish|app store|aws|azure|release|deploy|create.*credential|setup.*mcp',starter[1],re.I):
        goal=starter[1]
        if gold['style']=='adjacent':
            item['prompt']=f'I want to {goal}. Check what this Catalyst app already supports and tell me what I would need to build.'
        else:
            item['prompt']=f'Update this Catalyst scaffold so I can {goal}. Make the smallest local change you can verify.'
        gold['kind']='build_or_fix'
        implemented+=1
    else:
        gold['kind']='knowledge_question'
def write(path,rows):
    path.write_text(''.join(json.dumps(row,ensure_ascii=False)+'\n' for row in rows))
write(HERE/'tasks.jsonl',tasks)
write(PRIVATE,labels.values())
print(implemented,'build or fix tasks;',len(tasks)-implemented,'direct questions')
