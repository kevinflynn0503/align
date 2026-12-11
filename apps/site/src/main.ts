import "@fontsource-variable/lexend";
import "@fontsource/geist-mono/400.css";
import "@fontsource/geist-mono/500.css";
import "@fontsource/geist-mono/600.css";

import { copy, type Lang } from "./copy.js";
import { initEffects } from "./effects.js";
import { renderPage } from "./page.js";
import "./styles.css";

const langFromLocation = (location: Location): Lang =>
  new URLSearchParams(location.search).get("lang") === "zh" ? "zh" : "en";

function render(lang: Lang): void {
  const root = document.getElementById("app");
  if (!root) throw new Error("#app is missing");
  document.documentElement.lang = lang === "en" ? "en" : "zh-CN";
  document.title = copy[lang].title;
  document
    .querySelector('meta[name="description"]')
    ?.setAttribute("content", copy[lang].description);
  root.innerHTML = renderPage(lang);
  initEffects(copy[lang].dia, copy[lang].workTree);
}

render(langFromLocation(window.location));
