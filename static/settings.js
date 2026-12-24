// Shared by the popup and the welcome page.
const DEFAULTS = { enabled: true, gender: null, blurUnsure: true, strength: 2, disabledSites: [] };

export async function getSettings() {
  return chrome.storage.sync.get(DEFAULTS);
}
export function setSetting(k, v) {
  return chrome.storage.sync.set({ [k]: v });
}

/** Wire up [data-seg] button groups and [data-switch] checkboxes to settings. */
export async function bind(rootEl, onChange = () => {}) {
  const s = await getSettings();
  rootEl.querySelectorAll("[data-seg]").forEach((g) => {
    const key = g.dataset.seg;
    const paint = (val) => g.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === String(val))));
    paint(s[key]);
    g.addEventListener("click", async (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      const val = key === "strength" ? Number(b.dataset.v) : b.dataset.v;
      s[key] = val;
      paint(val);
      await setSetting(key, val);
      onChange(s);
    });
  });
  rootEl.querySelectorAll("[data-switch]").forEach((inp) => {
    const key = inp.dataset.switch;
    inp.checked = !!s[key];
    inp.addEventListener("change", async () => {
      s[key] = inp.checked;
      await setSetting(key, inp.checked);
      onChange(s);
    });
  });
  return s;
}
