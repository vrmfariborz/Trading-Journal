import { randomUUID } from "node:crypto"
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from "node:fs"
import { access, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { workbook } from "./sheet.js"
import { DIRECTIONS, FEELINGS, LABELS, PLANS, RESULTS } from "./words.js"

const JSON_NAME = "journal.json"
const DATABASE_NAME = "journal.sqlite"
const FOLDER_FILE = "folder.txt"
const DARK_FILE = "dark.txt"
const NAME_FILE = "name.txt"
const OPEN_FILE = "open.txt"
const MAIN_ID = "main"
const MAIN_NAME = "Main"
const SCREENSHOTS = "screenshots"
const PORTFOLIO_ID = /^[A-Za-z0-9-]+$/
const PICTURE_NAME = /^\d{4}-\d{2}-\d{2}-\d{6}(?:-\d+)?\.(png|jpg)$/
const IMPORTED_KEY = "json_imported"
const EXPORT_HEADERS = [
  "Day",
  "Pair",
  "Direction",
  "Risk percent",
  "Result",
  "Feeling",
  "Feeling note",
  "Plan",
  "Plan sentence",
]
const FEELING_SET = new Set(FEELINGS)
const RESULT_SET = new Set(RESULTS)
const DIRECTION_SET = new Set(DIRECTIONS)
const PLAN_SET = new Set(PLANS)

function directionNumber(value) {
  if (value === "long" || value === 0) return 0
  if (value === "short" || value === 1) return 1
  throw new JournalError("The journal file on this machine could not be read.")
}

function resultNumber(value) {
  if (value === "break even" || value === 0) return 0
  if (value === "win" || value === 1) return 1
  if (value === "loss" || value === 2) return 2
  throw new JournalError("The journal file on this machine could not be read.")
}

function planNumber(value) {
  if (value === "followed" || value === 1) return 1
  if (value === "broke" || value === 0) return 0
  throw new JournalError("The journal file on this machine could not be read.")
}

function directionWord(value) {
  if (value === 0) return "long"
  if (value === 1) return "short"
  if (value === "long" || value === "short") return value
  throw new JournalError("The journal file on this machine could not be read.")
}

function resultWord(value) {
  if (value === 0) return "break even"
  if (value === 1) return "win"
  if (value === 2) return "loss"
  if (value === "break even" || value === "win" || value === "loss") return value
  throw new JournalError("The journal file on this machine could not be read.")
}

function planWord(value) {
  if (value === 1) return "followed"
  if (value === 0) return "broke"
  if (value === "followed" || value === "broke") return value
  throw new JournalError("The journal file on this machine could not be read.")
}

function screenWord(value) {
  const label = LABELS[value]
  if (!label) throw new JournalError("The journal file on this machine could not be read.")
  return label
}

function exportLine(trade) {
  return [
    trade.day,
    trade.pair,
    screenWord(trade.direction),
    trade.riskPercent,
    screenWord(trade.result),
    screenWord(trade.feeling),
    trade.feelingNote,
    screenWord(trade.plan),
    trade.planSentence,
  ]
}

function markNumbers(trade) {
  return {
    direction: directionNumber(trade.direction),
    result: resultNumber(trade.result),
    plan: planNumber(trade.plan),
  }
}

function silenceSqliteExperiment() {
  const original = process.emitWarning
  process.emitWarning = function (warning, type, code, ctor) {
    const message = typeof warning === "string" ? warning : warning && warning.message
    const name = typeof type === "string" ? type : warning && warning.name
    if (name === "ExperimentalWarning" && typeof message === "string" && message.includes("SQLite is an experimental")) {
      return
    }
    return original.call(this, warning, type, code, ctor)
  }
}

silenceSqliteExperiment()
const { DatabaseSync } = await import("node:sqlite")

export class JournalError extends Error {
  constructor(message) {
    super(message)
    this.name = "JournalError"
  }
}

function requireRecord(input) {
  if (!input || typeof input !== "object") {
    throw new JournalError("That could not be saved.")
  }
}

function requireText(value, label) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new JournalError(`Enter ${label}.`)
  }
  return value.trim()
}

function optionalText(value, label) {
  if (value === undefined || value === null) return ""
  if (typeof value !== "string") {
    throw new JournalError(`Enter ${label} as text.`)
  }
  return value.trim()
}

