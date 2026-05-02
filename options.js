async function getDomainConfigs() {
  console.log("[PPH:opts] getDomainConfigs →");
  const response = await chrome.runtime.sendMessage({ type: "GET_DOMAIN_CONFIGS" });
  const configs = response?.domainConfigs || {};
  console.log("[PPH:opts] getDomainConfigs ← hosts:", Object.keys(configs));
  return configs;
}

async function setDomainConfig(hostname, config) {
  const response = await chrome.runtime.sendMessage({
    type: "SET_DOMAIN_CONFIG",
    hostname,
    config
  });
  return response;
}

async function deleteDomainConfig(hostname) {
  const response = await chrome.runtime.sendMessage({
    type: "DELETE_DOMAIN_CONFIG",
    hostname
  });
  return response;
}

function normalizeHostname(hostname) {
  const normalized = hostname
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*/, "");
  return normalized;
}

async function guessActiveHostname() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = tabs[0]?.url || "";
  if (!url) {
    return "";
  }

  try {
    return new URL(url).hostname;
  } catch {
    console.warn("[PPH:opts] guessActiveHostname ← failed to parse URL:", url);
    return "";
  }
}

function renderConfigs(configs) {
  const list = document.getElementById("config-list");
  if (!list) {
    console.warn("[PPH:opts] renderConfigs ← config-list element not found");
    return;
  }

  const hostnames = Object.keys(configs).sort();
  if (hostnames.length === 0) {
    list.innerHTML = "<li>No saved host configurations yet.</li>";
    return;
  }

  list.innerHTML = hostnames
    .map((hostname) => {
      const cfg = configs[hostname] || {};
      return [
        "<li>",
        `  <div><strong>${hostname}</strong><br/>price: <code>${cfg.priceSelector || "-"}</code><br/>title: <code>${cfg.titleSelector || "-"}</code></div>`,
        `  <button class=\"remove\" data-host=\"${hostname}\" type=\"button\">Delete</button>`,
        "</li>"
      ].join("");
    })
    .join("");

  for (const button of list.querySelectorAll("button.remove")) {
    button.addEventListener("click", async () => {
      const hostname = button.getAttribute("data-host") || "";
      if (!hostname) {
        return;
      }

      await deleteDomainConfig(hostname);
      const updated = await getDomainConfigs();
      renderConfigs(updated);
    });
  }
}

document.getElementById("config-form")?.addEventListener("submit", async (event) => {
  event.preventDefault();

  const hostnameInput = document.getElementById("hostname");
  const priceSelectorInput = document.getElementById("price-selector");
  const titleSelectorInput = document.getElementById("title-selector");

  const hostname = normalizeHostname(hostnameInput?.value || "");
  const priceSelector = (priceSelectorInput?.value || "").trim();
  const titleSelector = (titleSelectorInput?.value || "").trim();

  if (!hostname || !priceSelector) {
    console.warn("[PPH:opts] config-form ← validation failed: missing hostname or priceSelector");
    alert("Hostname and price selector are required.");
    return;
  }

  await setDomainConfig(hostname, { priceSelector, titleSelector });
  const updated = await getDomainConfigs();
  renderConfigs(updated);

  if (priceSelectorInput) {
    priceSelectorInput.value = "";
  }
  if (titleSelectorInput) {
    titleSelectorInput.value = "";
  }
});

(async function init() {
  const hostnameInput = document.getElementById("hostname");
  if (hostnameInput && !hostnameInput.value) {
    hostnameInput.value = await guessActiveHostname();
  }

  const configs = await getDomainConfigs();
  renderConfigs(configs);
})();
