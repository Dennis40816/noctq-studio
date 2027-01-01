"""Say in plain words what the workbench decided for a picture, and why. Nothing in here reads a file or changes a job.

noctq_record keeps what comes out of here. Most decisions stand in the options of a job already, but only as switches.
"""
import re

from noctq_graph import NEGATIVE, to_avoid

CLAUSE = re.compile(r'[^，,。；;！？!?\n]+')
# What a graph has beside its models and its words, by the names that are shown.
MORE = {'APG': 'APG', 'FreSca': 'FreSca', 'EasyCache': 'EasyCache', 'SeamlessTiling': '無縫接邊', 'ZImageFunControlnet': '姿勢控制'}


def told(graph):
    """What the image model gets, read from the graph itself. Two samplers share the steps when the words draw the first ones alone."""
    def of(*kinds):
        return [n['inputs'] for n in graph.values() if n['class_type'] in kinds]
    words = next(graph[k]['inputs'] for k in ('4', '5') if k in graph and graph[k]['class_type'].startswith('TextEncode'))
    last, first = graph['6']['inputs'], graph['39']['inputs'] if '39' in graph else None
    canvas = next((n for n in of('EmptyLatentImage')), None) or (graph['26']['inputs'] if '26' in graph else None)
    pictures = sum(k.startswith('images.') for k in words)
    return {'text': words['prompt'], 'negative': words.get('negative_prompt') if last['cfg'] != 1 else None,
            **({'lead': {'text': graph['38']['inputs']['prompt'], 'steps': first['end_at_step']}} if first else {}),
            'steps': last['steps'], 'cfg': last['cfg'], 'sampler': last['sampler_name'], 'schedule': last['scheduler'],
            **({'denoise': last['denoise']} if last.get('denoise', 1.0) != 1.0 else {}),
            'seed': (first or last).get('noise_seed', last.get('seed')), **({'size': [canvas['width'], canvas['height']]} if canvas else {}),
            'pictures': pictures, 'loras': [{'file': n['lora_name'], 'strength': n['strength_model']} for n in of('LoraLoaderModelOnly')],
            'more': [name for kind, name in MORE.items() if of(kind)]}


def clauses(text):
    return [c.strip() for c in CLAUSE.findall(text or '') if c.strip()]


def compared(answers, made, typed=''):
    """(which answers were used, what was taken out of them, what the workbench added). Clause by clause, so it says what went and not which rule did it.

    An answer counts as used only for what no other one brought: one that was replaced shares most of its clauses with the one that took its
    place, and a further round can repeat what is there already. Nothing was taken out of these."""
    kept, own = set(clauses(made)), set(clauses(typed))
    said = [clauses(a) for a in answers]
    left, used, there = [n for n, c in enumerate(said) if c and sum(x in kept for x in c) >= len(c) / 3], [False] * len(said), set()
    while left:
        best = max(left, key=lambda n: (len(kept.intersection(said[n]) - there), -len(set(said[n]) - kept), -n))
        if not kept.intersection(said[best]) - there:
            break
        used[best] = True
        there |= kept.intersection(said[best])
        left.remove(best)
    known = {x for c, good in zip(said, used) if good for x in c}
    if not known:  # Nothing of the answers is left, so there is nothing to compare.
        return used, [], []
    taken = [x for c, good in zip(said, used) if good for x in c if x not in kept]
    return used, list(dict.fromkeys(taken)), [x for x in dict.fromkeys(clauses(made)) if x not in known and x not in own]


def stands(want, text):
    """Whether a thing that the check missed stands in the words that were sent, in the same letters: yes or no. A no says nothing about
    the meaning: a 湛藍的巨鯨 is a 藍色鯨魚 too. A guess from some of the letters was worse, it took a blue fox beside a red apple for a red fox."""
    def plain(said):
        return re.sub(r'\W|的', '', said).casefold()
    want = plain(want or '')
    return 'yes' if want and any(want in plain(clause) for clause in clauses(text)) else 'no'


AS_BROKEN = {'black': '上一張幾乎全黑', 'flat': '上一張只有一片單色', 'noise': '上一張像雜訊', 'unchanged': '上一張看不出有改動'}  # The codes of noctq_quality.


