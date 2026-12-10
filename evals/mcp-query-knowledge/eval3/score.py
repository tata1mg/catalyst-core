"""Score replay rankings, calibration-only cutoffs and paired cluster bootstrap."""
from collections import Counter, defaultdict
from hashlib import sha256
from pathlib import Path
import json
import numpy as np

HERE=Path(__file__).resolve().parent
DRAWS=600

def load(name):
    return [json.loads(line) for line in (HERE/name).read_text().splitlines() if line.strip()]

def point_metrics(positives, active, hits, mrr, ndcg, recall, weights=None):
    if weights is None: weights=np.ones(len(positives))
    pos=positives
    neg=~pos
    def reduce(mask): return np.sum(weights[mask])
    def avg(values,mask): return float(np.average(values[mask],weights=weights[mask])) if reduce(mask) else None
    def ratio(a,b): return float(a/b) if b else None
    gold=reduce(pos)
    negative=reduce(neg)
    result={}
    for title,matched in [('answerability',active),('relevant',active & hits[:,2])]:
        tp=reduce(pos & matched)
        fn=gold-tp
        fp=reduce(neg & active)
        tn=negative-fp
        result[title]=dict(TP=int(tp),FN=int(fn),FP=int(fp),TN=int(tn),precision=ratio(tp,tp+fp),
            recall=ratio(tp,gold),specificity=ratio(tn,negative),F1=ratio(2*tp,2*tp+fp+fn))
    for i,k in enumerate((1,3,6,10)):
        result[f'hit@{k}']=avg((hits[:,i]&active).astype(float),pos)
        result[f'recall@{k}']=avg(recall[:,i]*active,pos)
    result['MRR@6']=avg(mrr*active,pos)
    result['nDCG@6']=avg(ndcg[:,0]*active,pos)
    result['nDCG@10']=avg(ndcg[:,1]*active,pos)
    result['wrongOnly']=ratio(reduce(pos&active&~hits[:,2]),gold)
    result['empty']=ratio(reduce(~active),gold+negative)
    return result

def rate_functions(pos,confidence):
    sorted_i=np.argsort(-confidence,kind='stable')
    sorted_pos=pos[sorted_i]
    sorted_scores=confidence[sorted_i]
    starts=np.r_[0,np.flatnonzero(sorted_scores[1:]!=sorted_scores[:-1])+1]
    sorted_pos=sorted_pos.astype(float)
    def curves(weights=None):
        w=np.ones(len(sorted_i)) if weights is None else weights[sorted_i]
        positive=np.add.reduceat(w*sorted_pos,starts).cumsum()
        negative=np.add.reduceat(w*(1-sorted_pos),starts).cumsum()
        assert positive[-1]>0 and negative[-1]>0
        tpr=np.r_[0,positive/positive[-1]]
        fpr=np.r_[0,negative/negative[-1]]
        precision=np.r_[1,np.divide(positive,positive+negative,out=np.ones_like(positive),where=(positive+negative)>0)]
        return {'rocAUC':float(np.trapezoid(tpr,fpr)),
            'prAUC':float(np.trapezoid(precision,tpr)), 'AP':float(np.sum(np.diff(tpr)*precision[1:])),
            'rocRecallAt95Specificity':float(max(tpr[fpr<=.05]))}
    return curves

def splits(q):
    return int.from_bytes(sha256(q['group'].encode()).digest()[:4],'big') % 5 < 2

def percentile(data):
    return [float(x) for x in np.percentile(data,[2.5,97.5])] if len(data) else None

