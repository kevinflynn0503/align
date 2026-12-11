import { finished, pending } from "./labels.js";
const checks = [...document.querySelectorAll('input[type="checkbox"]')];
const title = document.querySelector("#name");
const render = () => {
  const count = checks.filter((item) => item.checked).length;
  document.querySelector("#progress").value = `${count} / ${checks.length}`;
  document.querySelector("progress").value = count;
  document.querySelector("#notice").textContent =
    count === checks.length ? finished : pending(count);
};
checks.forEach((item) => item.addEventListener("change", render));
title.addEventListener(
  "input",
  () => (document.querySelector("#project-name").textContent = title.value || "未命名版本"),
);
document.querySelector("#reset").addEventListener("click", () => {
  checks.forEach((item) => (item.checked = false));
  render();
});