def _steps(opts, sent, edit, has_turbo):
    n = sent['steps']
    if (opts.get('ladder') or {}).get('way') in ('sampling', 'guidance'):
        return f"{'加速' if opts.get('turbo') else '完整'} {n} 步", '換做法'
    if opts.get('refine'):
        return f'最後 {n} 步', '放大精修只重畫細節，構圖不變'
    if opts.get('turbo'):
        return f'加速 {n} 步', '改圖平常就用加速' if edit else '你選了加速'
    if opts.get('fine'):
        return f'{n} 步', '你選了比平常多的步數'
    if edit and has_turbo:
        return f'完整 {n} 步', '你選了完整步數'
    return f'完整 {n} 步', '沒有設定加速用的檔案' if edit else '畫新圖平常就用完整步數'


def _avoid(opts, sent, edit, writes):
    """(what happened to the words that must not appear, why), or None when there is nothing to say. avoid_after: they were added when the words were written already."""
    asked, late = opts.get('negative'), writes and bool(opts.get('avoid_after'))
    own = to_avoid(asked, edit)
    if sent['negative'] is None:
        if not own:
            return None
        why = '加速時，繪圖模型不讀這一欄' if opts.get('turbo') and not edit else '改圖時，繪圖模型不讀這一欄' if edit else '從別的圖畫新圖時，繪圖模型不讀這一欄'
        return ('沒有用到', '補寫之後才加的。' + why) if late else ('只交給補寫', why) if writes else ('沒有用到', why + '，這次也沒有補寫')
    if not sent['negative'].strip():
        return '不使用', '你把這一欄清空了'
    if own and late:
        return '只送進繪圖模型', '補寫之後才加的，補寫的模型沒有看到'
    if own:
        return '送進繪圖模型' + ('，也交給補寫' if writes else ''), '你寫了不要出現的東西'
    return '用平常的那一串', '你沒有另外寫' if asked in (None, NEGATIVE) else '你寫的都已經在那一串裡'


def choices(opts, sent, edit, *, has_turbo=True, batch=None):
    """[{'what', 'name', 'is', 'why'}] in the order in which they were decided. sent: from told(). batch: (which picture it is, how many, whether each has its own words) of one sentence."""
    found = []

    def add(what, name, value, why=''):
        found.append({'what': what, 'name': name, 'is': value, 'why': why})
    written, fixed = bool(opts.get('expanded')), any(opts.get(k) for k in ('refine', 'extend_only', 'cutout_only'))
    if opts.get('missed'):
        add('again', '再畫一張', '特別交代漏掉的東西', '上一張沒有照做：' + '、'.join(opts['missed']))
    elif (ladder := opts.get('ladder')) and ladder['way'] != 'seed':  # A new picture has one way only, told below.
        add('again', '再畫一張', ladder['name'], AS_BROKEN.get(opts.get('broken'), '上一張畫壞了'))
    elif opts.get('round') == 0 or opts.get('broken'):
        add('again', '再畫一張', '只換種子', AS_BROKEN.get(opts.get('broken'), '上一張畫壞了'))
    elif opts.get('again_of'):
        add('again', '再畫一張', '只換種子', '你要再畫一張')
    if opts.get('write_note'):
        add('words', '補寫', '沒有採用', opts['write_note'])
    elif opts.get('unwritten'):
        add('words', '補寫', '先寫的那次沒有寫成', opts['unwritten'])
    elif fixed:
        add('words', '送出的字', '用固定的句子', '這個做法不需要你寫字')
    elif not written and not opts.get('style_only') and not opts.get('typed'):
        add('words', '補寫', '沒有補寫', '改圖平常照你寫的字送出' if edit else '補寫關著')
    if opts.get('places'):
        add('places', '誰在前面', '；'.join(' → '.join(thing['name'] for thing in place['things']) for place in opts['places']), '你排的順序，寫進了送出的字')
    if batch and batch[1] > 1:
        add('batch', '同一句的幾張', f'第 {batch[0]} 張，共 {batch[1]} 張', '每張有自己的提示詞和種子' if batch[2] else '每張用同一份提示詞，種子不同')
    if opts.get('same_note'):
        add('words', '補寫', '照樣用這份字', opts['same_note'])
    if opts.get('kept'):
        add('style', '畫風', '只沿用，不重畫', '這張圖已經是這個畫風')
    elif not opts.get('style') and (look := opts.get('wears')) and look.get('lora') and any(l['file'] == look['lora'] for l in sent['loras']):
        add('style', '畫風', f"沿用「{look.get('name', '')}」的 LoRA", '底圖是用它畫的')
    if opts.get('region_mask'):
        add('way', '改圖範圍', '只畫選區附近，再貼回原圖', '你圈了要改的地方')
    if opts.get('pose'):
        add('way', '姿勢', '照照片裡的姿勢擺', '你附了照片')
    if opts.get('extend'):
        add('way', '畫面範圍', f"延伸到 {opts['extend']}", '你選了新的比例')
    if opts.get('backdrop'):
        add('way', '背景', '透明' if opts['backdrop'] == 'none' else '無縫圖樣', '你選的')
    if sent.get('lead'):
        add('way', '參考圖', f"前 {sent['lead']['steps']} 步只看字，之後才看圖", '這些圖只說怎麼畫，不決定畫什麼')
    elif sent['pictures'] > (1 if edit else 0):
        add('way', '參考圖', f"{sent['pictures']} 張一起看", '第一張是底圖，其他的幫忙' if edit else '你附的圖裡有要畫的東西')
    if avoid := _avoid(opts, sent, edit, written):
        add('avoid', '不要出現', *avoid)
    add('steps', '步數', *_steps(opts, sent, edit, has_turbo))
    drawn = f"{sent['sampler']} · {sent['schedule']}"
    if opts.get('sampler') or opts.get('schedule'):
        add('sampler', '畫法', drawn, '你選的')
    else:
        add('sampler', '畫法', drawn, '加速只配這一種' if opts.get('turbo') else '沒有另外選，用平常的')
    if opts.get('asked_seed') is not None:
        add('seed', '種子', f"{opts['asked_seed']} 換成 {sent['seed']}", '底圖也是用這個種子畫的，再用一次會留下底圖的雜訊')
    return found


