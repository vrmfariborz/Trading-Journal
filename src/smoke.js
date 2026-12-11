import { writeFile } from "node:fs/promises"
import path from "node:path"
import { app } from "electron"
import { openJournal } from "./journal.js"
import { journalDirectory } from "./journal.js"

const helpers = `
window.__journalSmoke = (() => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  async function waitFor(text) {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      if (document.body.innerText.includes(text)) return
      await sleep(40)
    }
    throw new Error("Missing: " + text + " || " + document.body.innerText)
  }
  async function nextRender() {
    const seen = document.body.dataset.render || "0"
    for (let attempt = 0; attempt < 50; attempt += 1) {
      if ((document.body.dataset.render || "0") !== seen) return
      await sleep(40)
    }
    throw new Error("The screen did not update || " + document.body.innerText)
  }
  window.confirm = () => true
  return { waitFor, nextRender }
})()
"ok"
`

const showEmpty = `
(async () => {
  await window.__journalSmoke.waitFor("Nothing saved yet.")
})()
`

const fillDay = `
(async () => {
  const day = document.querySelector("#day")
  day.value = "2026-12-07"
  day.dispatchEvent(new Event("change"))
  await window.__journalSmoke.nextRender()
  document.querySelector("#write-diary").click()
  document.querySelector("#diary-feeling").value = "revenge"
  document.querySelector("#add-trade").click()
  if (document.querySelector("#diary-feeling")) throw new Error("The diary form stayed open beside the trade form")
  if (!document.querySelector("#pair")) throw new Error("The trade form did not open")
  if (document.querySelector("#entry") || document.querySelector("#exit") || document.querySelector("#went-wrong")) {
    throw new Error("The trade form still asks for entry, exit, or what went wrong")
  }
  document.querySelector("#cancel-trade").click()
  document.querySelector("#write-diary").click()
  if (document.querySelector("#diary-wrong")) throw new Error("The diary form still asks what went wrong")
  document.querySelector("#diary-feeling").value = "anxious"
  document.querySelector("#save-diary").click()
  await window.__journalSmoke.waitFor("Anxious")
  document.querySelector("#add-trade").click()
  document.querySelector("#pair").value = "EURUSD"
  document.querySelector("#direction").value = "long"
  document.querySelector("#risk").value = "0.50"
  document.querySelector("#result").value = "win"
  document.querySelector("#feeling").value = "calm"
  document.querySelector("#feeling-note").value = "Waited for the level."
  document.querySelector("#plan").value = "followed"
  document.querySelector("#plan-sentence").value = "One trade, then done."
  document.querySelector("#save-trade").click()
  await window.__journalSmoke.waitFor("EURUSD")
  await window.__journalSmoke.waitFor("0.50%")
  await window.__journalSmoke.waitFor("Anxious")
})()
`

const browseHistory = `
(async () => {
  document.querySelector("#tab-history").click()
  await window.__journalSmoke.waitFor("EURUSD · Long · Win · Calm · Followed")
  await window.__journalSmoke.waitFor("1 trade")
  await window.__journalSmoke.waitFor("Win rate 100% · Break even 0")
  await window.__journalSmoke.waitFor("Plan followed 100%")
  if (document.body.innerText.includes("Held a loser too long.")) {
    throw new Error("The diary is on the history tab")
  }
  const search = document.querySelector("#history-search")
  search.value = "One trade, then done."
  search.dispatchEvent(new Event("input"))
  if (!document.body.innerText.includes("EURUSD")) throw new Error("The sentence search missed the trade")
  search.value = "Held a loser too long."
  search.dispatchEvent(new Event("input"))
  if (document.body.innerText.includes("EURUSD")) throw new Error("Diary text matched a trade")
  search.value = "long"
  search.dispatchEvent(new Event("input"))
  if (document.body.innerText.includes("EURUSD")) throw new Error("Search matched the direction")
  search.value = ""
  search.dispatchEvent(new Event("input"))
  if (!document.body.innerText.includes("EURUSD · Long · Win · Calm · Followed")) {
    throw new Error("Clearing search did not bring the trade back")
  }
  const plan = document.querySelector("#history-plan")
  plan.value = "broke"
  plan.dispatchEvent(new Event("change"))
  if (document.body.innerText.includes("EURUSD")) throw new Error("Plan filter kept a followed trade")
  if (!document.body.innerText.includes("0 trades")) throw new Error("History counted a trade the plan filter hid")
  if (document.body.innerText.includes("Win rate 100%")) throw new Error("The win rate ignored the plan filter")
  plan.value = "all"
  plan.dispatchEvent(new Event("change"))
  const feeling = document.querySelector("#history-feeling")
  feeling.value = "revenge"
  feeling.dispatchEvent(new Event("change"))
  if (document.body.innerText.includes("EURUSD")) throw new Error("Feeling filter kept a calm trade")
  feeling.value = "calm"
  feeling.dispatchEvent(new Event("change"))
  if (!document.body.innerText.includes("EURUSD")) throw new Error("Feeling filter dropped a calm trade")
  feeling.value = "all"
  feeling.dispatchEvent(new Event("change"))
  document.querySelector(".history-row").click()
  if (!document.body.innerText.includes("One trade, then done.")) throw new Error("Opening the row did not show the sentence")
  if (!document.body.innerText.includes("2026-12-07")) throw new Error("Opening the row did not show the day")
  document.querySelector("#history-list .edit-trade").click()
  if (document.querySelector("#pair").value !== "EURUSD") throw new Error("Edit did not open the saved trade")
  document.querySelector("#feeling-note").value = "Checked from history."
  document.querySelector("#save-trade").click()
  await window.__journalSmoke.nextRender()
  if (!document.body.innerText.includes("Checked from history.")) throw new Error("The edited note was not saved")
  if (document.querySelector("#history-list #pair")) throw new Error("The edit form stayed open")
  document.querySelector("#history-list .edit-trade").click()
  document.querySelector("#feeling-note").value = "Waited for the level."
  document.querySelector("#save-trade").click()
  await window.__journalSmoke.nextRender()
  if (!document.body.innerText.includes("Waited for the level.")) throw new Error("The note was not restored")
})()
`

