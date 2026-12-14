# แผนเพิ่มระบบ Timesheet ใน Devhub (ฉบับปรับฐานข้อมูล)

## 1. สรุป
- แก้ตารางเดิม 1 จุด: เพิ่ม `users.position`
- เพิ่มตารางใหม่ 2 ตาราง: `timesheet_reports`, `timesheet_entries`
- หน้าใหม่ 2 หน้า: `/timesheet`, `/timesheet/print`
- แก้หน้าเดิม: จัดการผู้ใช้ และเมนู

## 2. หลักทำให้ฐานข้อมูลเบา

| ไม่เก็บ | ใช้อะไรแทน |
|---|---|
| ไฟล์ PDF | สร้างใหม่จากข้อมูลทุกครั้งที่พิมพ์ |
| ยอดรวม Total/Day, สรุปตาม Project, Total, Leave, OT | คำนวณตอนแสดง |
| Day Off เสาร์-อาทิตย์ | สร้างจากปฏิทินตอนแสดง เสาร์-อาทิตย์ที่ไม่มีแถว = Day Off |
| จำนวนชั่วโมง OT | คิดจาก `ot_start`, `ot_end` |
| ชื่อ อีเมล แผนก ซ้ำในแถวรายวัน | อ้าง `user_id` |
| ตารางหมวดงาน ตารางวันหยุด | `category` เป็นข้อความสั้น, วันหยุดกรอกเป็นแถว `day_off` |

ค่าที่เก็บแม้คำนวณได้คือ `man_day` เพื่อให้รายงานเก่าไม่เปลี่ยนเมื่อกติกา OT เปลี่ยน

วันธรรมดาที่ไม่มีแถวจะแสดงเป็น "ยังไม่กรอก" บนหน้ากรอก และต้องยืนยันก่อนพิมพ์

**ขนาดโดยประมาณ** (สมมติ 50 คน คนละ 270 แถวต่อปี แถวละ 300-400 ไบต์รวม index): 4-6 MB ต่อปี

## 3. ตารางไหนเก็บอะไร

### `users` (ตารางเดิม)
| คอลัมน์ | ชนิด | เก็บอะไร |
|---|---|---|
| `name` (มีแล้ว) | VARCHAR(150) | Employee Name |
| `position` (ใหม่) | VARCHAR(100) NULL | ตำแหน่งปัจจุบัน เช่น Developer |

`role` คือสิทธิ์ในระบบ และ `department` คือแผนก จึงไม่นำมาใช้แทนตำแหน่ง

### `timesheet_reports` (ใหม่): หัวรายงาน 1 แถวต่อคนต่อรอบ
| คอลัมน์ | ชนิด | เก็บอะไร |
|---|---|---|
| `id` | VARCHAR(36) PK | รหัส |
| `user_id` | VARCHAR(36) FK | เจ้าของรายงาน |
| `period_start`, `period_end` | DATE | รอบรายงาน |
| `position` | VARCHAR(100) | สำเนาตำแหน่ง ณ รอบนั้น |
| `site` | VARCHAR(100) NULL | Onsite เช่น SMO |

`UNIQUE (user_id, period_start, period_end)`

### `timesheet_entries` (ใหม่): งานรายวัน
| คอลัมน์ | ชนิด | เก็บอะไร |
|---|---|---|
| `id` | VARCHAR(36) PK | รหัส |
| `user_id` | VARCHAR(36) FK | เจ้าของ |
| `work_date` | DATE | วันที่ |
| `entry_type` | VARCHAR(10) + CHECK | work, ot, day_off, leave, travel |
| `category` | VARCHAR(100) NULL | Project/Job Case |
| `description` | VARCHAR(1000) | Task Description |
| `man_day` | NUMERIC(3,2) | 0 ถึง 1 |
| `ot_start`, `ot_end` | TIME NULL | เฉพาะ OT |
| `updated_at` | TIMESTAMPTZ | แก้ล่าสุด |

