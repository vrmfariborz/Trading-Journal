import { historyTrades } from "./history.js"
import { DIRECTIONS, FEELINGS, LABELS, PLANS, RESULTS } from "./words.js"

const FEELING_OPTIONS = FEELINGS.map((word) => [word, LABELS[word]])
const RESULT_OPTIONS = RESULTS.map((word) => [word, LABELS[word]])
const DIRECTION_OPTIONS = DIRECTIONS.map((word) => [word, LABELS[word]])
const PLAN_OPTIONS = PLANS.map((word) => [word, LABELS[word]])

const api = window.journalApi
const statusNode = () => document.getElementById("status")

let day = today()
let days = []
let trades = []
let allTrades = []
let diary = null
let diaryEditing = false
let tradeEditing = null
let tab = "day"
let historySearch = ""
let historyPlan = "all"
let historyFeeling = "all"
let historyOpen = null
let historyLoaded = false
let renderCount = 0
let savingDiary = false
let savingTrade = false

function today() {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, "0")
  const date = String(now.getDate()).padStart(2, "0")
  return `${now.getFullYear()}-${month}-${date}`
}

function setStatus(message) {
  statusNode().textContent = message || ""
}

function button(text, className, onClick) {
  const node = document.createElement("button")
  node.type = "button"
  node.className = className || ""
  node.textContent = text
  node.addEventListener("click", onClick)
  return node
}

function field(labelText, control) {
  const label = document.createElement("label")
  label.htmlFor = control.id
  label.textContent = labelText
  const wrap = document.createElement("div")
  wrap.className = "field"
  wrap.append(label, control)
  return wrap
}

function textControl(tag, id, value, placeholder) {
  const node = document.createElement(tag)
  node.id = id
  node.value = value || ""
  if (placeholder) node.placeholder = placeholder
  if (tag === "input") node.autocomplete = "off"
  return node
}

function selectControl(id, options, selected) {
  const node = document.createElement("select")
  node.id = id
  const placeholder = document.createElement("option")
  placeholder.value = ""
  placeholder.textContent = "Choose"
  node.append(placeholder)
  for (const [value, label] of options) {
    const option = document.createElement("option")
    option.value = value
    option.textContent = label
    node.append(option)
  }
  node.value = selected || ""
  return node
}

function dateControl(id, value) {
  const node = document.createElement("input")
  node.id = id
  node.type = "date"
  node.value = value || day
  return node
}

function paragraph(className, text) {
  const node = document.createElement("p")
  if (className) node.className = className
  node.textContent = text
  return node
}

function actions(children) {
  const row = document.createElement("div")
  row.className = "row"
  row.append(...children)
  return row
}

function read(id) {
  return document.getElementById(id).value
}

function tradeFields(trade) {
  return {
    day: read("trade-day"),
    pair: read("pair"),
    direction: read("direction"),
    entry: read("entry"),
    exit: read("exit"),
    riskPercent: read("risk"),
    result: read("result"),
    feeling: read("feeling"),
    feelingNote: read("feeling-note"),
    whatWentWrong: read("went-wrong"),
    plan: read("plan"),
    planSentence: read("plan-sentence"),
  }
}

function diaryFields() {
  return {
    day: read("diary-day"),
    feeling: read("diary-feeling"),
    whatWentWrong: read("diary-wrong"),
  }
}

async function refresh() {
  const requested = day
  const viewingHistory = tab === "history"
  const [nextDays, nextTrades, nextDiary, nextAllTrades] = await Promise.all([
    api.listDays(),
    api.listTrades(requested),
    api.getDiary(requested),
    viewingHistory ? api.listTrades() : Promise.resolve(null),
  ])
  if (requested !== day || viewingHistory !== (tab === "history")) return
  days = nextDays
  trades = nextTrades
  diary = nextDiary
  if (viewingHistory) {
    allTrades = nextAllTrades
    historyLoaded = true
  }
  render()
}

function openDiary() {
  tradeEditing = null
  diaryEditing = true
  render()
}

function openTrade(id) {
  diaryEditing = false
  tradeEditing = id
  render()
}

