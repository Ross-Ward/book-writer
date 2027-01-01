/**
 * Optional writing help from a model running on this computer, through Ollama.
 * Nothing is sent anywhere else, and nothing is changed without being shown first.
 */
export const DEFAULT_URL = "http://localhost:11434";

export async function listModels(url) {
  const res = await fetch(`${url}/api/tags`, { signal: AbortSignal.timeout(4000) });
  if (!res.ok) throw new Error(`Ollama answered with an error (${res.status}).`);
  return (await res.json()).models.filter((m) => !/embed|bge|minilm/i.test(m.name)).sort((a, b) => a.size - b.size).map((m) => m.name);
}

/** Stream a reply; `onText` gets the whole text so far. */
export async function chat({ url, model, system, prompt, format, length = 1200, temperature = 0.8, signal, onText = () => {} }) {
  const res = await fetch(`${url}/api/chat`, {
    method: "POST",
    signal,
    body: JSON.stringify({
      model, stream: true, think: false, format,
      messages: [{ role: "system", content: system }, { role: "user", content: prompt }],
      options: { temperature, num_predict: length, num_ctx: 8192 },
    }),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `Ollama answered with an error (${res.status}).`);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let waiting = "";
  let text = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    const lines = (waiting + value).split("\n");
    waiting = lines.pop();
    for (const line of lines.filter(Boolean)) {
      const part = JSON.parse(line);
      if (part.error) throw new Error(part.error);
      text += part.message?.content ?? "";
    }
    onText(text);
  }
  return text.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
}

const SYSTEM = "You help an author with their own book. Match their voice, tense, point of view and spelling. " +
  "Reply with the requested text only: no introduction, no explanation, no headings unless asked.";
const about = (book) => [
  `Book: ${book.title}${book.subtitle ? `: ${book.subtitle}` : ""}`,
  book.description && `About: ${book.description.slice(0, 1500)}`,
  book.notes.length && `Author's notes:\n${book.notes.map((n) => `${n.title}: ${n.text}`).join("\n").slice(0, 2500)}`,
].filter(Boolean).join("\n");

/** What each button asks for. `book` and `chapter` are never modified here. */
export const TASKS = {
  continue: {
    label: "Continue from the cursor", length: 700, kind: "insert",
    prompt: (book, chapter, { before }) => {
      const i = book.chapters.indexOf(chapter);
      const last = book.chapters[i - 1];
      return [about(book), last?.summary && `Previous chapter, "${last.title}": ${last.summary}`,
        `This chapter: "${chapter.title}"${chapter.summary ? `. Plan: ${chapter.summary}` : ""}`,
        before.trim() ? `The text so far ends like this:\n"""\n${before.slice(-6000)}\n"""\nContinue from exactly there with the next two to four paragraphs. Do not repeat what is already written.`
          : "Write the opening two to four paragraphs of this chapter."].filter(Boolean).join("\n\n");
    },
  },
  tighten: { label: "Tighten", kind: "replace", ask: "Make this passage tighter. Cut filler and repetition; keep the meaning, events and voice." },
  grammar: { label: "Fix grammar", kind: "replace", ask: "Correct spelling, grammar and punctuation only. Change nothing else.", temperature: 0.2 },
  vivid: { label: "Make vivid", kind: "replace", ask: "Make this passage more vivid with specific, concrete detail. Keep the events and roughly the length." },
  summary: {
    label: "Summarise for the outline", length: 250, kind: "summary", temperature: 0.3,
    prompt: (_, chapter) => `Summarise this chapter in two or three plain sentences for the author's outline.\n\n"""\n${chapter.text.slice(0, 20000)}\n"""`,
  },
  feedback: {
    label: "Give me feedback", length: 900, kind: "read", temperature: 0.5,
    prompt: (book, chapter) => `${about(book)}\n\nRead this chapter, "${chapter.title}", as a kind but honest editor. In short numbered points say what works, what is unclear or slow, and the two changes that would help most. Quote a few words when you refer to a passage.\n\n"""\n${chapter.text.slice(0, 20000)}\n"""`,
  },
};

export function runTask(key, { book, chapter, before, selection, ...options }) {
  const task = TASKS[key];
  const prompt = task.ask
    ? `${about(book)}\n\n${task.ask}\n\nPassage:\n"""\n${selection}\n"""`
    : task.prompt(book, chapter, { before });
  const length = task.length ?? Math.min(6000, 200 + Math.ceil(selection.length / 2));
  return chat({ ...options, system: SYSTEM, prompt, length, temperature: task.temperature });
}

/** Ask for a list of chapters, as data. */
export async function suggestOutline({ book, idea, count, ...options }) {
  const text = await chat({
    ...options, system: SYSTEM, length: 300 + count * 120,
    prompt: `${about(book)}\n\nThe author's idea:\n${idea}\n\nPlan a book of exactly ${count} chapters. Give each a specific, natural title (without the chapter number) and a one or two sentence summary of what happens or is argued in it.`,
    format: {
      type: "object", required: ["chapters"],
      properties: { chapters: { type: "array", items: { type: "object", required: ["title", "summary"], properties: { title: { type: "string" }, summary: { type: "string" } } } } },
    },
  });
  let list;
  try {
    list = JSON.parse(text).chapters;
  } catch {
    throw new Error("The model's answer was cut short. Try fewer chapters or a larger model.");
  }
  return list.slice(0, count).map((c) => ({ title: String(c.title).replace(/^chapter\s+\d+\s*[:.–-]\s*/i, "").slice(0, 200), summary: String(c.summary).slice(0, 2000) }));
}
