const FEELINGS = [
  ["calm", "Calm"],
  ["anxious", "Anxious"],
  ["revenge", "Revenge"],
  ["FOMO", "FOMO"],
  ["distracted", "Distracted"],
]
const RESULTS = [
  ["win", "Win"],
  ["loss", "Loss"],
  ["break even", "Break even"],
]
const DIRECTIONS = [
  ["long", "Long"],
  ["short", "Short"],
]
const PLANS = [
  ["followed", "Followed"],
  ["broke", "Broke"],
]

const LABEL = Object.fromEntries([...FEELINGS, ...RESULTS, ...DIRECTIONS, ...PLANS])

const api = window.journalApi
const statusNode = () => document.getElementById("status")

let day = today()
let days = []
let trades = []
let diary = null
let diaryEditing = false
let tradeEditing = null
let renderCount = 0
let saving = false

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
  const [nextDays, nextTrades, nextDiary] = await Promise.all([
    api.listDays(),
    api.listTrades(requested),
    api.getDiary(requested),
  ])
  if (requested !== day) return
  days = nextDays
  trades = nextTrades
  diary = nextDiary
  render()
}

async function saveDiary() {
  if (saving) return
  saving = true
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
    saving = false
  }
}

async function saveTrade() {
  if (saving) return
  saving = true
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
    saving = false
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
    field("Feeling", selectControl("diary-feeling", FEELINGS, diary && diaryEditing ? diary.feeling : "")),
    field("What went wrong", textControl("textarea", "diary-wrong", diary && diaryEditing ? diary.whatWentWrong : "", "What went wrong today")),
    actions([
      button("Save diary", "primary", () => {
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
  return form
}

function diaryView() {
  const card = document.createElement("article")
  card.className = "card"
  const feeling = document.createElement("h3")
  feeling.textContent = LABEL[diary.feeling] || diary.feeling
  card.append(feeling)
  if (diary.whatWentWrong) card.append(paragraph("", diary.whatWentWrong))
  else card.append(paragraph("hint", "Nothing written for what went wrong."))
  card.append(
    actions([
      button("Edit", "", () => {
        diaryEditing = true
        render()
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
      diaryEditing = true
      render()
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
    field("Direction", selectControl("direction", DIRECTIONS, trade && trade.direction)),
    field("Entry", textControl("input", "entry", trade && trade.entry, "Price or time")),
    field("Exit", textControl("input", "exit", trade && trade.exit, "Price or time")),
    field("Risk percent", textControl("input", "risk", trade && trade.riskPercent, "0.50")),
    field("Result", selectControl("result", RESULTS, trade && trade.result)),
    field("Feeling", selectControl("feeling", FEELINGS, trade && trade.feeling)),
    field("Feeling note", textControl("textarea", "feeling-note", trade && trade.feelingNote, "")),
    field("What went wrong", textControl("textarea", "went-wrong", trade && trade.whatWentWrong, "")),
    field("Followed or broke", selectControl("plan", PLANS, trade && trade.plan)),
    field("Sentence", textControl("textarea", "plan-sentence", trade && trade.planSentence, "What you followed or broke")),
    actions([
      button("Save trade", "primary", () => {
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
  title.textContent = `${trade.pair} · ${LABEL[trade.direction] || trade.direction}`
  card.append(
    title,
    paragraph("meta", `Entry ${trade.entry} · Exit ${trade.exit} · Risk ${trade.riskPercent}%`),
    paragraph("", `${LABEL[trade.result] || trade.result} · ${LABEL[trade.feeling] || trade.feeling}`),
  )
  if (trade.feelingNote) card.append(paragraph("", trade.feelingNote))
  if (trade.whatWentWrong) card.append(paragraph("", `What went wrong: ${trade.whatWentWrong}`))
  const planWord = LABEL[trade.plan] || trade.plan
  card.append(paragraph("", `${planWord}. ${trade.planSentence}`))
  const edit = button("Edit", "edit-trade", () => {
    tradeEditing = trade.id
    render()
  })
  const remove = button("Delete", "delete-trade danger", () => removeTrade(trade.id))
  edit.dataset.id = trade.id
  remove.dataset.id = trade.id
  card.append(actions([edit, remove]))
  return card
}

function renderTrades() {
  const root = document.getElementById("trades")
  root.replaceChildren()
  if (tradeEditing === "new") root.append(tradeForm(null))
  if (trades.length === 0 && tradeEditing !== "new") {
    root.append(paragraph("", "No trades for this day."))
  }
  for (const trade of trades) {
    if (tradeEditing === trade.id) root.append(tradeForm(trade))
    else root.append(tradeCard(trade))
  }
  if (tradeEditing === null) {
    const add = button("Add trade", "primary", () => {
      tradeEditing = "new"
      render()
    })
    add.id = "add-trade"
    root.append(add)
  }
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
  const banner = document.getElementById("banner")
  if (days.length === 0 && !diary && trades.length === 0) banner.textContent = "Nothing saved yet."
  else if (!diary && trades.length === 0) banner.textContent = "Nothing saved for this day."
  else banner.textContent = ""
  renderDays()
  renderDiary()
  renderTrades()
  renderCount += 1
  document.body.dataset.render = String(renderCount)
}

function start() {
  if (!api) {
    document.body.textContent = "Open this journal with start-journal.bat or npm start."
    return
  }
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
