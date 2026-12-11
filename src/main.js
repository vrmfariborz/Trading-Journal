import { writeFile } from "node:fs/promises"
import { app, BrowserWindow, Menu, clipboard, dialog, ipcMain, shell } from "electron"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { JournalError, darkMode, journalFolder, openPortfolios, rememberDarkMode, rememberJournalFolder } from "./journal.js"

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  let win
  let journal
  let folder
  let dark = false

  function pageColor() {
    return dark ? "#1c1915" : "#f6f3ee"
  }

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

  async function pickFolder() {
    const picked = await dialog.showOpenDialog(win, {
      title: "Choose a folder for the journal",
      defaultPath: folder,
      properties: ["openDirectory", "createDirectory"],
    })
    if (picked.canceled || !picked.filePaths || !picked.filePaths[0]) return null
    const next = picked.filePaths[0]
    if (next === folder) return null
    return next
  }

  function portfolioView() {
    return journal.listPortfolios().then((list) => ({
      current: journal.currentPortfolio(),
      list,
    }))
  }

  async function useFolder(next) {
    if (typeof next !== "string" || next.trim() === "" || next === folder) return folder
    let opened
    try {
      opened = await openPortfolios(next)
    } catch (error) {
      if (error instanceof JournalError) throw error
      throw new JournalError("The journal could not be opened.")
    }
    let stored
    try {
      stored = await rememberJournalFolder(next)
    } catch (error) {
      await opened.close()
      throw error
    }
    const previous = journal
    journal = opened
    folder = stored
    await previous.close()
    return folder
  }

  async function useDark(on) {
    dark = await rememberDarkMode(on === true)
    if (win) win.setBackgroundColor(pageColor())
    return dark
  }

  function register() {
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
    on("journal:keepPicture", (payload) => journal.keepPicture(payload && payload.bytes, payload && payload.previous))
    on("journal:setTradePicture", (payload) => journal.setTradePicture(payload && payload.id, payload && payload.bytes))
    on("journal:discardPicture", (name) => journal.discardPicture(name))
    on("journal:removePicture", (id) => journal.removePicture(id))
    on("journal:pastePicture", (payload) => {
      const image = clipboard.readImage()
      if (!image || image.isEmpty()) throw new JournalError("Copy a picture first.")
      const bytes = image.toPNG()
      if (payload && payload.id) return journal.setTradePicture(payload.id, bytes)
      return journal.keepPicture(bytes, payload && payload.previous)
    })
    on("journal:openPicture", async (name) => {
      const file = journal.picturePath(name)
      const problem = await shell.openPath(file)
      if (problem) throw new JournalError("The picture could not be opened.")
    })
    on("journal:listTrades", (day) => journal.listTrades(day))
    on("journal:saveDiary", (input) => journal.saveDiary(input))
    on("journal:updateDiary", (payload) => journal.updateDiary(payload && payload.day, payload && payload.input))
    on("journal:deleteDiary", (day) => journal.deleteDiary(day))
    on("journal:getDiary", (day) => journal.getDiary(day))
    on("journal:listDays", () => journal.listDays())
    on("journal:exportTrades", async (payload) => {
      const file = await journal.exportTrades(payload && payload.from, payload && payload.to)
      const picked = await dialog.showSaveDialog(win, {
        title: "Export trades",
        defaultPath: path.join(folder, file.name),
        filters: [{ name: "Excel", extensions: ["xlsx"] }],
      })
      if (picked.canceled || !picked.filePath) return null
      try {
        await writeFile(picked.filePath, file.bytes)
      } catch {
        throw new JournalError("That file could not be written.")
      }
      return picked.filePath
    })
    on("journal:savedAt", () => folder)
    on("journal:chooseFolder", () => pickFolder())
    on("journal:useFolder", (next) => useFolder(next))
    on("journal:setDark", (on) => useDark(on))
    on("journal:portfolios", () => portfolioView())
    on("journal:usePortfolio", async (id) => {
      await journal.usePortfolio(id)
      return portfolioView()
    })
    on("journal:addPortfolio", async (name) => {
      await journal.addPortfolio(name)
      return portfolioView()
    })
    on("journal:renamePortfolio", async (name) => {
      await journal.renamePortfolio(name)
      return portfolioView()
    })
    on("journal:removePortfolio", async () => {
      await journal.removePortfolio()
      return portfolioView()
    })
  }

  function createWindow() {
    win = new BrowserWindow({
      width: 960,
      height: 920,
      minWidth: 640,
      minHeight: 560,
      show: false,
      backgroundColor: pageColor(),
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

    return win.loadFile(path.join(__dirname, "index.html"), { query: { dark: dark ? "on" : "off" } })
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
      dark = await darkMode()
      folder = await journalFolder()
      journal = await openPortfolios(folder)
      register()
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
