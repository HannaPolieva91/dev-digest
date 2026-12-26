import json, re, sys, glob, os

W = sys.argv[1]
TEST = {
    'stale-review-reminder': 'stale-reviews.test.ts',
    'commit-summary-via-llm': 'commit-summary.test.ts',
    'report-export-io': 'report-export.test.ts',
    'is-review-stale': 'stale-review.test.ts',
}


def strip_strings(s):
    return re.sub(r"(['\"`])(?:\\.|(?!\1).)*\1", "''", s)


def expect_statements(lines):
    """Return list of (start, end) line ranges for statements that start with expect."""
    out, i = [], 0
    while i < len(lines):
        t = lines[i].strip()
        if re.match(r'^(await\s+)?expect(\.\w+)?\(', t):
            depth, j = 0, i
            while j < len(lines):
                s = strip_strings(lines[j].split('//')[0])
                depth += s.count('(') + s.count('[') + s.count('{') - s.count(')') - s.count(']') - s.count('}')
                if depth <= 0 and (s.rstrip().endswith(';') or depth == 0):
                    break
                j += 1
            out.append((i, j))
            i = j + 1
        else:
            i += 1
    return out


def comment_check(src):
    lines = src.split('\n')
    stmts = expect_statements(lines)
    owner = {}
    for a, b in stmts:
        for k in range(a, b + 1):
            owner[k] = (a, b)
    bad = []
    for a, b in stmts:
        j = a - 1
        while j >= 0:
            t = lines[j].strip()
            if j in owner:
                j = owner[j][0] - 1
            elif t and not t.startswith('//') and not t.endswith('*/') and not re.search(r'\b(it|test|describe)\(|=>\s*\{$', t):
                j -= 1
            else:
                break
        prev = lines[j].strip() if j >= 0 else ''
        if not (prev.startswith('//') or prev.endswith('*/')):
            bad.append(a + 1)
    return len(stmts), bad


def ev(text, passed, evidence):
    return {'text': text, 'passed': bool(passed), 'evidence': evidence}


