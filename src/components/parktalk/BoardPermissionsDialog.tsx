import { useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ACTION_LABEL, CONFIGURABLE_ROLES, ROLE_LABEL } from "@/lib/parktalk/constants";
import { BOARD_ACTIONS, boardPermission } from "@/lib/parktalk/permissions";
import { run } from "@/lib/parktalk/run";
import { setBoardPermission } from "@/lib/parktalk/store";
import type { Project } from "@/lib/parktalk/types";

export function BoardPermissionsDialog({ project, boardId, onClose }: {
  project: Project;
  boardId: string | undefined;
  onClose: () => void;
}) {
  const [selectedId, setSelectedId] = useState(boardId);
  const board = project.boards.find((entry) => entry.id === selectedId) ?? project.boards[0];

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>ตั้งค่าสิทธิ์บอร์ด</DialogTitle>
          <DialogDescription>บันทึกทันทีและมีผลเฉพาะบอร์ดที่เลือก ผู้ตรวจรับที่ระบุในการ์ดยังคงตรวจรับงานนั้นได้</DialogDescription>
        </DialogHeader>
        {board && (
          <>
            <Select value={board.id} onValueChange={setSelectedId}>
              <SelectTrigger aria-label="เลือกบอร์ด"><SelectValue /></SelectTrigger>
              <SelectContent>
                {project.boards.map((entry) => <SelectItem key={entry.id} value={entry.id}>{entry.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>การดำเนินการ</TableHead>
                  {CONFIGURABLE_ROLES.map((role) => <TableHead key={role} className="text-center">{ROLE_LABEL[role]}</TableHead>)}
                </TableRow>
              </TableHeader>
              <TableBody>
                {BOARD_ACTIONS.map((action) => (
                  <TableRow key={action}>
                    <TableCell>{ACTION_LABEL[action]}</TableCell>
                    {CONFIGURABLE_ROLES.map((role) => (
                      <TableCell key={role} className="text-center">
                        <Checkbox
                          aria-label={`${ROLE_LABEL[role]} · ${ACTION_LABEL[action]}`}
                          checked={boardPermission(board, role, action)}
                          onCheckedChange={(checked) => run(
                            () => setBoardPermission(project.id, board.id, role, action, checked === true),
                            "บันทึกสิทธิ์บอร์ดแล้ว",
                          )}
                        />
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
