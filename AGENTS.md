# Trading Journal

A local journal for one forex day trader. Trades and one diary per day stay on this machine. There is no account, no cloud, and no sharing. The app does not calculate win or loss, does not store pips or money amounts, and does not keep a library of plan rules.

## Where the journal is saved

- Windows: `%APPDATA%\TradingJournal` (`journalDirectory` in `src/journal.js`). If `APPDATA` is unset, `%USERPROFILE%\AppData\Roaming\TradingJournal`. Each portfolio is a folder in the folder Settings shows, with its own `journal.sqlite` and `screenshots`. The first portfolio is named Main. A journal already in that save folder moves into Main, and nothing already saved is deleted. The user is not asked to name Main. They can rename it later. Renaming does not move the portfolio folder.
- Settings opens from the button at the top. It shows the folder in use and can choose another. The choice is `folder.txt` in that default folder. The next launch opens the portfolios there. With no choice, the default stays. Changing the folder does not move the portfolios already saved. A folder that already has portfolios opens those. The header shows the open portfolio, lists the others, and can start a new one.
- A new portfolio needs a name. That name is unique among portfolios in the current save folder. A duplicate name is refused and nothing is created. The new portfolio starts empty. The only portfolio cannot be deleted. Delete asks once, then that portfolio's trades, diary, and screenshots are gone. The others stay.
- The app reopens the last portfolio. That choice is `open.txt` in the save folder.
- The same Settings window has a dark mode switch. On adds the class `dark` and uses the dark colors for Journal and History. The choice is `dark.txt` in the default folder, with the text `on`. The next launch reads that file and opens dark. Off removes the file and keeps the light page. Dark mode is one setting for the whole app. The journal file is not changed.
- `JOURNAL_DIR` overrides the directory. Tests use that.
- Other platforms: `~/.local/share/trading-journal`.
- The database file name is `journal.sqlite`, inside the open portfolio's folder. An older `journal.json` beside it is copied in once, the first time the SQLite file is created. Later edits are not written back to the JSON file.
- A trade's picture is a file in the `screenshots` folder next to that portfolio's `journal.sqlite`. The database stores that file name only.
- A failed save must leave the rows already stored as they are. SQLite uses `journal_mode` `DELETE` so a save can write its rollback file beside the database.

## What a trade and a diary are

A trade: pair, direction (long or short), risk percent (typed, never calculated), result (win, loss, or break even), one feeling (calm, anxious, revenge, FOMO, or distracted), a feeling note, and followed or broke plus a sentence. The feeling note and the sentence can be left empty. Farsi typed in those boxes is written from right to left. A trade can also hold one png or jpg. The file is copied into `screenshots` when they add it. The saved name is the date and time, such as `2026-12-10-165230.png`. A new picture replaces the old one and deletes the old file. The screen can ask the machine to open that file. History puts Open picture on the row of a trade that has one. It does not draw the picture. If the file is missing, say the picture is missing. Remove picture deletes the file and keeps the trade. Deleting the trade deletes its picture file. A diary is one per day: the same feelings, and no picture. Edit changes a saved trade or diary. Delete removes that trade or that diary for good. There is no trash and no undo. Deleting a diary leaves that day's trades. Rows already stored can still hold an entry, an exit, and what went wrong. New saves do not collect those, and an edit does not replace a value already stored. History can still show them. The Journal screen does not. The closed lists and their labels live in `src/words.js`. The database stores direction as 0 for long and 1 for short, result as 0 for break even, 1 for win, and 2 for loss, and plan as 1 for followed and 0 for broke. Opening the journal converts older text in those columns to those integers. The screen still shows the words.

## How the code is split

