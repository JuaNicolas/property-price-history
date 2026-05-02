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
  } catch {
    return url;
  }
}

function formatMoney(value, currency) {
  if (!Number.isFinite(value)) {
    return "-";
  }

  try {
    return new Intl.NumberFormat(undefined, {
      style: currency ? "currency" : "decimal",
      currency: currency || undefined,
      maximumFractionDigits: 0
    }).format(value);
  } catch {
    return `${currency ? `${currency} ` : ""}${Math.round(value).toLocaleString()}`;
  }
}

async function getActiveTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  console.log("[PPH] getActiveTab ←", tabs[0]?.url ?? "no active tab");
  return tabs[0] || null;
}

let clearArmedUntil = 0;
let statusTimer = null;

function setStatus(message, variant = "") {
  console.log("[PPH] setStatus:", message, variant ? `(${variant})` : "");
  const el = document.getElementById("status");
  if (!el) {
    return;
  }

  el.textContent = message;
  el.className = `status${variant ? ` ${variant}` : ""}`;

  if (statusTimer) {
    clearTimeout(statusTimer);
  }

  if (!message) {
    return;
  }

  statusTimer = setTimeout(() => {
    el.textContent = "";
    el.className = "status";
  }, 3500);
}

function renderHistory(targetUrl, item) {
  console.log("[PPH] renderHistory → url:", targetUrl, "| entries:", item?.entries?.length ?? "no item");
  const summaryEl = document.getElementById("summary");
  const entriesEl = document.getElementById("entries");
  const urlEl = document.getElementById("url");

  if (!summaryEl || !entriesEl || !urlEl) {
    console.warn("[PPH] renderHistory ← popup DOM elements not found");
    return;
  }

  urlEl.textContent = targetUrl;

  if (!item || !Array.isArray(item.entries) || item.entries.length === 0) {
    console.log("[PPH] renderHistory ← no entries, showing empty state");
    summaryEl.textContent = "No data yet for this page. Open a property listing page and refresh.";
    entriesEl.innerHTML = "";
    return;
  }

  const first = item.entries[0];
  const latest = item.entries[item.entries.length - 1];
  const delta = latest.price - first.price;
  const trend = delta === 0 ? "No change" : delta > 0 ? "Increased" : "Dropped";

  summaryEl.textContent = [
    item.title || "Property",
    `Latest: ${formatMoney(latest.price, latest.currency)}`,
    `${trend}: ${formatMoney(Math.abs(delta), latest.currency)} since first record`,
    `Snapshots: ${item.entries.length}`
  ].join("\n");

  entriesEl.innerHTML = item.entries
    .slice()
    .reverse()
    .slice(0, 40)
    .map((entry) => {
      const date = new Date(entry.timestamp).toLocaleString();
      return `<li>${date} - <strong>${formatMoney(entry.price, entry.currency)}</strong></li>`;
    })
    .join("");
}

async function refreshCurrent() {
  console.log("[PPH] refreshCurrent →");
  const tab = await getActiveTab();
  const pageUrl = sanitizeUrl(tab?.url || "");

  if (!pageUrl) {
    console.warn("[PPH] refreshCurrent ← no active page URL");
    renderHistory("No active page URL", null);
    return { pageUrl: "" };
  }

  const response = await chrome.runtime.sendMessage({ type: "GET_HISTORY", pageUrl });
  console.log("[PPH] refreshCurrent ← GET_HISTORY response:", response);
  renderHistory(pageUrl, response?.item || null);

  return { pageUrl };
}

async function copyAllHistory() {
  console.log("[PPH] copyAllHistory →");
  const response = await chrome.runtime.sendMessage({ type: "GET_ALL_HISTORY" });
  console.log("[PPH] copyAllHistory ← GET_ALL_HISTORY response ok:", response?.ok, "| keys:", Object.keys(response?.history ?? {}).length);
  if (!response?.ok) {
    setStatus("Could not read history.", "error");
    return;
  }

  const text = JSON.stringify(response.history, null, 2);
  try {
    await navigator.clipboard.writeText(text);
    setStatus("Copied history JSON to clipboard.", "success");
  } catch {
    setStatus("Clipboard failed. JSON is printed in popup console.", "error");
    console.log(text);
  }
}

async function clearCurrent() {
  console.log("[PPH] clearCurrent →");
  const { pageUrl } = await refreshCurrent();
  if (!pageUrl) {
    console.warn("[PPH] clearCurrent ← aborted, no page URL");
    return;
  }

  const now = Date.now();
  if (now > clearArmedUntil) {
    clearArmedUntil = now + 4000;
    console.log("[PPH] clearCurrent ← armed, waiting for second click");
    setStatus("Click Clear again within 4s to confirm.");
    return;
  }

  clearArmedUntil = 0;
  const clearResponse = await chrome.runtime.sendMessage({ type: "CLEAR_CURRENT", pageUrl });
  console.log("[PPH] clearCurrent ← CLEAR_CURRENT response:", clearResponse);
  setStatus("Current page history cleared.", "success");
  await refreshCurrent();
}

document.getElementById("refresh")?.addEventListener("click", () => {
  refreshCurrent().catch(() => {console.log("Failed to refresh history for current page.");});
});

document.getElementById("copy")?.addEventListener("click", () => {
  copyAllHistory().catch(() => {console.log("Failed to refresh history for current page.");});
});

document.getElementById("clear")?.addEventListener("click", () => {
  clearCurrent().catch(() => {console.log("Failed to refresh history for current page.");});
});

document.getElementById("open-options")?.addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

refreshCurrent().catch(() => {});
