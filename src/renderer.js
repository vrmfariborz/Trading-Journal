import { historyNumbers, historyPage, historyTrades } from "./history.js"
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
let heldPicture = ""
let pictureTask = Promise.resolve()
let tab = "day"
let historySearch = ""
let historyPlan = "all"
let historyFeeling = "all"
let historyOpen = null
let historyLoaded = false
let historyPageNumber = 0
let renderCount = 0
let savingDiary = false
let savingTrade = false
let portfolioId = ""
let portfolioName = "Main"
let portfolios = []
let portfolioNameMode = "new"
let savingPortfolio = false
let portfolioEpoch = 0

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
  if (tag === "textarea") node.dir = "auto"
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

function planLine(label, sentence) {
  const node = document.createElement("p")
  if (!sentence) {
    node.textContent = `${label}.`
    return node
  }
  const words = document.createElement("span")
  words.dir = "auto"
  words.textContent = sentence
  node.append(`${label}. `, words)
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
    riskPercent: read("risk"),
    result: read("result"),
    feeling: read("feeling"),
    feelingNote: read("feeling-note"),
    plan: read("plan"),
    planSentence: read("plan-sentence"),
  }
}

function diaryFields() {
  return {
    day: read("diary-day"),
    feeling: read("diary-feeling"),
  }
}

function invalidatePortfolio() {
  portfolioEpoch += 1
}

