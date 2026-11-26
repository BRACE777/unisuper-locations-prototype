# Finds the heading each PDS quote sits under, so a source line can say where on the page to look
# ("How super works p.12 · What happens if you go over the cap?"). Headings are found from the PDF's own
# fonts: larger than the body text and bold. Pages are read in column order (left column, then right),
# and a section carries on across pages until the next heading. Writes data/pds-sections.json.
# Needs pdfplumber (pip install pdfplumber). Run after tools/fetch-sources.mjs, when a PDS changes:
#   python companion/tools/pds-sections.py
import json
import re
import collections
from pathlib import Path

import pdfplumber

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / 'data'


def words_of(s):
    s = s.lower().replace('’', "'").replace('‘', "'").replace('–', '-').replace('—', '-')
    return re.findall(r"[a-z0-9$%]+", s)


def quotes_in_data():
    """Every {doc, quote} pair in the data, for the PDS documents."""
    docs = {d['id'] for d in json.loads((DATA / 'sources.json').read_text('utf8'))['documents']}
    found = set()

    def walk(n):
        if isinstance(n, list):
            for x in n:
                walk(x)
        elif isinstance(n, dict):
            if isinstance(n.get('doc'), str) and isinstance(n.get('quote'), str) and n['doc'] in docs:
                found.add((n['doc'], n['quote']))
            for v in n.values():
                walk(v)

    files = [p for p in (DATA / 'rules').glob('*.json')] + [DATA / f for f in ('explainers.json', 'procedures.json', 'timeframes.json', 'rates.json', 'forms-extra.json')]
    for f in files:
        if f.exists():
            walk(json.loads(f.read_text('utf8')))
    return docs, found


def page_stream(page, body):
    """Words in reading order (column, then top, then left), each marked as heading text or not."""
    mid = page.width / 2
    words = page.extract_words(extra_attrs=['size', 'fontname'], use_text_flow=False, keep_blank_chars=False)
    # A line's column is where its run of words starts: a big title can run past the middle of the page,
    # and two columns' lines at the same height are told apart by the gap (gutter) between them.
    lines = collections.defaultdict(list)
    for w in words:
        lines[(round(w['top']), round(w['size'], 1))].append(w)
    col_of = {}
    for ws in lines.values():
        ws.sort(key=lambda w: w['x0'])
        col, prev = None, None
        for w in ws:
            if prev is None or w['x0'] - prev['x1'] > 14:
                col = 0 if w['x0'] < mid - 4 else 1
            col_of[id(w)] = col
            prev = w
    out = []
    for w in words:
        size = round(w['size'], 1)
        font = w['fontname'].split('+')[-1]
        bold = re.search(r'Bold|Semibold|Headline|Black|Heavy', font) is not None
        if w['top'] > page.height - 40 or size < body - 0.5 and not bold:
            continue  # footers and fine print
        # Headings: bold and larger than the body text, or bold capitals at body size (sub-headings such as
        # "BINDING DEATH BENEFIT NOMINATIONS"). Capitals are ranked just above body text.
        caps = bold and abs(size - body) < 0.6 and re.fullmatch(r"[A-Z0-9&'’()\-–,/]+", w['text']) is not None and len(w['text']) > 1
        out.append({'col': col_of[id(w)], 'top': w['top'], 'x0': w['x0'], 'text': w['text'], 'size': body + 0.5 if caps else size,
                    'heading': bold and size >= body + 0.9 or caps})
    out.sort(key=lambda w: (w['col'], round(w['top']), w['x0']))
    return out


def headings_of(stream):
    """Joins heading words into headings: same size, same column, lines close together."""
    heads = []
    for i, w in enumerate(stream):
        if not w['heading']:
            continue
        h = heads[-1] if heads else None
        if h and h['end'] == i - 1 and h['size'] == w['size'] and h['col'] == w['col'] and w['top'] - h['last_top'] <= w['size'] * 1.8:
            h['text'] += ' ' + w['text']
            h['end'] = i
            h['last_top'] = w['top']
        else:
            heads.append({'start': i, 'end': i, 'text': w['text'], 'size': w['size'], 'col': w['col'], 'last_top': w['top']})
    # Not headings: bare numbers, web addresses, single capitalised words (acronyms in body text).
    keep = [h for h in heads if re.search(r'[A-Za-z]{3}', h['text']) and not re.search(r'\.com|www\.|/', h['text'])
            and not (h['text'].isupper() and ' ' not in h['text'])]
    for h in keep:
        if h['text'].isupper():
            h['text'] = sentence_case(h['text'])
    return keep


ACRONYMS = {'TTR', 'TPD', 'DBD', 'BIS', 'TFN', 'SG', 'ATO', 'PDS', 'TBC', 'IP', 'NOI', 'FHSS', 'DASP', 'CPI', 'LISTO', 'TSB', 'TMD', 'AFCA', 'USI', 'ABN', 'UK', 'NZ'}


def sentence_case(text):
    words = text.split()
    out = [w if w.strip("()'’,") in ACRONYMS else w.lower() for w in words]
    return (out[0][:1].upper() + out[0][1:]) + ('' if len(out) == 1 else ' ' + ' '.join(out[1:]))


def main():
    docs, quotes = quotes_in_data()
    by_doc = collections.defaultdict(list)
    for d, q in quotes:
        by_doc[d].append(q)
    sections = {}
    missing = []
    for doc in sorted(by_doc):
        pdf_path = ROOT / 'sources' / f'{doc}.pdf'
        with pdfplumber.open(pdf_path) as pdf:
            sizes = collections.Counter(round(c['size'], 1) for p in pdf.pages for c in p.chars if c['text'].strip())
            body = sizes.most_common(1)[0][0]
            # One stream for the whole document, so a section carries across pages.
            stream, heads = [], []
            for p in pdf.pages:
                s = page_stream(p, body)
                base = len(stream)
                for h in headings_of(s):
                    h['start'] += base
                    h['end'] += base
                    heads.append(h)
                stream.extend(s)
        tokens = [words_of(w['text']) for w in stream]
        flat, owner = [], []
        for i, t in enumerate(tokens):
            for x in t:
                flat.append(x)
                owner.append(i)
        for q in by_doc[doc]:
            qw = words_of(q)
            at = None
            for k in (min(6, len(qw)), min(4, len(qw))):
                if k < 2:
                    continue
                for j in range(len(flat) - k + 1):
                    if flat[j:j + k] == qw[:k]:
                        at = owner[j]
                        break
                if at is not None:
                    break
            if at is None:
                missing.append((doc, q))
                continue
            # The headings above it: the nearest one, and the nearest larger one above that (the section it's in).
            before = [h for h in heads if h['end'] < at]
            if not before:
                continue
            near = before[-1]
            parent = next((h for h in reversed(before) if h['size'] > near['size'] + 0.5), None)
            text = (parent['text'] + ' › ' if parent else '') + near['text']
            sections[doc + '|' + q] = re.sub(r'\s+', ' ', text).strip()
    out = {
        'note': 'The PDS heading each quote sits under (the nearest heading, and the larger one it is part of), found from the PDF fonts by tools/pds-sections.py. Keyed "doc|quote". Shown next to the page number on a source line. Regenerate when a PDS changes.',
        'sections': dict(sorted(sections.items())),
    }
    (DATA / 'pds-sections.json').write_text(json.dumps(out, indent=2, ensure_ascii=False) + '\n', 'utf8')
    print(f'Wrote data/pds-sections.json: {len(sections)} of {len(quotes)} PDS quotes have a heading.')
    for d, q in missing:
        print(f'  not located: {d}: {q[:70]}')


if __name__ == '__main__':
    main()
