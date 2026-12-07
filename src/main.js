import { app, BrowserWindow, Menu, dialog, ipcMain } from "electron"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { JournalError, journalDirectory, openJournal } from "./journal.js"

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  let win

  function fail(error) {
    console.error(error)
    const message = error instanceof JournalError ? error.message : "That could not be saved."
    return { ok: false, error: message }
  }

  async function handle(work) {
    try {
      return { ok: true, value: await work() }
    } catch (error) {
      return fail(error)
    }
  }

  function register(journal) {
    const ownWindow = (event) => event.sender === win.webContents

    function on(channel, work) {
      ipcMain.handle(channel, (event, payload) => {
        if (!ownWindow(event)) return fail(new JournalError("That could not be saved."))
        return handle(() => work(payload))
      })
    }

    on("journal:saveTrade", (input) => journal.saveTrade(input))
    on("journal:updateTrade", (payload) => journal.updateTrade(payload && payload.id, payload && payload.input))
    on("journal:deleteTrade", (id) => journal.deleteTrade(id))
    on("journal:listTrades", (day) => journal.listTrades(day))
    on("journal:saveDiary", (input) => journal.saveDiary(input))
    on("journal:updateDiary", (payload) => journal.updateDiary(payload && payload.day, payload && payload.input))
    on("journal:deleteDiary", (day) => journal.deleteDiary(day))
    on("journal:getDiary", (day) => journal.getDiary(day))
    on("journal:listDays", () => journal.listDays())
    on("journal:savedAt", () => journalDirectory())
  }

  function createWindow() {
    win = new BrowserWindow({
      width: 880,
      height: 900,
      minWidth: 640,
      minHeight: 560,
      show: false,
      backgroundColor: "#f6f3ee",
      autoHideMenuBar: true,
      title: "Trading Journal",
      webPreferences: {
        preload: path.join(__dirname, "preload.cjs"),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    })

    win.once("ready-to-show", () => win.show())
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }))
    win.webContents.on("will-navigate", (event, url) => {
      if (url !== win.webContents.getURL()) event.preventDefault()
    })

    return win.loadFile(path.join(__dirname, "index.html"))
  }

  app.on("second-instance", () => {
    if (!win) return
    if (win.isMinimized()) win.restore()
    win.focus()
  })

  app.on("window-all-closed", () => {
    app.quit()
  })

  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null)
    try {
      const journal = await openJournal(journalDirectory())
      register(journal)
      await createWindow()
      if (process.env.JOURNAL_SMOKE === "1") {
        const { runSmoke } = await import("./smoke.js")
        await runSmoke(win)
      }
    } catch (error) {
      dialog.showErrorBox(
        "Trading Journal",
        error instanceof JournalError ? error.message : "The journal could not be opened.",
      )
      app.exit(1)
    }
  })
}
