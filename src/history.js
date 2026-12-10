function searchText(value) {
  return String(value ?? "").trim().toLowerCase()
}

function chosen(value) {
  if (value === undefined || value === null || value === "" || value === "all") return null
  return value
}

function matchesSearch(trade, search) {
  if (!search) return true
  const fields = [trade.pair, trade.whatWentWrong, trade.feelingNote, trade.planSentence]
  return fields.some((field) => searchText(field).includes(search))
}

export function historyTrades(trades, criteria = {}) {
  const search = searchText(criteria.search)
  const plan = chosen(criteria.plan)
  const feeling = chosen(criteria.feeling)
  const matched = []
  for (let index = trades.length - 1; index >= 0; index -= 1) {
    const trade = trades[index]
    if (plan && trade.plan !== plan) continue
    if (feeling && trade.feeling !== feeling) continue
    if (!matchesSearch(trade, search)) continue
    matched.push(trade)
  }
  return matched
}

function percent(part, whole) {
  return `${Math.round((part * 100) / whole)}%`
}

const DAYS_ON_A_PAGE = 14

function groupDays(trades) {
  const groups = []
  const indexByDay = new Map()
  for (const trade of trades) {
    const found = indexByDay.get(trade.day)
    if (found === undefined) {
      indexByDay.set(trade.day, groups.length)
      groups.push({ day: trade.day, trades: [trade] })
    } else {
      groups[found].trades.push(trade)
    }
  }
  return groups
}

function pageIndex(pages, page) {
  if (pages === 0) return 0
  const index = Number.isInteger(page) ? page : 0
  if (index < 0) return 0
  if (index > pages - 1) return pages - 1
  return index
}

export function historyPage(trades, page = 0) {
  const groups = groupDays(trades)
  const pages = Math.ceil(groups.length / DAYS_ON_A_PAGE)
  const index = pageIndex(pages, page)
  const start = index * DAYS_ON_A_PAGE
  return {
    days: groups.slice(start, start + DAYS_ON_A_PAGE),
    page: index,
    pages,
    controls: pages > 1,
  }
}

export function historyNumbers(trades) {
  let wins = 0
  let breakEven = 0
  let followed = 0
  for (const trade of trades) {
    if (trade.result === "win") wins += 1
    else if (trade.result === "break even") breakEven += 1
    if (trade.plan === "followed") followed += 1
  }
  const count = trades.length
  const rate = count === 0 ? "—" : percent(wins, count)
  const share = count === 0 ? "—" : percent(followed, count)
  return {
    count: count === 1 ? "1 trade" : `${count} trades`,
    win: `Win rate ${rate} · Break even ${breakEven}`,
    plan: `Plan followed ${share}`,
  }
}
