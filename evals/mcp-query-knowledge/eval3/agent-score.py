"""Report guide-only and full-metadata native arms separately, with judge coverage."""
from collections import Counter, defaultdict
from pathlib import Path
import argparse
import json
import numpy as np

ROOT=Path(__file__).resolve().parent

def read(path):
    return [json.loads(line) for line in path.read_text().splitlines() if line.strip()] if path.exists() else []

def grade(value):
    if value is True:return 'relevant'
    if value is False:return 'irrelevant'
    flags={'yes':'relevant','no':'irrelevant','relevant':'relevant','irrelevant':'irrelevant','uncertain':'uncertain'}
    return flags.get(str(value).casefold())

def truth_labels():
    return {row['id']:row for row in read(ROOT.parent/'eval3-private/task-labels.jsonl')}

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--prefix',default='')
    args=parser.parse_args()
    def out(name): return ROOT/(args.prefix+name)
    native=read(out('traces-normalized.jsonl'))
    if not native: raise SystemExit('No normalized native pilot traces to score.')
    labels=truth_labels()
    judgments=read(out('judge-ratings.jsonl'))
    by_blind=defaultdict(dict)
    valid_ids={row['id'] for row in read(out('judge-items.jsonl'))}
    unknown=[]
    primary='antigravity-gemini-flash'
    for row in judgments:
        category=grade(row.get('label',row.get('relevant')))
        if not category or not row.get('judge') or not row.get('id'):
            raise ValueError('Invalid blinded-judge record')
        if row['id'] not in valid_ids:
            unknown.append(row['id'])
            continue
        prior=by_blind[row['id']].get(row['judge'])
        if prior is not None and prior!=category:
            raise ValueError(f"Conflicting duplicate judge rating: {row['id']} {row['judge']}")
        by_blind[row['id']][row['judge']]=category
    counts=defaultdict(list)
    by_arm=defaultdict(dict)
    for row in native:
        by_arm[row['arm']].setdefault(row['task_id'],[]).append(row)
    by_task={}
    for arm,tasks in by_arm.items():
        for tid,items in tasks.items():
            kind=labels[tid].get('kind','unknown')
            qrel=set(labels[tid]['relevantIds'])
            calls=[x for x in items if x.get('query')]
            observed=[x for x in calls if x['results_observed']]
            returned=[r for call in observed for r in call['rows']]
            source_hit=any(row.get('entryId') in qrel for row in returned)
            all_observed=(len(observed)==len(calls) if calls else any(x['results_observed'] for x in items))
            judged=0; relevant=0; uncertain=0
            for row in returned:
                category=by_blind.get(row.get('judge_id'),{}).get(primary)
                if category is None: continue
                judged+=1
                if category=='relevant': relevant+=1
                if category=='uncertain': uncertain+=1
            metrics=dict(id=tid,arm=arm,kind=kind,supported=bool(qrel),calls=len(calls),resultsObserved=len(observed),
                         actionLogged=sum(bool(x.get('next_action')) for x in calls),returned=len(returned),
                         provisionalHit=source_hit,allObserved=all_observed,judged=judged,relevant=relevant,uncertain=uncertain)
            for bucket in ('all',kind):counts[(arm,bucket)].append(metrics)
            by_task[(arm,tid)]=metrics

    def pct(n,d):return f'{n}/{d} ({n/d:.1%})' if d else '—'
    summaries=[]
    for (arm,kind),runs in sorted(counts.items()):
        positive=[x for x in runs if x['supported'] and x['allObserved']]
        negative=[x for x in runs if not x['supported'] and x['allObserved']]
        aggregate=lambda k:sum(run[k] for run in runs)
        summaries.append([arm,kind,len(runs),aggregate('calls'),sum(x['calls']==0 for x in runs),
            pct(sum(x['provisionalHit'] for x in positive),len(positive)),
            pct(sum(x['returned']==0 for x in negative),len(negative)),
            pct(aggregate('resultsObserved'),aggregate('calls')),
            pct(aggregate('actionLogged'),aggregate('calls')),
            pct(aggregate('judged'),aggregate('returned')),
            pct(aggregate('relevant'),aggregate('judged')-aggregate('uncertain'))])
    header=['Arm','Task kind','Tasks with records','Calls','Zero-call','Provisional task-hit','Provisional unsupported abstention',
            'Response coverage','Next-action coverage','Primary judge coverage','Relevant among definite primary ratings']
    lines='\n'.join('| '+' | '.join(map(str,row))+' |' for row in [header,['---']*len(header),*summaries])
    two=defaultdict(list)
    for blind,ratings in by_blind.items():
        if len(ratings)==2:two[tuple(sorted(ratings))].append(tuple(ratings[k] for k in sorted(ratings)))
    agreements=[]
    for judges,labels2 in sorted(two.items()):
        items=len(labels2)
        observed=sum(a==b for a,b in labels2)/items
        x=Counter(a for a,_ in labels2);y=Counter(b for _,b in labels2)
        chance=sum(x[v]*y[v] for v in ('relevant','irrelevant','uncertain'))/items**2
        kappa=(observed-chance)/(1-chance) if chance<1 else None
        agreements.append(dict(judges=judges,n=items,agreement=observed,kappa=kappa,
            confusion={a:{b:labels2.count((a,b)) for b in ('relevant','irrelevant','uncertain')}
                       for a in ('relevant','irrelevant','uncertain')}))
    pairs=defaultdict(list)
    for arm,tid in by_task:
        pair_family='prompt_only' if 'prompt_only' in arm else 'metadata'
        pairs[(pair_family,tid)].append(by_task[(arm,tid)])
    paired=defaultdict(list)
    for (family,tid),pair in pairs.items():
        if len(pair)!=2 or not all(x['allObserved'] for x in pair):continue
        shipped=next((x for x in pair if 'shipped' in x['arm']),None)
        improved=next((x for x in pair if 'improved' in x['arm']),None)
        if not shipped or not improved:continue
        if shipped['supported']:
            delta=int(improved['provisionalHit'])-int(shipped['provisionalHit'])
            paired[(family,'supported')].append(delta)
        else:
            delta=int(improved['returned']==0)-int(shipped['returned']==0)
            paired[(family,'unsupported')].append(delta)
    pair_results=[]
    for (family,cohort),values in paired.items():
        a=np.array(values)
        picked=np.random.default_rng(300).choice(a,(2000,len(a)))
        pair_results.append(dict(arm_family=family,cohort=cohort,n=len(a),delta=float(a.mean()),
            ci95=np.percentile(picked.mean(axis=1),[2.5,97.5]).tolist()))
    label_counts=Counter(ratings[primary] for ratings in by_blind.values() if primary in ratings)
    evidence=dict(summaries=summaries,pair_results=pair_results,agreement=agreements,
                  primaryJudge=primary,primaryCounts=dict(label_counts),expectedJudgeItems=len(valid_ids),
                  unknownRatingIds=sorted(set(unknown)))
    out('agent-results.json').write_text(json.dumps(evidence,indent=2)+'\n')
    quote='\n'.join(f"- {t['arm_family']}, {t['cohort']}, n={t['n']}: paired difference {t['delta']:+.1%} "
        f"(bootstrap {t['ci95'][0]:+.1%} to {t['ci95'][1]:+.1%})." for t in pair_results)
    if agreements:
        agree='\n'.join(f"- {', '.join(a['judges'])}: {a['n']} joint labels, agreement {a['agreement']:.1%}, "
            f"Cohen’s κ {format(a['kappa'],'.3f') if a['kappa'] is not None else 'undefined'}." for a in agreements)
    else:
        agree='Independent judge agreement is unavailable.'
    rating_status=(f'{primary} supplied {sum(label_counts.values())}/{len(valid_ids)} linked unique ratings '
        f'({label_counts["relevant"]} relevant, {label_counts["irrelevant"]} irrelevant, '
        f'{label_counts["uncertain"]} uncertain).')
    if unknown:
        rating_status+=f' {len(set(unknown))} unrecognized ID records were excluded from scoring.'
    out('agent-summary.md').write_text(f'''Native runner records are reported by the registration condition actually used. Provisional hit uses the authored task labels, while judged row relevance is separate.

{lines}

{quote}

{rating_status}

{agree}
''')
    print(len(native),'normalized observations;',len(by_task),'task/arm records;',len(judgments),'judge ratings')

if __name__=='__main__':
    main()
