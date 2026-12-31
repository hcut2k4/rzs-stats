export const exportSurfaces = [
  { name: 'DeservedTab', file: 'components/DeservedTab.jsx', specs: { 'weekly-deserved': 'test/winExpectancy.test.jsx' } },
  { name: 'ExpectedWinsTab', file: 'components/ExpectedWinsTab.jsx', specs: { 'season-expected-wins': 'test/winExpectancy.test.jsx' } },
  { name: 'Bracket', file: 'components/playoffs/Bracket.jsx', specs: { 'playoff-bracket': 'test/bracket.test.jsx' } },
  { name: 'ScheduleTab', file: 'components/ScheduleTab.jsx', specs: { 'schedule-strength': 'test/scheduleTab.test.jsx' } },
  { name: 'SeasonHistoryTab', file: 'components/SeasonHistoryTab.jsx', specs: { 'season-history': 'test/exportCoreTables.test.jsx' } },
  { name: 'WeeklyTab', file: 'components/WeeklyTab.jsx', specs: { 'weekly-trends': 'test/exportCharts.test.jsx' } },
  { name: 'LeverageTab', file: 'components/playoffs/LeverageTab.jsx', specs: { 'leverage-swings': 'test/exportPlayoffs.test.jsx', 'leverage-games': 'test/exportPlayoffs.test.jsx' } },
  { name: 'OddsHistory', file: 'components/playoffs/OddsHistory.jsx', specs: { 'odds-history': 'test/exportCharts.test.jsx' } },
  { name: 'OddsTab', file: 'components/playoffs/OddsTab.jsx', specs: { 'odds-calibration': 'test/exportPlayoffs.test.jsx', 'odds-conference': 'test/exportPlayoffs.test.jsx', 'odds-combined': 'test/exportPlayoffs.test.jsx' } },
  { name: 'SeedsTab', file: 'components/playoffs/SeedsTab.jsx', specs: { 'playoff-seeds': 'test/playoffSeeds.test.jsx' } },
  { name: 'WhatIfTab', file: 'components/playoffs/WhatIfTab.jsx', specs: { 'whatif-probabilities': 'test/exportPlayoffs.test.jsx', 'whatif-picks': 'test/exportPlayoffs.test.jsx' } },
  { name: 'Fingerprint', file: 'components/team/Fingerprint.jsx', specs: { 'team-fingerprint': 'test/exportTeamPath.test.jsx' } },
  { name: 'FranchiseHistory', file: 'components/team/FranchiseHistory.jsx', specs: { 'team-franchise': 'test/exportTeamPath.test.jsx' } },
  { name: 'LeagueLandscape', file: 'components/team/LeagueLandscape.jsx', specs: { 'team-landscape': 'test/exportTeamPath.test.jsx' } },
  { name: 'Masthead', file: 'components/team/Masthead.jsx', specs: { 'team-profile': 'test/exportTeamPath.test.jsx' } },
  { name: 'PlayoffDataTable', file: 'components/team/PlayoffDataTable.jsx', specs: { 'team-data-table': 'test/exportTeamPath.test.jsx' } },
  { name: 'PlayoffOutlook', file: 'components/team/PlayoffOutlook.jsx', specs: { 'team-outlook': 'test/exportTeamPath.test.jsx' } },
  { name: 'QbRoom', file: 'components/team/QbRoom.jsx', specs: { 'team-qbs': 'test/exportTeamPath.test.jsx' } },
  { name: 'Rivalries', file: 'components/team/Rivalries.jsx', specs: { 'team-rivalries': 'test/exportTeamPath.test.jsx' } },
  { name: 'RoadAhead', file: 'components/team/RoadAhead.jsx', specs: { 'team-road': 'test/exportTeamPath.test.jsx' } },
  { name: 'ScoreboardTruth', file: 'components/team/ScoreboardTruth.jsx', specs: { 'team-truth': 'test/exportTeamPath.test.jsx' } },
  { name: 'SeasonArc', file: 'components/team/SeasonArc.jsx', specs: { 'team-arc': 'test/exportTeamPath.test.jsx' } },
  { name: 'EfficiencyPage', file: 'pages/EfficiencyPage.jsx', specs: { 'efficiency-overview': 'test/exportEfficiency.test.jsx', 'efficiency-side': 'test/exportEfficiency.test.jsx' } },
  { name: 'EloPage', file: 'pages/EloPage.jsx', specs: { 'elo-movers': 'test/exportEloQbParity.test.jsx', 'elo-ratings': 'test/exportEloQbParity.test.jsx', 'elo-history': 'test/exportCharts.test.jsx', 'elo-played': 'test/exportEloQbParity.test.jsx', 'elo-projected': 'test/exportEloQbParity.test.jsx' } },
  { name: 'GamesPage', file: 'pages/GamesPage.jsx', specs: { 'games': 'test/exportGames.test.jsx' } },
  { name: 'HomePage', file: 'pages/HomePage.jsx', specs: { 'home-games': 'test/exportGames.test.jsx' } },
  { name: 'PlayoffPathPage', file: 'pages/PlayoffPathPage.jsx', specs: { 'path-story': 'test/playoffPathPage.test.jsx', 'path-scenarios': 'test/playoffPathPage.test.jsx' } },
  { name: 'PlayoffsPage', file: 'pages/PlayoffsPage.jsx', specs: { 'playoff-picture': 'test/exportPlayoffs.test.jsx', 'playoff-picture-combined': 'test/exportPlayoffs.test.jsx' } },
  { name: 'QbPage', file: 'pages/QbPage.jsx', specs: { 'qb-leaderboard': 'test/exportEloQbParity.test.jsx', 'qb-movement': 'test/exportEloQbParity.test.jsx', 'qb-history': 'test/exportCharts.test.jsx' } },
  { name: 'StandingsPage', file: 'pages/StandingsPage.jsx', specs: { 'standings': 'test/exportStandings.test.js' } },
  { name: 'TeamsPage', file: 'pages/TeamsPage.jsx', specs: { 'teams': 'test/exportCoreTables.test.jsx' } },
]

export function coverageErrors(registry, sources) {
  const errors = []
  for (const entry of registry) {
    const ids = Object.keys(entry.specs ?? {})
    const menus = (sources[entry.file]?.match(/<ExportMenu\b/g) ?? []).length
    if (menus !== ids.length) errors.push(`${entry.file}: ${menus} menus, ${ids.length} surface ids`)
    for (const [id, test] of Object.entries(entry.specs ?? {})) {
      const literal = new RegExp(`\\bsurface:\\s*(['"])${id}\\1`)
      if (!literal.test(sources[test] ?? '')) errors.push(`${id}: missing surface assertion in ${test}`)
    }
  }
  return errors
}