async function saveDiary() {
  if (savingDiary) return
  savingDiary = true
  setStatus("")
  try {
    const input = diaryFields()
    if (diary) await api.updateDiary(diary.day, input)
    else await api.saveDiary(input)
    day = input.day
    document.getElementById("day").value = day
    diaryEditing = false
    await refresh()
  } catch (error) {
    setStatus(error.message)
    const saveButton = document.getElementById("save-diary")
    if (saveButton) saveButton.disabled = false
  } finally {
    savingDiary = false
  }
}

async function saveTrade() {
  if (savingTrade) return
  savingTrade = true
  setStatus("")
  try {
    const input = tradeFields()
    if (tradeEditing === "new") await api.saveTrade(input)
    else await api.updateTrade(tradeEditing, input)
    day = input.day
    document.getElementById("day").value = day
    tradeEditing = null
    await refresh()
  } catch (error) {
    setStatus(error.message)
    const saveButton = document.getElementById("save-trade")
    if (saveButton) saveButton.disabled = false
  } finally {
    savingTrade = false
  }
}

async function removeDiary() {
  if (!window.confirm("Delete this diary? Trades for this day stay. There is no undo.")) return
  setStatus("")
  try {
    await api.deleteDiary(diary.day)
    diaryEditing = false
    await refresh()
  } catch (error) {
    setStatus(error.message)
  }
}

async function removeTrade(id) {
  if (!window.confirm("Delete this trade? It will be removed from this machine. There is no undo.")) return
  setStatus("")
  try {
    await api.deleteTrade(id)
    if (tradeEditing === id) tradeEditing = null
    await refresh()
  } catch (error) {
    setStatus(error.message)
  }
}

function diaryForm() {
  const form = document.createElement("div")
  form.className = "form"
  form.append(
    field("Day", dateControl("diary-day", diary ? diary.day : day)),
    field("Feeling", selectControl("diary-feeling", FEELING_OPTIONS, diary && diaryEditing ? diary.feeling : "")),
    field("What went wrong", textControl("textarea", "diary-wrong", diary && diaryEditing ? diary.whatWentWrong : "", "What went wrong today")),
    actions([
      button("Save diary", "primary", () => {
        if (savingDiary) return
        document.getElementById("save-diary").disabled = true
        saveDiary()
      }),
      button("Cancel", "", () => {
        diaryEditing = false
        render()
      }),
    ]),
  )
  form.querySelector(".primary").id = "save-diary"
  form.querySelector(".row button:last-child").id = "cancel-diary"
  return form
}

function diaryView() {
  const card = document.createElement("article")
  card.className = "card"
  const feeling = document.createElement("h3")
  feeling.textContent = LABELS[diary.feeling] || diary.feeling
  card.append(feeling)
  if (diary.whatWentWrong) card.append(paragraph("", diary.whatWentWrong))
  else card.append(paragraph("hint", "Nothing written for what went wrong."))
  card.append(
    actions([
      button("Edit", "", () => {
        openDiary()
      }),
      button("Delete", "danger", () => removeDiary()),
    ]),
  )
  card.querySelector(".danger").id = "delete-diary"
  return card
}

function renderDiary() {
  const root = document.getElementById("diary")
  root.replaceChildren()
  if (diaryEditing) {
    root.append(diaryForm())
    return
  }
  if (diary) {
    root.append(diaryView())
    return
  }
  root.append(
    paragraph("", "No diary for this day."),
    button("Write diary", "primary", () => {
      openDiary()
    }),
  )
  root.querySelector("button").id = "write-diary"
}

