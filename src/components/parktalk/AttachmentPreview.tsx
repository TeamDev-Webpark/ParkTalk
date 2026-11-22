import { useEffect, useState } from "react";
import { Eye } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { requestFile } from "@/lib/parktalk/api";
import type { Attachment } from "@/lib/parktalk/types";
import { IMAGE_ATTACHMENT_EXTENSION } from "@/lib/parktalk/constants";

export function AttachmentThumbnail({ attachment, cover = false }: { attachment: Attachment; cover?: boolean }) {
  const [source, setSource] = useState<string | null>(null);

  useEffect(() => {
    if (!IMAGE_ATTACHMENT_EXTENSION.test(attachment.name)) return;
    let cancelled = false;
    let objectUrl: string | undefined;
    requestFile(attachment.url).then((file) => {
      if (cancelled) return;
      objectUrl = URL.createObjectURL(file);
      setSource(objectUrl);
    }).catch(() => {
      if (!cancelled) setSource(null);
    });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [attachment.name, attachment.url]);

  if (!IMAGE_ATTACHMENT_EXTENSION.test(attachment.name)) return <Eye className="h-4 w-4 shrink-0" aria-hidden="true" />;
  if (cover) return source ? <img src={source} alt="" className="aspect-video w-full rounded-md bg-muted object-cover" loading="lazy" draggable={false} onError={() => setSource(null)} /> : null;

  return (
    <span className="grid h-12 w-16 shrink-0 place-items-center overflow-hidden rounded-md border bg-muted/40">
      {source ? (
        <img src={source} alt="" className="h-12 w-16 object-contain" onError={() => setSource(null)} />
      ) : <Eye className="h-4 w-4" aria-hidden="true" />}
    </span>
  );
}

type Preview = { kind: "image" | "pdf"; url: string } | { kind: "text"; text: string } |
  { kind: "loading" | "unsupported" | "error" };

export function AttachmentPreview({ attachment, onClose }: { attachment: Attachment; onClose: () => void }) {
  const [preview, setPreview] = useState<Preview>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    let url: string | undefined;
    async function load() {
      try {
        const name = attachment.name.toLowerCase();
        if (!IMAGE_ATTACHMENT_EXTENSION.test(name) && !/\.(pdf|txt|csv|log|md)$/.test(name)) {
          setPreview({ kind: "unsupported" });
          return;
        }
        const file = await requestFile(attachment.url);
        if (cancelled) return;
        if (/\.(txt|csv|log|md)$/.test(name)) {
          const text = await file.slice(0, 64 * 1024).text();
          if (!cancelled) setPreview({ kind: "text", text: file.size > 64 * 1024 ? `${text}\n…` : text });
          return;
        }
        if (name.endsWith(".pdf")) {
          const signature = await file.slice(0, 5).text();
          if (cancelled) return;
          if (signature !== "%PDF-") {
            setPreview({ kind: "unsupported" });
            return;
          }
          url = URL.createObjectURL(new Blob([file], { type: "application/pdf" }));
          setPreview({ kind: "pdf", url });
        } else {
          url = URL.createObjectURL(file);
          setPreview({ kind: "image", url });
        }
      } catch {
        if (!cancelled) setPreview({ kind: "error" });
      }
    }
    void load();
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [attachment.name, attachment.url]);

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle className="break-all pr-6">{attachment.name}</DialogTitle>
          <DialogDescription>ตัวอย่างไฟล์แนบ</DialogDescription>
        </DialogHeader>
        {preview.kind === "loading" && <p role="status">กำลังโหลดตัวอย่าง…</p>}
        {preview.kind === "error" && <p role="alert">โหลดตัวอย่างไม่ได้ กรุณาลองใหม่</p>}
        {preview.kind === "unsupported" && <p>ไฟล์ชนิดนี้เปิดดูได้โดยดาวน์โหลดจากรายการไฟล์แนบ</p>}
        {preview.kind === "image" && <img src={preview.url} alt={attachment.name} className="mx-auto max-h-[70vh] max-w-full object-contain" onError={() => setPreview({ kind: "unsupported" })} />}
        {preview.kind === "pdf" && <object data={preview.url} type="application/pdf" aria-label={attachment.name} className="h-[70vh] w-full">
          <p>เบราว์เซอร์นี้ต้องดาวน์โหลด PDF เพื่อเปิดดู</p>
        </object>}
        {preview.kind === "text" && <pre className="max-h-[70vh] overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted p-3 text-sm">{preview.text}</pre>}
      </DialogContent>
    </Dialog>
  );
}
