# Property Price History Tracker (Chrome Extension)

A lightweight Chrome extension that detects listing prices on property pages, stores snapshots over time, and shows a history panel directly on the page.

## Features

- Automatic price detection on listing-like pages.
- Per-listing history snapshots stored in `chrome.storage.local`.
- Floating in-page panel with recent entries and trend (up/down/no change).
- Popup to review current page history, clear it, or copy all saved data as JSON.
- Options page for per-domain CSS selectors when auto-detection is not accurate.

## Project Files

- `manifest.json`: Extension setup (MV3).
- `background.js`: Storage and message handlers.
- `content.js` + `content.css`: Price detection, capture, in-page widget.
- `popup.html` + `popup.js` + `popup.css`: Action popup UI.
- `options.html` + `options.js` + `options.css`: Domain selector configuration.

## Install (Developer Mode)

1. Open Chrome and go to `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select this folder.

## How To Use

1. Open a property listing page.
2. The extension attempts to detect and store the price automatically.
3. Click the in-page **Price History** button to see captured values.
4. Click the extension icon to view the popup summary for the current page.

## If Price Is Not Detected

1. Open extension popup.
2. Click **Configure site selectors**.
3. Add:
   - Hostname (for example `example-realestate.com`)
   - Price selector (for example `.listing-price`)
   - Optional title selector (for example `h1`)
4. Reload the listing page.

## Notes

- This extension stores data locally in your browser profile only.
- It does not send your browsing data to a server.
- Detection is heuristic by default; site-specific selectors improve reliability.
