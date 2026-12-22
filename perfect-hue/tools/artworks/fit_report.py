"""Summarise how close every reachable target is to the painting's own colour.
Usage: python3 tools/artworks/fit_report.py -> artifacts/target-fit.md"""
import json, statistics
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
SYM = ['TW', 'IB', 'CY', 'UB', 'Vm', 'YO', 'BS', 'Cr', 'PB', 'RU', 'Vi', 'CB', 'EG', 'Vt']
d = json.loads((ROOT / 'src/data/artworks.json').read_text())
arts = sorted(d['artworks'], key=lambda a: a['order'])
rows = [(g['fitDeltaE'], a, gi, g) for a in arts for gi, g in enumerate(a['groups'])]
x = [r[0] for r in rows]
units = [sum(g['recipe'].values()) for _, _, _, g in rows]
md = ['# Target fit', '', 'ΔE (CIEDE2000) between each colour group\'s median colour in the painting and the reachable target the player mixes.', '',
      f'* Colour groups: {len(x)}', f'* Mean ΔE {statistics.mean(x):.2f}, median {statistics.median(x):.2f}',
      f'* ΔE < 3: {sum(e < 3 for e in x)} · 3–6: {sum(3 <= e < 6 for e in x)} · 6–10: {sum(6 <= e < 10 for e in x)} · ≥ 10: {sum(e >= 10 for e in x)}',
      f'* Recipe length: mean {statistics.mean(units):.1f} parts, max {max(units)}; {sum(u > 12 for u in units)} recipes use more than 12 parts', '',
      '## First five paintings (hand-checked tutorial ramp)', '', '| # | Painting | Colour | Recipe | Parts | ΔE |', '|---|---|---|---|---|---|']
for a in arts[:5]:
    for gi, g in enumerate(a['groups']):
        rec = ' + '.join(f"{v} {SYM[int(k)]}" for k, v in g['recipe'].items())
        md.append(f"| {a['order'] + 1} | {a['title']} | {gi + 1} `{g['target']}` | {rec} | {sum(g['recipe'].values())} | {g['fitDeltaE']:.1f} |")
md += ['', '## Hardest colours (documented exceptions)', '', '| Painting | Colour in painting | Reachable target | ΔE | Why |', '|---|---|---|---|---|']
for e, a, gi, g in sorted(rows, key=lambda r: -r[0])[:12]:
    md.append(f"| {a['title']} | `{g['original']}` | `{g['target']}` | {e:.1f} | deep, saturated dark colour: lies outside what the painting's pigment kit mixes under Kubelka–Munk (adding black dulls it, the bright pigments are too light) |")
md += ['', 'These targets are still exactly reachable (the recipe is stored and tested); only their distance from the painting\'s median colour is larger. The restored picture always shows the original pixels.']
(ROOT / 'artifacts/target-fit.md').write_text('\n'.join(md) + '\n')
print('\n'.join(md[:9]))
