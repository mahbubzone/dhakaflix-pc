# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.5.5] - 2026-12-02

### Changed

- Replaced the app icon with a glass charcoal tile, an off-white broken ring, and a play glyph centred on the tile by optical weight, all generated from the design tokens.
- Rewrote the README around the 0.5 interface, the SQL-backed catalogue filters, OTA updates, user-data locations, and the release process.

## [0.5.3] - 2026-12-02

### Added

- Phase 1 design proposal defining the premium dark visual system, icon family, navigation, glass rules, interaction states, Home layout, and accessibility requirements.
- Colour-only design tokens for the layered charcoal palette, typography scale, spacing, radii, motion, elevation and icon sizes.
- Shared button, input, card, badge, dialog, toast and skeleton base classes, plus one inline Lucide-style icon set with no new dependency.
- Unit tests for shared Home rail deduplication.
- Frosted-glass tokens and reusable glass surfaces for navigation, search and dialogs.
- Evidence-based Picked for You and thematic editorial rails built from cached library metadata.
- Unit tests for HTTP error handling, scan sweep safety and migration replay.
- `db:getGenres` IPC channel and a SQL-backed genre list for the catalogue filter bar.
- Rating sort option for catalogue queries.

### Changed

- Applied the new palette and shared classes across navigation, Home, catalogue grids, detail, search, settings, dialogs and notifications.
- Reordered Home rails to Hero → Continue Watching → Trending → Recently Added → Picked for You → Editorial → Top Rated, with title deduplication across rails.
- Replaced red Play buttons with neutral light actions and reduced decorative red accents to brand, progress, status and notifications.
- Replaced the navigation underline with a rounded translucent selected surface.
- Gave More Info a stable viewport-constrained footprint with internal scrolling, so metadata loading cannot resize it.
- Matched Watchlist filter geometry to Movies and Series through shared rules.
- Genre, quality and audio filters now run in SQL like year and rating, so totals and paging match the database.
- Compact fixed glass navigation, a hero sized to share the first screen with Continue Watching, and denser Home rail spacing.
- Home rails target 20 curated titles, Trending is split into movies and series, and category shelves are gone from Home.
- More Info is a single scroll view for movies and series, with a 16:9 Cinemeta backdrop, content-sized panel and inline muted trailer.
- Glass surfaces extended to buttons, filters, cards, settings controls and the search dialog.

### Fixed

- Removed emoji and text glyph icons from the renderer in favour of one outline icon family.
- Prevented invalid border shorthand tokens: colour tokens hold colours only, with width and style composed at use sites.
- Corrected search input padding after shared-class wiring and restored component-specific card and icon-button geometry.
- Fixed Escape double-navigation from More Info and removed synthetic editorial routes that opened empty categories.
- Capped Picked for You and editorial rails and stopped loading skeletons from collapsing after metadata resolves.
- Prevented stacked backdrop blur when overlays nest.
- Rejected non-OK HTTP responses so directory error pages are not parsed as empty listings, while retrying 408 and 429.
- Skipped the stale-title sweep when any directory fails or a populated listing becomes empty, preventing cascade loss of progress, watchlist entries and favorites.
- Committed directory mtime watermarks only after a completed scan, so a cancelled scan cannot hide newly discovered titles.
- Made migrations transactional and the v2 `logo_url` column addition idempotent.
- Movies genre filter returned the wrong totals and could auto-load pages; counts and paging now come from the database.
- Continue Watching tiles lost their captions or kept an edge fade; captions stay inside the viewport now.
- Search dialog filter text rendered white on white.
- Packaged app ships the Electron-compatible `better-sqlite3` binary, with `npmRebuild: false` in the builder config.
- Included unfinished episode progress in Continue Watching, resuming the exact episode instead of the series folder, and cleared all unfinished rows when removing a title from the rail.
- Replaced Home genre rails with a Hidden Gems collection that excludes trending titles and the loaded Top Rated rail, and removed the misleading Recently Added and Top Rated See All controls.
- Based Picked for You on real watch history instead of unfinished rows only, and showed readable episode names instead of release filenames.
- Bounded IPC arguments and limited every IPC channel, including window events, to the app's own frame.
- Limited production main-frame navigation to the exact app document instead of any `file:` URL.
- Restricted external playback to configured source hosts, and blocked non-http(s) external links and foreign main-frame navigation.
- Corrected architecture, database, security and IPC documentation to match the implementation.
- Trapped focus inside dialogs and restored it to the trigger on close, including nested dialogs.
- Added matching page titles to catalogue and watchlist views, and reduced navigation blur to the specified 16px.
- Fixed the last three lint errors in the updater test and crawler parser.
- Fixed an IPC validation regression that made Movies and Series show no titles when optional filters were absent.

## [0.4.6] - 2026-11-28

### Changed

- Restored the application to the `v0.4.5` codebase after the 0.5.x redesign.
- Bumped the version to `0.4.6` so GitHub Releases serves this build as the latest OTA feed.