function tradeForm(trade) {
  const form = document.createElement("div")
  form.className = "form"
  form.append(
    field("Day", dateControl("trade-day", trade ? trade.day : day)),
    field("Pair", textControl("input", "pair", trade && trade.pair, "EURUSD")),
    field("Direction", selectControl("direction", DIRECTION_OPTIONS, trade && trade.direction)),
    field("Entry", textControl("input", "entry", trade && trade.entry, "Price or time")),
    field("Exit", textControl("input", "exit", trade && trade.exit, "Price or time")),
    field("Risk percent", textControl("input", "risk", trade && trade.riskPercent, "0.50")),
    field("Result", selectControl("result", RESULT_OPTIONS, trade && trade.result)),
    field("Feeling", selectControl("feeling", FEELING_OPTIONS, trade && trade.feeling)),
    field("Feeling note", textControl("textarea", "feeling-note", trade && trade.feelingNote, "")),
    field("What went wrong", textControl("textarea", "went-wrong", trade && trade.whatWentWrong, "")),
    field("Followed or broke", selectControl("plan", PLAN_OPTIONS, trade && trade.plan)),
    field("Sentence", textControl("textarea", "plan-sentence", trade && trade.planSentence, "What you followed or broke")),
    actions([
      button("Save trade", "primary", () => {
        if (savingTrade) return
        document.getElementById("save-trade").disabled = true
        saveTrade()
      }),
      button("Cancel", "", () => {
        tradeEditing = null
        render()
      }),
    ]),
  )
  form.querySelector(".primary").id = "save-trade"
  form.querySelector(".row button:last-child").id = "cancel-trade"
  return form
}

function resultClass(result) {
  if (result === "win") return "win"
  if (result === "loss") return "loss"
  return "even"
}

function tradeCard(trade) {
  const card = document.createElement("article")
  card.className = `card ${resultClass(trade.result)}`
  const title = document.createElement("h3")
  title.textContent = `${trade.pair} · ${LABELS[trade.direction] || trade.direction}`
  card.append(
    title,
    paragraph("meta", `Entry ${trade.entry} · Exit ${trade.exit} · Risk ${trade.riskPercent}%`),
    paragraph("", `${LABELS[trade.result] || trade.result} · ${LABELS[trade.feeling] || trade.feeling}`),
  )
  if (trade.feelingNote) card.append(paragraph("", trade.feelingNote))
  if (trade.whatWentWrong) card.append(paragraph("", `What went wrong: ${trade.whatWentWrong}`))
  const planWord = LABELS[trade.plan] || trade.plan
  card.append(paragraph("", `${planWord}. ${trade.planSentence}`))
  const edit = button("Edit", "edit-trade", () => {
    openTrade(trade.id)
  })
  const remove = button("Delete", "delete-trade danger", () => removeTrade(trade.id))
  edit.dataset.id = trade.id
  remove.dataset.id = trade.id
  card.append(actions([edit, remove]))
  return card
}

function renderTrades() {
  const root = document.getElementById("trades")
  const editing = tab === "day" ? tradeEditing : null
  root.replaceChildren()
  if (editing === "new") root.append(tradeForm(null))
  if (trades.length === 0 && editing !== "new") {
    root.append(paragraph("", "No trades for this day."))
  }
  for (const trade of trades) {
    if (editing === trade.id) root.append(tradeForm(trade))
    else root.append(tradeCard(trade))
  }
  if (editing === null) {
    const add = button("Add trade", "primary", () => {
      openTrade("new")
    })
    add.id = "add-trade"
    root.append(add)
  }
}

function word(value) {
  return LABELS[value] || value
}

function historyDetail(trade) {
  const detail = document.createElement("div")
  detail.className = "history-detail"
  detail.append(
    paragraph("meta", trade.day),
    paragraph("meta", `Entry ${trade.entry} · Exit ${trade.exit} · Risk ${trade.riskPercent}%`),
  )
  if (trade.feelingNote) detail.append(paragraph("", trade.feelingNote))
  if (trade.whatWentWrong) detail.append(paragraph("", `What went wrong: ${trade.whatWentWrong}`))
  detail.append(paragraph("", `${word(trade.plan)}. ${trade.planSentence}`))
  const edit = button("Edit", "edit-trade", () => {
    historyOpen = trade.id
    openTrade(trade.id)
  })
  edit.dataset.id = trade.id
  detail.append(actions([edit]))
  return detail
}

function historyItem(trade) {
  if (tradeEditing === trade.id) return tradeForm(trade)
  const card = document.createElement("article")
  card.className = `card ${resultClass(trade.result)}`
  const open = historyOpen === trade.id
  const row = button(
    [trade.pair, word(trade.direction), word(trade.result), word(trade.feeling), word(trade.plan)].join(" · "),
    "history-row",
    () => {
      historyOpen = open ? null : trade.id
      tradeEditing = null
      render()
    },
  )
  row.setAttribute("aria-expanded", open ? "true" : "false")
  card.append(row)
  if (open) card.append(historyDetail(trade))
  return card
}

