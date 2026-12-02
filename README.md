<div align="center">

<img src="build/icon.png" width="112" alt="DhakaFlix icon" />

# DhakaFlix PC

**Your ISP's media library, finally worth browsing.**

A Windows desktop client for BDIX / DhakaFlix media servers. A fast local catalogue,
a dark glass interface built for discovery, and playback in the player you already trust.

[![Release](https://img.shields.io/github/v/release/mahbubzone/dhakaflix-pc?style=flat-square&color=fe3047&label=release)](https://github.com/mahbubzone/dhakaflix-pc/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/mahbubzone/dhakaflix-pc/total?style=flat-square&color=f5c518)](https://github.com/mahbubzone/dhakaflix-pc/releases)
[![CI](https://img.shields.io/github/actions/workflow/status/mahbubzone/dhakaflix-pc/ci.yml?branch=main&style=flat-square&label=ci)](https://github.com/mahbubzone/dhakaflix-pc/actions/workflows/ci.yml)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-0078d4?style=flat-square)](#requirements)
[![License](https://img.shields.io/badge/license-MIT-46d369?style=flat-square)](LICENSE)

[Download](#installation) · [Features](#features) · [Usage](#usage) · [Development](#development) · [Docs](#documentation)

</div>

## Why DhakaFlix PC

ISP media servers hold tens of thousands of titles, but their web indexes were never
built for humans. DhakaFlix PC turns that catalogue into a real library: instant
search, artwork, ratings, cast, trailers, seasons, and resume-where-you-left-off
progress — all served from your own connection, with no streaming subscription.

- **Local-first.** Titles, artwork, watch progress, and metadata live in a local
  SQLite database. Nothing is uploaded.
- **Player-native.** VLC or PotPlayer opens the stream directly. No embedded codecs,
  no re-encoding, no transcoding server.
- **Private by design.** No accounts, no telemetry. The app talks only to the BDIX
  servers you add, the metadata providers, and GitHub for updates.

## Features

| | |
|---|---|
| 🎬 **Real catalogue** | Movies, series, documentaries, and award shows indexed from your ISP folders, with SQLite full-text search. |
| 🔎 **Search anywhere** | `Ctrl+K` opens a themed modal with the same year, rating, genre, quality, and audio filters as the grids. |
| 🍿 **Discovery Home** | Rotating hero built from live trending titles, Continue Watching, Trending Movies, Trending Series, and curated rails such as Hidden Gems, Critically Acclaimed, Quick Watch, and Binge-Worthy Series. Rails aim for 20 titles and there are no category shelves. |
| 🎛 **Filters that match the database** | Year, rating, genre, quality, and audio filtering plus rating sort run in SQL, so counts and paging stay correct. |
| 📖 **More Info** | One persistent-scroll panel for movies and series: 16:9 Cinemeta backdrop, metadata, genre chips, cast, episodes, and an inline muted trailer that fades in behind the artwork. |
| 📺 **Series aware** | Season switcher, episode grid, per-episode progress, and episode titles loaded from metadata. |
| ▶️ **External playback** | One click to VLC or PotPlayer, resuming from timestamps read from your own watch history. |
| 🔖 **Watchlist and favourites** | Save titles, mark favourites, and keep both in sync with the local database. |
| 🪟 **Glass shell** | Compact fixed navigation, frosted surfaces, and a consistent glass treatment on cards, filters, dialogs, and settings controls. |
| 🔄 **OTA updates** | GitHub Releases feed checks in the background, shows an in-app update banner, then installs on quit while keeping library and settings. |
| ⌨️ **Keyboard-first** | `F11`, `/`, `Ctrl+K`, `Ctrl+,`, `Escape`, `Backspace` — usable without the mouse. |
| ⚙️ **Settings** | Sources, library scanning, player detection, update channel, and About in one tabbed panel. |

## Requirements

- **Windows 10 (1903+)** or **Windows 11**, x64
- **VLC Media Player** or **PotPlayer** installed
- A connection to your ISP's BDIX network (`172.16.x.x`)

## Installation

1. Download `DhakaFlix-Setup-x.y.z.exe` from [Releases](https://github.com/mahbubzone/dhakaflix-pc/releases/latest).
2. Run the installer and choose a directory.
3. Open **Settings → Sources** and add the folder URLs your ISP provides.
4. Run a scan, then start browsing.

> **SmartScreen note:** builds are unsigned, so Windows may show a warning.
> Choose **More info → Run anyway**. The installer is produced from this repository
> by the public release workflow.

Updates arrive automatically from GitHub Releases. User data survives updates and
uninstalls because `deleteAppDataOnUninstall` is `false`.

## Usage

### Home

The hero shares the first screen with Continue Watching, so the app opens on content
instead of a full-height banner. Trending changes daily and is split into movies and
series; every other rail is drawn from titles that actually exist in your library.

### Catalogue

Movies, Series, Documentary, and Awards each open a filterable grid. Filters are
applied in SQL, so the result count, the empty state, and pagination always describe
the same query. Watchlist keeps its own view with matching filter geometry.

### More Info

The panel is a single scroll for both movies and series. The Cinemeta backdrop fills a
16:9 cover, the trailer starts muted behind it and fades in, and playback, watchlist,
and favourite actions sit below the metadata. Series show seasons and episodes in the
same view.

### Settings

| Tab | Contents |
|---|---|
| Sources | Add, test, refresh, and remove BDIX folders |
| Library | Scan start and stop, live progress per source, and library totals |
| Players | Detect VLC and PotPlayer, open the download page when missing |
| Updates | Current version, channel, check, download, install |
| About | Build information and project links |

## Keyboard shortcuts

| Key | Action |
|---|---|
| `/` · `Ctrl+K` · `Ctrl+F` | Open search |
| `F11` | Toggle fullscreen |
| `Ctrl+,` | Open Settings |
| `Escape` · `Backspace` | Back / close overlay |
| `Home` | Return to Home |

## Data and privacy

Everything is stored under `%APPDATA%\dhakaflix-pc`:

| Path | Contents |
|---|---|
| `library.db` | Catalogue, progress, watchlist, favourites, cached metadata |
| `settings.json` | Sources, player choice, update channel, window state |
| `cache/images` | Downloaded artwork |
| `logs` | Rotating application logs |

No analytics, no accounts, no cloud sync. Network calls go to your sources, Cinemeta
for metadata and trending artwork, and GitHub Releases for updates.

## Development

### Prerequisites

- Node.js 20+
- npm 10+
- Windows (the installer target)

### Setup

```bash
git clone https://github.com/mahbubzone/dhakaflix-pc.git
cd dhakaflix-pc
npm install
npm run dev
```

`npm run dev` starts Vite, the TypeScript main-process watcher, and Electron together.

### Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start the full development stack |
| `npm run build` | Typecheck, then build main, preload, and renderer |
| `npm test` | Run the unit test suite |
| `npm run test:coverage` | Unit tests with coverage |
| `npm run test:e2e` | Playwright end-to-end suite |
| `npm run lint` | ESLint over `src` |
| `npm run typecheck` | TypeScript, no emit |
| `npm run dist` | Build the Windows NSIS installer |
| `npm run publish:win` | Build and upload to GitHub Releases |
| `npm run icon` | Regenerate `build/icon.ico` and `build/icon.png` |
| `npm run check-version -- v1.2.3` | Verify a tag matches `package.json` |

### Stack

- **Electron 28** main process with `better-sqlite3` (WAL + FTS5)
- **React 18 + TypeScript** renderer, bundled by **Vite**
- **electron-updater** for GitHub Releases OTA
- **electron-builder** NSIS packaging for Windows x64
- **Cinemeta** for metadata and trending artwork, cached in SQLite
- **Jest** unit tests, **Playwright** end-to-end tests

### Project structure

```
dhakaflix-pc/
├── src/
│   ├── main/        # Electron main process, IPC, scanner, database, updater
│   ├── preload/     # Context bridge (window.api)
│   ├── renderer/    # React views, components, hooks, styles, utilities
│   └── shared/      # Types shared across processes
├── build/           # App icon and packaging assets
├── docs/            # Architecture, decisions, design, planning, screenshots
├── scripts/         # Icon, version, smoke, and release helpers
└── .github/         # CI and release workflows
```

### Releasing

Releases are cut by GitHub Actions and published straight to GitHub Releases, which
doubles as the OTA feed. Tags must match `package.json` because electron-updater
compares those versions.

```bash
npm version 0.5.5 --no-git-tag-version
git commit -am "chore: release 0.5.5"
git push origin main
git tag v0.5.5
git push origin v0.5.5
```

The release workflow runs the tests, builds the installer, and uploads
`DhakaFlix-Setup-<version>.exe`, `latest.yml`, and the block map.
`scripts/check-version.js` fails the build when the tag and `package.json` disagree.

Manual publishing needs a token with `repo` scope:

```bash
$env:GH_TOKEN = "ghp_..."
npm run publish:win
```

## Documentation

- [Architecture Overview](docs/architecture/ARCHITECTURE_OVERVIEW.md)
- [Database Schema](docs/architecture/DATABASE_SCHEMA.md)
- [IPC API Reference](docs/architecture/IPC_API.md)
- [Security Model](docs/architecture/SECURITY_MODEL.md)
- [Design Audit and Proposal](docs/design/PHASE_1_DESIGN_AUDIT_PROPOSAL.md)
- [Getting Started](docs/development/GETTING_STARTED.md)
- [Coding Standards](docs/development/CODING_STANDARDS.md)
- [Roadmap](docs/planning/ROADMAP.md)
- [Decision Log](docs/decisions/DECISION_LOG.md)
- [Changelog](CHANGELOG.md)

## Disclaimer

DhakaFlix PC is a browser and launcher for media servers on your own ISP network.
It does not host, include, or distribute any media. You are responsible for the
content you access and for complying with your ISP's terms.

## License

[MIT](LICENSE) © 2026 DhakaFlix
