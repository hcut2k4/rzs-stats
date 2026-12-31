"""Download completed-game box scores from NeonSportz into games.csv (one row per game, both teams' totals)."""
import csv, json, sys, time, urllib.request, urllib.error
BASE = 'https://neonsportz.com/api/leagues/RZS'
SEASONS = range(int(sys.argv[1]) if len(sys.argv) > 1 else 0, int(sys.argv[2]) if len(sys.argv) > 2 else 4)
TEAM_FIELDS = ['offTotalTotalYds', 'offTotal1stDowns', 'offTotal3rdDownAtt', 'offTotal3rdDownConv',
               'offTotal4thDownAtt', 'offTotal4thDownConv', 'offTotalIntsLost', 'offTotalFumLost',
               'offTotalPassYds', 'offTotalRushYds', 'offTotalSacks', 'offTotalPassTDs', 'offTotalRushTDs']

def get(url):
    for _ in range(8):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'rzs-stats-research/1.0'})
            return json.load(urllib.request.urlopen(req, timeout=60))
        except urllib.error.HTTPError as e:
            if e.code != 429: raise
            time.sleep(int(e.headers.get('Retry-After') or 5) + 1)
    raise RuntimeError(url)

def pages(url):
    out = []
    while url:
        d = get(url); out += d['results']; url = d['next']
    return out

out = csv.writer(open('games.csv', 'w', newline=''))
cols = ['season', 'week', 'home', 'away', 'homeScore', 'awayScore', 'simmed']
out.writerow(cols + [f'h_{f}' for f in TEAM_FIELDS] + [f'a_{f}' for f in TEAM_FIELDS])
for s in SEASONS:
    games = pages(f'{BASE}/games/?seasonIndex={s}&size=500')
    weeks = sorted({g['weekIndex'] for g in games if g['stageIndex'] == 1 and g['status'] >= 2})
    for w in weeks:
        q = f'seasonIndex={s}&stageIndex=1&weekIndex={w}&size=100'
        teams = {r['team__abbrName']: r for r in pages(f'{BASE}/stats/teams/?{q}')}
        catches = {}
        for r in pages(f'{BASE}/stats/defense/?{q}'):
            catches[r['team__abbrName']] = catches.get(r['team__abbrName'], 0) + r['defTotalCatchAllowed']
        for g in games:
            if g['stageIndex'] != 1 or g['status'] < 2 or g['weekIndex'] != w: continue
            h, a = g['homeTeam']['abbrName'], g['awayTeam']['abbrName']
            if h not in teams or a not in teams: continue
            sim = catches.get(h, 0) + catches.get(a, 0) >= 15
            out.writerow([s, w, h, a, g['homeScore'], g['awayScore'], int(sim)]
                         + [teams[h][f] for f in TEAM_FIELDS] + [teams[a][f] for f in TEAM_FIELDS])
    print('season', s, 'weeks', len(weeks), flush=True)