- `src/journal.js` opens the database, checks a trade or diary before it is stored, and saves, updates, deletes, and lists. It is the only module that talks to SQLite (`node:sqlite`). Public surface: `JournalError`, `journalDirectory`, `journalFolder`, `rememberJournalFolder`, `darkMode`, `rememberDarkMode`, `openJournal`, `openPortfolios`. `openJournal` opens one portfolio folder. `openPortfolios` opens the save folder. It returns the same journal methods for the open portfolio, plus `currentPortfolio`, `listPortfolios`, `usePortfolio`, `addPortfolio`, `renamePortfolio`, and `removePortfolio`. The journal methods are `saveTrade`, `updateTrade`, `deleteTrade`, `listTrades`, `keepPicture`, `setTradePicture`, `discardPicture`, `removePicture`, `picturePath`, `saveDiary`, `updateDiary`, `deleteDiary`, `getDiary`, `listDays`, `exportTrades`, and `close`. `exportTrades` checks an inclusive From and To. From after To, or a range with no trades, throws and writes nothing. Otherwise it returns the Excel file name and bytes. `src/sheet.js` only builds that file. Put new checks here, not in the screen. Journal, History, the count, the win rate, plan followed, and Export read the open portfolio only.
- `src/history.js` is `historyTrades`, `historyPage`, and `historyNumbers`. `historyTrades` filters an already-loaded list. Search matches pair, what went wrong, the feeling note, and the plan sentence. Filters are followed or broke, and feeling. Newest stored trade comes first. Do not change that search or those filters unless the task says so. `historyPage` groups that filtered list under one YYYY-MM-DD heading per day, newest day in that list first, and keeps every trade from a day on the same page. A day with nothing in the list is skipped. A page is 14 of those days. Previous and Next are hidden when that list fits on one page or is empty. `historyNumbers` summarizes the full filtered list, not the page on screen: the count, the win rate, and plan followed. Both rates are percents of every trade in the list. The win rate is wins divided by that count. The break-even count sits beside it. Plan followed is how many of those trades were followed, divided by that count. The screen shows those lines. It does not decide a trade's result. Diary text stays on the Journal tab. History has one Export button. The panel asks for From and To. A save dialog then suggests `TradingJournal-YYYY-MM-DD-to-YYYY-MM-DD.xlsx`, and the trader picks the folder. Cancel writes nothing. The file lists every trade in that range, newest day first. Search, the plan filter, the feeling filter, and the page on screen do not limit it. The columns are day, pair, direction, risk percent, result, feeling, feeling note, plan, and plan sentence. Direction, result, feeling, and plan are the words on screen. Entry, exit, what went wrong, and the picture stay out.
- `src/words.js` holds `FEELINGS`, `RESULTS`, `DIRECTIONS`, `PLANS`, and `LABELS`.
- `src/main.js` is the Electron process. One instance. It opens the journal, registers IPC handlers, and shows one window. The window uses a preload script, `contextIsolation`, and no `nodeIntegration`. The screen cannot open new windows or navigate away.
- `src/preload.cjs` is the bridge the page calls. It is CommonJS because Electron loads it as the preload.
- `src/renderer.js` and `src/index.html` are the one screen. The screen shows the journal and sends what the trader typed. It does not decide whether a save is valid.
- `src/smoke.js` runs only when `JOURNAL_SMOKE=1`.
- `script/package-windows.mjs` builds the portable Windows zip.
- `test/` holds `node:test` files. A test that opens a journal must call `close()` before it deletes the directory, or Windows leaves the SQLite file locked.

## Commands

From the repo root, after Node.js is installed:

- `npm install`
- `npm start` launches Electron
- `npm test` runs `node --test`
- `npm run dist:win` builds `release/TradingJournal-<version>-win-x64.zip` on the machine it runs on. The published zip is built by GitHub Actions on `windows-latest`, not by a Linux run of that script.

## The Windows zip

Portable means unzip and run. No Node install and no setup wizard. The user download is `TradingJournal-<version>-win-x64.zip` from GitHub Releases. Inside the `TradingJournal` folder: `TradingJournal.exe` and `START.txt`. The journal data is not inside the zip. It stays in `%APPDATA%\TradingJournal`, one folder per portfolio. Publishing: a merge to `main` runs `.github/workflows/windows-portable.yml`. That run builds the zip on Windows, creates the next patch tag (`v1.0.1`, then `v1.0.2`), and publishes that GitHub Release as Latest. The same run creates the tag and the release. A tag push from that run does not start a second build. The workflow does not retag or replace `v1.0.0`. A merge bumps only the patch of the highest `vX.Y.Z` tag, so it does not create a minor version such as `v1.1.0`. It writes that patch version into the zip it builds and does not commit the version back to `main`. The workflow has no path filter, so every merge to `main` publishes a patch. A re-run of a commit that already has a patch tag reuses that tag. A pull request builds the zip and uploads it as an artifact, without publishing a release. A tag a person pushes, other than `v1.0.0`, still builds the zip and attaches it to that tag.

## When you change the journal

- Run `npm test` before you claim a code change works.
- Leave the SQLite tables, History search, and History filters as they are unless the task asks you to change them.
- Leave the Windows journal path as it is unless the task asks you to change it.
- Match the writing already in the files: short functions, plain words, no new framework, no new database library.
- Do not add accounts, cloud sync, pips, money amounts, or a stored list of plan rules.
