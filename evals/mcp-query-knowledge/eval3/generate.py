"""Compose disclosed synthetic variants and sample public prompts without retriever feedback."""
from collections import Counter, defaultdict
from hashlib import sha256
from pathlib import Path
import json
import random
import re
import sys
import unicodedata

HERE=Path(__file__).resolve().parent
EVAL2=HERE.parent/'eval/eval2'
KB=HERE.parents[2]/'packages/catalyst-core/mcp_v2/knowledge-base.json'
sys.path.insert(0,str(EVAL2))
from dataset import COMMON, hints, subtokens, exclude_words  # noqa: E402

def records(path):
    return [json.loads(line) for line in path.read_text().splitlines() if line.strip()]

def normalized(s):
    return ' '.join(unicodedata.normalize('NFKC',s).casefold().split())

def compact(s):
    return s.strip().rstrip('?.!')

# Independently authored task/context forms. The strict forms are filtered against
# every source field below, not merely the title. The variants share intent.
CONTEXT = [
    ('in a new starter','I’m starting with a newly generated project.'),
    ('on an existing page','I need to change one page in a project we already ship.'),
    ('for a minimal reproduction','I’m making a small reproduction first.'),
    ('with the default setup','Assume the starter defaults unless a setting has to change.'),
    ('in a team handoff','A teammate is going to repeat this after me.'),
    ('when testing locally','I want to verify this locally before releasing it.'),
    ('for a small sample','I want just enough detail to try this in a small sample.'),
    ('from the current source tree','I need to know what to inspect in the current app.'),
    ('without changing other routes','I need to minimize unrelated changes.'),
    ('before I change the app','I want to check the framework behavior first.'),
]
STRICT = [
    'Could somebody clarify', 'Seeking a walkthrough for', 'Practical explanation requested',
    'Quick clarification needed', 'Concrete illustrations welcome', 'Troubleshooting pointers sought',
    'Looking for guidance concerning', 'Recommend a suitable approach',
    'What would you suggest', 'Pairing session followup',
]
SYN = ['lookup','glossary','term reference','quick guide','usage reminder','example needed',
       'interface notes','what to look for','implementation hint','short explanation']
RAMBLE = ['I tried a few things before opening this ticket.','The project predates the latest starter.',
          'I am trying to avoid a brittle workaround.','I have a small reproduction now.',
          'An earlier example led us to a different answer.','I inherited this setup last week.',
          'This initially looked like an application bug.','I plan to verify the behavior locally.',
          'Part of this might be inherited configuration.','I want to leave a short note for the team.']
KNOWN_DOMAIN = re.compile(r'\bcatalyst(?:[-_ ]core|[-_ ]ai|[-_ ]mcp)?\b|\b(?:tata1mg|webmcp|webviewkit|usehapticfeedback|serverfetcher|clientfetcher|usecurrentroutedata)\b',re.I)

def all_hints(query, extra=()):
    return list(dict.fromkeys([*extra,*hints(query)]))[:6]

def unique_style(source, candidate, allowed):
    combined=exclude_words(f'{candidate} {source}',allowed)
    assert len(subtokens(combined))>=2 and not (set(subtokens(combined))&allowed)
    return combined

def positives(seed_rows,entries):
    per=defaultdict(dict)
    for row in seed_rows:
        if 'sourceId' in row:
            per[row['sourceId']][row['style']]=row
    by_section=defaultdict(list)
    for i,e in enumerate(entries): by_section[e['section']].append(i)
    result=[]
    for i,entry in enumerate(entries):
        row=per[i]
        title=set(subtokens(entry['title']))-COMMON
        corpus=set(subtokens(' '.join(str(v) for v in entry.values())))
        related=[n for n in by_section[entry['section']] if n!=i and n not in row['howto']['relevantIds']]
        neighbor=related[(i*7)%len(related)] if related else (i+1)%len(entries)
        styles=['howto','no_overlap','synonym','symptom','vague','rambling','typo',
                'agent','multi_intent','truncated']
        for style in styles:
            source=row[style] if style in row else row['howto']
            for n,(setting,context) in enumerate(CONTEXT):
                plain=compact(source['query'])
                expected=source['relevantIds']
                tag=None
                if style=='howto':
                    query=f'{plain} {setting}?'
                elif style=='no_overlap':
                    query=unique_style(plain,STRICT[n],corpus)
                    assert not (set(subtokens(query))&corpus)
                elif style=='synonym':
                    query=unique_style(plain,SYN[n],title)
                    assert not (set(subtokens(query))&title)
                elif style=='symptom':
                    query=f'{context} {plain}. Where would you look?'
                elif style=='vague':
                    query=f'{plain.removesuffix(" help")} — {SYN[n]}'
                elif style=='rambling':
                    query=f'{RAMBLE[n]} {source["query"]} {context} I need steps I can check in the app.'
                elif style=='typo':
                    query=f'{plain}, {setting}'
                elif style=='agent':
                    query=f'{context} Find the relevant Catalyst entry: {compact(row["symptom"]["query"])}.'
                    tag=row['agent']['keywords'][:1]
                elif style=='multi_intent':
                    other=per[neighbor]['howto']
                    query=f'{source["query"]} Also, {other["query"][:1].lower()+other["query"][1:]} {context}'
                    expected=list(dict.fromkeys([*expected,*other['relevantIds']]))
                else:
                    words=plain.split()
                    # Cut some context but keep explicit intent in both fragment choices.
                    end=max(5,len(words)-1-(n%4))
                    phrase=' '.join(words[:end] if n%2 else words[max(0,len(words)-end):])
                    query=f'{phrase} — {SYN[n]}'
                result.append(dict(id=f'p{i:03}-{style}-{n}',source='composed_catalyst',group=f'entry:{i}',
                    style=style,query=query,keywords=all_hints(query,tag or ()),relevantIds=expected))
    assert len(result)==13100
    return result

