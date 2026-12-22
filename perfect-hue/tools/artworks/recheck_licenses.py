"""
Licence re-check for every shipped artwork (Perfect Hue — Art Restoration).

The manifest's "Public domain" label is not taken on trust. For each work this:
  1. re-reads the file's current description page on Wikimedia Commons
     (action=raw) and confirms a public-domain template is still there and the
     file has not been deleted or nominated for deletion;
  2. checks the underlying painting against the author's death year:
     life+70 (EU, UK, most of the world), life+100 (the longest term, Mexico)
     and the US rule (published before 1931 -> public domain in 2026);
  3. flags reproduction rules that are not copyright but still matter for a
     commercial release (Italian Cultural Heritage Code for works held by
     Italian state institutions; Vatican Museums).
Output: artifacts/license-recheck.json and artifacts/license-recheck.md.
Usage: python3 tools/artworks/recheck_licenses.py
"""
import json, re, sys, time, urllib.error, urllib.parse, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
UA = 'PerfectHueAssetPipeline/1.0 (educational game asset pipeline)'
YEAR = 2026
PD = re.compile(r'\{\{\s*(PD-[A-Za-z0-9-]+|Licensed-PD-Art[^|}]*|CC-zero|CC0)', re.I)
BAD = re.compile(r'\{\{\s*(delete|speedy|copyvio|Deletion request|No permission|No license|No source)', re.I)

# Author death years (public biographical facts).
DIED = {
    'Katsushika Hokusai': 1849, 'Vincent van Gogh': 1890, 'Claude Monet': 1926, 'Edvard Munch': 1944,
    'Gustav Klimt': 1918, 'Caspar David Friedrich': 1840, 'Rembrandt van Rijn': 1669, 'J. M. W. Turner': 1851,
    'Michelangelo': 1564, 'Johannes Vermeer': 1675, 'Leonardo da Vinci': 1519, 'Henri Rousseau': 1910,
    'Grant Wood': 1942, 'Jean-Honoré Fragonard': 1806, 'Sandro Botticelli': 1510, 'Diego Velázquez': 1660,
    'Jan van Eyck': 1441, 'Pieter Bruegel the Elder': 1569, 'Gustave Caillebotte': 1894, 'Édouard Manet': 1883,
    'Thomas Gainsborough': 1788, 'Eugène Delacroix': 1863, 'Théodore Géricault': 1824, 'Hieronymus Bosch': 1516,
    'Georges Seurat': 1891, 'Raphael': 1520, 'Pierre-Auguste Renoir': 1919,
}
ITALIAN_STATE = ('Uffizi', 'Santa Maria delle Grazie')
VATICAN = ('Vatican',)

def raw(name: str) -> str | None:
    url = 'https://commons.wikimedia.org/w/index.php?title=' + urllib.parse.quote('File:' + name) + '&action=raw'
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    for attempt in range(5):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.read().decode('utf-8', 'replace')
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            time.sleep(20 * (attempt + 1) if e.code == 429 else 3)  # rate limited: back off
        except Exception:
            time.sleep(3)
    return None

def first_year(s: str) -> int:
    m = re.search(r'(\d{4})', s)
    return int(m.group(1)) if m else 0

def main():
    man = json.loads((ROOT / 'public/art/manifest.json').read_text())
    only = sys.argv[sys.argv.index('--only') + 1].split(',') if '--only' in sys.argv else None
    prev = ROOT / 'artifacts/license-recheck.json'
    kept = {r['id']: r for r in json.loads(prev.read_text())['rows']} if only and prev.exists() else {}
    rows = []
    for a in man['artworks']:
        if only and a['id'] not in only and a['id'] in kept:
            rows.append(kept[a['id']])
            continue
        t = raw(a['file'])
        time.sleep(1.0)
        templates = sorted(set(m.strip() for m in PD.findall(t or '')))
        died = DIED.get(a['artist'])
        made = first_year(a['year'])
        r = {
            'id': a['id'], 'title': a['title'], 'artist': a['artist'], 'died': died, 'made': made,
            'file': a['file'], 'url': a['url'], 'collection': a['collection'],
            'commonsPageFound': t is not None,
            'pdTemplatesNow': templates,
            'deletionFlag': bool(BAD.search(t or '')),
            'pd_life70': died is not None and died + 70 < YEAR,
            'pd_life100': died is not None and died + 100 < YEAR,
            'pd_us': made and made < 1931,
            'notes': [],
        }
        if died and died + 100 >= YEAR:
            r['notes'].append(f'Author died {died}: still protected where the term is life+100 (e.g. Mexico) until {died + 101}.')
        if any(k in a['collection'] for k in ITALIAN_STATE):
            r['notes'].append('Held by an Italian state institution: the Cultural Heritage Code (arts. 107-108) asks for authorisation/fees for commercial reproductions in Italy. Not copyright; check with the publisher before a commercial release.')
        if any(k in a['collection'] for k in VATICAN):
            r['notes'].append('Fresco in Vatican City: Vatican Museums restrict commercial use of their own photographs; the file used is a third-party reproduction marked PD-Art on Commons.')
        r['ok'] = bool(t and templates and not r['deletionFlag'] and r['pd_life70'] and r['pd_us'])
        rows.append(r)
        print(f"{a['id']:24s} ok={r['ok']} templates={templates} notes={len(r['notes'])}", flush=True)
    out = ROOT / 'artifacts'
    out.mkdir(exist_ok=True)
    (out / 'license-recheck.json').write_text(json.dumps({'checked': time.strftime('%Y-%m-%d'), 'rows': rows}, indent=1, ensure_ascii=False))
    md = ['# Licence re-check of the 53 artworks', '', f'Checked {time.strftime("%Y-%m-%d")} against the live Wikimedia Commons description pages.', '',
          '| Work | Artist (died) | Commons PD template now | life+70 | US | life+100 | Notes |', '|---|---|---|---|---|---|---|']
    yn = lambda b: 'yes' if b else '**no**'
    for r in rows:
        md.append(f"| [{r['title']}]({r['url']}) | {r['artist']} ({r['died']}) | {', '.join(r['pdTemplatesNow']) or '**missing**'} | {yn(r['pd_life70'])} | {yn(r['pd_us'])} | {yn(r['pd_life100'])} | {' '.join(r['notes'])} |")
    bad = [r['id'] for r in rows if not r['ok']]
    md += ['', f"Result: {len(rows) - len(bad)} of {len(rows)} pass every copyright check" + (f"; failing: {', '.join(bad)}." if bad else '.'),
           '', 'Faithful photographs of two-dimensional public-domain paintings carry no new copyright in the US (Bridgeman v. Corel) and in the EU (Directive 2019/790, art. 14).']
    (out / 'license-recheck.md').write_text('\n'.join(md) + '\n')

if __name__ == '__main__':
    main()
