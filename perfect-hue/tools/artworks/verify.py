"""Find each candidate file on Wikimedia Commons, read its raw description page and
accept it only when it carries a public-domain or CC0 licence template."""
import json, re, sys, time, urllib.parse, urllib.request
UA = 'PerfectHueAssetPipeline/1.0 (educational game asset pipeline)'
OK = re.compile(r'\{\{\s*(PD-Art|PD-old|PD-scan|PD-US|PD-1923|PD-1996|PD-Japan|PD-anon|PD-expired|Licensed-PD-Art|PD-Art-two|PD-Art-YorckProject|CC-zero|Cc-zero|CC0|PD-Rijksmuseum|PD-self|PD-because|PD-author|PD-Italy|PD-heirs)', re.I)
def raw(name):
    url = 'https://commons.wikimedia.org/w/index.php?title=' + urllib.parse.quote('File:' + name) + '&action=raw'
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    try:
        with urllib.request.urlopen(req, timeout=30) as r: return r.read().decode('utf-8', 'replace')
    except Exception as e: return None
cand = json.load(open(sys.argv[1]))
out = json.load(open(sys.argv[2])) if len(sys.argv) > 2 and __import__('os').path.exists(sys.argv[2]) else {}
for aid, names in cand.items():
    if aid in out and out[aid].get('file'): continue
    res = {'file': None, 'tried': []}
    for n in names:
        n = n.replace('%27', "'")
        for _ in range(3):
            t = raw(n); time.sleep(1.2)
            if t and t.lstrip().upper().startswith('#REDIRECT'):
                m = re.search(r'\[\[\s*(?:File|Image):([^\]|]+)', t)
                if m: n = m.group(1).strip().replace(' ', '_'); continue
            break
        lic = OK.findall(t or '')
        res['tried'].append({'name': n, 'found': t is not None, 'lic': lic})
        if t and lic:
            res.update(file=n, licenses=sorted(set(l for l in lic)), wikitext=t[:4000]); break
    out[aid] = res
    print(aid, '->', res['file'], res.get('licenses'), flush=True)
    json.dump(out, open(sys.argv[2], 'w'), indent=1, ensure_ascii=False)