function requireDay(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new JournalError("Enter a day as a calendar date.")
  }
  const [year, month, day] = value.split("-").map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new JournalError("Enter a real calendar date.")
  }
  return value
}

function requireChoice(value, allowed, label) {
  if (typeof value !== "string" || !allowed.has(value)) {
    throw new JournalError(`Choose ${label}.`)
  }
  return value
}

function requireRisk(value) {
  if (typeof value !== "string") {
    throw new JournalError("Type the risk percent.")
  }
  let text = value.trim()
  if (text.endsWith("%")) text = text.slice(0, -1).trim()
  if (!/^\d+(\.\d+)?$/.test(text) || Number(text) > 100) {
    throw new JournalError("Type a risk percent from 0 to 100.")
  }
  return text
}

function pictureFileName(value) {
  if (value === undefined || value === null || value === "") return ""
  if (typeof value !== "string" || !PICTURE_NAME.test(value)) {
    throw new JournalError("Choose a png or jpg picture.")
  }
  return value
}

function pictureExtension(value) {
  const bytes = Buffer.isBuffer(value) || value instanceof Uint8Array ? value : null
  if (
    bytes &&
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "png"
  }
  if (bytes && bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpg"
  }
  throw new JournalError("Choose a png or jpg picture.")
}

function diaryFrom(input) {
  requireRecord(input)
  return {
    day: requireDay(input.day),
    feeling: requireChoice(input.feeling, FEELING_SET, "a feeling"),
    whatWentWrong: optionalText(input.whatWentWrong, "what went wrong"),
  }
}

function copyDiary(diary) {
  return diaryFrom(diary)
}

function tradeFrom(input, id) {
  requireRecord(input)
  return {
    id,
    day: requireDay(input.day),
    pair: requireText(input.pair, "the pair"),
    direction: requireChoice(input.direction, DIRECTION_SET, "long or short"),
    entry: optionalText(input.entry, "the entry"),
    exit: optionalText(input.exit, "the exit"),
    riskPercent: requireRisk(input.riskPercent),
    result: requireChoice(input.result, RESULT_SET, "win, loss, or break even"),
    feeling: requireChoice(input.feeling, FEELING_SET, "a feeling"),
    feelingNote: optionalText(input.feelingNote, "the feeling note"),
    whatWentWrong: optionalText(input.whatWentWrong, "what went wrong"),
    plan: requireChoice(input.plan, PLAN_SET, "followed or broke"),
    planSentence: requireText(input.planSentence, "a sentence for followed or broke"),
    picture: pictureFileName(input.picture),
  }
}

function copyTrade(trade) {
  return tradeFrom(trade, trade.id)
}

function fileError(error) {
  if (error instanceof JournalError) {
    throw new JournalError("The journal file on this machine could not be read.")
  }
  throw error
}

function readStoredTrades(rows) {
  const trades = []
  const ids = new Set()
  for (const row of rows) {
    if (!row || typeof row !== "object" || typeof row.id !== "string" || row.id.trim() === "") {
      throw new JournalError("The journal file on this machine could not be read.")
    }
    let trade
    try {
      trade = tradeFrom(row, row.id)
    } catch (error) {
      fileError(error)
    }
    if (ids.has(trade.id)) {
      throw new JournalError("The journal file on this machine could not be read.")
    }
    ids.add(trade.id)
    trades.push(trade)
  }
  return trades
}

function readStoredDiaries(rows) {
  const diaries = []
  const days = new Set()
  for (const row of rows) {
    let diary
    try {
      diary = diaryFrom(row)
    } catch (error) {
      fileError(error)
    }
    if (days.has(diary.day)) {
      throw new JournalError("The journal file on this machine could not be read.")
    }
    days.add(diary.day)
    diaries.push(diary)
  }
  return diaries
}

async function fileExists(file) {
  try {
    await access(file)
    return true
  } catch (error) {
    if (error && error.code === "ENOENT") return false
    throw error
  }
}

async function readLegacyJournal(file) {
  let text
  try {
    text = await readFile(file, "utf8")
  } catch (error) {
    if (error && error.code === "ENOENT") return null
    throw error
  }

  try {
    const parsed = JSON.parse(text)
    if (!parsed || !Array.isArray(parsed.trades) || !Array.isArray(parsed.diaries)) {
      throw new JournalError("The journal file on this machine could not be read.")
    }
    return {
      trades: readStoredTrades(parsed.trades),
      diaries: readStoredDiaries(parsed.diaries),
    }
  } catch (error) {
    if (error instanceof JournalError) throw error
    if (error instanceof SyntaxError) {
      throw new JournalError("The journal file on this machine could not be read.")
    }
    throw error
  }
}

