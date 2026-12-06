import { richLines } from "../../../_lib/brief-logic";

/** Person 1's WhatsApp texts on a page: *bold* as bold, "• " lines as a list. Text stays as written. */
export function RichText({ text }: { text: string }) {
  const lines = richLines(text);
  const blocks: { kind: "p" | "ul" | "gap"; lines: typeof lines }[] = [];
  for (const line of lines) {
    const kind = line.kind === "bullet" ? "ul" : line.kind === "gap" ? "gap" : "p";
    const last = blocks[blocks.length - 1];
    if (kind === "ul" && last?.kind === "ul") last.lines.push(line);
    else blocks.push({ kind, lines: [line] });
  }
  const parts = (line: (typeof lines)[number]) =>
    line.parts.map((p, i) => (p.bold ? <strong key={i} className="font-semibold text-neutral-900">{p.text}</strong> : <span key={i}>{p.text}</span>));
  return (
    <div className="text-sm leading-relaxed text-neutral-800 [overflow-wrap:anywhere]">
      {blocks.map((b, i) =>
        b.kind === "gap" ? (
          <div key={i} className="h-3" aria-hidden />
        ) : b.kind === "ul" ? (
          <ul key={i} className="list-disc space-y-1 pl-5">
            {b.lines.map((l, j) => (
              <li key={j}>{parts(l)}</li>
            ))}
          </ul>
        ) : (
          <p key={i}>{parts(b.lines[0])}</p>
        ),
      )}
    </div>
  );
}