- index เดียว: `(user_id, work_date)`
- แถวไม่ผูกกับ `timesheet_reports` แต่เลือกตามช่วงวันที่ จึงเปลี่ยนรอบได้โดยไม่ต้องย้ายข้อมูล
- FK `user_id` ใช้ `ON DELETE RESTRICT` เพื่อไม่ให้ประวัติหายเมื่อลบผู้ใช้ (ปิดบัญชีแทน)

## 4. หน้าไหนใช้อะไร

| หน้า | อ่าน | เขียน | ใครใช้ |
|---|---|---|---|
| `/timesheet` (ใหม่) | entries, reports, `users.name/position` | entries, reports | เจ้าของ |
| `/timesheet/print` (ใหม่) | entries, reports, `users.name` | ไม่เขียน | เจ้าของ, Super Admin |
| `/timesheet?userId=` | เหมือนหน้า `/timesheet` | ไม่เขียน | Super Admin |
| `/admin/users` (แก้) | `users` | `users.position` | Super Admin |
| เมนู `AppLayout` (แก้) | - | - | ทุกคน |

## 5. API (`backend/src/routes/timesheet.routes.ts`)

| คำสั่ง | ทำอะไร |
|---|---|
| `GET /api/timesheets?from&to&userId` | คืนหัวรายงานและแถวของช่วงนั้น (`userId` ของคนอื่นใช้ได้เฉพาะ Super Admin, ช่วงไม่เกิน 31 วัน) |
| `PUT /api/timesheets/days/:date` | บันทึกแถวทั้งหมดของวันนั้นของตัวเอง |
| `PUT /api/timesheets/report` | บันทึกหัวรายงานของตัวเอง |

- query ตาราง Timesheet ด้วย Prisma โดยตรง ไม่ผ่าน `loadDatabase` / `writeChanges`
- ไม่เพิ่มสองตารางใหม่ใน `tables` ของ `workspace-db.ts` เพื่อไม่ให้ snapshot หนักขึ้น
- ตรวจ Man-Day ของแถว work, leave, travel รวมกันไม่เกิน 1 ต่อวัน

## 6. ขั้นตอนการแก้ไข

| ขั้น | ไฟล์ | งาน | ตรวจว่าเสร็จ |
|---|---|---|---|
| 1 | - | สำรองฐานข้อมูล | restore ลงฐานทดสอบได้ |
| 2 | `backend/database/add-timesheet.sql` (ใหม่), `schema.sql` | `ADD COLUMN IF NOT EXISTS`, `CREATE TABLE IF NOT EXISTS`, ใน transaction | รันซ้ำสองรอบไม่ error |
| 3 | `backend/prisma/schema.prisma` | เพิ่ม model และ `position`, `prisma generate` | `npm run build:backend` ผ่าน |
| 4 | `workspace-db.ts`, `types.ts`, `domain.ts`, `workspace.commands.ts` | ให้ `position` อ่านและแก้ได้ผ่าน `createUser` / `updateUser` | test เดิมผ่าน |
| 5 | `AdminUsers.tsx` | เพิ่มช่องตำแหน่ง | บันทึกแล้ว reload ค่าอยู่ |
| 6 | `timesheet.routes.ts`, `app.ts` | API และสิทธิ์ | test: คนอื่นอ่านและเขียนไม่ได้ |
| 7 | `src/lib/devhub/timesheet.ts` | สูตรคำนวณ | ข้อมูลตัวอย่างได้ Meeting 6, Document 3, Total 9.4, OT 4 ชม. |
| 8 | `src/pages/Timesheet.tsx`, `App.tsx`, `AppLayout.tsx` | หน้ากรอก | กรอกครบรอบได้ |
| 9 | `src/pages/TimesheetPrint.tsx` | หน้า A4 | เทียบกับไฟล์ตัวอย่างใน Chrome และ Edge |

