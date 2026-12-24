import { bind, getSettings, setSetting } from "./settings.js";

const need = document.getElementById("needGender");
const s = await bind(document.body, (v) => (need.hidden = !!v.gender));
need.hidden = !!s.gender;

const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const siteEl = document.getElementById("site");
const siteOn = document.getElementById("siteOn");
let host = "";
try { host = new URL(tab?.url || "").hostname; } catch { /* chrome:// pages */ }
if (!host) {
  siteEl.textContent = "Not available on this page";
  siteOn.disabled = true;
} else {
  siteEl.textContent = host;
  siteOn.checked = !s.disabledSites.includes(host);
  siteOn.addEventListener("change", async () => {
    const cur = (await getSettings()).disabledSites.filter((h) => h !== host);
    if (!siteOn.checked) cur.push(host);
    await setSetting("disabledSites", cur);
  });
}

const { blurred } = await chrome.storage.local.get({ blurred: 0 });
document.getElementById("count").textContent = blurred.toLocaleString();
