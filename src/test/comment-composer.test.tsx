import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { CommentComposer } from "@/components/parktalk/CommentComposer";
import { CommentMarkdown } from "@/components/parktalk/CommentMarkdown";
import { createSeed } from "./fixtures";

it("filters mention suggestions, inserts a full name at the caret, and submits the tag", async () => {
  const members = createSeed().users.slice(0, 2);
  const target = members[1];
  const onSend = vi.fn().mockResolvedValue(true);
  const { container } = render(<CommentComposer members={members} onSend={onSend} />);
  const field = screen.getByRole("textbox", { name: "ความคิดเห็น" });
  const prefix = `ช่วยดู @${target.name.split(" ")[0]}`;
  fireEvent.change(field, { target: { value: `${prefix} ส่วนท้าย`, selectionStart: prefix.length, selectionEnd: prefix.length } });
  expect(screen.getAllByRole("option")).toHaveLength(1);
  fireEvent.keyDown(field, { key: "Enter" });
  expect(field).toHaveValue(`ช่วยดู @${target.name} ส่วนท้าย`);
  expect(container.querySelector("mark")).toHaveTextContent(`@${target.name}`);
  fireEvent.click(screen.getByRole("button", { name: "ส่ง" }));
  await waitFor(() => expect(onSend).toHaveBeenCalledWith(`ช่วยดู @${target.name} ส่วนท้าย`));
  await waitFor(() => expect(field).toHaveValue(""));
});

it("formats a selection with the toolbar and renders supported Markdown safely", () => {
  const members = createSeed().users.slice(0, 1);
  const { unmount } = render(<CommentComposer members={members} onSend={vi.fn()} />);
  const field = screen.getByRole("textbox", { name: "ความคิดเห็น" }) as HTMLTextAreaElement;
  fireEvent.change(field, { target: { value: "ตรวจงาน" } });
  field.setSelectionRange(0, field.value.length);
  fireEvent.click(screen.getByRole("button", { name: "ตัวหนา" }));
  expect(field).toHaveValue("**ตรวจงาน**");
  unmount();
  const body = ["**ตรวจงาน**", "@" + members[0].name, "[เปิดเว็บ](https://example.org)", "[อันตราย](javascript:alert(1))", "<script>ข้อความ</script>"].join("\n");
  const { container } = render(<CommentMarkdown members={members} body={body} />);
  expect(container.querySelector("strong")).toHaveTextContent("ตรวจงาน");
  expect(container.querySelector("mark")).toHaveTextContent(members[0].name);
  expect(screen.getByRole("link", { name: "เปิดเว็บ" })).toHaveAttribute("href", "https://example.org");
  expect(screen.queryByRole("link", { name: "อันตราย" })).toBeNull();
  expect(container.querySelector("script")).toBeNull();
});