**ลำดับ deploy:** สำรอง → รัน SQL → deploy backend → deploy frontend (คอลัมน์และตารางใหม่ไม่กระทบโค้ดเก่า)

**ย้อนกลับ:** deploy โค้ดเก่า และปล่อยตารางใหม่ไว้ ไม่ต้อง DROP

## 7. รายละเอียดหน้าจอ (โครงที่เสนอ รอยืนยัน)

### 7.1 `/timesheet` หน้ากรอกงานรายวัน
ใช้โครงเดียวกับหน้า `งานของฉัน` และตารางแบบหน้า `บัญชีผู้ใช้`

| ลำดับ | ส่วนของหน้า | คอมโพเนนต์ | แสดงอะไร / ทำอะไร |
|---|---|---|---|
| 1 | หัวหน้าเพจ | `AppLayout` | ชื่อ "Timesheet", คำอธิบาย "บันทึกงานรายวันและออกรายงาน" |
| 2 | ปุ่มด้านขวาของหัว | `Input type=month`, `Select`, `Button` | เลือกเดือน, เลือกรอบ (1-15, 16-สิ้นเดือน, ทั้งเดือน), ปุ่ม Export PDF |
| 3 | หัวรายงาน | `Card`, `Label`, `Input`, `Button` | ชื่อพนักงาน (อ่านอย่างเดียว), Position, Onsite, ปุ่มบันทึก |
| 4 | ตารางรายวัน | `Card`, `Table` | คอลัมน์ Date, Project/Job Case, Task Description, Man-Day, Total/Day, จัดการ |
| 5 | สรุป | `Card`, `Table` | Man-Day ตาม Project/Job Case, Total, Leave, OT (ชั่วโมง) |

**แถวในตาราง**
- แสดงครบทุกวันในรอบ เรียงตามวันที่
- เสาร์-อาทิตย์ที่ไม่มีข้อมูลแสดง "Day Off" สีจาง
- วันธรรมดาที่ไม่มีข้อมูลแสดง "ยังไม่กรอก"
- แถว OT อยู่ใต้แถวงานของวันเดียวกัน พื้นสีชมพู
- ปุ่มท้ายแถว: แก้ไข และคัดลอกจากวันทำงานก่อนหน้า (เฉพาะวันที่ยังไม่กรอก)

### 7.2 หน้าต่างแก้ไขรายวัน `TimesheetDayDialog` (คอมโพเนนต์ใหม่)
ใช้ `Dialog` แบบเดียวกับการแก้ไขผู้ใช้ เปิดจากปุ่มแก้ไขของแต่ละวัน

| ช่อง | คอมโพเนนต์ | กติกา |
|---|---|---|
| ประเภท | `Select` | งาน, Day Off, ลา, เดินทาง |
| Project/Job Case | `Select` | โครงการที่มองเห็น, Meeting, Document, อื่น ๆ (บังคับเมื่อเป็นงาน) |
| ระบุชื่อ | `Input` | แสดงเมื่อเลือกอื่น ๆ ไม่เกิน 100 ตัวอักษร |
| Task Description | `Textarea` | บังคับเมื่อเป็นงาน ไม่เกิน 1000 ตัวอักษร |
| Man-Day | `Input type=number` | 0 ถึง 1 ค่าเริ่มต้น 1, Day Off และเดินทางเป็นค่าว่าง |
| มี OT | `Switch` | เปิดแล้วแสดงเวลาเริ่ม, เวลาจบ, รายละเอียด OT, Man-Day ของ OT |

- ปุ่ม: ยกเลิก, บันทึก และ "ล้างวันนี้" (ถามยืนยันด้วย `AlertDialog`)
- Man-Day ของ OT ให้กรอกเองจนกว่าจะยืนยันกติกา
- รอบแรกรองรับงานปกติ 1 แถว และ OT 1 แถวต่อวัน

### 7.3 สถานะของหน้า

