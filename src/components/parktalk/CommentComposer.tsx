import { useId, useMemo, useRef, useState } from "react";
import { AtSign, Bold, CircleHelp, Code2, Heading, Italic, Link2, List, ListOrdered, Paperclip, Quote, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { UserAvatar } from "./UserAvatar";
import type { User } from "@/lib/parktalk/types";
import { MAX_ATTACHMENT_BYTES } from "@/lib/parktalk/constants";
import { run } from "@/lib/parktalk/run";

const highlight = "rounded bg-primary/20 box-decoration-clone";

function patternFor(members: readonly User[]) {
  const names = [...new Set(members.map((user) => user.name.trim()).filter(Boolean))]
    .sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return names.length ? new RegExp(`(?<![\\p{L}\\p{N}_@])(@(?:${names.join("|")}))(?![\\p{L}\\p{M}\\p{N}_])`, "gu") : null;
}

export function CommentText({ body, members }: { body: string; members: readonly User[] }) {
  const pattern = useMemo(() => patternFor(members), [members]);
  return pattern ? body.split(pattern).map((part, index) =>
    index % 2 ? <mark key={index} className={`${highlight} text-primary`}>{part}</mark> : part,
  ) : body;
}

export function CommentComposer({ members, onSend, onAttach }: {
  members: readonly User[];
  onSend: (body: string) => Promise<boolean>;
  onAttach?: (file: File) => Promise<{ name: string; url: string }>;
}) {
  const [body, setBody] = useState("");
  const [caret, setCaret] = useState(0);
  const [show, setShow] = useState(false);
  const [selected, setSelected] = useState(0);
  const [sending, setSending] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const [help, setHelp] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  const listId = useId();
  const query = /(?:^|[\s([{])@([^\n@]*)$/.exec(body.slice(0, caret));
  const suggestions = show && query
    ? members.filter((member) => member.name.toLowerCase().includes(query[1].trim().toLowerCase())).slice(0, 8)
    : [];
  const active = Math.min(selected, suggestions.length - 1);
  const busy = sending || attaching;

  function replace(start: number, end: number, text: string, selectionStart = text.length, selectionEnd = selectionStart) {
    setBody(body.slice(0, start) + text + body.slice(end));
    setCaret(start + selectionEnd);
    setShow(false);
    requestAnimationFrame(() => {
      textarea.current?.focus();
      textarea.current?.setSelectionRange(start + selectionStart, start + selectionEnd);
    });
  }

  function wrap(before: string, after: string, placeholder: string) {
    const field = textarea.current;
    if (!field) return;
    const { selectionStart: start, selectionEnd: end } = field;
    const text = body.slice(start, end) || placeholder;
    replace(start, end, before + text + after, before.length, before.length + text.length);
  }

  function lines(prefix: (index: number) => string) {
    const field = textarea.current;
    if (!field) return;
    const start = body.lastIndexOf("\n", field.selectionStart - 1) + 1;
    const newline = body.indexOf("\n", field.selectionEnd);
    const end = newline === -1 ? body.length : newline;
    const text = body.slice(start, end).split("\n").map((line, index) => prefix(index) + line).join("\n");
    replace(start, end, text);
  }

  function insertMention(member?: User) {
    const field = textarea.current;
    if (!field) return;
    const start = member && query ? caret - query[1].length - 1 : field.selectionStart;
    const end = member ? caret : field.selectionEnd;
    const prefix = body.slice(0, start);
    const suffix = body.slice(end);
    const next = member ? `@${member.name}${suffix.startsWith(" ") ? "" : " "}` : `${prefix && !/[\s([{]$/.test(prefix) ? " " : ""}@`;
    const position = start + next.length + (member && suffix.startsWith(" ") ? 1 : 0);
    setBody(prefix + next + suffix);
    setCaret(position);
    setSelected(0);
    setShow(!member);
    requestAnimationFrame(() => {
      field.focus();
      field.setSelectionRange(position, position);
    });
  }

  return (
    <form className="space-y-2" onSubmit={async (event) => {
      event.preventDefault();
      if (busy || !body.trim()) return;
      setSending(true);
      try {
        if (await onSend(body)) {
          setBody("");
          setCaret(0);
          setShow(false);
        }
      } finally {
        setSending(false);
      }
    }}>
      <div className="rounded-md border bg-background focus-within:ring-1 focus-within:ring-ring">
        <div role="toolbar" aria-label="จัดรูปแบบความคิดเห็น" className="flex flex-wrap items-center gap-0.5 border-b bg-muted/30 px-1 py-0.5">
          {([
            [Heading, "หัวข้อ", () => lines(() => "## ")],
            [Bold, "ตัวหนา", () => wrap("**", "**", "ข้อความ")],
            [Italic, "ตัวเอียง", () => wrap("*", "*", "ข้อความ")],
            [List, "รายการหัวข้อย่อย", () => lines(() => "- ")],
            [ListOrdered, "รายการลำดับเลข", () => lines((index) => `${index + 1}. `)],
            [Quote, "ข้อความอ้างอิง", () => lines(() => "> ")],
            [Code2, "โค้ด", () => wrap("`", "`", "code")],
            [Link2, "แทรกลิงก์", () => {
              const field = textarea.current;
              if (!field) return;
              const start = field.selectionStart;
              const label = body.slice(start, field.selectionEnd) || "ข้อความลิงก์";
              const url = "https://";
              replace(start, field.selectionEnd, `[${label}](${url})`, label.length + 3, label.length + 3 + url.length);
            }],
            [AtSign, "แท็กสมาชิก", () => insertMention()],
          ] as const).map(([Icon, label, activate]) => (
            <Button key={label} type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label={label} title={label}
              disabled={busy || (label === "แท็กสมาชิก" && !members.length)} onMouseDown={(event) => event.preventDefault()} onClick={activate}>
              <Icon className="h-4 w-4" />
            </Button>
          ))}
          {onAttach && (
            <>
              <input ref={picker} type="file" hidden onChange={async (event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (!file || busy) return;
                setAttaching(true);
                try {
                  await run(async () => {
                    if (!file.size || file.size > MAX_ATTACHMENT_BYTES) throw new Error("เลือกไฟล์ที่มีข้อมูลและขนาดไม่เกิน 10 MB");
                    const field = textarea.current;
                    const start = field?.selectionStart ?? body.length;
                    const end = field?.selectionEnd ?? start;
                    const attachment = await onAttach(file);
                    const label = attachment.name.replace(/[\[\]]/g, "");
                    replace(start, end, `[${label}](${attachment.url}) `);
                  });
                } finally {
                  setAttaching(false);
                }
              }} />
              <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label="แนบไฟล์" title="แนบไฟล์" disabled={busy}
                onMouseDown={(event) => event.preventDefault()} onClick={() => picker.current?.click()}><Paperclip className="h-4 w-4" /></Button>
            </>
          )}
          <Button type="button" size="icon" variant="ghost" className="ml-auto h-8 w-8" aria-label="ช่วยเหลือการจัดรูปแบบ" aria-expanded={help}
            onClick={() => setHelp(!help)}><CircleHelp className="h-4 w-4" /></Button>
        </div>
        {help && <p className="border-b px-3 py-2 text-xs text-muted-foreground">ใช้ **ข้อความ** สำหรับตัวหนา, *ข้อความ* สำหรับตัวเอียง, ## สำหรับหัวข้อ และ - สำหรับรายการ</p>}
      <div className="relative">
        <div ref={backdrop} aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden whitespace-pre-wrap break-words rounded-md px-3 py-2 text-sm text-transparent [&_mark]:text-transparent">
          <CommentText body={body} members={members} />{"\u200b"}
        </div>
        <Textarea
          ref={textarea}
          rows={5}
          value={body}
          disabled={busy}
          className="relative resize-none rounded-none border-0 bg-transparent focus-visible:ring-0 focus-visible:ring-offset-0"
          aria-label="ความคิดเห็น"
          aria-autocomplete="list"
          aria-controls={suggestions.length ? listId : undefined}
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          placeholder="พิมพ์ความคิดเห็น… ใช้ @ เพื่อแท็กสมาชิก"
          onChange={(event) => {
            setBody(event.currentTarget.value);
            setCaret(event.currentTarget.selectionStart ?? 0);
            setSelected(0);
            setShow(true);
          }}
          onSelect={(event) => setCaret(event.currentTarget.selectionStart ?? 0)}
          onScroll={(event) => { if (backdrop.current) backdrop.current.scrollTop = event.currentTarget.scrollTop; }}
          onBlur={() => setShow(false)}
          onKeyDown={(event) => {
            if (!suggestions.length || event.nativeEvent.isComposing) return;
            switch (event.key) {
              case "ArrowDown":
              case "ArrowUp":
                event.preventDefault();
                setSelected((active + (event.key === "ArrowDown" ? 1 : suggestions.length - 1)) % suggestions.length);
                break;
              case "Enter":
              case "Tab":
                if (event.shiftKey) break;
                event.preventDefault();
                insertMention(suggestions[active]);
                break;
              case "Escape":
                event.preventDefault();
                setShow(false);
                break;
            }
          }}
        />
        {suggestions.length > 0 && (
          <ul id={listId} role="listbox" aria-label="สมาชิกที่แท็กได้" className="absolute left-0 top-full z-10 mt-1 max-h-60 w-full max-w-sm overflow-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-lg">
            {suggestions.map((member, index) => (
              <li key={member.id} id={`${listId}-${index}`} role="option" aria-selected={index === active}>
                <button type="button" tabIndex={-1} onPointerDown={(event) => event.preventDefault()} onClick={() => insertMention(member)}
                  className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-accent ${index === active ? "bg-accent" : ""}`}>
                  <UserAvatar user={member} size="xs" />
                  <span className="truncate">{member.name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      </div>
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={busy || !body.trim()}><Send className="h-4 w-4" /> ส่ง</Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy || !body} onClick={() => replace(0, body.length, "")}>ยกเลิก</Button>
        {attaching && <span role="status" className="text-sm text-muted-foreground">กำลังอัปโหลด…</span>}
      </div>
    </form>
  );
}
