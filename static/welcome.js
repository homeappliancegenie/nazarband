import { bind } from "./settings.js";
    const done = document.getElementById("done");
    const s = await bind(document.body, (v) => (done.style.display = v.gender ? "block" : "none"));
    if (s.gender) done.style.display = "block";
