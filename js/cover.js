/** A simple typographic cover, drawn on a canvas at the size bookshops ask for. */
export const PALETTES = [
  { name: "Harbour", back: "#123c43", ink: "#f4efe3", mark: "#e0a458" },
  { name: "Ember", back: "#2b1a1d", ink: "#f8e9dc", mark: "#e4572e" },
  { name: "Paper", back: "#ece7db", ink: "#23211d", mark: "#a63d2f" },
  { name: "Moss", back: "#2e3d2b", ink: "#f0f1e4", mark: "#b7c86a" },
  { name: "Ink", back: "#1b1f3b", ink: "#eef0fb", mark: "#8fa6ff" },
  { name: "Rose", back: "#f3d9d6", ink: "#45202b", mark: "#b3405d" },
];
export const STYLES = { frame: "Frame", horizon: "Horizon", band: "Band", plain: "Plain" };
export const COVER = { width: 1600, height: 2560 };

export function drawCover(canvas, book) {
  const { width: W, height: H } = COVER;
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext("2d");
  const p = PALETTES[book.cover.palette] ?? PALETTES[0];
  const style = STYLES[book.cover.style] ? book.cover.style : "frame";
  c.fillStyle = p.back;
  c.fillRect(0, 0, W, H);

  let top = 520;
  let titleInk = p.ink;
  if (style === "frame") {
    c.strokeStyle = p.mark;
    c.lineWidth = 10;
    c.strokeRect(110, 110, W - 220, H - 220);
    c.lineWidth = 3;
    c.strokeRect(140, 140, W - 280, H - 280);
  } else if (style === "horizon") {
    c.fillStyle = p.mark;
    c.beginPath();
    c.arc(W / 2, 1700, 360, 0, 7);
    c.fill();
    for (let i = 0; i < 9; i++) {
      c.fillStyle = p.back;
      c.globalAlpha = 1;
      c.fillRect(0, 1700 + i * 46, W, 10 + i * 5);
    }
    top = 360;
  } else if (style === "band") {
    c.fillStyle = p.mark;
    c.fillRect(0, 480, W, 980);
    titleInk = p.back;
    top = 620;
  }

  c.textAlign = "center";
  c.textBaseline = "alphabetic";
  const fit = (text, font, size, least, lines, max) => {
    for (; ; size -= 6) {
      c.font = font(size);
      const out = [];
      let line = "";
      for (const word of text.split(/\s+/)) {
        const next = line ? `${line} ${word}` : word;
        if (line && c.measureText(next).width > max) {
          out.push(line);
          line = word;
        } else line = next;
      }
      if (line) out.push(line);
      if (size <= least || (out.length <= lines && out.every((l) => c.measureText(l).width <= max))) return { out: out.slice(0, lines), size };
    }
  };
  const serif = (weight, slope = "") => (s) => `${slope} ${weight} ${s}px Georgia, "Times New Roman", serif`;
  c.fillStyle = titleInk;
  const title = fit(book.title, serif(700), 210, 70, 5, W - 420);
  let y = top + title.size;
  for (const l of title.out) {
    c.fillText(l, W / 2, y);
    y += title.size * 1.12;
  }
  if (book.subtitle) {
    const sub = fit(book.subtitle, serif(400, "italic"), 76, 40, 3, W - 480);
    y += 10;
    for (const l of sub.out) {
      c.fillText(l, W / 2, y);
      y += sub.size * 1.3;
    }
  }
  if (book.author) {
    c.fillStyle = p.ink;
    const a = fit(book.author, serif(400), 96, 44, 1, W - 420);
    c.fillText(a.out[0], W / 2, H - 290);
  }
}

export async function coverJpeg(book) {
  const canvas = document.createElement("canvas");
  drawCover(canvas, book);
  const blob = await new Promise((r) => canvas.toBlob(r, "image/jpeg", 0.9));
  return { jpeg: new Uint8Array(await blob.arrayBuffer()), ...COVER };
}
