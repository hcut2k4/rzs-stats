import { SortTh } from './SortTh'
import React, { useState } from 'react'
import { TeamLogo } from './TeamLogo'
import { goodBadColor, divergeColor } from '../utils/heat'
import ExportMenu from './ExportMenu'
import { PYPAT_TIP, LUCK_TIP } from '../utils/siteCopy'
import { seasonLabel, seasonNumber } from '../utils/seasons'

export default function SeasonHistoryTab({ data }) {
  // data: [{seasonIndex, weekIndex: null, standings: [...]}]
  const seasons = data.map(d => d.seasonIndex)
  const allTeams = data.length ? data[data.length - 1].standings : []

  const lastSeason = seasons[seasons.length - 1]
  const [sortSeason, setSortSeason] = useState(lastSeason ?? null)
  const [sortCol, setSortCol] = useState('wl')
  const [sortAsc, setSortAsc] = useState(false)

  if (!data.length) return <p className="text-muted">No season data available.</p>

  const handleSort = (season, col) => {
    if (sortSeason === season && sortCol === col) setSortAsc(a => !a)
    else { setSortSeason(season); setSortCol(col); setSortAsc(false) }
  }

  const getVal = (r, col) => {
    if (!r) return null
    if (col === 'wl')    return r.winPct
    if (col === 'pypat') return r.pythagoreanPat
    if (col === 'luck')  return r.winDiff
  }

  const sortedTeams = [...allTeams].sort((a, b) => {
    const targetData = data.find(d => d.seasonIndex === sortSeason)
    const ra = targetData?.standings.find(s => s.teamId === a.teamId)
    const rb = targetData?.standings.find(s => s.teamId === b.teamId)
    const av = getVal(ra, sortCol), bv = getVal(rb, sortCol)
    if (av == null) return 1
    if (bv == null) return -1
    return sortAsc ? (av > bv ? 1 : -1) : (av < bv ? 1 : -1)
  })

  const columnValues = {}
  for (const d of data) {
    for (const col of ['wl', 'pypat']) {
      columnValues[`${d.seasonIndex}-${col}`] = d.standings.map(r => getVal(r, col))
    }
  }

  const spec = {
    name: 'Season History',
    qualifier: `All seasons · sorted by ${seasonLabel(sortSeason)} ${{ wl: 'W-L', pypat: 'PyPAT', luck: 'Luck' }[sortCol]} ${sortAsc ? 'ascending' : 'descending'}`,
    description: 'Team records, PyPAT and Luck across all seasons.',
    rows: sortedTeams,
    cols: [
      { label: 'Team', desc: 'Team name.', text: team => team.displayName, logo: team => team.abbrName, align: 'left', weight: () => 'bold' },
      ...data.flatMap(d => {
        const get = team => d.standings.find(r => r.teamId === team.teamId)
        return [
          { label: 'W-L', color: team => goodBadColor(get(team)?.winPct, columnValues[`${d.seasonIndex}-wl`]), desc: 'Wins-losses, with ties appended when present.', text: team => { const r = get(team); return r ? `${r.wins}-${r.losses}${r.ties ? `-${r.ties}` : ''}` : '' } },
          { label: 'PyPAT', color: team => goodBadColor(get(team)?.pythagoreanPat, columnValues[`${d.seasonIndex}-pypat`]), desc: PYPAT_TIP, text: team => get(team)?.pythagoreanPat == null ? '' : (get(team).pythagoreanPat * 100).toFixed(1) + '%', value: team => get(team)?.pythagoreanPat ?? null, z: '0.0%' },
          { label: 'Luck', color: team => divergeColor(get(team)?.winDiff), desc: LUCK_TIP, text: team => { const v = get(team)?.winDiff; return v == null ? '' : (v > 0 ? '+' : '') + v.toFixed(1) }, value: team => get(team)?.winDiff ?? null, z: '+0.0;-0.0;0.0' },
        ].map(c => ({ ...c, label: `S${seasonNumber(d.seasonIndex)} ${c.label}`, image: { label: c.label, align: 'center' }, group: seasonLabel(d.seasonIndex) }))
      }),
    ],
    api: { path: '/trends/season', params: {}, note: 'The response is one entry per season, each with a full standings list. Match teams by teamId within each season.' },
  }


  return (
    <>
      {sortedTeams.length > 0 && <div className="flex justify-end mb-2"><ExportMenu spec={spec} /></div>}
      <div className="overflow-x-auto border-y border-rule">
        <table className="w-full text-sm num">
          <thead className="bg-bg">
            <tr className="border-b border-line">
              <th className="px-2 pt-2 text-left text-[11px] font-bold uppercase tracking-wider sticky left-0 bg-bg z-20">Team</th>
              {seasons.map(s => (
                <th key={s} className="px-2 pt-2 text-center text-[11px] font-bold uppercase tracking-wider border-l border-rule" colSpan={3}>
                  Season {seasonNumber(s)}
                </th>
              ))}
            </tr>
            <tr className="border-b border-rule">
              <th className="sticky left-0 bg-bg z-20" />
              {seasons.map(s => (
                <React.Fragment key={s}>
                  {[['wl', 'W-L', 'Wins-losses, with ties appended when present.'], ['pypat', 'PyPAT', PYPAT_TIP], ['luck', 'Luck', LUCK_TIP]].map(([key, label, tip]) => <SortTh key={key} tip={tip} sortKey={`${s}-${key}`} state={{ key: `${sortSeason}-${sortCol}`, asc: sortAsc }} onSort={() => handleSort(s, key)} className={`text-center ${key === 'wl' ? 'border-l border-rule' : ''}`}>{label}</SortTh>)}
                </React.Fragment>
              ))}
            </tr>
          </thead>
          <tbody>
            {sortedTeams.map((team, i) => {
              const rowBg = i % 2 ? 'bg-surface' : 'bg-bg'
              return (
                <tr key={team.teamId} className={`border-t border-line ${rowBg}`}>
                  <td className={`px-2 py-1.5 font-semibold whitespace-nowrap sticky left-0 z-10 border-r border-line ${rowBg}`}>
                    <span className="flex items-center gap-2">
                      <TeamLogo abbr={team.abbrName} size={22} />
                      {team.displayName}
                    </span>
                  </td>
                  {data.map(d => {
                    const row = d.standings.find(s => s.teamId === team.teamId)
                    return (
                      <React.Fragment key={d.seasonIndex}>
                        <td
                          className="px-2 py-1.5 text-center whitespace-nowrap border-l border-rule"
                          style={{ backgroundColor: goodBadColor(row?.winPct, columnValues[`${d.seasonIndex}-wl`]) }}
                        >
                          {row ? `${row.wins}-${row.losses}${row.ties ? `-${row.ties}` : ''}` : '—'}
                        </td>
                        <td
                          className="px-2 py-1.5 text-center"
                          style={{ backgroundColor: goodBadColor(row?.pythagoreanPat, columnValues[`${d.seasonIndex}-pypat`]) }}
                        >
                          {row?.pythagoreanPat != null ? (row.pythagoreanPat * 100).toFixed(1) + '%' : '—'}
                        </td>
                        <td className="px-2 py-1.5 text-center" style={{ backgroundColor: divergeColor(row?.winDiff) }}>
                          {row?.winDiff != null ? (row.winDiff > 0 ? '+' : '') + row.winDiff.toFixed(1) : '—'}
                        </td>
                      </React.Fragment>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </>
  )
}
