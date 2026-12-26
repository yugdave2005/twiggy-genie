// Renders the model's reply. It is asked for plain text, but if it sends **bold** or "- lists" anyway,
// they show properly instead of as raw symbols. Builds React elements, so no HTML from the model is ever run.
function inline(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/).map((part, i) => (part.startsWith("**") && part.endsWith("**") && part.length > 4 ? <b key={i}>{part.slice(2, -2)}</b> : part));
}

export function RichText({ text }: { text: string }) {
  const blocks: { list: boolean; lines: string[] }[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim().replace(/^#+\s*/, "");
    if (!line) continue;
    const list = /^([-*•]|\d+\.)\s+/.test(line);
    const last = blocks.at(-1);
    if (list && last?.list) last.lines.push(line.replace(/^([-*•]|\d+\.)\s+/, ""));
    else blocks.push({ list, lines: [list ? line.replace(/^([-*•]|\d+\.)\s+/, "") : line] });
  }
  return (
    <div className="space-y-2 leading-relaxed">
      {blocks.map((b, i) =>
        b.list ? (
          <ul key={i} className="list-disc space-y-1 pl-5 marker:text-leaf">
            {b.lines.map((l, j) => (
              <li key={j}>{inline(l)}</li>
            ))}
          </ul>
        ) : (
          <p key={i}>{inline(b.lines[0])}</p>
        ),
      )}
    </div>
  );
}