async function refresh() {
  const requested = day
  const viewingHistory = tab === "history"
  const epoch = portfolioEpoch
  const [nextDays, nextTrades, nextDiary, nextAllTrades] = await Promise.all([
    api.listDays(),
    api.listTrades(requested),
    api.getDiary(requested),
    viewingHistory ? api.listTrades() : Promise.resolve(null),
  ])
  if (epoch !== portfolioEpoch) return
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

function trackPicture(work) {
  const run = pictureTask.then(work, work)
  pictureTask = run.then(
    () => {},
    () => {},
  )
  return run
}

function releaseHeldPicture() {
  const run = pictureTask.then(() => {
    const name = heldPicture
    heldPicture = ""
    if (!name) return
    return api.discardPicture(name)
  })
  pictureTask = run.then(
    () => {},
    () => {},
  )
  return run.catch((error) => setStatus(error.message))
}

function closeTradeForm() {
  if (savingTrade) return
  const wasNew = tradeEditing === "new"
  tradeEditing = null
  if (wasNew) releaseHeldPicture()
}

function openDiary() {
  closeTradeForm()
  diaryEditing = true
  render()
}

function openTrade(id) {
  if (tradeEditing === "new" && id !== "new") releaseHeldPicture()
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
    await pictureTask
    const input = tradeFields()
    if (tradeEditing === "new") {
      if (heldPicture) input.picture = heldPicture
      await api.saveTrade(input)
      heldPicture = ""
    } else await api.updateTrade(tradeEditing, input)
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
  const picture = tradeEditing === "new" ? heldPicture : trade && trade.picture
  const missing = tradeEditing === "new" ? false : Boolean(trade && trade.pictureMissing)
  const saveTradeButton = button("Save trade", "primary", () => {
    if (savingTrade) return
    saveTradeButton.disabled = true
    saveTrade()
  })
  saveTradeButton.id = "save-trade"
  const cancelTrade = button("Cancel", "", () => {
    closeTradeForm()
    render()
  })
  cancelTrade.id = "cancel-trade"
  const form = document.createElement("div")
  form.className = "form"
  form.addEventListener("paste", (event) => {
    const items = event.clipboardData && event.clipboardData.items
    if (!items) return
    for (const item of items) {
      if (item.kind === "file" && typeof item.type === "string" && item.type.startsWith("image/")) {
        const chosen = item.getAsFile()
        if (!chosen) return
        event.preventDefault()
        takePicture(chosen)
        return
      }
    }
  })
  form.append(
    field("Day", dateControl("trade-day", trade ? trade.day : day)),
    field("Pair", textControl("input", "pair", trade && trade.pair, "EURUSD")),
    field("Direction", selectControl("direction", DIRECTION_OPTIONS, trade && trade.direction)),
    field("Risk percent", textControl("input", "risk", trade && trade.riskPercent, "0.50")),
    field("Result", selectControl("result", RESULT_OPTIONS, trade && trade.result)),
    field("Feeling", selectControl("feeling", FEELING_OPTIONS, trade && trade.feeling)),
    field("Feeling note", textControl("textarea", "feeling-note", trade && trade.feelingNote, "")),
    field("Followed or broke", selectControl("plan", PLAN_OPTIONS, trade && trade.plan)),
    field("Sentence", textControl("textarea", "plan-sentence", trade && trade.planSentence, "What you followed or broke")),
    pictureField(picture, missing),
    actions([saveTradeButton, cancelTrade]),
  )
  return form
}

function pictureField(picture, missing) {
  const wrap = document.createElement("div")
  wrap.className = "field"
  wrap.id = "picture-field"
  const label = document.createElement("label")
  label.htmlFor = "picture-file"
  label.textContent = "Picture"
  const file = document.createElement("input")
  file.id = "picture-file"
  file.className = "picture-file"
  file.type = "file"
  file.accept = "image/png,image/jpeg,.png,.jpg,.jpeg"
  file.addEventListener("change", () => {
    const chosen = file.files && file.files[0]
    file.value = ""
    if (chosen) takePicture(chosen)
  })
  const choose = button("Choose picture", "", () => file.click())
  choose.id = "choose-picture"
  const paste = button("Paste picture", "", () => pastePicture())
  paste.id = "paste-picture"
  const row = actions([choose, paste])
  wrap.append(label, file, row)
  if (picture && missing) wrap.append(paragraph("hint", "The picture is missing."))
  if (picture) {
    const open = button("Open picture", "", () => openCurrentPicture())
    open.id = "open-picture"
    const remove = button("Remove picture", "", () => clearPicture())
    remove.id = "remove-picture"
    row.append(open, remove)
  }
  return wrap
}

function rememberTrade(updated) {
  trades = trades.map((trade) => (trade.id === updated.id ? updated : trade))
  allTrades = allTrades.map((trade) => (trade.id === updated.id ? updated : trade))
}

function replacePictureField(picture, missing) {
  const current = document.getElementById("picture-field")
  if (!current) return
  current.replaceWith(pictureField(picture || "", Boolean(missing)))
}

function takePicture(file) {
  if (savingTrade) return
  const editing = tradeEditing
  return trackPicture(async () => {
    setStatus("")
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (editing === "new") {
      if (tradeEditing !== "new") return
      const held = await api.keepPicture(bytes, heldPicture)
      if (tradeEditing !== "new") {
        await api.discardPicture(held.picture)
        return
      }
      heldPicture = held.picture
      replacePictureField(held.picture, false)
      return
    }
    if (tradeEditing !== editing) return
    const updated = await api.setTradePicture(editing, bytes)
    rememberTrade(updated)
    replacePictureField(updated.picture, updated.pictureMissing)
  }).catch((error) => setStatus(error.message))
}

function pastePicture() {
  if (savingTrade) return
  const editing = tradeEditing
  return trackPicture(async () => {
    setStatus("")
    if (editing === "new") {
      if (tradeEditing !== "new") return
      const held = await api.pastePicture({ previous: heldPicture })
      if (tradeEditing !== "new") {
        await api.discardPicture(held.picture)
        return
      }
      heldPicture = held.picture
      replacePictureField(held.picture, false)
      return
    }
    if (tradeEditing !== editing) return
    const updated = await api.pastePicture({ id: editing })
    rememberTrade(updated)
    replacePictureField(updated.picture, updated.pictureMissing)
  }).catch((error) => setStatus(error.message))
}

function clearPicture() {
  if (savingTrade) return
  const editing = tradeEditing
  return trackPicture(async () => {
    setStatus("")
    if (editing === "new") {
      const name = heldPicture
      heldPicture = ""
      if (name) await api.discardPicture(name)
      if (tradeEditing === "new") replacePictureField("", false)
      return
    }
    const updated = await api.removePicture(editing)
    rememberTrade(updated)
    if (tradeEditing === editing) replacePictureField("", false)
  }).catch((error) => setStatus(error.message))
}

async function openCurrentPicture() {
  const trade = trades.find((item) => item.id === tradeEditing) || allTrades.find((item) => item.id === tradeEditing)
  const name = tradeEditing === "new" ? heldPicture : trade && trade.picture
  if (!name) {
    setStatus("The picture is missing.")
    return
  }
  setStatus("")
  try {
    await api.openPicture(name)
  } catch (error) {
    setStatus(error.message)
    if (error.message !== "The picture is missing.") return
    if (tradeEditing === "new") {
      replacePictureField(name, true)
      return
    }
    if (trade) rememberTrade({ ...trade, picture: name, pictureMissing: true })
    replacePictureField(name, true)
  }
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
    paragraph("meta", `Risk ${trade.riskPercent}%`),
    paragraph("", `${LABELS[trade.result] || trade.result} · ${LABELS[trade.feeling] || trade.feeling}`),
  )
  if (trade.feelingNote) {
    const note = paragraph("", trade.feelingNote)
    note.dir = "auto"
    card.append(note)
  }
  const planWord = LABELS[trade.plan] || trade.plan
  card.append(planLine(planWord, trade.planSentence))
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
  const line = []
  if (trade.entry) line.push(`Entry ${trade.entry}`)
  if (trade.exit) line.push(`Exit ${trade.exit}`)
  line.push(`Risk ${trade.riskPercent}%`)
  detail.append(
    paragraph("meta", trade.day),
    paragraph("meta", line.join(" · ")),
  )
  if (trade.feelingNote) {
    const note = paragraph("", trade.feelingNote)
    note.dir = "auto"
    detail.append(note)
  }
  if (trade.whatWentWrong) detail.append(paragraph("", `What went wrong: ${trade.whatWentWrong}`))
  detail.append(planLine(word(trade.plan), trade.planSentence))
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
  const expanded = historyOpen === trade.id
  const line = document.createElement("div")
  line.className = "history-line"
  const row = button(
    [trade.pair, word(trade.direction), word(trade.result), word(trade.feeling), word(trade.plan)].join(" · "),
    "history-row",
    () => {
      historyOpen = expanded ? null : trade.id
      tradeEditing = null
      render()
    },
  )
  row.setAttribute("aria-expanded", expanded ? "true" : "false")
  line.append(row)
  if (trade.picture) {
    const openPicture = button("Open picture", "open-picture", () => {
      openTradePicture(trade)
    })
    openPicture.dataset.id = trade.id
    line.append(openPicture)
  }
  card.append(line)
  if (trade.picture && trade.pictureMissing) card.append(paragraph("hint", "The picture is missing."))
  if (expanded) card.append(historyDetail(trade))
  return card
}

