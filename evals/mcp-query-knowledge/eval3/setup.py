"""Stage isolated native MCP fixtures and task prompts; answer labels stay separate."""
from pathlib import Path
import io, json, random, shutil, subprocess, tarfile

here = Path(__file__).resolve().parent
e2e = here.parent
source = e2e.parent/'pr688'
eval2 = e2e/'eval/eval2'
mcp = source/'packages/catalyst-core/mcp_v2'
starter = e2e/'dogsite'

def dump(name, rows):
    (here/name).write_text(''.join(json.dumps(row, ensure_ascii=False)+'\n' for row in rows))

eval_rows = [json.loads(row) for row in (eval2/'questions.jsonl').read_text().splitlines()]
positives = [row for row in eval_rows if row['style'] in ('howto','symptom')]
negatives = random.Random(6883).sample([row for row in eval_rows if row['style']=='adjacent'],38)
kb = json.loads((mcp/'knowledge-base.json').read_text())
items = []
terse = ('', 'Quick question about this app. ', 'I’m stuck here. ', 'I’m working in a Catalyst app. ')
for row in positives + negatives:
    status = 'supported' if row in positives else 'unsupported'
    style = row['style']
    group = kb[row['sourceId']]['section'] if status=='supported' else 'unsupported'
    q = row['query']
    if style=='symptom':
        q = terse[row['sourceId'] % 4] + q
        if not q.endswith('?'): q += ' What should I do?'
    item = dict(id=f"t{len(items)+1:03}", prompt=q, group=group,
                style=style, expected=row['relevantIds'])
    items.append(item)
assert len(items)==300
rng = random.Random(688)
rng.shuffle(items)
dump('tasks.jsonl', [dict(id=i['id'],prompt=i['prompt']) for i in items])
(e2e/'eval3-private').mkdir(exist_ok=True)
dump('../eval3-private/task-labels.jsonl', [dict(id=i['id'],style=i['style'],section=i['group'],relevantIds=i['expected']) for i in items])
pilot = []
seen = set()
for item in items:
    if item['group'] not in seen:
        seen.add(item['group']);pilot.append(item['id'])
pilot += [x['id'] for x in items if x['group']=='unsupported' and x['id'] not in pilot][:3]
(here/'pilot-ids.json').write_text(json.dumps(pilot,indent=2)+'\n')

template = source/'packages/create-catalyst-app/templates/common/AGENTS.md'
guidance = (e2e/'eval/guidance.md').read_text()
archive = subprocess.check_output(['git','-C',str(starter),'archive','HEAD'])
node = str(Path.home()/'.nvm/versions/node/v22.23.2/bin/node')
for condition in ('shipped','improved'):
    app = here/'fixtures'/condition
    if not app.exists():
        app.mkdir(parents=True)
        with tarfile.open(fileobj=io.BytesIO(archive)) as contents:
            contents.extractall(app, filter='data')
    (app/'AGENTS.md').write_bytes(template.read_bytes())
    if condition=='improved':
        with (app/'AGENTS.md').open('a') as out: out.write('\n'+guidance)
    # Copy only the package manifest and actual MCP code. Native MCP resolves this
    # as an installed Catalyst package; fixtures are for retrieval, not build tests.
    installed = app/'node_modules/catalyst-core'
    installed.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(starter/'node_modules/catalyst-core/package.json',installed/'package.json')
    shutil.copytree(mcp,installed/'mcp_v2',dirs_exist_ok=True,ignore=shutil.ignore_patterns('context.db*'))
    config = dict(mcpServers={'catalyst-mcp':{'command':node,'args':[str(here/'proxy.cjs'),condition]}})
    (here/f'mcp-{condition}.json').write_text(json.dumps(config,indent=2)+'\n')
(here/'guidance.md').write_text(guidance)
print(f'{len(items)} tasks, {len(pilot)} balanced pilot IDs')
