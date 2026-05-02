# Property Price History Tracker

Chrome extension for tracking real-estate listing prices over time while you browse property pages.

It detects a listing price on the page, stores snapshots locally in the browser, and lets you review the price history from an on-page widget or the extension popup.

## Features

- Detects listing prices directly from the page DOM.
- Stores price snapshots in `chrome.storage.local`.
- Shows an on-page floating widget with recent price history.
- Includes a popup with the current page summary and saved entries.
- Lets you clear the current page history or export all saved history as JSON.
- Supports per-domain CSS selectors when a site needs custom configuration.

## How It Works

1. The content script runs on listing pages.
2. It tries to find a price in the DOM.
3. The background service worker saves the detected value using the page URL as the key.
4. The widget and popup read the stored data and display the history.

## Project Structure

- `manifest.json`: Chrome Extension Manifest V3 configuration.
- `background.js`: Storage, deduplication, and message handling.
- `content.js`: Price detection, page capture, and in-page widget behavior.
- `content.css`: Widget styling.
- `popup.html`, `popup.js`, `popup.css`: Extension popup UI.
- `options.html`, `options.js`, `options.css`: Domain-specific selector configuration.

## Installation

1. Open Chrome.
2. Go to `chrome://extensions`.
3. Enable **Developer mode**.
4. Click **Load unpacked**.
5. Select this project folder.

## Usage

1. Open a property listing page.
2. Wait for the extension to detect the listing price.
3. Use the floating **Price History** button on the page to open the widget.
4. Click the extension icon to open the popup.
5. From the popup you can:
6. Refresh the current page history.
7. Clear the current page history.
8. Copy all saved history as JSON.
9. Open the options page to configure selectors for a specific website.

## Configure a Site

If the extension does not detect the price on a specific website, configure a custom selector.

1. Open the extension popup.
2. Click **Configure site selectors**.
3. Add the hostname, for example `example-realestate.com`.
4. Add a CSS selector for the price element, for example `.listing-price`.
5. Optionally add a selector for the title element, for example `h1`.
6. Save the configuration.
7. Reload the page and test again.

## Debugging

Useful places to inspect the extension:

1. Page console: open DevTools on the property page to inspect content-script logs.
2. Popup console: right-click the popup and choose **Inspect**.
3. Service worker console: go to `chrome://extensions`, open the extension details, and inspect the service worker.

To inspect saved data in the service worker console:

```javascript
chrome.storage.local.get(null).then(console.log)
```

## Notes

- Data is stored locally in the current Chrome profile.
- No backend or remote API is used.
- Detection is heuristic by default and may require per-site selectors.
- Currency parsing currently focuses on USD and EUR formats.

## GitHub Repository Description

Chrome extension that tracks property listing price history directly in the browser using local storage.