async function openTradePicture(trade) {
  const name = trade && trade.picture
  if (!name) {
    setStatus("The picture is missing.")
    return
  }
  setStatus("")
  try {
    await api.openPicture(name)
  } catch (error) {
    setStatus(error.message)
    if (error.message !== "The picture is missing.") return
    rememberTrade({ ...trade, picture: name, pictureMissing: true })
    render()
  }
}

function showHistoryNumbers(trades) {
  const root = document.getElementById("history-numbers")
  if (!trades) {
    root.replaceChildren()
    return
  }
  const numbers = historyNumbers(trades)
  root.replaceChildren(
    paragraph("", numbers.count),
    paragraph("", numbers.win),
    paragraph("", numbers.plan),
  )
}

function showHistoryPager(page) {
  const pager = document.getElementById("history-pager")
  const show = Boolean(page && page.controls)
  pager.hidden = !show
  document.getElementById("history-previous").disabled = !show || page.page === 0
  document.getElementById("history-next").disabled = !show || page.page >= page.pages - 1
}

function historyHeading(day) {
  const heading = document.createElement("h3")
  heading.className = "history-day"
  heading.textContent = day
  return heading
}

function renderHistory() {
  const list = document.getElementById("history-list")
  if (!historyLoaded) {
    list.replaceChildren()
    showHistoryNumbers(null)
    showHistoryPager(null)
    return
  }
  const shown = historyTrades(allTrades, {
    search: historySearch,
    plan: historyPlan,
    feeling: historyFeeling,
  })
  showHistoryNumbers(shown)
  const paged = historyPage(shown, historyPageNumber)
  historyPageNumber = paged.page
  showHistoryPager(paged)
  list.replaceChildren()
  const onPage = new Set()
  for (const group of paged.days) {
    for (const trade of group.trades) onPage.add(trade.id)
  }
  let editing = null
  if (tradeEditing && tradeEditing !== "new" && !onPage.has(tradeEditing)) {
    editing = allTrades.find((trade) => trade.id === tradeEditing) || null
  }
  if (editing) list.append(historyItem(editing))
  if (paged.days.length === 0 && !editing) {
    list.append(paragraph("", allTrades.length === 0 ? "No trades yet." : "No trades match."))
    return
  }
  for (const group of paged.days) {
    list.append(historyHeading(group.day))
    for (const trade of group.trades) list.append(historyItem(trade))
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
  renderDiary()
  renderTrades()
  if (onHistory) renderHistory()
  else {
    document.getElementById("history-list").replaceChildren()
    showHistoryNumbers(null)
    showHistoryPager(null)
  }
  renderCount += 1
  document.body.dataset.render = String(renderCount)
}

function showDay() {
  if (tab === "day") return
  tab = "day"
  closeTradeForm()
  diaryEditing = false
  setStatus("")
  render()
  refresh()
}

function showHistory() {
  if (tab === "history") return
  tab = "history"
  closeTradeForm()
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
    historyPageNumber = 0
    if (tab === "history" && !tradeEditing) render()
  })
  plan.addEventListener("change", () => {
    historyPlan = plan.value
    historyPageNumber = 0
    if (tab === "history" && !tradeEditing) render()
  })
  feeling.addEventListener("change", () => {
    historyFeeling = feeling.value
    historyPageNumber = 0
    if (tab === "history" && !tradeEditing) render()
  })
  document.getElementById("history-previous").addEventListener("click", () => {
    historyPageNumber -= 1
    render()
  })
  document.getElementById("history-next").addEventListener("click", () => {
    historyPageNumber += 1
    render()
  })
}

