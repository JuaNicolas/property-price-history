let hasInitialized = false;
let latestParsed = null;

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
    console.warn("[PPH] sanitizeUrl error:", e);
    return url;
  }
}

function parsePriceText(text) {
  if (!text) {
    return null;
  }

  function normalizeCurrencyToken(token) {
    const value = (token || "").trim().toUpperCase();
    const map = {
      "$": "USD",
      "€": "EUR",
      USD: "USD",
      EUR: "EUR"
    };
    return map[value] || value;
  }

  const normalized = text.replace(/\u00A0/g, " ").trim();
  const match = normalized.match(
    /(?:([$€]|USD|EUR)\s*)?([0-9][0-9.,\s]{2,})(?:\s*([$€]|USD|EUR))?/i,
  );
  if (!match) {
    return null;
  }

  const currency = normalizeCurrencyToken(match[1] || match[3] || "");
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
        numberPart =
          chunks.slice(0, -1).join("") + "." + chunks[chunks.length - 1];
      } else {
        numberPart = chunks.join("");
      }
    }
  }

  const price = Number(numberPart);
  if (!Number.isFinite(price)) {
    return null;
  }

  return { price, currency, raw: normalized };
}

function isLikelyPropertyPage() {
  const text = document.body?.innerText?.slice(0, 3000).toLowerCase() || "";
  const keywords = ["piso en venta", "piso", "chalet", "adosado"];
  return keywords.some((k) => text.includes(k));
}

async function getDomainConfig() {
  const hostname = location.hostname.toLowerCase();
  const response = await chrome.runtime.sendMessage({
    type: "GET_DOMAIN_CONFIGS",
  });
  if (!response?.ok) {
    console.warn("[PPH] getDomainConfig ← failed to get configs");
    return null;
  }
  return response.domainConfigs[hostname] || null;
}

function findTextBySelector(selector) {
  if (!selector) {
    return "";
  }
  const el = document.querySelector(selector);
  return el?.textContent?.trim() || "";
}

function detectPriceFromDom(customSelector) {
  const selectors = [
    customSelector,
    "#mortgages > div.ide-box-detail.overlay-box.auction-box-detail > div > article > section > p:nth-child(1) > strong",
  ].filter(Boolean);

  for (const selector of selectors) {
    const el = document.querySelector(selector);
    if (!el) {
      continue;
    }

    const text = el.getAttribute("content") || el.textContent || "";
    const parsed = parsePriceText(text);
    if (parsed && parsed.price > 1000) {
      return { ...parsed, source: `selector:${selector}` };
    }
  }

  const fallbackText = document.body?.innerText?.slice(0, 8000) || "";
  const parsed = parsePriceText(fallbackText);
  if (parsed && parsed.price > 1000) {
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
      maximumFractionDigits: 0,
    }).format(value);
  } catch {
    return `${currency ? `${currency} ` : ""}${Math.round(value).toLocaleString()}`;
  }
}

function ensureWidget() {
  if (document.getElementById("pph-widget")) {
    return;
  }

  function setPanelOpen(panel, isOpen) {
    panel.hidden = !isOpen;
    panel.style.display = isOpen ? "block" : "none";
    panel.setAttribute("aria-hidden", String(!isOpen));
  }

  const root = document.createElement("div");
  root.id = "pph-widget";
  root.innerHTML = [
    '<button id="pph-toggle" type="button">Price History</button>',
    '<section id="pph-panel" hidden>',
    '  <header><strong>Property Price History</strong><button id="pph-close" type="button">x</button></header>',
    '  <div id="pph-current"></div>',
    '  <ol id="pph-list"></ol>',
    "</section>",
  ].join("");

  document.documentElement.appendChild(root);

  const panel = root.querySelector("#pph-panel");
  if (panel) {
    setPanelOpen(panel, false);
  }

  root.querySelector("#pph-toggle")?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    const panel = root.querySelector("#pph-panel");
    if (!panel) {
      return;
    }
    setPanelOpen(panel, panel.hidden);
  });

  root.querySelector("#pph-close")?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    const panel = root.querySelector("#pph-panel");
    if (panel) {
      setPanelOpen(panel, false);
    }
  });
}

function renderHistory(item) {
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
  if (!isLikelyPropertyPage()) {
    return;
  }

  const config = await getDomainConfig();
  const parsed = detectPriceFromDom(config?.priceSelector);
  if (!parsed) {
    console.warn("[PPH] captureAndStore ← skipped (no price detected)");
    return;
  }

  latestParsed = parsed;
  const title = config?.titleSelector
    ? findTextBySelector(config.titleSelector)
    : document.title;

  await chrome.runtime.sendMessage({
    type: "RECORD_PRICE",
    payload: {
      pageUrl: sanitizeUrl(location.href),
      title,
      price: parsed.price,
      raw: parsed.raw,
      currency: parsed.currency,
      source: parsed.source,
    },
  });
  const history = await chrome.runtime.sendMessage({
    type: "GET_HISTORY",
    pageUrl: sanitizeUrl(location.href),
  });

  if (history?.ok) {
    renderHistory(history.item);
  } else {
    console.warn("[PPH] captureAndStore ← GET_HISTORY failed");
  }
}

function observeAndRecapture() {
  let timeout = null;
  const observer = new MutationObserver(() => {
    if (timeout) {
      clearTimeout(timeout);
    }
    timeout = setTimeout(() => {
      captureAndStore().catch(() => {});
    }, 1000  * 5);
  });

  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    characterData: true,
  });
}

if (!hasInitialized) {
  hasInitialized = true;
  console.log("[PPH] content script initializing on:", location.href);
  ensureWidget();
  captureAndStore().catch((e) =>
    console.error("[PPH] captureAndStore error:", e),
  );
  observeAndRecapture();
}