function renderHistory() {
  const list = document.getElementById("history-list")
  if (!historyLoaded) {
    list.replaceChildren()
    return
  }
  const shown = historyTrades(allTrades, {
    search: historySearch,
    plan: historyPlan,
    feeling: historyFeeling,
  })
  list.replaceChildren()
  let visible = shown
  if (tradeEditing && tradeEditing !== "new" && !shown.some((trade) => trade.id === tradeEditing)) {
    const editing = allTrades.find((trade) => trade.id === tradeEditing)
    if (editing) visible = [editing, ...shown]
  }
  if (visible.length === 0) {
    list.append(paragraph("", allTrades.length === 0 ? "No trades yet." : "No trades match."))
    return
  }
  for (const trade of visible) list.append(historyItem(trade))
}

function renderDays() {
  const root = document.getElementById("day-list")
  root.replaceChildren()
  for (const savedDay of days) {
    const chip = button(savedDay, savedDay === day ? "current" : "", () => {
      day = savedDay
      document.getElementById("day").value = savedDay
      diaryEditing = false
      tradeEditing = null
      setStatus("")
      refresh()
    })
    root.append(chip)
  }
}

function render() {
  const onHistory = tab === "history"
  document.getElementById("day-screen").hidden = onHistory
  document.getElementById("day-screen-rest").hidden = onHistory
  document.getElementById("history-screen").hidden = !onHistory
  document.getElementById("tab-day").className = onHistory ? "" : "current"
  document.getElementById("tab-history").className = onHistory ? "current" : ""
  const banner = document.getElementById("banner")
  if (days.length === 0 && !diary && trades.length === 0) banner.textContent = "Nothing saved yet."
  else if (!diary && trades.length === 0) banner.textContent = "Nothing saved for this day."
  else banner.textContent = ""
  renderDays()
  renderDiary()
  renderTrades()
  if (onHistory) renderHistory()
  else document.getElementById("history-list").replaceChildren()
  renderCount += 1
  document.body.dataset.render = String(renderCount)
}

function showDay() {
  if (tab === "day") return
  tab = "day"
  tradeEditing = null
  diaryEditing = false
  setStatus("")
  render()
  refresh()
}

function showHistory() {
  if (tab === "history") return
  tab = "history"
  tradeEditing = null
  diaryEditing = false
  setStatus("")
  render()
  refresh()
}

function addFilterOption(select, value, label) {
  const option = document.createElement("option")
  option.value = value
  option.textContent = label
  select.append(option)
}

function bindHistoryFilters() {
  const search = document.getElementById("history-search")
  const plan = document.getElementById("history-plan")
  const feeling = document.getElementById("history-feeling")
  addFilterOption(plan, "all", "All")
  for (const [value, label] of PLAN_OPTIONS) addFilterOption(plan, value, label)
  addFilterOption(feeling, "all", "All")
  for (const [value, label] of FEELING_OPTIONS) addFilterOption(feeling, value, label)
  plan.value = "all"
  feeling.value = "all"
  search.addEventListener("input", () => {
    historySearch = search.value
    if (tab === "history" && !tradeEditing) render()
  })
  plan.addEventListener("change", () => {
    historyPlan = plan.value
    if (tab === "history" && !tradeEditing) render()
  })
  feeling.addEventListener("change", () => {
    historyFeeling = feeling.value
    if (tab === "history" && !tradeEditing) render()
  })
}

function start() {
  if (!api) {
    document.body.textContent = "Open this journal with start-journal.bat or npm start."
    return
  }
  bindHistoryFilters()
  document.getElementById("tab-day").addEventListener("click", showDay)
  document.getElementById("tab-history").addEventListener("click", showHistory)
  const dayInput = document.getElementById("day")
  dayInput.value = day
  dayInput.addEventListener("change", () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dayInput.value)) return
    day = dayInput.value
    diaryEditing = false
    tradeEditing = null
    setStatus("")
    refresh()
  })
  api.savedAt().then((folder) => {
    document.getElementById("saved-at").textContent = `Saved on this machine in ${folder}.`
  })
  refresh()
}

start()
