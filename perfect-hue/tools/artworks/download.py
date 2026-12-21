"""Download a 1280px rendition of each verified Commons file (falls back to the original)."""
import hashlib, json, os, sys, time, urllib.parse, urllib.request
UA = 'PerfectHueAssetPipeline/1.0 (educational game asset pipeline)'
SIZE = os.environ.get("THUMB", "1280")
ver = json.load(open(sys.argv[1])); dst = sys.argv[2]; os.makedirs(dst, exist_ok=True)
def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    with urllib.request.urlopen(req, timeout=90) as r: return r.read()
for aid, v in ver.items():
    n = v.get('file')
    if not n: continue
    out = os.path.join(dst, aid + '.img')
    if os.path.exists(out) and os.path.getsize(out) > 10000: continue
    h = hashlib.md5(n.encode()).hexdigest(); q = urllib.parse.quote(n)
    urls = [f'https://upload.wikimedia.org/wikipedia/commons/thumb/{h[0]}/{h[:2]}/{q}/{SIZE}px-{q}', f'https://upload.wikimedia.org/wikipedia/commons/{h[0]}/{h[:2]}/{q}']
    for u in urls:
        try:
            data = get(u); open(out, 'wb').write(data); print(aid, len(data), u.split('/')[-1][:40], flush=True); break
        except Exception as e:
            print(aid, 'fail', e, flush=True); time.sleep(20)
    time.sleep(6)
