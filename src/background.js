// Nazar Guard background worker: first-run setup, cross-site image fetching, and stats.
chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === "install") chrome.tabs.create({ url: chrome.runtime.getURL("welcome.html") });
});

function toBase64(buf) {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type === "fetch") {
    // Images from other sites can't be read by the page script; the extension may fetch them.
    fetch(msg.url, { credentials: "include" })
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const type = r.headers.get("content-type") || "image/jpeg";
        if (!type.startsWith("image/")) throw new Error("not an image");
        reply({ dataUrl: `data:${type};base64,${toBase64(await r.arrayBuffer())}` });
      })
      .catch((e) => reply({ error: String(e) }));
    return true;
  }
  if (msg?.type === "count") {
    chrome.storage.local.get({ blurred: 0 }, ({ blurred }) => chrome.storage.local.set({ blurred: blurred + (msg.n || 0) }));
  }
  return false;
});
