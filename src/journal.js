import { randomUUID } from "node:crypto"
import { access, mkdir, readFile, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { DIRECTIONS, FEELINGS, PLANS, RESULTS } from "./words.js"

const JSON_NAME = "journal.json"
const DATABASE_NAME = "journal.sqlite"
const IMPORTED_KEY = "json_imported"
const FEELING_SET = new Set(FEELINGS)
const RESULT_SET = new Set(RESULTS)
const DIRECTION_SET = new Set(DIRECTIONS)
const PLAN_SET = new Set(PLANS)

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

function openDatabase(file) {
  const db = new DatabaseSync(file)
  try {
    db.exec("PRAGMA busy_timeout = 5000")
    // Each save needs a rollback file in this folder. If the folder cannot take
    // that file, the save fails and the rows already stored stay as they are.
    db.exec("PRAGMA journal_mode = DELETE")
    db.exec(`
      CREATE TABLE IF NOT EXISTS trades (
        id TEXT PRIMARY KEY,
        day TEXT NOT NULL,
        pair TEXT NOT NULL,
        direction TEXT NOT NULL,
        entry TEXT NOT NULL,
        exit TEXT NOT NULL,
        riskPercent TEXT NOT NULL,
        result TEXT NOT NULL,
        feeling TEXT NOT NULL,
        feelingNote TEXT NOT NULL,
        whatWentWrong TEXT NOT NULL,
        plan TEXT NOT NULL,
        planSentence TEXT NOT NULL
      )
    `)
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
        id, day, pair, direction, entry, exit, riskPercent, result, feeling, feelingNote, whatWentWrong, plan, planSentence
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `),
    updateTrade: db.prepare(`
      UPDATE trades
      SET day = ?, pair = ?, direction = ?, entry = ?, exit = ?, riskPercent = ?, result = ?, feeling = ?, feelingNote = ?, whatWentWrong = ?, plan = ?, planSentence = ?
      WHERE id = ?
    `),
    deleteTrade: db.prepare("DELETE FROM trades WHERE id = ?"),
    tradeById: db.prepare("SELECT entry, exit, whatWentWrong FROM trades WHERE id = ?"),
    insertDiary: db.prepare("INSERT INTO diaries (day, feeling, whatWentWrong) VALUES (?, ?, ?)"),
    updateDiary: db.prepare("UPDATE diaries SET day = ?, feeling = ?, whatWentWrong = ? WHERE day = ?"),
    deleteDiary: db.prepare("DELETE FROM diaries WHERE day = ?"),
    diaryByDay: db.prepare("SELECT day, feeling, whatWentWrong FROM diaries WHERE day = ?"),
    listTrades: db.prepare(`
      SELECT id, day, pair, direction, entry, exit, riskPercent, result, feeling, feelingNote, whatWentWrong, plan, planSentence
      FROM trades
      ORDER BY rowid
    `),
    listTradesByDay: db.prepare(`
      SELECT id, day, pair, direction, entry, exit, riskPercent, result, feeling, feelingNote, whatWentWrong, plan, planSentence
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
  statements.insertTrade.run(
    trade.id,
    trade.day,
    trade.pair,
    trade.direction,
    trade.entry,
    trade.exit,
    trade.riskPercent,
    trade.result,
    trade.feeling,
    trade.feelingNote,
    trade.whatWentWrong,
    trade.plan,
    trade.planSentence,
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

export async function openJournal(directory) {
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
    return journalApi(db, statements)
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

function journalApi(db, statements) {
  let pending = Promise.resolve()

  function write(change) {
    const run = pending.then(() => {
      try {
        db.exec("BEGIN IMMEDIATE")
        const value = change()
        db.exec("COMMIT")
        return value
      } catch (error) {
        rollback(db)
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

  return {
    async saveTrade(input) {
      const trade = tradeFrom(input, randomUUID())
      trade.entry = ""
      trade.exit = ""
      trade.whatWentWrong = ""
      await write(() => {
        insertTrade(statements, trade)
      })
      return copyTrade(trade)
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
        statements.updateTrade.run(
          trade.day,
          trade.pair,
          trade.direction,
          trade.entry,
          trade.exit,
          trade.riskPercent,
          trade.result,
          trade.feeling,
          trade.feelingNote,
          trade.whatWentWrong,
          trade.plan,
          trade.planSentence,
          id,
        )
      })
      return copyTrade(trade)
    },

    async deleteTrade(id) {
      await write(() => {
        const info = statements.deleteTrade.run(id)
        if (Number(info.changes) === 0) {
          throw new JournalError("That trade is not in the journal.")
        }
      })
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
      return rows.map((row) => copyTrade(row))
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
