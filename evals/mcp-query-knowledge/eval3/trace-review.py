"""Normalize task-level native runs and approach row judging without exposing gold labels."""

from collections import Counter, defaultdict
from hashlib import sha256
from pathlib import Path
import argparse
import json
import random
import re

ROOT=Path(__file__).resolve().parent
KB=ROOT.parents[2]/'packages/catalyst-core/mcp_v2/knowledge-base.json'

def read(path):
    return [json.loads(line) for line in path.read_text().splitlines() if line.strip()]

def dump(path, rows):
    path.write_text(''.join(json.dumps(row,ensure_ascii=False)+'\n' for row in rows))

def pick(row, keys):
    return next((row[key] for key in keys if key in row and row[key] is not None),None)

def as_json(value):
    if not isinstance(value,str): return value
    try: return json.loads(value)
    except ValueError: return value

def unwrap(value):
    value=as_json(value)
    if isinstance(value,dict):
        if 'content' in value and isinstance(value['content'],list):
            return unwrap(next((x.get('text') for x in value['content'] if isinstance(x,dict) and 'text' in x),None))
        if isinstance(value.get('result'),dict): return unwrap(value['result'])
        return pick(value,('results','rows','returned_rows','returnedRows','titles'))
    return value

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('trace_file',type=Path)
    parser.add_argument('--prefix', default='')
    args=parser.parse_args()
    def out(name): return ROOT/(args.prefix+name)
    prompt={x['id']:x['prompt'] for x in read(ROOT/'tasks.jsonl')}
    entries=json.loads(KB.read_text())
    entry_ids={e['title']:i for i,e in enumerate(entries)}
    rows=read(args.trace_file)
    norm=[]; judgments=[]; seen=set(); dropped=Counter()
    for row in rows:
        tid=pick(row,('task_id','taskId','task','id'))
        arm=pick(row,('arm','condition'))
        if isinstance(row.get('prompt'),str) and tid in prompt and row['prompt']!=prompt[tid]:
            dropped['task_prompt_mismatch']+=1
        if tid not in prompt or not isinstance(arm,str):
            dropped['missing_task_or_arm']+=1
            continue
        repeated=(tid,arm) in seen
        calls=pick(row,('calls','query_knowledge_calls','mcp_calls','tool_calls','trace'))
        is_explicit_list=isinstance(calls,list)
        if repeated and is_explicit_list:
            dropped['duplicate_task_record']+=1
            continue
        seen.add((tid,arm))
        if calls is None: calls=[row] if pick(row,('query','args','arguments')) is not None else []
        if not isinstance(calls,list):
            dropped['bad_calls_shape']+=1
            continue
        completed=pick(row,('completed','status','outcome'))
        for index,call in enumerate(calls,1):
            if not isinstance(call,dict): dropped['bad_call_shape']+=1; continue
            tool=pick(call,('tool','name','tool_name'))
            if isinstance(tool,str) and not tool.endswith('query_knowledge'): continue
            arguments=as_json(pick(call,('arguments','args','input','params'))) or call
            if not isinstance(arguments,dict):
                dropped['bad_arguments']+=1
                continue
            arguments=arguments.get('arguments',arguments)
            q=arguments.get('query')
            if not isinstance(q,str) or not q.strip():
                dropped['missing_query']+=1
                continue
            payload=pick(call,('response','result','returned_rows','returnedRows','rows','results','titles','result_rows','result_titles'))
            # Direct fields preserve an observed empty response. Absence remains unknown.
            observed=payload is not None
            found=unwrap(payload)
            if observed and not isinstance(found,list):
                dropped['missing_results_shape']+=1
                observed=False
            found=found if isinstance(found,list) else []
            items=[]
            for rank,item in enumerate(found,1):
                title=item.get('title') if isinstance(item,dict) else item
                if title not in entry_ids:
                    items.append(dict(rank=rank,title=title,entryId=None))
                    dropped['unmapped_result']+=1
                    continue
                eid=entry_ids[title]
                returned=item.get('content') if isinstance(item,dict) else None
                entry=entries[eid]
                ident=sha256(f'{tid}\x00{q}\x00{eid}'.encode()).hexdigest()[:20]
                judgments.append(dict(id=ident,task=prompt[tid],query=q,title=title,body=returned or entry['content'],
                                      body_source='traced_response' if returned else 'frozen_kb_lookup'))
                items.append(dict(rank=rank,title=title,entryId=eid,judge_id=ident))
            observed_next=pick(call,('next_action','nextAction','actual_next_action','next_action_after_call'))
            next_kind='explicit_per_call' if observed_next is not None else None
            if observed_next is None and index<len(calls) and isinstance(calls[index],dict):
                observed_next=pick(calls[index],('tool','name','tool_name'))
                if observed_next is not None: next_kind='next_recorded_tool'
            elif observed_next is None and index==len(calls):
                observed_next=row.get('next_action')
                if observed_next is not None: next_kind='task_final_action'
            norm.append(dict(task_id=tid,arm=arm,seq=call.get('seq',index),query=q,
                     keywords=arguments.get('keywords',[]),section=arguments.get('section'),rows=items,
                     next_action=observed_next,next_action_kind=next_kind,result_source=call.get('result_source'),
                     results_observed=observed,completed=completed,
                     origin=call.get('origin','runner_transcript')))
        if not any(x['task_id']==tid and x['arm']==arm for x in norm):
            norm.append(dict(task_id=tid,arm=arm,seq=0,query=None,keywords=[],rows=[],
                         results_observed=bool(is_explicit_list and len(calls)==0),completed=completed,next_action=None))
    dump(out('traces-normalized.jsonl'),norm)
    blind={j['id']:j for j in judgments}
    dump(out('judge-items.jsonl'),blind.values())
    rng=random.Random(175037)
    sample=rng.sample(sorted(blind),max(1,int(len(blind)*.1+.999))) if blind else []
    out('judge-spot-check-ids.json').write_text(json.dumps(sample,indent=2)+'\n')
    print(f'{len(rows)} records -> {len(norm)} calls/zero-call task records; {len(blind)} blinded judge items')
    print(dict(dropped))

if __name__=='__main__':
    main()
