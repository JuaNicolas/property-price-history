let hasInitialized = false;
let latestParsed = null;

function sanitizeUrl(url) {
  console.log("[PPH] sanitizeUrl →", url);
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
    const sanitized = parsed.toString();
    console.log("[PPH] sanitizeUrl ← ", sanitized);
    return sanitized;
  } catch (e) {
    console.warn("[PPH] sanitizeUrl error:", e);
    return url;
  }
}

function parsePriceText(text) {
  console.log("[PPH] parsePriceText → input length:", text?.length ?? 0);
  if (!text) {
    console.log("[PPH] parsePriceText ← null (empty input)");
    return null;
  }

  const normalized = text.replace(/\u00A0/g, " ").trim();
  const match = normalized.match(/([$€£]|USD|EUR|GBP|S\/?|R\$|CLP|COP|ARS)?\s*([0-9][0-9.,\s]{2,})/i);
  if (!match) {
    console.log("[PPH] parsePriceText ← null (no price pattern matched)");
    return null;
  }

  const currency = (match[1] || "").toUpperCase();
  let numberPart = (match[2] || "").replace(/\s+/g, "");

  const lastComma = numberPart.lastIndexOf(",");
  const lastDot = numberPart.lastIndexOf(".");

  if (lastComma > -1 && lastDot > -1) {
    if (lastComma > lastDot) {
      numberPart = numberPart.replace(/\./g, "").replace(",", ".");
    } else {
      numberPart = numberPart.replace(/,/g, "");
    }
  } else {
    const sep = lastComma > -1 ? "," : ".";
    if (sep) {
      const chunks = numberPart.split(sep);
      const looksDecimal = chunks[chunks.length - 1].length === 2;
      if (looksDecimal) {
        numberPart = chunks.slice(0, -1).join("") + "." + chunks[chunks.length - 1];
      } else {
        numberPart = chunks.join("");
      }
    }
  }

  const price = Number(numberPart);
  if (!Number.isFinite(price)) {
    console.log("[PPH] parsePriceText ← null (parsed NaN from:", numberPart, ")");
    return null;
  }

  const result = { price, currency, raw: normalized };
  console.log("[PPH] parsePriceText ←", result);
  return result;
}

function isLikelyPropertyPage() {
  const text = document.body?.innerText?.slice(0, 3000).toLowerCase() || "";
  const keywords = ["piso en venta"];
  const matched = keywords.find((k) => text.includes(k));
  console.log("[PPH] isLikelyPropertyPage ←", !!matched, matched ? `(matched: "${matched}")` : "(no keyword found)");
  return !!matched;
}

async function getDomainConfig() {
  const hostname = location.hostname.toLowerCase();
  console.log("[PPH] getDomainConfig → hostname:", hostname);
  const response = await chrome.runtime.sendMessage({ type: "GET_DOMAIN_CONFIGS" });
  if (!response?.ok) {
    console.warn("[PPH] getDomainConfig ← failed to get configs");
    return null;
  }
  const config = response.domainConfigs[hostname] || null;
  console.log("[PPH] getDomainConfig ←", config ?? "no config for this hostname");
  return config;
}

function findTextBySelector(selector) {
  console.log("[PPH] findTextBySelector → selector:", selector);
  if (!selector) {
    return "";
  }
  const el = document.querySelector(selector);
  const text = el?.textContent?.trim() || "";
  console.log("[PPH] findTextBySelector ←", el ? `"${text.slice(0, 80)}"` : "element not found");
  return text;
}

