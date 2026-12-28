# React Native QA Logger

![npm](https://img.shields.io/npm/v/react-native-qa-logger)
![npm downloads](https://img.shields.io/npm/dm/react-native-qa-logger)
![license](https://img.shields.io/npm/l/react-native-qa-logger)

A powerful in-app logging and debugging package for React Native, designed specifically for QA and development builds. Inspired by Loggycian for Flutter, this package provides a comprehensive logging solution with a beautiful UI for viewing logs, network requests, and errors directly inside your app.

## Screenshots

<p align="center">
  <img src="assets/debug-console.png" alt="Debug Console" width="300" />
  &nbsp;&nbsp;
  <img src="assets/debug-console-network.png" alt="Network log with export, copy, cURL and share actions" width="300" />
</p>

<p align="center">
  <em>Debug console &nbsp;·&nbsp; Network log with metadata, export, copy, cURL and share</em>
</p>

---

## Why react-native-qa-logger?

Debugging mobile apps is painful — logs are scattered across Metro, Logcat, Xcode and network inspectors.
QA teams struggle to reproduce issues. Developers lose time switching tools.

**react-native-qa-logger brings everything inside your app itself.**
One button. One console. All logs. All network calls. All errors.

---

## Features

* In-App Debug Console (Bottom Sheet UI)
* Floating Draggable Debug Button (snap-to-edge)
* Universal Network Logging for `fetch`, `XMLHttpRequest`, and Axios
* Global JS Error & Promise Rejection Capture
* Console Capture (`console.log/info/warn/error`)
* Color Coded Logs
* Expandable Log Items
* Search & Filter (All, Network, Errors)
* Export logs as JSON for bug reports & QA handoff
* Copy / Share individual logs or the full console output
* Copy requests as cURL or `fetch()`, or export the session as HAR
* Optional log persistence across app restarts
* Rich network metadata (duration, content-type, request/response size)
* Zero Production Impact (Disabled in Prod)
* Full TypeScript Support
* 100% JS – No Native Code

---

## Installation

```bash
npm install react-native-qa-logger
# or
yarn add react-native-qa-logger
```

### Install with an AI assistant

Paste this into any AI coding tool that can edit your project:

```text
Add react-native-qa-logger to this React Native app.

1. Find out which package manager the project uses and install
   react-native-qa-logger and @react-native-clipboard/clipboard with it.
   If the project has an ios folder, run pod install there.
2. In the app's entry file or root component, outside any component and before
   any network request is made, add:

   import {
     setupNetworkLogger, setupErrorHandlers, setupConsoleLogger,
     DebugButton, DebugConsole,
   } from 'react-native-qa-logger';

   setupNetworkLogger();
   setupErrorHandlers();
   setupConsoleLogger();

3. In the root component, add
   const [debugVisible, setDebugVisible] = useState(false);
   and render these last, above all other content, inside a parent view with
   flex: 1:

   <DebugButton onPress={() => setDebugVisible(true)} />
   <DebugConsole visible={debugVisible} onClose={() => setDebugVisible(false)} />

4. Do not call setupAxiosLogger: setupNetworkLogger already logs Axios, and
   using both logs each request twice.
5. If the app sends secrets in custom headers, pass their names:
   setupNetworkLogger({ sensitiveHeaders: ['x-my-token'] }).
6. Do not change anything else. The logger only runs in development builds.

Then run the type checker, rebuild the native app, and tell me which files you
changed.
```

---

## Quick Start

### Setup

```tsx
import React, { useState } from 'react';
import { SafeAreaView } from 'react-native';
import {
  logger,
  setupNetworkLogger,
  setupErrorHandlers,
  DebugButton,
  DebugConsole,
} from 'react-native-qa-logger';

setupNetworkLogger();
setupErrorHandlers();

export default function App() {
  const [visible, setVisible] = useState(false);

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <DebugButton onPress={() => setVisible(true)} />
      <DebugConsole visible={visible} onClose={() => setVisible(false)} />
    </SafeAreaView>
  );
}
```

---

## Manual Logging

```ts
logger.info('User logged in', { userId: 12 });
logger.warn('Slow API', { duration: 4800 });
logger.error('Payment failed', error);
```

---

## Network Logger

Enable logging for all app network traffic:

```ts
setupNetworkLogger({
  sensitiveHeaders: ['authorization', 'x-api-key'],
  maxBodyLength: 10000,
});
```

This already covers Axios. To log only one Axios instance, use `setupAxiosLogger` **instead** (using both logs each request twice):

```ts
import axios from 'axios';
import { setupAxiosLogger } from 'react-native-qa-logger';

const apiClient = axios.create({
  baseURL: 'https://api.example.com',
});

setupAxiosLogger(apiClient, {
  sensitiveHeaders: ['authorization'],
});
```

---

### Copy with real credentials

Copied requests have sensitive headers redacted. For local debugging you can also keep the real values, which adds a **Raw cURL** button:

```ts
setupNetworkLogger({ allowRawCopy: true });
```

The values stay in memory. They are never exported, shared with a log or persisted, but a copied raw command contains them, so don't paste it into a bug report.

---

## Performance

```tsx
import { measure, startTimer, useScreenTimer } from 'react-native-qa-logger';

const user = await measure('Load user', () => api.getUser()); // sync or async

const stop = startTimer('Checkout');
stop(); // logs and returns the milliseconds

function ProfileScreen() {
  const { data } = useProfile();
  useScreenTimer('Profile', Boolean(data)); // first render until data is shown
}
```

Timings appear under **Speed** in the console. The **Network** tab shows failed, average and slowest requests, also available from `logger.getNetworkStats()`.

---

## Screenshots

Capturing the screen needs native code, so this is optional. Install a library such as `react-native-view-shot` and connect it once:

```ts
import { captureScreen } from 'react-native-view-shot';
import { setScreenshotProvider } from 'react-native-qa-logger';

setScreenshotProvider({
  capture: () => captureScreen({ format: 'jpg', quality: 0.8 }),
});
```

A camera button appears in the console. It hides the console, captures your app and adds the image to the logs. On iOS the image opens in the share sheet. On Android, pass a `share: uri => ...` function to share the file, because React Native's own share sheet only supports text there.

Log exports contain the image's file path, not the image itself.

---

## Error Capture

```ts
setupErrorHandlers();
```

Captures:

* Global JS errors
* Unhandled promise rejections (Hermes)

---

## Console Capture

Show your app's existing `console` calls in the debug console. They still reach Metro and LogBox:

```ts
import { setupConsoleLogger } from 'react-native-qa-logger';

setupConsoleLogger(); // log, info, warn and error
setupConsoleLogger({ levels: ['warn', 'error'] }); // or only some
```

Use `restoreConsoleLogger()` to turn it off.

---

## Components

### `<DebugButton />`

Draggable floating debug button.

```tsx
<DebugButton onPress={() => setVisible(true)} />
```

Drag it onto the ✕ at the bottom of the screen to hide it. It comes back when the app is reopened from the background, or when you call:

```ts
import { showDebugButton } from 'react-native-qa-logger';

showDebugButton();
```

---

### `<DebugConsole />`

Bottom sheet debug console.

```tsx
<DebugConsole visible={visible} onClose={() => setVisible(false)} />
```

---

## Export & Share

Export the current logs as a pretty-printed JSON string — great for attaching to a bug report or handing off to QA:

```ts
const json = logger.exportLogs();        // all logs
const errorsJson = logger.exportLogs('errors'); // only errors
```

You can also inspect quick health stats without exporting everything:

```ts
const summary = logger.getSummary();
// {
//   total: 42,
//   info: 16,
//   warn: 5,
//   error: 3,
//   network: 18,
//   oldestTimestamp: 1712345678901,
//   newestTimestamp: 1712345682901,
// }

const networkOnly = logger.getSummary('network');
```

If you want to send logs to your backend for QA triage or crash reports, you can POST the exported payload directly:

```ts
const result = await logger.sendLogs({
  url: 'https://api.example.com/qa-logs',
  method: 'POST',
  filter: 'all',
  headers: {
    'x-app-version': '1.2.3',
  },
  authToken: 'your-token',
  timeoutMs: 15000,
});

if (!result.ok) {
  console.warn('Log upload failed', result.error);
}
```

The request body contains the exported log snapshot plus metadata like the timestamp and selected filter, so your backend can store or display QA sessions without needing a custom formatter.

Inside the console, tap **Export** in the header to share the visible logs via the native share sheet, or expand any log and use **Copy** / **Share** for a single entry. Expanded **network** logs also offer a **cURL** action that copies a ready-to-run `curl` command:

```ts
import { buildCurlCommand } from 'react-native-qa-logger';

// from any NetworkLogEntry
const cmd = buildCurlCommand(networkLog);
```

> Sensitive headers are redacted in the generated `curl` (shown as `[REDACTED]`), so you can safely paste it into a bug report — fill in real credentials before running.

Use **fetch()** to copy a request as JavaScript. On the **Network** tab, **Share HAR** and **Copy all as cURL** export the whole session:

```ts
import { buildFetchSnippet } from 'react-native-qa-logger';

const snippet = buildFetchSnippet(networkLog);
const har = logger.exportHar();   // opens in Chrome DevTools, Charles, Proxyman
const script = logger.exportCurl(); // one curl command per request
```

> Only sensitive **headers** are redacted. Request and response bodies and URLs are exported as they are, so check them before sharing.

You can also copy/share programmatically:

```ts
import { copyToClipboard, shareText } from 'react-native-qa-logger';

copyToClipboard(logger.exportLogs());
shareText(logger.exportLogs(), 'QA Logs');
```

> `copyToClipboard` uses the built-in `Clipboard` when your RN version still ships it, and otherwise falls back to the native Share sheet — no hard dependency is added. On RN 0.72+ you can enable clipboard copy by registering your installed clipboard once:
>
> ```ts
> import Clipboard from '@react-native-clipboard/clipboard';
> import { setClipboard } from 'react-native-qa-logger';
>
> setClipboard(Clipboard);
> ```

---

## Log Persistence

Persist logs across app restarts so long-running QA sessions and crash repros aren't lost. Provide any async storage adapter (e.g. AsyncStorage):

```ts
import AsyncStorage from '@react-native-async-storage/async-storage';
import { logger } from 'react-native-qa-logger';

logger.configure({
  persist: true,
  storage: AsyncStorage, // any { getItem, setItem, removeItem }
  persistKey: '@qa-logger/logs', // optional
});
```

Persisted logs are hydrated automatically on startup and cleared when you clear the console.

---

## Configuration

```ts
logger.configure({
  maxLogs: 500,
  persist: true,
  storage: AsyncStorage,
});
```

---

## Maintainer

**Shubhanshu Barnwal**
Open-Source Author & React Native Engineer
🌐 [https://shubhanshubb.dev](https://shubhanshubb.dev)
📧 [connect@shubhanshubb.dev](mailto:connect@shubhanshubb.dev)

For feature requests, integrations, paid support, or consulting — feel free to reach out.

---

## Roadmap

### 1.5.0: ready for QA teams

* [ ] Logging in QA release builds with `logger.configure({ enabled: true })`
* [ ] Hide secrets in request bodies, response bodies and URLs, not only headers
* [ ] One-tap bug report: tester's note, device and app details, recent logs and a screenshot
* [ ] Search inside request and response bodies, and filter by warnings, failed requests and method
* [ ] Replay a logged request from the console
* [ ] Log each request once when `setupAxiosLogger` and `setupNetworkLogger` are both used

### Later

* [ ] Screen navigation history
* [ ] WebSocket logging
* [ ] Light theme and custom colors

See the [changelog](CHANGELOG.md) for what has already shipped.

---

## License

MIT

---

> Made with ❤️ by **Shubhanshu Barnwal**
> Open-Source Author of `react-native-qa-logger`
> 🌐 [https://shubhanshubb.dev](https://shubhanshubb.dev) | 📧 [connect@shubhanshubb.dev](mailto:connect@shubhanshubb.dev)

---
