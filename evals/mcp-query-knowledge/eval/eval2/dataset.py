"""Build a reproducible query set from authored intents and NQ-Open questions."""
import hashlib
import json
import random
import re
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
KB = HERE.parents[3] / 'packages/catalyst-core/mcp_v2/knowledge-base.json'
STYLES = ('howto', 'no_overlap', 'synonym', 'symptom', 'vague', 'rambling', 'typo', 'agent')
COMMON = set('a an and are as at be by can could did do does for from got has have how i in is it its let like many me my of on or our please should so still than that the their then there these this to up use was way we were what when where which who why will with would you your'.split())
RAMBLE = [
    ('I’m wiring up a page and have been jumping between examples.', 'I’m trying to leave a note for the next person who has to maintain it.'),
    ('I’m picking up a ticket in an app I didn’t set up.', 'I’d like enough detail to tell whether I need to change the app or its configuration.'),
    ('I have an older sample and a newer starter open side by side.', 'Before changing more files, I want to make sure I’m following the right approach.'),
    ('I’ve been going around in circles on this and I might be missing something simple.', 'Can you point me at the part of the framework that explains it?'),
    ('I need to get a clear answer before I can finish the change.', 'I’d rather understand the default behavior before adding a workaround.'),
]
NQ_SKIP = re.compile(r'catalyst|react native|vite|webview|turbo.?module|javascript|typescript|axios|node\.js|graphql|capacitor', re.I)


def subtokens(text):
    text = re.sub(r'(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])', ' ', text)
    return re.findall(r'[^\W_]+', text.lower(), flags=re.UNICODE)


def whole_tokens(text):
    return re.findall(r'[^\W_]+', text, flags=re.UNICODE)


def exclude_words(text, exclusion):
    return ' '.join(word for word in whole_tokens(text)
                    if not (set(subtokens(word)) & exclusion))


def typo(text):
    trimmed = text.rstrip('?.').lower()
    words = list(re.finditer(r'[a-z]{5,}', trimmed))
    if not words:
        return trimmed + ' pls'
    word = max(words, key=lambda value: len(value[0]))
    start = word.start() + 2
    if trimmed[start] == trimmed[start+1]:
        return f'{trimmed[:start]}{trimmed[start+1:]} pls'
    return f'{trimmed[:start]}{trimmed[start+1]}{trimmed[start]}{trimmed[start+2:]} pls'


def hints(query):
    # No KB inspection: preserve rare-looking technical terms, then extract
    # contiguous phrase hints from the user's own utterance.
    tokens = re.findall(r'[A-Za-z0-9_][A-Za-z0-9_.-]*', query)
    distinct = [t for t in tokens if re.search(r'[_.0-9]|[a-z][A-Z]', t.rstrip('.')) or
                (t.isupper() and len(t) >= 2)]
    phrases = [' '.join(pair) for pair in zip(tokens, tokens[1:])
               if all(t.lower() not in COMMON and len(t) > 2 for t in pair)]
    return list(dict.fromkeys([*[t.rstrip('.') for t in distinct], *phrases]))[:4]


def main():
    kb = json.loads(KB.read_text())
    overrides = json.loads((HERE / 'query-overrides.json').read_text()) if (HERE / 'query-overrides.json').exists() else {}
    rows = []
    for position, line in enumerate((HERE / 'intents.tsv').read_text().splitlines()):
        index, direct, alternate, short, symptom, secondary = line.split('|')
        index = int(index)
        assert position == index
        entry = kb[index]
        title = set(subtokens(entry['title']))
        body = set(subtokens(' '.join(str(value) for value in entry.values())))
        no_overlap = exclude_words(alternate, body)
        synonym = exclude_words(short, title - COMMON)
        if len(subtokens(synonym)) < 2:
            synonym = exclude_words(alternate, title - COMMON)
        looser = f'{short.lower().rstrip("?.")} help'
        intro, outro = RAMBLE[index % len(RAMBLE)]
        texts = {
            'howto': direct,
            'no_overlap': no_overlap,
            'synonym': synonym,
            'symptom': symptom,
            'vague': looser,
            'rambling': f'{intro} {direct} {outro}',
            'typo': typo(direct),
            'agent': f'Find the relevant framework guidance. {symptom}',
        }
        for style, query in texts.items():
            rowid = f'p{index:03d}-{style}'
            override = overrides.get(rowid, {})
            query = override.get('query', query)
            assert query.strip(), rowid
            if style == 'no_overlap':
                assert not (set(subtokens(query)) & body), (rowid, query)
            if style == 'synonym':
                assert not (set(subtokens(query)) & (title - COMMON)), (rowid, query)
            labels = [index, *map(int, filter(None, secondary.split(',')))]
            labels = override.get('relevantIds', labels)
            assert index in labels and len(set(labels)) == len(labels) and all(0 <= x < len(kb) for x in labels)
            keywords = hints(query)
            if style == 'agent':
                keywords = list(dict.fromkeys([short, *hints(symptom)]))[:4]
            rows.append(dict(id=rowid, style=style, query=query, keywords=keywords,
                             sourceId=index, relevantIds=labels, relevantTitles=[kb[i]['title'] for i in labels]))

    nq = json.loads((HERE / 'nq-source.json').read_text())
    candidates = [q for q in nq['queries'] if not NQ_SKIP.search(q['query'])]
    unique = list({x['query'].casefold(): x for x in candidates}.values())
    for item in random.Random(673688).sample(unique, 200):
        query = item['query']
        rows.append(dict(id=f"nq-{item['row']:04d}", style='off_topic', query=query,
                         keywords=hints(query), source={'dataset': 'NQ-Open', 'row': item['row'],
                         'repository': nq['repository'], 'path': nq['path'], 'gitBlob': nq['sha']},
                         relevantIds=[], relevantTitles=[]))
    for index, query in enumerate((HERE/'adjacent.txt').read_text().splitlines(), 1):
        rows.append(dict(id=f'adj-{index:03d}', style='adjacent', query=query,
                         keywords=hints(query), relevantIds=[], relevantTitles=[]))
    assert len({row['id'] for row in rows}) == len(rows)
    assert len(kb) * len(STYLES) + 310 == len(rows)
    assert len({row['query'].casefold() for row in rows}) == len(rows)
    output = ''.join(json.dumps(row, ensure_ascii=False) + '\n' for row in rows)
    (HERE/'questions.jsonl').write_text(output)
    print(Counter(row['style'] for row in rows), hashlib.sha256(output.encode()).hexdigest())


if __name__ == '__main__':
    main()
