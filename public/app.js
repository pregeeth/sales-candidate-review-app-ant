for (const t of document.querySelectorAll("time")) {
  t.textContent = new Date(t.dateTime).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
for (const area of document.querySelectorAll("textarea[data-max]")) {
  const max = Number(area.dataset.max);
  const out = Object.assign(document.createElement("p"), { className: "hint count" });
  const update = () => {
    out.textContent = `${area.value.length.toLocaleString()} of ${max.toLocaleString()} characters`;
    out.classList.toggle("over", area.value.length > max);
  };
  area.after(out);
  area.addEventListener("input", update);
  update();
}
