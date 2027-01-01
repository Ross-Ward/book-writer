/** Small DOM helpers shared by every view. */
const SVG = {
  back: "M15 5l-7 7 7 7", plus: "M12 5v14M5 12h14", up: "M6 15l6-6 6 6", down: "M6 9l6 6 6-6", more: "M5 12h.01M12 12h.01M19 12h.01",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13", search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4", focus: "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5",
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M19 5l-1.5 1.5M6.5 17.5L5 19", list: "M4 6h16M4 12h16M4 18h16",
  panel: "M4 5h16v14H4zM15 5v14",
};
export const icon = (name) => {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("aria-hidden", "true");
  const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  p.setAttribute("d", SVG[name]);
  s.append(p);
  return s;
};

/** h("button", {onclick, "aria-label": "…"}, children…). Falsy children are skipped. */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false) continue;
    if (k.includes("-") || k === "role" || k === "for" || k === "list") el.setAttribute(k, v);
    else if (k === "style") el.style.cssText = v;
    else el[k] = v;
  }
  el.append(...children.flat().filter((c) => c || c === 0).map((c) => (c instanceof Node ? c : String(c))));
  return el;
}
export const button = (label, onclick, props = {}) => h("button", { type: "button", onclick, ...props }, label);
export const iconButton = (name, label, onclick, props = {}) =>
  h("button", { type: "button", className: "icon", title: label, "aria-label": label, onclick, ...props }, icon(name));
export const field = (label, control, hint) => h("label", { className: "field" }, h("span", {}, label), control, hint && h("small", {}, hint));

let hideTimer;
/** A short message, with an optional action such as Undo. */
export function toast(message, action) {
  const el = document.getElementById("toast");
  el.replaceChildren(h("span", {}, message), ...(action ? [button(action.label, () => { el.classList.remove("on"); action.run(); })] : []));
  el.classList.add("on");
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => el.classList.remove("on"), action ? 9000 : 4500);
}

/** Show a dialog. `build(close)` returns its contents; resolves with whatever is passed to close. */
export function dialog(title, build, { wide = false } = {}) {
  const el = document.getElementById("dialog");
  return new Promise((resolve) => {
    let value;
    const close = (v) => { value = v; el.close(); };
    el.className = wide ? "wide" : "";
    el.setAttribute("aria-label", title);
    el.replaceChildren(h("h2", {}, title), ...build(close));
    el.onclose = () => { el.replaceChildren(); resolve(value); };
    el.onclick = (e) => { if (e.target === el) close(); };
    el.showModal();
  });
}
export const confirmBox = (title, text, ok) => dialog(title, (close) => [
  h("p", {}, text),
  h("div", { className: "buttons" }, button("Cancel", () => close(false)), button(ok, () => close(true), { className: "danger", autofocus: true })),
]);

export function download(data, name, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  h("a", { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export const fileName = (title) => title.replace(/[\\/:*?"<>|\x00-\x1f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 100) || "book";
export const number = (n) => n.toLocaleString("en-IE");
export const plural = (n, word) => `${number(n)} ${word}${n === 1 ? "" : "s"}`;