let choosingFolder = false
let exporting = false

function openExport() {
  document.getElementById("export-note").textContent = ""
  const modal = document.getElementById("export-modal")
  if (!modal.open) modal.showModal()
}

function closeExport() {
  document.getElementById("export-modal").close()
}

async function saveExport() {
  if (exporting) return
  exporting = true
  const note = document.getElementById("export-note")
  note.textContent = ""
  try {
    const saved = await api.exportTrades(read("export-from"), read("export-to"))
    if (saved) closeExport()
  } catch (error) {
    note.textContent = error.message
  } finally {
    exporting = false
  }
}

function showSavedFolder(savedFolder) {
  document.getElementById("saved-at").textContent = `Saved on this machine in ${savedFolder}.`
  const shown = document.getElementById("settings-folder")
  if (shown) shown.textContent = savedFolder
}

function applyDark(on) {
  document.documentElement.classList.toggle("dark", on)
}

function openSettings() {
  document.getElementById("dark-mode").checked = document.documentElement.classList.contains("dark")
  const modal = document.getElementById("settings-modal")
  if (!modal.open) modal.showModal()
}

function closeSettings() {
  document.getElementById("settings-modal").close()
}

async function changeDark() {
  const box = document.getElementById("dark-mode")
  const on = box.checked
  try {
    const stored = await api.setDark(on)
    applyDark(stored === true)
    box.checked = stored === true
  } catch (error) {
    box.checked = document.documentElement.classList.contains("dark")
    setStatus(error.message)
  }
}

async function chooseJournalFolder() {
  if (choosingFolder || savingTrade || savingDiary) return
  choosingFolder = true
  setStatus("")
  try {
    const next = await api.chooseFolder()
    if (!next) return
    invalidatePortfolio()
    await releaseHeldPicture()
    const stored = await api.useFolder(next)
    if (!stored) return
    showSavedFolder(stored)
    applyPortfolio(await api.portfolios())
    await reloadOpenPortfolio()
  } catch (error) {
    setStatus(error.message)
  } finally {
    choosingFolder = false
  }
}

function closePortfolioMenu() {
  const menu = document.getElementById("portfolio-menu")
  menu.hidden = true
  document.getElementById("portfolio-current").setAttribute("aria-expanded", "false")
}

function renderPortfolio() {
  document.getElementById("portfolio-current").textContent = portfolioName
  const list = document.getElementById("portfolio-list")
  list.replaceChildren()
  for (const item of portfolios) {
    if (item.id === portfolioId) continue
    list.append(button(item.name, "", () => {
      switchPortfolio(item.id)
    }))
  }
  document.getElementById("portfolio-delete").hidden = portfolios.length < 2
}

function applyPortfolio(state) {
  portfolioId = state.current.id
  portfolioName = state.current.name
  portfolios = state.list
  renderPortfolio()
}

async function reloadOpenPortfolio() {
  day = today()
  document.getElementById("day").value = day
  diaryEditing = false
  tradeEditing = null
  historyOpen = null
  historyLoaded = false
  historyPageNumber = 0
  trades = []
  allTrades = []
  days = []
  diary = null
  await refresh()
}

async function switchPortfolio(id) {
  closePortfolioMenu()
  if (savingTrade || savingDiary || savingPortfolio || id === portfolioId) return
  invalidatePortfolio()
  setStatus("")
  try {
    await releaseHeldPicture()
    applyPortfolio(await api.usePortfolio(id))
    await reloadOpenPortfolio()
  } catch (error) {
    setStatus(error.message)
  }
}