function detectPriceFromDom(customSelector) {
  const selectors = [
    customSelector,
    "[itemprop='price']",
    "meta[property='product:price:amount']",
    "[data-testid*='price']",
    "[class*='price']",
    "[id*='price']",
    ".price",
    "h2",
    "h1"
  ].filter(Boolean);

  console.log("[PPH] detectPriceFromDom → trying", selectors.length, "selectors");
  for (const selector of selectors) {
    const el = document.querySelector(selector);
    console.log("[PPH] detectPriceFromDom   selector:", selector, "→ found:", !!el);
    if (!el) {
      continue;
    }

    const text = el.getAttribute("content") || el.textContent || "";
    const parsed = parsePriceText(text);
    if (parsed && parsed.price > 1000) {
      console.log("[PPH] detectPriceFromDom ← match via selector:", selector, parsed);
      return { ...parsed, source: `selector:${selector}` };
    }
  }

  console.log("[PPH] detectPriceFromDom   no selector matched, trying full page text fallback");
  const fallbackText = document.body?.innerText?.slice(0, 8000) || "";
  const parsed = parsePriceText(fallbackText);
  if (parsed && parsed.price > 1000) {
    console.log("[PPH] detectPriceFromDom ← match via page-text fallback:", parsed);
    return { ...parsed, source: "page-text" };
  }

  console.warn("[PPH] detectPriceFromDom ← null (no price found)");
  return null;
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

function ensureWidget() {
  if (document.getElementById("pph-widget")) {
    console.log("[PPH] ensureWidget → widget already present");
    return;
  }
  console.log("[PPH] ensureWidget → creating widget");

  const root = document.createElement("div");
  root.id = "pph-widget";
  root.innerHTML = [
    '<button id="pph-toggle" type="button">Price History</button>',
    '<section id="pph-panel" hidden>',
    '  <header><strong>Property Price History</strong><button id="pph-close" type="button">x</button></header>',
    '  <div id="pph-current"></div>',
    '  <ol id="pph-list"></ol>',
    '</section>'
  ].join("");

  document.documentElement.appendChild(root);

  root.querySelector("#pph-toggle")?.addEventListener("click", () => {
    const panel = root.querySelector("#pph-panel");
    if (!panel) {
      return;
    }
    panel.hidden = !panel.hidden;
  });

  root.querySelector("#pph-close")?.addEventListener("click", () => {
    const panel = root.querySelector("#pph-panel");
    if (panel) {
      panel.hidden = true;
    }
  });
}

function renderHistory(item) {
  console.log("[PPH] renderHistory → entries:", item?.entries?.length ?? 0);
  ensureWidget();
  const current = document.getElementById("pph-current");
  const list = document.getElementById("pph-list");
  if (!current || !list) {
    console.warn("[PPH] renderHistory ← widget elements not found in DOM");
    return;
  }

  const entries = item?.entries || [];
  const latest = entries[entries.length - 1];
  const first = entries[0];

  if (!latest) {
    console.log("[PPH] renderHistory ← no entries, showing empty state");
    current.textContent = "No detected price yet on this page.";
    list.innerHTML = "";
    return;
  }

  const delta = latest.price - first.price;
  const trend = delta === 0 ? "No change" : delta > 0 ? "Increased" : "Dropped";
  current.textContent = `${formatMoney(latest.price, latest.currency)} | ${trend} ${formatMoney(Math.abs(delta), latest.currency)} since first capture`;

  const lastTwenty = entries.slice(-20).reverse();
  list.innerHTML = lastTwenty
    .map((entry) => {
      const date = new Date(entry.timestamp).toLocaleDateString();
      return `<li><span>${date}</span><strong>${formatMoney(entry.price, entry.currency)}</strong></li>`;
    })
    .join("");
}

async function captureAndStore() {
  console.log("[PPH] captureAndStore → url:", location.href);
  if (!isLikelyPropertyPage()) {
    console.log("[PPH] captureAndStore ← skipped (not a property page)");
    return;
  }

  const config = await getDomainConfig();
  const parsed = detectPriceFromDom(config?.priceSelector);
  if (!parsed) {
    console.warn("[PPH] captureAndStore ← skipped (no price detected)");
    return;
  }

  latestParsed = parsed;
  const title = config?.titleSelector ? findTextBySelector(config.titleSelector) : document.title;
  console.log("[PPH] captureAndStore   title:", title, "| price:", parsed.price, parsed.currency);

  const recordResponse = await chrome.runtime.sendMessage({
    type: "RECORD_PRICE",
    payload: {
      pageUrl: sanitizeUrl(location.href),
      title,
      price: parsed.price,
      raw: parsed.raw,
      currency: parsed.currency,
      source: parsed.source
    }
  });
  console.log("[PPH] captureAndStore   RECORD_PRICE response:", recordResponse);

  const history = await chrome.runtime.sendMessage({
    type: "GET_HISTORY",
    pageUrl: sanitizeUrl(location.href)
  });
  console.log("[PPH] captureAndStore   GET_HISTORY response:", history);

  if (history?.ok) {
    renderHistory(history.item);
  } else {
    console.warn("[PPH] captureAndStore ← GET_HISTORY failed");
  }
}

function observeAndRecapture() {
  console.log("[PPH] observeAndRecapture → setting up MutationObserver");
  let timeout = null;
  const observer = new MutationObserver(() => {
    if (timeout) {
      clearTimeout(timeout);
    }
    timeout = setTimeout(() => {
      captureAndStore().catch(() => {});
    }, 1200);
  });

  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    characterData: true
  });
}

if (!hasInitialized) {
  hasInitialized = true;
  console.log("[PPH] content script initializing on:", location.href);
  ensureWidget();
  captureAndStore().catch((e) => console.error("[PPH] captureAndStore error:", e));
  observeAndRecapture();
}