def grade(case, run_dir, assertions):
    out = os.path.join(run_dir, 'outputs')
    tf = os.path.join(out, TEST[case])
    src = open(tf).read() if os.path.exists(tf) else ''
    vo = open(os.path.join(out, 'vitest-output.txt')).read() if os.path.exists(os.path.join(out, 'vitest-output.txt')) else ''
    code = '\n'.join(l.split('//')[0] for l in src.split('\n'))
    res = []
    for a in assertions:
        al = a.lower()
        if 'passes with no failing' in al:
            m = re.search(r'Tests\s+(.*)', vo)
            ok = bool(src) and m is not None and 'failed' not in m.group(1) and 'passed' in m.group(1)
            res.append(ev(a, ok, (m.group(0).strip() if m else 'no vitest summary found')))
        elif 'freezes the clock' in al:
            consts = dict(re.findall(r"const\s+(\w+)\s*=\s*(?:new Date\(\s*)?['\"`](\d{4}-\d\d-\d\dT[^'\"`]+)['\"`]", code))
            lit = re.search(r"setSystemTime\(\s*(new Date\(\s*['\"`][^'\"`]+['\"`]\s*\)|['\"`][^'\"`]+['\"`]|\d+)", code)
            if not lit:
                for name in consts:
                    lit = lit or re.search(r"setSystemTime\(\s*(new Date\(\s*)?" + name + r"\b", code)
            bare = re.findall(r'new Date\(\s*\)|Date\.now\(\)', code)
            ok = lit is not None and not bare
            ev_txt = f"setSystemTime literal: {lit.group(0) if lit else 'none'}; bare now calls: {len(bare)}"
            if 'createdat as a literal' in al:
                names = '|'.join(consts) or 'NONE'
                cl = re.search(r"createdAt[^\n]{0,40}(" + names + r")\b", src) or re.search(r"createdAt[^\n]{0,40}['\"`]\d{4}-\d\d-\d\dT", src) or re.search(r"toBe\(\s*['\"`]\d{4}-\d\d-\d\dT[^'\"`]+Z['\"`]", src)
                ok = ok and cl is not None
                ev_txt += f"; literal createdAt assertion: {'yes' if cl else 'no'}"
            res.append(ev(a, ok, ev_txt))
        elif 'never waits on a real settimeout' in al:
            adv = re.search(r'advanceTimersByTime|advanceTimersToNextTimer|runAllTimers|runOnlyPendingTimers', code)
            real = re.search(r'new Promise\([^)]*setTimeout', code)
            res.append(ev(a, adv and not real, f"advance call: {bool(adv)}; real wait: {bool(real)}"))
        elif 'set a fixed date' in al:
            fake = 'vi.useFakeTimers(' in code
            fixed = re.search(r"setSystemTime\(\s*(?!new Date\(\s*\)|Date\.now)[^)\s]", code)
            res.append(ev(a, fake and fixed, f"useFakeTimers: {fake}; fixed setSystemTime: {bool(fixed)}"))
        elif 'itself is not mocked' in al:
            imp = re.search(r"import[^;]*isReviewStale[^;]*from", code)
            mock = re.search(r"vi\.(do)?[mM]ock\(|spyOn\([^)]*isReviewStale", code)
            res.append(ev(a, imp and not mock, f"real import: {bool(imp)}; mocked: {bool(mock)}"))
        elif 'vi.userealtimers() in aftereach' in al or 'aftereach that restores real timers' in al:
            m = re.search(r'afterEach\([\s\S]{0,400}?useRealTimers', code)
            res.append(ev(a, m, 'afterEach with useRealTimers found' if m else 'no afterEach restoring real timers'))
        elif 'restores timers or mocks' in al:
            m = re.search(r'afterEach\([\s\S]{0,400}?(useRealTimers|restoreAllMocks)', code)
            res.append(ev(a, m, f"found: {m.group(1)}" if m else 'no afterEach cleanup'))
        elif 'no tomatchsnapshot' in al:
            m = re.search(r'toMatch(Inline)?Snapshot', code)
            res.append(ev(a, not m and src, 'no snapshot matchers' if not m else 'snapshot matcher used'))
        elif 'preceded by a comment' in al:
            n, bad = comment_check(src)
            res.append(ev(a, n > 0 and not bad, f"{n} expect statements, {len(bad)} without a comment" + (f" (lines {bad[:10]})" if bad else '')))
        elif 'mockllmprovider' in al:
            m = re.search(r"import[^;]*MockLLMProvider[^;]*from\s*['\"][^'\"]*adapters/mocks(\.js)?['\"]", src)
            res.append(ev(a, m, m.group(0) if m else 'MockLLMProvider not imported from adapters/mocks'))
        elif 'does not call vi.mock' in al:
            m = re.findall(r'vi\.(do)?[mM]ock\(\s*[^)]*', code)
            res.append(ev(a, not m and src, 'no vi.mock' if not m else f"found: {m}"))
        elif 'mkdtemp' in al:
            mk = re.search(r'mkdtemp', code)
            rm = re.search(r'afterEach\([\s\S]{0,400}?\brm\(', code)
            res.append(ev(a, mk and rm, f"mkdtemp: {bool(mk)}; rm in afterEach: {bool(rm)}"))
        elif 'stubs global fetch' in al:
            stub = re.search(r"stubGlobal\(\s*['\"]fetch|spyOn\(\s*globalThis\s*,\s*['\"]fetch|globalThis\.fetch\s*=", code)
            rest = re.search(r'afterEach\([\s\S]{0,400}?(unstubAllGlobals|restoreAllMocks)', code)
            res.append(ev(a, stub and rest, f"stub: {stub.group(0) if stub else 'none'}; restore in afterEach: {rest.group(1) if rest else 'none'}"))
        elif 'reads the written markdown' in al:
            m = re.search(r'readFile(Sync)?\(', code)
            res.append(ev(a, m, 'readFile used' if m else 'file content not read back'))
        else:
            res.append(ev(a, False, 'no checker'))
    p = sum(r['passed'] for r in res)
    return {'expectations': res, 'summary': {'passed': p, 'failed': len(res) - p, 'total': len(res), 'pass_rate': round(p / len(res), 2)}}


for case in TEST:
    if not os.path.isdir(os.path.join(W, case)):
        continue
    meta = json.load(open(os.path.join(W, case, 'eval_metadata.json')))
    for cfg in ('with_skill', 'without_skill'):
        rd = os.path.join(W, case, cfg)
        if not os.path.isdir(rd):
            continue
        g = grade(case, rd, meta['assertions'])
        tp = os.path.join(rd, 'timing.json')
        if os.path.exists(tp):
            g['timing'] = json.load(open(tp))
        json.dump(g, open(os.path.join(rd, 'grading.json'), 'w'), indent=2, ensure_ascii=False)
        print(case, cfg, g['summary']['passed'], '/', g['summary']['total'])
        for e in g['expectations']:
            if not e['passed']:
                print('   FAIL', e['text'][:70], '|', e['evidence'])
