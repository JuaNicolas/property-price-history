const STORAGE_KEY = "priceHistory";

function sanitizeUrl(url) {
  try {
    const parsed = new URL(url);
    parsed.hash = "";

    const keepParams = new URLSearchParams();
    const allowed = ["id", "listingId", "propertyId", "ref"];
    for (const [key, value] of parsed.searchParams.entries()) {
      if (allowed.some((k) => key.toLowerCase().includes(k.toLowerCase()))) {
        keepParams.append(key, value);
      }
    }

    parsed.search = keepParams.toString();
    return parsed.toString();
  } catch (e) {
    console.warn("[PPH:bg] sanitizeUrl error:", e);
    return url;
  }
}

function ensureShape(record) {
  return {
    pageUrl: record?.pageUrl || "",
    title: record?.title || "",
    firstSeen: record?.firstSeen || Date.now(),
    lastSeen: record?.lastSeen || Date.now(),
    entries: Array.isArray(record?.entries) ? record.entries : []
  };
}

async function getHistory() {
  const data = await chrome.storage.local.get(STORAGE_KEY);
  return data[STORAGE_KEY] || {};
}

async function setHistory(history) {
  await chrome.storage.local.set({ [STORAGE_KEY]: history });
}

function shouldAppend(lastEntry, nextEntry) {
  if (!lastEntry) {
    return true;
  }

  const twelveHours = 12 * 60 * 60 * 1000;
  const closeInTime = nextEntry.timestamp - lastEntry.timestamp < twelveHours;
  const samePrice = lastEntry.price === nextEntry.price;

  return !(closeInTime && samePrice);
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const run = async () => {
    if (message?.type === "RECORD_PRICE") {
      const payload = message.payload || {};
      const key = sanitizeUrl(payload.pageUrl || "");

      if (!key || !Number.isFinite(payload.price)) {
        console.warn("[PPH:bg] RECORD_PRICE ← invalid payload", { key, price: payload.price });
        sendResponse({ ok: false, reason: "invalid-payload" });
        return;
      }
      const history = await getHistory();
      const current = ensureShape(history[key]);
      const now = Date.now();

      const nextEntry = {
        timestamp: now,
        price: payload.price,
        raw: payload.raw || "",
        currency: payload.currency || "",
        source: payload.source || "unknown"
      };

      const lastEntry = current.entries[current.entries.length - 1];
      if (shouldAppend(lastEntry, nextEntry)) {
        current.entries.push(nextEntry);
      }

      current.pageUrl = payload.pageUrl || current.pageUrl;
      current.title = payload.title || current.title;
      current.lastSeen = now;

      if (!current.firstSeen) {
        current.firstSeen = now;
      }

      current.entries = current.entries.slice(-500);
      history[key] = current;
      await setHistory(history);

      const recordResp = { ok: true, key, count: current.entries.length, latest: current.entries[current.entries.length - 1] };
      sendResponse(recordResp);
      return;
    }

    if (message?.type === "GET_HISTORY") {
      const key = sanitizeUrl(message.pageUrl || "");
      const history = await getHistory();
      const item = history[key] || null;
      sendResponse({ ok: true, key, item });
      return;
    }

    if (message?.type === "GET_ALL_HISTORY") {
      const history = await getHistory();
      sendResponse({ ok: true, history });
      return;
    }

    if (message?.type === "CLEAR_CURRENT") {
      const key = sanitizeUrl(message.pageUrl || "");
      const history = await getHistory();
      delete history[key];
      await setHistory(history);
      sendResponse({ ok: true, key });
      return;
    }

    if (message?.type === "SET_DOMAIN_CONFIG") {
      const hostname = (message.hostname || "").trim().toLowerCase();
      const config = message.config || {};
      if (!hostname) {
        console.warn("[PPH:bg] SET_DOMAIN_CONFIG ← missing hostname");
        sendResponse({ ok: false, reason: "missing-hostname" });
        return;
      }

      const data = await chrome.storage.local.get("domainConfigs");
      const domainConfigs = data.domainConfigs || {};
      domainConfigs[hostname] = {
        priceSelector: (config.priceSelector || "").trim(),
        titleSelector: (config.titleSelector || "").trim()
      };
      await chrome.storage.local.set({ domainConfigs });
      sendResponse({ ok: true, domainConfigs });
      return;
    }

    if (message?.type === "GET_DOMAIN_CONFIGS") {
      const data = await chrome.storage.local.get("domainConfigs");
      const domainConfigs = data.domainConfigs || {};
      sendResponse({ ok: true, domainConfigs });
      return;
    }

    if (message?.type === "DELETE_DOMAIN_CONFIG") {
      const hostname = (message.hostname || "").trim().toLowerCase();
      const data = await chrome.storage.local.get("domainConfigs");
      const domainConfigs = data.domainConfigs || {};
      delete domainConfigs[hostname];
      await chrome.storage.local.set({ domainConfigs });
      sendResponse({ ok: true, domainConfigs });
      return;
    }

    console.warn("[PPH:bg] unknown message type:", message?.type);
    sendResponse({ ok: false, reason: "unknown-message" });
  };

  run().catch((error) => {
    console.error("[PPH:bg] unhandled error:", error);
    sendResponse({ ok: false, reason: String(error) });
  });

  return true;
});
