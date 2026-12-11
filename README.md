# Devhub

ระบบวางแผนและมอบหมายงานภายในบริษัทสำหรับทีม Development (แนวคิด Kanban คล้าย Trello)
พัฒนาต่อจากแนวทาง Technician Board / Dispatch / Notification ของระบบ FixFlow เดิม
ตามเอกสาร `ParkTalk_System_Planning_v1` — รุ่นนี้ครอบคลุม Phase 1 และบางส่วนของ Phase 2

## เริ่มใช้งาน

1. ติดตั้งด้วย `npm install` และ `npm ci --prefix backend`
2. สำหรับติดตั้งใหม่ รัน `psql -X -h localhost -p 5432 -U postgres -d postgres -f backend/database/install.sql` จากโฟลเดอร์หลัก สคริปต์จะสร้างฐาน `DevhubDATA` หากยังไม่มี แล้วใช้ `backend/database/schema.sql` เพิ่มตารางและการตั้งค่าเริ่มต้น
3. คัดลอก `backend/.env.example` เป็น `backend/.env` แล้วตั้ง `DATABASE_URL` และ `JWT_SECRET` ขนาดอย่างน้อย 32 ไบต์
4. หากยังไม่มี Super Admin ให้ตั้ง `DEVHUB_ADMIN_EMAIL`, `DEVHUB_ADMIN_NAME` และ `DEVHUB_ADMIN_PASSWORD` ชั่วคราวในสภาพแวดล้อมของคำสั่ง อีเมลต้องตรงกับโดเมนใน `system_settings.email_domain` แล้วรัน `npm run admin:bootstrap --prefix backend`
5. เปิดสองเทอร์มินัล รัน `npm run server:dev` และ `npm run dev` จากโฟลเดอร์หลัก จากนั้นเปิด `https://localhost:8080`

อ่าน [คู่มือการใช้งาน Devhub ฉบับ Word](docs/Devhub-User-Guide.docx) สำหรับขั้นตอนใช้งานและดูแลระบบ

ตรวจสอบ `GET /api/health` ผ่าน URL ของ frontend หรือผ่าน API ที่ `http://127.0.0.1:5000/api/health` จะได้ HTTP 200 เมื่อเชื่อมต่อฐานข้อมูลและพบการตั้งค่าระบบ หรือ HTTP 503 เมื่อฐานข้อมูลใช้การไม่ได้

เมื่ออัปเกรดระบบเดิม ใช้ `DATABASE_URL` ของฐานข้อมูลที่ใช้งานอยู่ แล้วรัน `psql -X -d ParkTalkDATA -f backend/database/rename-devhub.sql` โดยระบุชื่อฐานข้อมูลจริงแทน `ParkTalkDATA` หากใช้ชื่ออื่น สคริปต์จะเปลี่ยนชื่อบริษัทเดิมที่ระบบตั้งไว้เป็น Devhub และเก็บชื่อบริษัทที่ผู้ดูแลกำหนดเอง โดเมนอีเมล และบัญชีผู้ใช้ไว้

สำหรับฐานข้อมูลเดิม ให้รัน `backend/database/add-attachment-files.sql` ก่อนเปิดอัปโหลดไฟล์ในงาน ระบบเก็บไฟล์ใน PostgreSQL และรองรับไฟล์ขนาดสูงสุด 10 MB ต่อไฟล์
รัน `backend/database/add-task-covers.sql` เพื่อเปิดใช้งานภาพปกการ์ดบนบอร์ด
รัน `backend/database/add-board-lists.sql` เพื่อเพิ่มลิสต์กำหนดเองในบอร์ดเดิม
รัน `backend/database/add-project-list-colors.sql` บนฐานข้อมูลเดิมก่อนเริ่ม backend รุ่นที่รองรับสีลิสต์
รัน `backend/database/permissions-v2.sql` บนฐานข้อมูลเดิม (สำรองก่อน) ก่อนเริ่ม backend รุ่นที่ใช้สิทธิ์ตามบทบาทในโครงการ — สคริปต์แสดงรายชื่อที่ได้รับผลก่อน ยกระดับ Team Leader ที่เป็นสมาชิกเป็นหัวหน้าทีม และรันซ้ำได้
รัน `backend/database/permissions-v3.sql` บนฐานข้อมูลเดิมก่อนเริ่ม backend รุ่นที่มีบทบาทผู้ชมและโครงการส่วนตัว — เพิ่มค่า viewer และคอลัมน์ is_private (ทุกโครงการเดิมยังไม่เป็นส่วนตัว) และรันซ้ำได้