def brief(steps):
    """The short form for the diagnosis: only what helps to find out where a thing was lost."""
    of = {}
    for step in steps:
        of.setdefault(step['kind'], []).append(step)
    texts, checks, sent = [t for t in of.get('words', []) if t.get('for') != 'proof'], [t for t in of.get('words', []) if t.get('for') == 'proof'], (of.get('sent') or [None])[-1]
    out = {}
    if texts:
        asked = [q for t in texts for q in t.get('asked', ())]
        out['written'] = {'by': next((q['model'] for q in asked), ''), 'asked': len(asked), 'unused': sum(q.get('used') is False or q.get('end') not in (None, 'ok') for q in asked),
                          'lost': any(t.get('lost') for t in texts), 'edited': any(t.get('edited') for t in texts)}
        for key in ('taken', 'added'):
            if found := list(dict.fromkeys(x for t in texts for x in t.get(key, ()))):
                out[key] = found
    if checks:  # The comparison with the request is no try of the writer, see noctq_proof.
        out['proofed'] = {'changed': [[c.get('quote', ''), c.get('instead', '')] for t in checks for c in t.get('used', ())], **({'failed': True} if any(t.get('failed') for t in checks) else {})}
    if picks := [c for s in of.get('choices', ()) for c in s['list']]:
        out['choices'] = [f"{c['name']}：{c['is']}" + (f"（{c['why']}）" if c['why'] else '') for c in picks if c['what'] not in ('batch', 'sampler')]
    if sent and texts:
        style = next((s['style'].get('text', '') for s in of.get('typed', ()) if s.get('style')), '')
        known = {x for t in texts + checks for x in clauses(t.get('made'))} | {x for s in of.get('typed', ()) for x in clauses(s.get('typed'))} | set(clauses(style)) | {'整張畫面的畫風：' + x for x in clauses(style)[:1]}
        if extra := [x for x in clauses(sent['text']) if x not in known]:
            out['extra'] = extra
    points = next((s['points'] for s in reversed(of.get('looked', ())) if s.get('points')), None)
    if of.get('looked') and not points:
        out['unseen'] = True  # The check had no result.
    if points:
        if missed := [[p['want'], p['written']] for p in points if p['verdict'] == 'no' and p.get('written')]:
            out['missed'] = missed
    return out