const backToDay = `
(async () => {
  document.querySelector("#tab-day").click()
  await window.__journalSmoke.nextRender()
  if (!document.body.innerText.includes("Anxious")) throw new Error("The day diary did not come back")
  if (!document.body.innerText.includes("EURUSD")) throw new Error("The day trade did not come back")
})()
`

const editAndDelete = `
(async () => {
  document.querySelector(".edit-trade").click()
  document.querySelector("#pair").value = "GBPJPY"
  document.querySelector("#result").value = "loss"
  document.querySelector("#plan").value = "broke"
  document.querySelector("#plan-sentence").value = "The plan was one trade."
  document.querySelector("#save-trade").click()
  await window.__journalSmoke.waitFor("GBPJPY")
  if (document.body.innerText.includes("EURUSD")) throw new Error("The old pair is still on screen")
  document.querySelector(".delete-trade").click()
  await window.__journalSmoke.waitFor("No trades for this day.")
  if (document.body.innerText.includes("GBPJPY")) throw new Error("The deleted trade is still on screen")
  document.querySelector("#delete-diary").click()
  await window.__journalSmoke.waitFor("No diary for this day.")
  await window.__journalSmoke.waitFor("Nothing saved yet.")
})()
`

async function shoot(win, name) {
  if (!process.env.JOURNAL_SHOTS) return
  const image = await win.webContents.capturePage()
  await writeFile(path.join(process.env.JOURNAL_SHOTS, name), image.toPNG())
}

export async function runSmoke(win) {
  try {
    win.show()
    await win.webContents.executeJavaScript(helpers, true)
    await win.webContents.executeJavaScript(showEmpty, true)
    await shoot(win, "01-empty.png")
    await win.webContents.executeJavaScript(fillDay, true)
    await shoot(win, "02-trade-and-diary.png")
    await win.webContents.executeJavaScript(browseHistory, true)
    await shoot(win, "03-history.png")
    await win.webContents.executeJavaScript(backToDay, true)

    const saved = await openJournal(path.join(journalDirectory(), "main"))
    const trades = await saved.listTrades("2026-12-07")
    const diary = await saved.getDiary("2026-12-07")
    if (
      trades.length !== 1 ||
      trades[0].pair !== "EURUSD" ||
      trades[0].riskPercent !== "0.50" ||
      trades[0].entry !== "" ||
      trades[0].exit !== "" ||
      trades[0].whatWentWrong !== ""
    ) {
      throw new Error("The saved trade was not stored on this machine.")
    }
    if (!diary || diary.feeling !== "anxious" || diary.whatWentWrong !== "" || "feelingNote" in diary) {
      throw new Error("The saved diary was not stored on this machine.")
    }

    await win.webContents.executeJavaScript(editAndDelete, true)
    await shoot(win, "04-after-delete.png")

    const after = await openJournal(path.join(journalDirectory(), "main"))
    if ((await after.listTrades()).length !== 0 || (await after.getDiary("2026-12-07")) !== null) {
      throw new Error("Delete left something in the journal.")
    }
    app.exit(0)
  } catch (error) {
    console.error(error)
    app.exit(1)
  }
}
