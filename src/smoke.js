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
  document.querySelector("#diary-wrong").value = "draft that should close"
  document.querySelector("#add-trade").click()
  if (document.querySelector("#diary-wrong")) throw new Error("The diary form stayed open beside the trade form")
  if (!document.querySelector("#pair")) throw new Error("The trade form did not open")
  document.querySelector("#cancel-trade").click()
  document.querySelector("#write-diary").click()
  document.querySelector("#diary-feeling").value = "anxious"
  document.querySelector("#diary-wrong").value = "Held a loser too long."
  document.querySelector("#save-diary").click()
  await window.__journalSmoke.waitFor("Held a loser too long.")
  document.querySelector("#add-trade").click()
  document.querySelector("#pair").value = "EURUSD"
  document.querySelector("#direction").value = "long"
  document.querySelector("#entry").value = "1.0850"
  document.querySelector("#exit").value = "1.0870"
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

    const saved = await openJournal(journalDirectory())
    const trades = await saved.listTrades("2026-12-07")
    const diary = await saved.getDiary("2026-12-07")
    if (trades.length !== 1 || trades[0].pair !== "EURUSD" || trades[0].riskPercent !== "0.50") {
      throw new Error("The saved trade was not stored on this machine.")
    }
    if (!diary || diary.feeling !== "anxious" || diary.whatWentWrong !== "Held a loser too long." || "feelingNote" in diary) {
      throw new Error("The saved diary was not stored on this machine.")
    }

    await win.webContents.executeJavaScript(editAndDelete, true)
    await shoot(win, "03-after-delete.png")

    const after = await openJournal(journalDirectory())
    if ((await after.listTrades()).length !== 0 || (await after.getDiary("2026-12-07")) !== null) {
      throw new Error("Delete left something in the journal.")
    }
    app.exit(0)
  } catch (error) {
    console.error(error)
    app.exit(1)
  }
}
