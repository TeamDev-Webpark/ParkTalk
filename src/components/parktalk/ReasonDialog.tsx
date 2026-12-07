import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  label?: string;
  placeholder?: string;
  confirmLabel: string;
  singleLine?: boolean;
  /** Masked single-line input whose value is passed on exactly as typed (no trimming). */
  secret?: boolean;
  /** Shortest accepted value, e.g. a password policy. */
  minLength?: number;
  /** return false to keep the dialog open */
  onConfirm: (value: string) => boolean | void | Promise<boolean | void>;
}

/** Small prompt for a required reason or name (reassign, revision, new board). */
export function ReasonDialog({ open, onOpenChange, title, description, label = "เหตุผล", placeholder, confirmLabel, singleLine, secret, minLength = 1, onConfirm }: Props) {
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (open) setValue("");
  }, [open]);

  const result = secret ? value : value.trim();
  const valid = !!value.trim() && result.length >= minLength;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    try {
      if (await onConfirm(result) !== false) onOpenChange(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <form id="reason-form" onSubmit={submit} className="space-y-2">
          <Label htmlFor="reason-input">{label} *</Label>
          {secret ? (
            <Input id="reason-input" type="password" autoComplete="new-password" autoFocus value={value} onChange={(e) => setValue(e.target.value)} placeholder={placeholder} />
          ) : singleLine ? (
            <Input id="reason-input" autoFocus value={value} onChange={(e) => setValue(e.target.value)} placeholder={placeholder} />
          ) : (
            <Textarea id="reason-input" autoFocus rows={3} value={value} onChange={(e) => setValue(e.target.value)} placeholder={placeholder} />
          )}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>ยกเลิก</Button>
          <Button type="submit" form="reason-form" disabled={saving || !valid}>{confirmLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