function togglePortfolioMenu() {
  const menu = document.getElementById("portfolio-menu")
  const opening = menu.hidden
  menu.hidden = !opening
  document.getElementById("portfolio-current").setAttribute("aria-expanded", opening ? "true" : "false")
}

function openPortfolioName(mode) {
  closePortfolioMenu()
  portfolioNameMode = mode
  document.getElementById("portfolio-name-title").textContent = mode === "rename" ? "Rename portfolio" : "New portfolio"
  const input = document.getElementById("portfolio-name")
  input.value = mode === "rename" ? portfolioName : ""
  document.getElementById("portfolio-name-note").textContent = ""
  const modal = document.getElementById("portfolio-name-modal")
  if (!modal.open) modal.showModal()
  input.focus()
}

async function savePortfolioName() {
  if (savingPortfolio) return
  savingPortfolio = true
  const note = document.getElementById("portfolio-name-note")
  note.textContent = ""
  const naming = portfolioNameMode
  try {
    const state = naming === "rename" ? await api.renamePortfolio(read("portfolio-name")) : await api.addPortfolio(read("portfolio-name"))
    if (naming !== "rename") invalidatePortfolio()
    applyPortfolio(state)
    document.getElementById("portfolio-name-modal").close()
    if (naming !== "rename") {
      await releaseHeldPicture()
      await reloadOpenPortfolio()
    }
  } catch (error) {
    note.textContent = error.message
  } finally {
    savingPortfolio = false
  }
}

function askDeletePortfolio() {
  closePortfolioMenu()
  if (portfolios.length < 2) return
  const modal = document.getElementById("portfolio-delete-modal")
  if (!modal.open) modal.showModal()
}

async function confirmDeletePortfolio() {
  if (savingPortfolio) return
  savingPortfolio = true
  invalidatePortfolio()
  try {
    await releaseHeldPicture()
    applyPortfolio(await api.removePortfolio())
    document.getElementById("portfolio-delete-modal").close()
    await reloadOpenPortfolio()
  } catch (error) {
    setStatus(error.message)
  } finally {
    savingPortfolio = false
  }
}

function start() {
  if (!api) {
    document.body.textContent = "Open this journal with start-journal.bat or npm start."
    return
  }
  bindHistoryFilters()
  document.getElementById("settings").addEventListener("click", openSettings)
  document.getElementById("portfolio-current").addEventListener("click", togglePortfolioMenu)
  document.getElementById("portfolio-new").addEventListener("click", () => openPortfolioName("new"))
  document.getElementById("portfolio-rename").addEventListener("click", () => openPortfolioName("rename"))
  document.getElementById("portfolio-delete").addEventListener("click", askDeletePortfolio)
  document.getElementById("portfolio-name-save").addEventListener("click", savePortfolioName)
  document.getElementById("portfolio-name-close").addEventListener("click", () => {
    document.getElementById("portfolio-name-modal").close()
  })
  document.getElementById("portfolio-name").addEventListener("keydown", (event) => {
    if (event.key === "Enter") savePortfolioName()
  })
  document.getElementById("portfolio-delete-confirm").addEventListener("click", confirmDeletePortfolio)
  document.getElementById("portfolio-delete-close").addEventListener("click", () => {
    document.getElementById("portfolio-delete-modal").close()
  })
  document.addEventListener("click", (event) => {
    if (event.target.closest("#portfolio")) return
    closePortfolioMenu()
  })
  document.getElementById("choose-folder").addEventListener("click", chooseJournalFolder)
  document.getElementById("close-settings").addEventListener("click", closeSettings)
  document.getElementById("dark-mode").addEventListener("change", changeDark)
  document.getElementById("tab-day").addEventListener("click", showDay)
  document.getElementById("tab-history").addEventListener("click", showHistory)
  document.getElementById("history-export").addEventListener("click", openExport)
  document.getElementById("export-save").addEventListener("click", saveExport)
  document.getElementById("export-close").addEventListener("click", closeExport)
  const dayInput = document.getElementById("day")
  dayInput.value = day
  dayInput.addEventListener("change", () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dayInput.value)) return
    day = dayInput.value
    diaryEditing = false
    closeTradeForm()
    setStatus("")
    refresh()
  })
  api.savedAt().then((savedFolder) => {
    showSavedFolder(savedFolder)
  })
  api.portfolios().then((state) => {
    applyPortfolio(state)
  }).catch((error) => setStatus(error.message))
  refresh()
}

start()