def public_negatives(seeds):
    already={normalized(r['query']) for r in seeds}
    chosen=[]
    by_source=defaultdict(list)
    for name in sorted((HERE/'public-shards').glob('*.jsonl')):
        for x in records(name): by_source[x['source']].append(x)
    targets={'nq_open_train':19000,'nq_open_dev':2500,'stackoverflow_stc2':10000,'msmarco_dev':5500}
    if not by_source['msmarco_dev']:
        targets.update(nq_open_train=23000,stackoverflow_stc2=11500,msmarco_dev=0)
    for source,target in targets.items():
        population=by_source[source][:]
        random.Random(6881753).shuffle(population)
        used=0
        for original in population:
            if used==target: break
            query=original['query'].strip()
            token=normalized(query)
            if token in already or len(query)<8 or KNOWN_DOMAIN.search(query):
                continue
            already.add(token)
            used+=1
            ident=f'{source}:{original["row"]}'
            chosen.append(dict(id=ident,source=source,sourceRow=original['row'],sourceId=original.get('qid'),
                group=ident,style='public_unsupported',query=query,keywords=all_hints(query),relevantIds=[]))
        if used!=target: raise RuntimeError(f'{source}: needed {target}, got {used}')
    return chosen

def trace_perturb(questions):
    """Replay explicitly judged trace calls; never infer all calls answer a task's full intent."""
    tracefile=HERE/'judged-replay-seeds.jsonl'
    if not tracefile.exists(): return []
    samples=[]
    seen=set((normalized(row['query']),tuple(row['keywords'])) for row in questions)
    for trace in records(tracefile):
        text=trace['query']
        words=text.split()
        typo_count=0
        for w in sorted(words,key=len,reverse=True):
            if len(w)>4 and w[1]!=w[2]:
                miss=w[0]+w[2]+w[1]+w[3:]
                typo_count+=1
                break
        variants=[
            ('trace_extra',f'For the current application, {text} I need to verify this before changing the app.'),
        ]
        if len(words)>=5: variants.append(('trace_truncated',' '.join(words[:max(4,len(words)*2//3)])))
        if typo_count: variants.append(('trace_typo',text.replace(w,miss,1)))
        for style,query in variants:
            keywords=trace.get('keywords',[])
            key=(normalized(query),tuple(keywords))
            if key in seen: continue
            seen.add(key)
            samples.append({**trace,'id':trace['id']+'-'+style,'style':style,'query':query})
    return samples

def main():
    seeds=records(EVAL2/'questions.jsonl')
    examples=positives(seeds,json.loads(KB.read_text()))
    examples+=public_negatives(seeds)
    examples += [dict(id='adjacent:'+q['id'],source='authored_adjacent',group=q['id'],style='adjacent_unsupported',
                      query=q['query'],keywords=q['keywords'],relevantIds=[])
                 for q in seeds if q['style']=='adjacent']
    examples+=trace_perturb(examples)
    assert len(examples)>=50000 and len({q['id'] for q in examples})==len(examples)
    seen=set()
    duplicates=[]
    for row in examples:
        key=(normalized(row['query']),tuple(row['keywords']))
        if key in seen:duplicates.append(row)
        seen.add(key)
    if duplicates:
        print('Found repeated requests:',len(duplicates),'examples',[(r['id'],r['query']) for r in duplicates[:5]])
        # Keep one scoring row per exact request within each same-intent cluster.
        clusters=set()
        examples=[q for q in examples if (k:=(q['group'],normalized(q['query']),tuple(q['keywords']))) not in clusters and not clusters.add(k)]
    assert len(examples)>=50000
    head=HERE/'queries.jsonl'
    head.write_text(''.join(json.dumps(q,ensure_ascii=False)+'\n' for q in examples))
    probe_queries=['Catalyst','catalyst?','help with Catalyst','tell me about Catalyst','what is Catalyst','Catalyst framework']
    (HERE/'catalyst-probes.jsonl').write_text(''.join(json.dumps(dict(id=f'probe{i}',source='probe',
        group='entry:0',style='catalyst_only_probe',query=q,keywords=[],relevantIds=[0]))
        +'\n' for i,q in enumerate(probe_queries,1)))
    print(len(examples),Counter(q['source'] for q in examples),sha256(head.read_bytes()).hexdigest())

if __name__=='__main__':
    main()