| สถานะ | สิ่งที่แสดง |
|---|---|
| กำลังโหลด | ข้อความ "กำลังโหลดข้อมูล…" |
| โหลดไม่สำเร็จ | `EmptyState` พร้อมปุ่มลองใหม่ |
| ยังไม่มีข้อมูลในรอบ | ตารางครบทุกวัน สถานะยังไม่กรอก |
| บันทึกสำเร็จ / ไม่สำเร็จ | toast ผ่าน `run()` และหน้าต่างไม่ปิดเมื่อไม่สำเร็จ |
| Super Admin ดูของคนอื่น | แสดงชื่อเจ้าของ ซ่อนปุ่มบันทึกและแก้ไข |
| กด Export ขณะมีวันยังไม่กรอก | `AlertDialog` บอกจำนวนวัน ให้กลับไปกรอกหรือพิมพ์ต่อ |

Super Admin เปิดหน้าของคนอื่นจากปุ่ม "Timesheet" ในหน้าบัญชีผู้ใช้

### 7.4 `/timesheet/print?from&to&userId` หน้าออก PDF
ไม่ใช้ `AppLayout` เป็นกระดาษ A4 แนวตั้ง พื้นขาว ตามไฟล์ตัวอย่าง

| ลำดับ | ส่วน | รายละเอียด |
|---|---|---|
| 1 | แถบคำสั่ง (ไม่พิมพ์) | ปุ่มกลับ และพิมพ์ / บันทึก PDF |
| 2 | หัวกระดาษ | โลโก้ `/brand/webpark-logo.png` ซ้าย, "Monthly Timesheet Report" สีน้ำเงินขวา |
| 3 | ข้อมูลรายงาน | Reporting Period, Employee Name, Position, Onsite |
| 4 | ตารางหลัก | Date (dd/MM/yyyy), Project/Job Case, Task Description, Man-Day, Total/Day และแถว Total Man-Day |
| 5 | ตารางสรุป | Project/Job Case กับ Man-Day |
| 6 | ตารางยอด | Total, Leave (สีส้มอ่อน), OT (สีชมพูอ่อน) |

ชื่อไฟล์ที่เสนอตอนบันทึก: `Monthly Timesheet Report - <ชื่อ> - <รอบ>` (ตั้งผ่าน `document.title`)

### 7.5 หน้าเดิมที่แก้
| หน้า | สิ่งที่เพิ่ม |
|---|---|
| `AppLayout` | เมนู "Timesheet" ต่อจาก "ปฏิทินรวม" ทั้งจอใหญ่และมือถือ |
| บัญชีผู้ใช้ | ช่อง "ตำแหน่ง" ในหน้าต่างสร้างและแก้ไข, ปุ่ม "Timesheet" ท้ายแถว |

## 8. ข้อควรระวัง
- ส่งวันที่เป็น `YYYY-MM-DD` ห้ามใช้ `toISOString()` กับ `work_date`
- `user_id` ตอนเขียนมาจาก token เท่านั้น
- ตัวอย่างหัวรายงานเป็น November แต่วันที่เป็นเดือน 10 ให้สร้างข้อความจากรอบจริง
- ข้อมูลเก่าจาก task แปลงเป็น Timesheet ไม่ได้ ต้องกรอกเอง

## 9. รอการยืนยัน (ค่าที่ใช้ในแผน)
| คำถาม | ค่าที่ใช้ |
|---|---|
| OT คิด Man-Day อย่างไร | ยังไม่กำหนด: ตัวอย่างคิด 4 ชม. = 0.4 |
| ใครดูของคนอื่นได้ | Super Admin ดูอย่างเดียว |
| ต้องอนุมัติหรือล็อกรอบไหม | ยังไม่ทำในรอบแรก |
| รอบรายงาน | เลือกได้: ครึ่งเดือนหรือเต็มเดือน |

ประมาณการรวม 4-6 วันทำงาน