def build_weights(rows,iterations):
    strata=defaultdict(dict)
    for i,q in enumerate(rows):
        source='positive' if q['relevantIds'] else q['source']
        index=strata[source]
        if q['group'] not in index:index[q['group']]=len(index)
    indexes={}
    for source,groups in strata.items():
        indexes[source]=(np.array([i for i,q in enumerate(rows) if (source=='positive' and q['relevantIds'])
                                  or (not q['relevantIds'] and q['source']==source)]),
                         groups)
    rng=np.random.default_rng(35688)
    with_pos=np.array([bool(row['relevantIds']) for row in rows])
    for _ in range(iterations):
        result=np.ones(len(rows),dtype=float)
        for key,(indices,groups) in indexes.items():
            n=len(groups)
            if not n: continue
            chosen=np.bincount(rng.integers(0,n,size=n),minlength=n)
            result[indices]=chosen[[groups[rows[i]['group']] for i in indices]]
        assert result[with_pos].sum()>0
        yield result

def summarize():
    rows=load('queries.jsonl')
    candidates=load('candidates.jsonl')
    meta=json.loads((HERE/'replay-meta.json').read_text())
    assert meta['queryHash']==sha256((HERE/'queries.jsonl').read_bytes()).hexdigest()
    assert len(rows)==len(candidates) and all(q['id']==c['id'] for q,c in zip(rows,candidates))
    positive=np.array([bool(q['relevantIds']) for q in rows])
    active=np.array([bool(candidate['rows']) for candidate in candidates])
    cal=np.array([splits(q) for q in rows])
    hold=~cal
    hits=[]; mrr=[]; ndcg=[]; recall=[]
    discount=np.array([1/np.log2(i+2) for i in range(10)])
    for q, candidate in zip(rows,candidates):
        rel=set(q['relevantIds'])
        gains=np.zeros(10)
        for i,item in enumerate(candidate['rows']): gains[i]=item in rel
        cumul=gains.cumsum()
        rank=np.flatnonzero(gains[:6])
        ideal=np.array([discount[:min(k,len(rel))].sum() for k in (6,10)])
        actual=np.array([(gains[:k]*discount[:k]).sum() for k in (6,10)])
        hits.append([cumul[k-1]>0 for k in (1,3,6,10)])
        mrr.append(1/(1+rank[0]) if len(rank) else 0)
        ndcg.append(np.divide(actual,ideal,out=np.zeros(2),where=ideal>0))
        recall.append([cumul[k-1]/len(rel) if rel else 0 for k in (1,3,6,10)])
    hits=np.array(hits);mrr=np.array(mrr);ndcg=np.array(ndcg);recall=np.array(recall)
    scores={name:np.array([c[name] for c in candidates]) for name in ('bm25','matchedTerms','margin')}
    settings={'unfiltered':active}
    cuts={}
    for name,s in scores.items():
        negative=np.sort(s[cal&~positive])
        cut=float(negative[int(np.ceil(.95*len(negative)))-1])
        settings[name]=active & (s>cut)
        cuts[name]={'cut':cut,'calibrationSpecificity':float(1-settings[name][cal&~positive].mean())}
    adjacent=np.array([q['source']=='authored_adjacent' for q in rows])
    hard_negative=np.sort(scores['bm25'][cal&adjacent])
    if len(hard_negative):
        hard_cut=float(hard_negative[int(np.ceil(.95*len(hard_negative)))-1])
        settings['bm25_adjacent']=active & (scores['bm25']>hard_cut)
        cuts['bm25_adjacent']={'cut':hard_cut,'calibrationCohort':'authored_adjacent',
            'calibrationNegatives':len(hard_negative),
            'calibrationSpecificity':float(1-settings['bm25_adjacent'][cal&adjacent].mean())}
    # Select the conjunctive candidate on calibration data only. Try a small,
    # preregistered set of integer matched-term floors, then tune its score cutoff.
    proposals=[]
    for floor in (1,2,3,4):
        eligible=scores['matchedTerms']>=floor
        confidence=np.where(eligible,scores['bm25'],0)
        negative=np.sort(confidence[cal&~positive])
        cut=float(negative[int(np.ceil(.95*len(negative)))-1])
        accepted=active & eligible & (confidence>cut)
        proposals.append(((accepted&hits[:,2])[cal&positive].mean(),-floor,floor,cut,accepted))
    _,_,floor,cut,accepted=max(proposals,key=lambda item:item[:2])
    settings['combined']=accepted
    cuts['combined']={'cut':cut,'minTerms':floor,'calibrationSpecificity':float(1-settings['combined'][cal&~positive].mean())}
    cohorts={'all':np.ones(len(rows),dtype=bool),'holdout':hold,'calibration':cal}
    for field in ('style','source','condition'):
        for group in sorted(set(row.get(field) for row in rows if row.get(field))):
            mask=np.array([row.get(field)==group for row in rows])
            cohorts[f'{field}:{group}']=hold&mask
    model_metrics=dict()
    for name,mask in cohorts.items():
        if not np.any(mask):continue
        model_metrics[name]={'n':int(mask.sum()),'positive':int((mask&positive).sum()),
            'metrics':{rule:point_metrics(positive[mask],accept[mask],hits[mask],mrr[mask],ndcg[mask],recall[mask])
                       for rule,accept in settings.items()}}
    eval_rows=[q for q,keep in zip(rows,hold) if keep]
    p=positive[hold]
    curve=rate_functions(p,scores['bm25'][hold])
    auc=curve()
    samples=defaultdict(list)
    paired=defaultdict(list)
    scope_keys=('hit@1','hit@3','hit@6','hit@10','recall@1','recall@3','recall@6','recall@10','MRR@6',
                'nDCG@6','nDCG@10','empty','wrongOnly','answerability.precision','answerability.recall',
                'answerability.specificity','answerability.F1','relevant.precision','relevant.recall',
                'relevant.specificity','relevant.F1')
    def pick(d,k):
        upper,_,lower=k.partition('.')
        return d[upper][lower] if lower else d[upper]
    hold_arrays=(hits[hold],mrr[hold],ndcg[hold],recall[hold])
    hold_actions={key:value[hold] for key,value in settings.items()}
    cohort_ids={}
    for cohort,mask in cohorts.items():
        if cohort.startswith(('style:','source:','condition:')):
            cohort_ids[cohort]=mask[hold]
    for w in build_weights(eval_rows,DRAWS):
        for key,val in curve(w).items():samples['auc',key].append(val)
        baseline=None
        for rule,accept in hold_actions.items():
            mv=point_metrics(p,accept,*hold_arrays,w)
            if baseline is None: baseline=mv
            for k in scope_keys:
                value=pick(mv,k)
                if value is not None:
                    samples[rule,k].append(value)
                    paired[rule,k].append(value-pick(baseline,k))
        for name,mask in cohort_ids.items():
            weights=w[mask]
            if not weights.sum():continue
            for rule in ('unfiltered','bm25','bm25_adjacent'):
                mv=point_metrics(p[mask],hold_actions[rule][mask],*(a[mask] for a in hold_arrays),weights)
                for key in ('hit@6','nDCG@6','relevant.specificity','wrongOnly'):
                    value=pick(mv,key)
                    if value is not None:samples[f'{name}/{rule}',key].append(value)
    intervals=defaultdict(dict)
    for (condition,key),values in samples.items():
        intervals[condition][key]=percentile(values)
    paired_intervals=defaultdict(dict)
    for (condition,key),values in paired.items():paired_intervals[condition][key]=percentile(values)
    output={'metadata':meta,'sources':Counter(q['source'] for q in rows),'bootstrapDraws':DRAWS,
        'calibrationCuts':cuts,'cohorts':model_metrics,
        'auc':auc,'holdoutCi95':intervals,'cutMinusUnfilteredCi95':paired_intervals}
    (HERE/'results.json').write_text(json.dumps(output,indent=2)+'\n')
    print(json.dumps({'sources':output['sources'],'holdout':model_metrics['holdout'],'auc':auc,'cuts':cuts},indent=2))

if __name__=='__main__':
    summarize()
