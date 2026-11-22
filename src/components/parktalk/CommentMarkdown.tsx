import { Fragment } from "react";
import { CommentText } from "./CommentComposer";
import { requestFile } from "@/lib/parktalk/api";
import { run } from "@/lib/parktalk/run";
import type { User } from "@/lib/parktalk/types";

const inline = /(\x60[^\x60\n]+\x60|\*\*[^*\n]+\*\*|\*[^*\n]+\*|\[[^\]\n]+\]\((?:https?:\/\/[^\s)]+|\/workspace\/files\/[\w-]+)\))/g;

export function CommentMarkdown({ body, members }: { body: string; members: readonly User[] }) {
  const renderInline = (text: string) => text.split(inline).map((part, index) => {
    if (index % 2 === 0) return <Fragment key={index}><CommentText body={part} members={members} /></Fragment>;
    if (part.startsWith("`")) return <code key={index} className="rounded bg-muted px-1">{part.slice(1, -1)}</code>;
    if (part.startsWith("**")) return <strong key={index}><CommentText body={part.slice(2, -2)} members={members} /></strong>;
    if (part.startsWith("*")) return <em key={index}><CommentText body={part.slice(1, -1)} members={members} /></em>;
    const link = /^\[([^\]]+)\]\((.+)\)$/.exec(part);
    if (!link) return part;
    const [, label, url] = link;
    if (url.startsWith("/workspace/files/")) return (
      <button type="button" key={index} className="text-primary underline" onClick={() => run(async () => {
        const blobUrl = URL.createObjectURL(await requestFile(url));
        const download = document.createElement("a");
        download.href = blobUrl;
        download.download = label;
        download.click();
        window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
      })}>{label}</button>
    );
    return <a key={index} href={url} target="_blank" rel="noreferrer noopener" className="text-primary underline">{label}</a>;
  });

  return (
    <div className="space-y-1 text-sm whitespace-pre-wrap break-words">
      {body.split(/\r?\n/).map((line, index) => {
        const heading = /^(#{1,3})\s+(.+)$/.exec(line);
        if (heading) return <div key={index} role="heading" aria-level={heading[1].length + 2} className="font-semibold text-base">{renderInline(heading[2])}</div>;
        if (/^\s*---\s*$/.test(line)) return <hr key={index} className="my-2 border-border" />;
        if (line.startsWith("> ")) return <blockquote key={index} className="border-l-2 pl-3 text-muted-foreground">{renderInline(line.slice(2))}</blockquote>;
        const bullet = /^(?:[-*]|(\d+)\.)\s+(.+)$/.exec(line);
        if (bullet) return <div key={index} className="pl-3">{bullet[1] ? `${bullet[1]}. ` : "• "}{renderInline(bullet[2])}</div>;
        return <div key={index}>{line ? renderInline(line) : <br />}</div>;
      })}
    </div>
  );
}
