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
