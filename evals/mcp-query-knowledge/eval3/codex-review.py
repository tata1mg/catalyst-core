"""Record the author's full-body judgments for the unblinded native diagnostic."""
from pathlib import Path
import json

HERE=Path(__file__).resolve().parent
KB=HERE.parents[2]/'packages/catalyst-core/mcp_v2/knowledge-base.json'
rows=[json.loads(line) for line in (HERE/'traces-codex.jsonl').read_text().splitlines()]
kb=json.loads(KB.read_text())
ids={entry['title']:i for i,entry in enumerate(kb)}
notes={
    't113':(56,'The hook lists light and success, trigger(type), and capabilities.isSupported.','Read the fixture Home component to locate the integration point.'),
    't297':(None,None,'Set aside the returned camera and general hook docs. The KB gives no biometric enrollment result.'),
    't087':(43,'Attach a static serverFetcher to the default page component, call res.redirect(), and stop. The route must use split().','Read the fixture route and Home component to verify that the route already uses split().'),
    't112':(55,'If the sign-in was the native Google hook, its result is data.idToken. The prompt does not identify its provider.','Use the Google-hook result conditionally and leave other providers unresolved.'),
}
partial={
 't113':{'Native Hooks — Full List and Standard Interface','Native Hooks — Overview & Common Interface'},
 't112':{'Native Hooks — Full List and Standard Interface','Native Hooks — Overview & Common Interface',
         'googleSignIn Config — Required to Enable Google Sign-In'},
 't087':{'SSR pipeline — full request flow','split() and hydrationReady — code splitting and route pages',
         'Loading data for a page — fetchers, split() and useCurrentRouteData','serverFetcher or clientFetcher never runs'},
}
def export(name,data):
    (HERE/name).write_text(''.join(json.dumps(x,ensure_ascii=False)+'\n' for x in data))

judgments=[]
seeds=[]
for i,row in enumerate(rows,1):
    task=row['task_id']
    direct,evidence,action=notes[task]
    row['next_action']=action
    for rank,result in enumerate(row['response'].get('results',[]),1):
        entry=ids[result['title']]
        is_relevant=entry==direct
        if not is_relevant:
            evidence_for_row=('Related context, but it omits a requested detail.'
                              if result['title'] in partial.get(task,set())
                              else 'The body discusses a different operation or runtime behavior.')
        else:
            evidence_for_row=evidence
        judgments.append(dict(trace_id=f'codex-{i:02}',rank=rank,entryId=entry,relevant=is_relevant,
                              evidence=evidence_for_row,reviewer='codex-unblinded-author'))
    seeds.append(dict(id=f'codex-seed-{i:02}',source='real_trace_perturbation_codex',
        group=f'entry:{direct}' if direct is not None else f'trace:{task}',
        condition='codex_diagnostic_'+row['arm'],query=row['query'],keywords=row['keywords'],
        relevantIds=[] if direct is None else [direct]))
export('traces-codex.jsonl',rows)
export('judgments-codex.jsonl',judgments)
export('judged-replay-seeds.jsonl',seeds)
print(len(rows),'native calls,',len(judgments),'entry judgments')
