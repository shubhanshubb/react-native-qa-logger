# Changelog

All notable changes to this project will be documented in this file.

## [1.4.0] - Unreleased

### Added
- `allowRawCopy` option and **Raw cURL**: copy a request with its real credentials. Off by default; the values stay in memory and are never exported, shared with a log or persisted
- `startTimer()`, `measure()` and `useScreenTimer()`, with a **Speed** filter in the console
- `logger.getNetworkStats()`, and failed, average and slowest requests on the Network tab
- `setScreenshotProvider()` and `takeScreenshot()`: capture the app from the console and keep the image with the logs

## [1.3.0] - 2026-12-28

### Added
- `setupConsoleLogger()` shows `console.log/info/warn/error` in the debug console
- `logger.exportHar()` and **Share HAR**: open the session in Chrome DevTools, Charles or Proxyman
- `logger.exportCurl()` and **Copy all as cURL** for the whole session
- `buildFetchSnippet()` and a **fetch()** copy button on network logs
- Unhandled promise rejections are captured by `setupErrorHandlers()` (Hermes)
- Request and response headers are shown on network logs
- Swipe down to close the debug console
- A hidden debug button returns when the app is reopened, or with `showDebugButton()`
- Install prompt for AI coding tools in the README
- Automated tests (`npm test`)

### Changed
- Redesigned debug console and floating button: compact list, color-coded filters and new icons
- Long bodies can be expanded in full
- `logger.subscribe()` listeners now run just after a log is added, once per burst, instead of synchronously for every log
- `fetch` responses are returned to the app without waiting for the body to be logged

### Fixed
- Every `fetch` call was logged twice when using `setupNetworkLogger()`
- Timed-out and aborted requests were not logged
- An object used in two places was exported as `[Circular]`, losing its data
- Text and markdown QA reports left out status, headers, bodies and errors of network logs
- Lowering `maxLogs` did not trim logs already recorded
- Response headers containing `: ` were dropped for `XMLHttpRequest`
- Expanding a log whose data is `0` crashed the debug console

## [1.2.0] - 2026-09-16

### Added
- `logger.getSummary()` for quick QA session health checks
- `logger.sendLogs()` for posting logs to a backend or QA endpoint
- `logger.buildReport()` and `logger.shareReport()` for developer-ready bug reports
- Support for text, markdown, and JSON QA report formats

### Changed
- Improved export/share workflow for QA handoff and engineering collaboration
- Expanded logger API for session reporting and remote triage

## [1.1.1] - 2026-07-11

### Added
- Export logs as JSON for easier bug reporting and QA handoff
- Share/copy actions for individual logs and the full console output
- Copy any network request as a ready-to-run `curl` command
- Optional log persistence so sessions can survive app restarts during debugging

### Changed
- Expanded network logging details with request duration and response metadata
- Improved console usability for larger log volumes and long-running QA sessions

### Planned
- Redesigned debug console UI
- More "copy as" formats for network requests (`fetch()` snippet, HAR entry)
- "Copy as cURL" for the full session (batch export all network calls)
- Opt-in raw (unredacted) cURL/headers for local debugging
- Screenshot capture from inside the debug console
- Lightweight performance metrics for key screens or requests

## [1.0.6] - 2026-03-28

### Changed
- `setupNetworkLogger()` now enables universal network logging for `fetch` and `XMLHttpRequest` by default
- Added `setupAxiosLogger()` as the explicit Axios instance helper
- Kept backward compatibility for existing `setupNetworkLogger(axiosInstance)` usage

### Fixed
- Removed runtime Axios coupling by switching to type-only Axios imports
- Improved `fetch` header normalization for more request shapes
- Restored `XMLHttpRequest.setRequestHeader` correctly when disabling XHR logging

## [1.0.0] - 2026-01-15

### Added
- Initial release
- In-app debug console with bottom sheet UI
- Floating draggable debug button
- Automatic network logging for Axios
- Global error and promise rejection handling
- Color-coded log levels (info, warn, error, network)
- Expandable log items with detailed view
- Search and filter functionality
- Tab-based navigation (All, Network, Errors)
- TypeScript support with full type definitions
- Automatic environment detection (DEV/Production)
- FIFO in-memory log storage
- Sensitive header redaction
- Example app demonstrating all features
- Comprehensive documentation

### Features
- Zero native code - pure JavaScript/TypeScript
- Completely disabled in production builds
- Supports React Native 0.60+
- Axios v1.x support
- Maximum 1000 logs by default (configurable)
- Automatic request/response body truncation
- Stack trace capture for errors
- Request duration tracking
