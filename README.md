# Trading Journal

A local journal for one forex day trader. Trades and a diary stay on this machine. There is no account, no cloud, and no sharing.

## Open it on Windows

Download the zip named `TradingJournal-<version>-win-x64.zip` from the [latest release](https://github.com/vrmfariborz/Trading-Journal/releases/latest). Unzip it. Open the `TradingJournal` folder and double-click `TradingJournal.exe`.

That is the whole install. Node.js is not required, and there is no setup wizard. Windows may ask you to confirm that you trust the program the first time it opens.

## Where it is saved

On Windows the journal is saved in `%APPDATA%\TradingJournal`. The app does not upload it. Each portfolio is its own folder there, with its own trades, diary, and pictures. The header shows the open portfolio, lists the others, and can start a new one. A new portfolio starts empty and needs a name that is not already used. The one already on this machine opens as Main. You are not asked to name it, and you can rename it later. Renaming leaves its folder where it is. You cannot delete the only portfolio. Delete asks once, then that portfolio is gone and the others stay. The app opens the last portfolio you had open.

Settings, at the top of the window, opens a small window. It shows the folder where the portfolios are saved, and it can choose a different folder. The app remembers that folder and opens it the next time it starts. If you do not choose one, it keeps the folder above. It does not move the portfolios already saved. If the folder you choose already has portfolios, those open. The same window has a dark mode switch. Turning it on makes Journal and History dark. The app remembers that and uses it the next time it opens. Off keeps this light page. Dark mode is one setting for the whole app.

If a portfolio folder already has a `journal.json` from an older version, the app copies those trades and diaries into `journal.sqlite` the first time it opens. After that it only reads and writes the SQLite file. The old `journal.json` stays where it is, and later edits are not written back to it.

## What you can record

A trade has a pair, long or short, the risk percent you type, a result (win, loss, or break even), a feeling (calm, anxious, revenge, FOMO, or distracted), a feeling note, and followed or broke plus a sentence. The feeling note and the sentence can be left empty. Farsi typed in those boxes is written from right to left. The result is the one you choose. The app does not calculate it, and it does not keep pips, money amounts, or a library of plan rules.

A trade can hold one png or jpg. Choose a file or paste a screenshot while you add or edit that trade. The picture is copied into a screenshots folder next to that portfolio's journal, under a name like `2026-12-10-165230.png`. A new picture replaces the old one. Open picture asks Windows to open the file. On History that button is on the row, so the trade does not have to be open for editing. The button is there when the trade has a picture. The journal does not draw it. If the file is missing, it says the picture is missing. Remove picture deletes the file and keeps the trade. Deleting the trade deletes its picture too. A diary has no picture.

A diary is one per day you pick. It has the same five feelings.

A trade or diary saved by an older version can still hold an entry, an exit, and a note for what went wrong. Those stay in the file. History can still show an entry, an exit, and what went wrong on an older trade.

You can edit a trade or a diary after saving it. Delete removes that trade or that diary. There is no trash and no undo. Deleting a diary leaves that day's trades.

## Work on the journal

Install the long-term support version of Node.js from [nodejs.org](https://nodejs.org) if it is not already installed. Then, in this folder:

```
npm install
npm start
```

On Windows, `start-journal.bat` does those same steps.

## Publish a Windows build

A merge to `main` publishes the next patch release. The workflow `.github/workflows/windows-portable.yml` runs on Windows x64, builds `TradingJournal-<version>-win-x64.zip`, tags the next patch (`v1.0.1`, then `v1.0.2`), and attaches that zip to a GitHub Release marked Latest. The published `v1.0.0` zip stays as it is. A merge does not create a minor version such as `v1.1.0`. The same workflow builds the zip on a pull request and uploads it as a workflow artifact, without publishing a release.
