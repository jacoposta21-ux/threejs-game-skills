"""Write the asset manifest and human-readable credits for every shipped artwork.

Reads src/data/artworks.json (produced by fit.ts) and writes
  public/art/manifest.json  – machine-readable: id, title, artist, year, source, license
  public/art/CREDITS.md     – the same, for people
Run after fit.ts:  python3 tools/artworks/manifest.py
"""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
db = json.load(open(os.path.join(ROOT, 'src/data/artworks.json')))
items = []
for a in sorted(db['artworks'], key=lambda x: x['order']):
    c = a['credit']
    items.append({
        'id': a['id'], 'order': a['order'] + 1, 'title': a['title'], 'artist': a['artist'], 'year': a['year'],
        'collection': a['museum'], 'source': c['source'], 'file': c['file'], 'url': c['url'],
        'license': c['license'], 'licenseTemplates': c['licenseTemplates'], 'note': c['note'],
        'files': [f'art/{a["id"]}/image.webp', f'art/{a["id"]}/thumb.webp', f'art/{a["id"]}/labels.png'],
    })
json.dump({'generated': 'tools/artworks/manifest.py', 'artworks': items}, open(os.path.join(ROOT, 'public/art/manifest.json'), 'w'), indent=1, ensure_ascii=False)
lines = [
    '# Artwork credits', '',
    'Every painting in Perfect Hue — Art Restoration is a photographic reproduction of a public-domain work,',
    'downloaded from Wikimedia Commons. Each file page was checked for a public-domain licence template',
    '(PD-Art / PD-old / PD-US …; see `licenseTemplates`) before inclusion. Faithful reproductions of',
    'two-dimensional public-domain works are treated as public domain on Commons (PD-Art); in a few',
    'jurisdictions photographs of artworks may carry their own rights, so re-check before reuse there.',
    'The images were resized, re-encoded to WebP and segmented into colour masks for the game.', '',
    '| # | Title | Artist | Year | Source | Licence |', '|---|---|---|---|---|---|',
]
for it in items:
    lines.append(f"| {it['order']} | {it['title']} | {it['artist']} | {it['year']} | [{it['file']}]({it['url']}) | {it['license']} ({', '.join(it['licenseTemplates'])}) |")
open(os.path.join(ROOT, 'public/art/CREDITS.md'), 'w').write('\n'.join(lines) + '\n')
print(len(items), 'artworks')
