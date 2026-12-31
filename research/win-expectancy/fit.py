"""Fit and check the post-game win expectancy: python3 -P fit.py  (needs numpy; reads games.csv from fetch.py)."""
import csv, collections
import numpy as np

def side(r, p):
    fd, to = float(r[p + 'offTotal1stDowns']), float(r[p + 'offTotalIntsLost']) + float(r[p + 'offTotalFumLost'])
    series = fd + float(r[p + 'offTotal3rdDownAtt']) - float(r[p + 'offTotal3rdDownConv']) + to
    return None if series <= 0 else (float(r[p + 'offTotalTotalYds']) / series, fd / series, to)

rows = []
for r in csv.DictReader(open('games.csv')):
    h, a = side(r, 'h_'), side(r, 'a_')
    if h and a:
        rows.append(dict(season=int(r['season']), week=int(r['week']), sim=r['simmed'] == '1',
                         margin=int(r['homeScore']) - int(r['awayScore']), x=np.subtract(h, a)))

def fit(x, y, ridge=1.0):
    sd = x.std(0); z = x / sd; b = np.zeros(z.shape[1])
    for _ in range(50):
        p = 1 / (1 + np.exp(-z @ b))
        b -= np.linalg.solve((z * (p * (1 - p))[:, None]).T @ z + ridge * np.eye(len(b)), z.T @ (p - y) + ridge * b)
    return b / sd

def data(rs): return np.array([r['x'] for r in rs]), np.array([r['margin'] > 0 for r in rs], float)
played = [r for r in rows if not r['sim'] and r['week'] < 18 and r['margin'] != 0]
x, y = data(played); seasons = np.array([r['season'] for r in played])
w = fit(x, y)
print(f'games {len(rows)}; fitted on {len(played)} played regular season games, no ties')
print('weights (yards per series, first-down rate, turnovers):', w.round(3))
p = np.zeros(len(y))
for s in set(seasons): p[seasons == s] = 1 / (1 + np.exp(-x[seasons == s] @ fit(x[seasons != s], y[seasons != s])))
print(f'held-out season: favorite won {np.mean((p > .5) == y):.3f}, log loss {-np.mean(np.log(np.where(y > 0, p, 1 - p))):.3f}')
conf, hit = np.maximum(p, 1 - p), np.where(p > .5, y, 1 - y)
for lo, hi in ((.5, .6), (.6, .7), (.7, .8), (.8, .9), (.9, .97), (.97, 1.01)):
    k = (conf >= lo) & (conf < hi); print(f'  said {lo:.2f}-{hi:.2f}: n={k.sum()} said {conf[k].mean():.3f} actual {hit[k].mean():.3f}')
for name, group in (('simulated regular season', [r for r in rows if r['sim'] and r['week'] < 18 and r['margin']]),
                    ('playoffs', [r for r in rows if r['week'] >= 18 and r['margin']])):
    gx, gy = data(group); q = 1 / (1 + np.exp(-gx @ w))
    print(f'{name}: n={len(group)} favorite won {np.mean((q > .5) == gy):.3f}')
print('weights with each season left out:')
for s in sorted(set(seasons)): print(f'  without season {s + 103}:', fit(x[seasons != s], y[seasons != s]).round(3))
rng = np.random.default_rng(1)
boot = np.array([fit(x[i], y[i]) for i in (rng.integers(len(y), size=len(y)) for _ in range(300))])
print('bootstrap 95% range:', np.percentile(boot, [2.5, 97.5], axis=0).round(3).tolist())
