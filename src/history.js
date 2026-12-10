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

export function historyNumbers(trades) {
  let wins = 0
  let losses = 0
  let breakEven = 0
  let followed = 0
  for (const trade of trades) {
    if (trade.result === "win") wins += 1
    else if (trade.result === "loss") losses += 1
    else if (trade.result === "break even") breakEven += 1
    if (trade.plan === "followed") followed += 1
  }
  const count = trades.length
  const decided = wins + losses
  const rate = decided === 0 ? "—" : `${wins} of ${decided}`
  const share = count === 0 ? "—" : `${followed} of ${count}`
  return {
    count: count === 1 ? "1 trade" : `${count} trades`,
    win: `Win rate ${rate} · Break even ${breakEven}`,
    plan: `Plan followed ${share}`,
  }
}