สำหรับ deployment ให้ตั้ง reverse proxy ของ frontend ให้ส่ง `/api` ไปที่ backend หากแยก origin ให้ตั้ง `VITE_API_BASE_URL` (รวม `/api`) ก่อน build และเพิ่ม origin ของ frontend ใน `CORS_ORIGINS` ฝั่ง backend
ตั้ง `TRUST_PROXY` (จำนวนชั้นของ proxy เช่น `1`) เมื่อ backend อยู่หลัง reverse proxy เพื่อให้การจำกัดจำนวนครั้งเข้าสู่ระบบแยกตามผู้ใช้แต่ละเครื่อง ไม่ใช่นับรวมทั้งองค์กร

การเข้าสู่ระบบผิด 5 ครั้งใน 15 นาทีจะล็อกบัญชีนั้น 15 นาที และการเปลี่ยนหรือตั้งรหัสผ่านใหม่จะทำให้ token เดิมทุกเครื่องใช้ไม่ได้

### ฐานข้อมูลที่เคยใช้ Demo

รัน `backend/database/schema.sql` เพื่อเพิ่มตารางรายการโปรดสำหรับฐานข้อมูลเดิม สร้างหรือยืนยันบัญชีผู้ดูแลจริง แล้วสำรองฐานข้อมูลและรัน `backend/database/remove-demo.sql` บนฐานข้อมูลที่ต้องการล้าง สคริปต์ใช้รหัสและข้อมูลจาก seed เดิม พร้อมตรวจข้อมูลที่เชื่อมโยงก่อนลบ ถ้าบัญชีตัวอย่างยังถูกอ้างอิงอยู่ สคริปต์จะปิดบัญชีและเก็บรายการอ้างอิงไว้

ข้อมูลจาก localStorage รุ่นเก่าจะไม่ถูกโหลดเข้าระบบใหม่หรืออัปโหลดเอง เพราะอาจมีทั้งข้อมูลจริงและข้อมูลตัวอย่างในคีย์เดียวกัน

## หน้าจอ

| Route | หน้าที่ |
|---|---|
| `/login` | เข้าสู่ระบบด้วยอีเมลบริษัท |
| `/dashboard` | ภาพรวม, อัตราส่งตรงเวลา, เวลาปิดงานเฉลี่ย, แก้ไขซ้ำ, Export CSV |
| `/my-tasks` | งานของฉัน แยกเลยกำหนด / ใกล้ครบ / รอตรวจ, งานที่เปิดให้รับ |
| `/projects` | โครงการ, สมาชิก, บทบาทในโครงการ, Board |
| `/projects/:id/board` | บอร์ด 9 ลิสต์ (Open → To Do → In Progress → Review → Testing → Deploy → Done + Standby, Documents), ลากการ์ดข้ามลิสต์และจัดลำดับในลิสต์, เพิ่มการ์ดในลิสต์, ฟิลเตอร์, ไทม์ไลน์, กิจกรรมล่าสุด |
| `/tasks/:id` | รายละเอียด, มอบหมาย/โยกย้ายพร้อมเหตุผล, เปลี่ยน Due Date, Review, Checklist, ลิงก์แนบ, ความคิดเห็น + @mention, Activity Log |
| `/team/workload` | ภาระงานของสมาชิก |
| `/calendar` | ปฏิทิน เดือน/สัปดาห์/วัน, กดวันเพื่อสร้างงาน |
| `/notifications` | แจ้งเตือนในระบบ + กล่องอีเมลออก |
| `/admin/users` `/admin/permissions` `/admin/settings` `/admin/audit-logs` | สำหรับ Super Admin |

## กฎของบอร์ด

- การ์ดที่มี Reviewer ต้องผ่าน **Review** ก่อนเข้า Testing / Deploy / Done
- ลากการ์ดออกจาก Review ไปข้างหน้า = ผ่านการตรวจ, ลากย้อนกลับ = ส่งกลับแก้ไข (ต้องใส่เหตุผล)
- Done ปิดได้เฉพาะผู้ตรวจรับหรือหัวหน้าทีม
- สร้างการ์ดใหม่ได้ใน Open, To Do, In Progress, Standby, Documents
- Documents ไม่ถูกนับกำหนดส่ง

## โครงสร้าง

- `src/lib/devhub/store.ts` จัดการเซสชันและโหลดข้อมูลผ่าน `/api/workspace` คำสั่งแก้ไขใช้ `POST /api/workspace/actions/:name`
- `src/lib/devhub/domain.ts` และ `permissions.ts` กำหนดกฎงานและสิทธิ์ที่ backend ใช้ตรวจสอบก่อนบันทึก
- `backend/src/lib/workspace-db.ts` อ่านและเขียนข้อมูลตามตาราง PostgreSQL ภายในธุรกรรมเดียว
- ตัวตรวจงานใกล้ครบกำหนดทำงานจาก backend ทุก 1 นาที อีเมลที่เปิดใช้งานจะเข้าคิวในฐานข้อมูลและต้องมีตัวส่ง SMTP เพื่อจัดส่งจริง

ทดสอบด้วย `npm test` และ build ด้วย `npm run build` กับ `npm run build:backend`