function tradesTable(ifNotExists) {
  const create = ifNotExists ? "CREATE TABLE IF NOT EXISTS" : "CREATE TABLE"
  return `
    ${create} trades (
      id TEXT PRIMARY KEY,
      day TEXT NOT NULL,
      pair TEXT NOT NULL,
      direction INTEGER NOT NULL,
      entry TEXT NOT NULL,
      exit TEXT NOT NULL,
      riskPercent TEXT NOT NULL,
      result INTEGER NOT NULL,
      feeling TEXT NOT NULL,
      feelingNote TEXT NOT NULL,
      whatWentWrong TEXT NOT NULL,
      plan INTEGER NOT NULL,
      planSentence TEXT NOT NULL,
      picture TEXT NOT NULL DEFAULT ''
    )
  `
}

function marksNeedNumbers(columns) {
  return ["direction", "result", "plan"].some((name) => {
    const column = columns.find((item) => item.name === name)
    return !column || !String(column.type).toUpperCase().includes("INT")
  })
}

function convertStoredMarks(db, columns) {
  const picture = columns.some((column) => column.name === "picture") ? "picture" : "''"
  const rows = db.prepare(`
    SELECT rowid, id, day, pair, direction, entry, exit, riskPercent, result, feeling, feelingNote, whatWentWrong, plan, planSentence, ${picture} AS picture
    FROM trades
    ORDER BY rowid
  `).all()
  const converted = rows.map((row) => ({
    ...row,
    direction: directionNumber(row.direction),
    result: resultNumber(row.result),
    plan: planNumber(row.plan),
    picture: row.picture || "",
  }))
  db.exec("BEGIN IMMEDIATE")
  try {
    db.exec("ALTER TABLE trades RENAME TO trades_words")
    db.exec(tradesTable(false))
    const insert = db.prepare(`
      INSERT INTO trades (
        rowid, id, day, pair, direction, entry, exit, riskPercent, result, feeling, feelingNote, whatWentWrong, plan, planSentence, picture
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    for (const row of converted) {
      insert.run(
        row.rowid,
        row.id,
        row.day,
        row.pair,
        row.direction,
        row.entry,
        row.exit,
        row.riskPercent,
        row.result,
        row.feeling,
        row.feelingNote,
        row.whatWentWrong,
        row.plan,
        row.planSentence,
        row.picture,
      )
    }
    db.exec("DROP TABLE trades_words")
    db.exec("COMMIT")
  } catch (error) {
    rollback(db)
    throw error
  }
}

function openDatabase(file) {
  const db = new DatabaseSync(file)
  try {
    db.exec("PRAGMA busy_timeout = 5000")
    // Each save needs a rollback file in this folder. If the folder cannot take
    // that file, the save fails and the rows already stored stay as they are.
    db.exec("PRAGMA journal_mode = DELETE")
    db.exec(tradesTable(true))
    const columns = db.prepare("PRAGMA table_info(trades)").all()
    if (marksNeedNumbers(columns)) {
      convertStoredMarks(db, columns)
    } else if (!columns.some((column) => column.name === "picture")) {
      db.exec("ALTER TABLE trades ADD COLUMN picture TEXT NOT NULL DEFAULT ''")
    }
    db.exec(`
      CREATE TABLE IF NOT EXISTS diaries (
        day TEXT PRIMARY KEY,
        feeling TEXT NOT NULL,
        whatWentWrong TEXT NOT NULL
      )
    `)
    db.exec(`
      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      )
    `)
    return db
  } catch (error) {
    try {
      db.close()
    } catch {
      // The original failure is the one that matters.
    }
    throw error
  }
}

function prepare(db) {
  return {
    imported: db.prepare("SELECT value FROM meta WHERE key = ?"),
    markImported: db.prepare("INSERT INTO meta (key, value) VALUES (?, ?)"),
    insertTrade: db.prepare(`
      INSERT INTO trades (
        id, day, pair, direction, entry, exit, riskPercent, result, feeling, feelingNote, whatWentWrong, plan, planSentence, picture
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `),
    setPicture: db.prepare("UPDATE trades SET picture = ? WHERE id = ?"),
    pictureOwner: db.prepare("SELECT id FROM trades WHERE picture = ?"),
    updateTrade: db.prepare(`
      UPDATE trades
      SET day = ?, pair = ?, direction = ?, entry = ?, exit = ?, riskPercent = ?, result = ?, feeling = ?, feelingNote = ?, whatWentWrong = ?, plan = ?, planSentence = ?
      WHERE id = ?
    `),
    deleteTrade: db.prepare("DELETE FROM trades WHERE id = ?"),
    tradeById: db.prepare(`
      SELECT id, day, pair, direction, entry, exit, riskPercent, result, feeling, feelingNote, whatWentWrong, plan, planSentence, picture
      FROM trades WHERE id = ?
    `),
    insertDiary: db.prepare("INSERT INTO diaries (day, feeling, whatWentWrong) VALUES (?, ?, ?)"),
    updateDiary: db.prepare("UPDATE diaries SET day = ?, feeling = ?, whatWentWrong = ? WHERE day = ?"),
    deleteDiary: db.prepare("DELETE FROM diaries WHERE day = ?"),
    diaryByDay: db.prepare("SELECT day, feeling, whatWentWrong FROM diaries WHERE day = ?"),
    listTrades: db.prepare(`
      SELECT id, day, pair, direction, entry, exit, riskPercent, result, feeling, feelingNote, whatWentWrong, plan, planSentence, picture
      FROM trades
      ORDER BY rowid
    `),
    listTradesByDay: db.prepare(`
      SELECT id, day, pair, direction, entry, exit, riskPercent, result, feeling, feelingNote, whatWentWrong, plan, planSentence, picture
      FROM trades
      WHERE day = ?
      ORDER BY rowid
    `),
    listDays: db.prepare(`
      SELECT day FROM (
        SELECT day FROM trades
        UNION
        SELECT day FROM diaries
      )
      ORDER BY day DESC
    `),
  }
}

function rollback(db) {
  try {
    db.exec("ROLLBACK")
  } catch {
    // No transaction was open.
  }
}

function insertTrade(statements, trade) {
  const marks = markNumbers(trade)
  statements.insertTrade.run(
    trade.id,
    trade.day,
    trade.pair,
    marks.direction,
    trade.entry,
    trade.exit,
    trade.riskPercent,
    marks.result,
    trade.feeling,
    trade.feelingNote,
    trade.whatWentWrong,
    marks.plan,
    trade.planSentence,
    trade.picture || "",
  )
}

function importLegacy(db, statements, legacy) {
  db.exec("BEGIN IMMEDIATE")
  try {
    if (legacy) {
      for (const trade of legacy.trades) insertTrade(statements, trade)
      for (const diary of legacy.diaries) {
        statements.insertDiary.run(diary.day, diary.feeling, diary.whatWentWrong)
      }
    }
    statements.markImported.run(IMPORTED_KEY, "1")
    db.exec("COMMIT")
  } catch (error) {
    rollback(db)
    if (error instanceof JournalError) throw error
    console.error(error)
    throw new JournalError("The journal could not be saved on this machine.")
  }
}

export function journalDirectory(env = process.env, platform = process.platform, home = os.homedir()) {
  const paths = platform === "win32" ? path.win32 : path.posix
  if (env.JOURNAL_DIR) return env.JOURNAL_DIR
  if (platform === "win32") {
    const base = env.APPDATA || paths.join(home, "AppData", "Roaming")
    return paths.join(base, "TradingJournal")
  }
  return paths.join(home, ".local", "share", "trading-journal")
}

export async function journalFolder(env = process.env, platform = process.platform, home = os.homedir()) {
  const fallback = journalDirectory(env, platform, home)
  let text
  try {
    text = await readFile(path.join(fallback, FOLDER_FILE), "utf8")
  } catch (error) {
    if (error && error.code === "ENOENT") return fallback
    throw error
  }
  const chosen = text.trim()
  return chosen || fallback
}

export async function rememberJournalFolder(directory, env = process.env, platform = process.platform, home = os.homedir()) {
  const fallback = journalDirectory(env, platform, home)
  const file = path.join(fallback, FOLDER_FILE)
  await mkdir(fallback, { recursive: true })
  const chosen = typeof directory === "string" ? directory.trim() : ""
  if (!chosen || chosen === fallback) {
    await rm(file, { force: true })
    return fallback
  }
  await writeFile(file, chosen, "utf8")
  return chosen
}

export async function darkMode(env = process.env, platform = process.platform, home = os.homedir()) {
  const fallback = journalDirectory(env, platform, home)
  let text
  try {
    text = await readFile(path.join(fallback, DARK_FILE), "utf8")
  } catch (error) {
    if (error && error.code === "ENOENT") return false
    throw error
  }
  return text.trim() === "on"
}

export async function rememberDarkMode(on, env = process.env, platform = process.platform, home = os.homedir()) {
  const fallback = journalDirectory(env, platform, home)
  const file = path.join(fallback, DARK_FILE)
  await mkdir(fallback, { recursive: true })
  if (on !== true) {
    await rm(file, { force: true })
    return false
  }
  await writeFile(file, "on", "utf8")
  return true
}

export async function openJournal(directory, options = {}) {
  const now = options && typeof options.now === "function" ? options.now : () => new Date()
  await mkdir(directory, { recursive: true })
  const databaseFile = path.join(directory, DATABASE_NAME)
  const existed = await fileExists(databaseFile)
  // Read a leftover journal.json before creating the database. A file that
  // cannot be read stays as it is, and no database is written in its place.
  const legacy = existed ? null : await readLegacyJournal(path.join(directory, JSON_NAME))

  let db
  try {
    db = openDatabase(databaseFile)
    const statements = prepare(db)
    if (!statements.imported.get(IMPORTED_KEY)) {
      const stored = existed ? await readLegacyJournal(path.join(directory, JSON_NAME)) : legacy
      importLegacy(db, statements, stored)
    }
    return journalApi(db, statements, directory, now)
  } catch (error) {
    if (db) {
      try {
        db.close()
      } catch {
        // The failed open still has to surface the original error.
      }
    }
    if (!existed) {
      try {
        await rm(databaseFile, { force: true })
      } catch {
        // Keep the original failure if the new file cannot be removed.
      }
    }
    throw error
  }
}

async function moveEntry(from, to) {
  if (!(await fileExists(from))) return
  await rename(from, to)
}

async function readPortfolios(directory) {
  let entries
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch (error) {
    if (error && error.code === "ENOENT") return []
    throw error
  }
  const found = []
  for (const entry of entries) {
    if (!entry.isDirectory() || !PORTFOLIO_ID.test(entry.name)) continue
    const nameFile = path.join(directory, entry.name, NAME_FILE)
    let text
    try {
      text = await readFile(nameFile, "utf8")
    } catch (error) {
      if (error && error.code === "ENOENT") continue
      throw error
    }
    const name = text.trim()
    if (!name) continue
    found.push({ id: entry.name, name })
  }
  found.sort((left, right) => {
    if (left.name < right.name) return -1
    if (left.name > right.name) return 1
    if (left.id < right.id) return -1
    if (left.id > right.id) return 1
    return 0
  })
  return found
}

function requirePortfolioName(value) {
  if (typeof value !== "string" || /[\r\n]/.test(value) || value.trim() === "") {
    throw new JournalError("Enter a portfolio name.")
  }
  return value.trim()
}

function requireFreshName(list, name, exceptId) {
  if (list.some((item) => item.name === name && item.id !== exceptId)) {
    throw new JournalError("That portfolio name is already used.")
  }
}

async function ensurePortfolios(directory) {
  if ((await readPortfolios(directory)).length > 0) return
  const portfolioDir = path.join(directory, MAIN_ID)
  await mkdir(portfolioDir, { recursive: true })
  for (const name of [DATABASE_NAME, `${DATABASE_NAME}-journal`, `${DATABASE_NAME}-wal`, `${DATABASE_NAME}-shm`, JSON_NAME, SCREENSHOTS]) {
    await moveEntry(path.join(directory, name), path.join(portfolioDir, name))
  }
  const nameFile = path.join(portfolioDir, NAME_FILE)
  if (!(await fileExists(nameFile))) {
    await writeFile(nameFile, `${MAIN_NAME}\n`, "utf8")
  }
}

async function rememberOpenPortfolio(directory, id) {
  await writeFile(path.join(directory, OPEN_FILE), `${id}\n`, "utf8")
}

async function rememberedPortfolio(directory, list) {
  try {
    const text = (await readFile(path.join(directory, OPEN_FILE), "utf8")).trim()
    if (PORTFOLIO_ID.test(text) && list.some((item) => item.id === text)) return text
  } catch (error) {
    if (!error || error.code !== "ENOENT") throw error
  }
  return ""
}

function portfolioApi(directory, options, holder) {
  async function become(item, opened) {
    const previous = holder.journal
    holder.journal = opened
    holder.current = { id: item.id, name: item.name }
    await previous.close()
    await rememberOpenPortfolio(directory, item.id)
  }

  return {
    currentPortfolio() {
      return { id: holder.current.id, name: holder.current.name }
    },

    listPortfolios() {
      return readPortfolios(directory)
    },

    async usePortfolio(id) {
      if (typeof id !== "string" || !PORTFOLIO_ID.test(id)) {
        throw new JournalError("That portfolio is not in this folder.")
      }
      if (id === holder.current.id) return
      const found = (await readPortfolios(directory)).find((item) => item.id === id)
      if (!found) throw new JournalError("That portfolio is not in this folder.")
      const opened = await openJournal(path.join(directory, id), options)
      await become(found, opened)
    },

    async addPortfolio(name) {
      const clean = requirePortfolioName(name)
      requireFreshName(await readPortfolios(directory), clean)
      const id = randomUUID()
      const portfolioDir = path.join(directory, id)
      await mkdir(portfolioDir)
      let opened
      try {
        await writeFile(path.join(portfolioDir, NAME_FILE), `${clean}\n`, "utf8")
        opened = await openJournal(portfolioDir, options)
      } catch (error) {
        if (opened) await opened.close()
        await rm(portfolioDir, { recursive: true, force: true })
        throw error
      }
      await become({ id, name: clean }, opened)
    },

    async renamePortfolio(name) {
      const clean = requirePortfolioName(name)
      const id = holder.current.id
      requireFreshName(await readPortfolios(directory), clean, id)
      if (clean === holder.current.name) return
      await writeFile(path.join(directory, id, NAME_FILE), `${clean}\n`, "utf8")
      holder.current = { id, name: clean }
    },

    async removePortfolio() {
      const list = await readPortfolios(directory)
      if (list.length < 2) throw new JournalError("The only portfolio stays.")
      const next = list.find((item) => item.id !== holder.current.id)
      const removing = holder.current.id
      const opened = await openJournal(path.join(directory, next.id), options)
      await become(next, opened)
      await rm(path.join(directory, removing), { recursive: true, force: true })
    },

    saveTrade: (input) => holder.journal.saveTrade(input),
    updateTrade: (id, input) => holder.journal.updateTrade(id, input),
    deleteTrade: (id) => holder.journal.deleteTrade(id),
    listTrades: (day) => holder.journal.listTrades(day),
    keepPicture: (bytes, previous) => holder.journal.keepPicture(bytes, previous),
    setTradePicture: (id, bytes) => holder.journal.setTradePicture(id, bytes),
    discardPicture: (name) => holder.journal.discardPicture(name),
    removePicture: (id) => holder.journal.removePicture(id),
    picturePath: (name) => holder.journal.picturePath(name),
    saveDiary: (input) => holder.journal.saveDiary(input),
    updateDiary: (day, input) => holder.journal.updateDiary(day, input),
    deleteDiary: (day) => holder.journal.deleteDiary(day),
    getDiary: (day) => holder.journal.getDiary(day),
    listDays: () => holder.journal.listDays(),
    exportTrades: (from, to) => holder.journal.exportTrades(from, to),
    close: () => holder.journal.close(),
  }
}

export async function openPortfolios(directory, options = {}) {
  await mkdir(directory, { recursive: true })
  // A journal file already in this folder becomes the portfolio named Main.
  // folder.txt and dark.txt stay in the default folder, and this folder is not renamed.
  await ensurePortfolios(directory)
  const list = await readPortfolios(directory)
  if (list.length === 0) {
    throw new JournalError("The journal file on this machine could not be read.")
  }
  const remembered = await rememberedPortfolio(directory, list)
  const chosen = list.find((item) => item.id === remembered) || list.find((item) => item.id === MAIN_ID) || list[0]
  const holder = {
    journal: await openJournal(path.join(directory, chosen.id), options),
    current: { id: chosen.id, name: chosen.name },
  }
  try {
    await rememberOpenPortfolio(directory, chosen.id)
  } catch (error) {
    await holder.journal.close()
    throw error
  }
  return portfolioApi(directory, options, holder)
}

function journalApi(db, statements, directory, now) {
  const shots = path.join(directory, SCREENSHOTS)
  let pending = Promise.resolve()

  function write(change) {
    const run = pending.then(() => {
      const undo = []
      try {
        db.exec("BEGIN IMMEDIATE")
        const value = change(undo)
        db.exec("COMMIT")
        return value
      } catch (error) {
        rollback(db)
        for (const step of undo) {
          try {
            step()
          } catch {
            // The save error is the one that matters.
          }
        }
        if (error instanceof JournalError) throw error
        console.error(error)
        throw new JournalError("The journal could not be saved on this machine.")
      }
    })
    pending = run.then(
      () => {},
      () => {},
    )
    return run
  }

  function asTrade(trade) {
    const copy = copyTrade({
      ...trade,
      direction: directionWord(trade.direction),
      result: resultWord(trade.result),
      plan: planWord(trade.plan),
    })
    copy.pictureMissing = copy.picture !== "" && !existsSync(path.join(shots, copy.picture))
    return copy
  }

  function removePictureFile(name) {
    if (typeof name !== "string" || !PICTURE_NAME.test(name)) return
    try {
      unlinkSync(path.join(shots, name))
    } catch (error) {
      if (!error || error.code !== "ENOENT") console.error(error)
    }
  }

  function pictureTaken(name) {
    if (existsSync(path.join(shots, name))) return true
    return Boolean(statements.pictureOwner.get(name))
  }

  function freshPictureName(extension) {
    const when = now()
    const month = String(when.getMonth() + 1).padStart(2, "0")
    const date = String(when.getDate()).padStart(2, "0")
    const hours = String(when.getHours()).padStart(2, "0")
    const minutes = String(when.getMinutes()).padStart(2, "0")
    const seconds = String(when.getSeconds()).padStart(2, "0")
    const stamp = `${when.getFullYear()}-${month}-${date}-${hours}${minutes}${seconds}`
    let name = `${stamp}.${extension}`
    let extra = 2
    while (pictureTaken(name)) {
      name = `${stamp}-${extra}.${extension}`
      extra += 1
    }
    return name
  }

  function writePicture(bytes, extension, undo) {
    const name = freshPictureName(extension)
    mkdirSync(shots, { recursive: true })
    const file = path.join(shots, name)
    undo.push(() => {
      try {
        unlinkSync(file)
      } catch {
        // The new file is already gone.
      }
    })
    writeFileSync(file, bytes)
    return name
  }

  return {
    async saveTrade(input) {
      const trade = tradeFrom(input, randomUUID())
      trade.entry = ""
      trade.exit = ""
      trade.whatWentWrong = ""
      await write(() => {
        if (trade.picture) {
          if (!existsSync(path.join(shots, trade.picture))) {
            throw new JournalError("The picture is missing.")
          }
          if (statements.pictureOwner.get(trade.picture)) {
            throw new JournalError("Choose a png or jpg picture.")
          }
        }
        insertTrade(statements, trade)
      })
      return asTrade(trade)
    },

    async updateTrade(id, input) {
      const trade = tradeFrom(input, id)
      await write(() => {
        const stored = statements.tradeById.get(id)
        if (!stored) {
          throw new JournalError("That trade is not in the journal.")
        }
        trade.entry = stored.entry
        trade.exit = stored.exit
        trade.whatWentWrong = stored.whatWentWrong
        trade.picture = stored.picture || ""
        const marks = markNumbers(trade)
        statements.updateTrade.run(
          trade.day,
          trade.pair,
          marks.direction,
          trade.entry,
          trade.exit,
          trade.riskPercent,
          marks.result,
          trade.feeling,
          trade.feelingNote,
          trade.whatWentWrong,
          marks.plan,
          trade.planSentence,
          id,
        )
      })
      return asTrade(trade)
    },

    async deleteTrade(id) {
      const picture = await write(() => {
        const stored = statements.tradeById.get(id)
        const info = statements.deleteTrade.run(id)
        if (Number(info.changes) === 0) {
          throw new JournalError("That trade is not in the journal.")
        }
        return stored && stored.picture ? stored.picture : ""
      })
      removePictureFile(picture)
    },

    async keepPicture(bytes, previous) {
      const extension = pictureExtension(bytes)
      const previousName = previous === undefined || previous === null || previous === "" ? "" : pictureFileName(previous)
      const created = await write((undo) => writePicture(bytes, extension, undo))
      if (previousName && previousName !== created && !statements.pictureOwner.get(previousName)) {
        removePictureFile(previousName)
      }
      return { picture: created, pictureMissing: false }
    },

    async setTradePicture(id, bytes) {
      const extension = pictureExtension(bytes)
      const previous = await write((undo) => {
        const stored = statements.tradeById.get(id)
        if (!stored) throw new JournalError("That trade is not in the journal.")
        const name = writePicture(bytes, extension, undo)
        statements.setPicture.run(name, id)
        return stored.picture || ""
      })
      if (previous) removePictureFile(previous)
      return asTrade(statements.tradeById.get(id))
    },

    async discardPicture(name) {
      const safe = pictureFileName(name)
      if (!safe) return
      await write(() => {
        if (statements.pictureOwner.get(safe)) {
          throw new JournalError("That picture is on a trade.")
        }
      })
      removePictureFile(safe)
    },

    async removePicture(id) {
      const picture = await write(() => {
        const stored = statements.tradeById.get(id)
        if (!stored) throw new JournalError("That trade is not in the journal.")
        statements.setPicture.run("", id)
        return stored.picture || ""
      })
      removePictureFile(picture)
      return asTrade(statements.tradeById.get(id))
    },

    picturePath(name) {
      let safe = ""
      try {
        safe = pictureFileName(name)
      } catch {
        throw new JournalError("The picture is missing.")
      }
      if (!safe) throw new JournalError("The picture is missing.")
      const file = path.join(shots, safe)
      if (!existsSync(file)) throw new JournalError("The picture is missing.")
      return file
    },

    async saveDiary(input) {
      const diary = diaryFrom(input)
      diary.whatWentWrong = ""
      await write(() => {
        if (statements.diaryByDay.get(diary.day)) {
          throw new JournalError("This day already has a diary.")
        }
        statements.insertDiary.run(diary.day, diary.feeling, diary.whatWentWrong)
      })
      return copyDiary(diary)
    },

    async updateDiary(day, input) {
      requireDay(day)
      const diary = diaryFrom(input)
      await write(() => {
        const stored = statements.diaryByDay.get(day)
        if (!stored) {
          throw new JournalError("That day does not have a diary.")
        }
        if (diary.day !== day && statements.diaryByDay.get(diary.day)) {
          throw new JournalError("This day already has a diary.")
        }
        diary.whatWentWrong = stored.whatWentWrong
        statements.updateDiary.run(diary.day, diary.feeling, diary.whatWentWrong, day)
      })
      return copyDiary(diary)
    },

    async deleteDiary(day) {
      requireDay(day)
      await write(() => {
        const info = statements.deleteDiary.run(day)
        if (Number(info.changes) === 0) {
          throw new JournalError("That day does not have a diary.")
        }
      })
    },

    async getDiary(day) {
      requireDay(day)
      const diary = statements.diaryByDay.get(day)
      return diary ? copyDiary(diary) : null
    },

    async listDays() {
      return statements.listDays.all().map((row) => row.day)
    },

    async listTrades(day) {
      const rows = day === undefined ? statements.listTrades.all() : statements.listTradesByDay.all(day)
      return rows.map((row) => asTrade(row))
    },

    async exportTrades(from, to) {
      const start = requireDay(from)
      const end = requireDay(to)
      if (start > end) throw new JournalError("From is after To.")
      const stored = statements.listTrades.all().map((row) => asTrade(row))
      const chosen = []
      for (let index = stored.length - 1; index >= 0; index -= 1) {
        const trade = stored[index]
        if (trade.day < start || trade.day > end) continue
        chosen.push(trade)
      }
      chosen.sort((left, right) => (left.day < right.day ? 1 : left.day > right.day ? -1 : 0))
      if (chosen.length === 0) throw new JournalError("No trades in that range.")
      return {
        name: `TradingJournal-${start}-to-${end}.xlsx`,
        bytes: workbook([EXPORT_HEADERS, ...chosen.map(exportLine)]),
      }
    },

    close() {
      const run = pending.then(() => {
        try {
          db.close()
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          if (!/not open|already closed/i.test(message)) throw error
        }
      })
      pending = run.then(
        () => {},
        () => {},
      )
      return run
    },
  }
}
