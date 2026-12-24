import { Fragment, type ReactNode } from "react";

/** Headings, lists, bold and paragraphs. It builds elements, never HTML from the text, so a document cannot carry code. */
export function Markdown({ text }: { text: string }) {
  const bold = (s: string): ReactNode[] => s.split(/\*\*(.+?)\*\*/g).map((x, i) => (i % 2 ? <strong key={i}>{x}</strong> : <Fragment key={i}>{x}</Fragment>));
  const lines = (ls: string[]) => ls.map((l, i) => <Fragment key={i}>{i > 0 && <br />}{bold(l)}</Fragment>);
  const blocks: ReactNode[] = [];
  let buf: string[] = [], list: string[] = [];
  const flush = () => {
    if (buf.length) blocks.push(<p key={blocks.length}>{lines(buf)}</p>);
    if (list.length) blocks.push(<ul key={blocks.length} className="list-disc space-y-1 pl-6">{list.map((l, i) => <li key={i}>{bold(l)}</li>)}</ul>);
    buf = []; list = [];
  };
  for (const l of text.replace(/\r/g, "").split("\n")) {
    const h = /^(#{1,3})\s+(.*)/.exec(l), li = /^\s*[-*]\s+(.*)/.exec(l);
    if (h) {
      flush();
      blocks.push(h[1]!.length === 1 ? <h2 key={blocks.length} className="text-2xl font-semibold">{bold(h[2]!)}</h2> : <h3 key={blocks.length} className="pt-2 text-lg font-semibold">{bold(h[2]!)}</h3>);
    } else if (li) { if (buf.length) flush(); list.push(li[1]!); }
    else if (!l.trim()) flush();
    else { if (list.length) flush(); buf.push(l); }
  }
  flush();
  return <div className="space-y-4 leading-relaxed break-words">{blocks}</div>;
}

/** Plain text with its web addresses as links (payment details). */
export function LinkedText({ text }: { text: string }) {
  return <p className="break-words whitespace-pre-wrap">{text.split(/(https?:\/\/[^\s<>"]+)/g).map((x, i) => (i % 2 ? <a key={i} href={x} target="_blank" rel="noopener noreferrer" className="font-medium underline">{x}</a> : x))}</p>;
}
