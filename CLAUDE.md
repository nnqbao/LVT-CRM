# LVT CRM — Claude Code Instructions

## Scope and operating boundaries

- Work only inside this repository. Never scan `/Users/vsc_agent`, the user home, sibling workspaces, or unrelated projects.
- Start with `git status --short`. Preserve unrelated dirty and untracked files.
- Prod has live customers: make every change in the sandbox checkout `~/projects/sandbox-lvt-crm` first; promote to `~/projects/LVT-CRM` only after the owner approves. Environments, release flow, deploy commands and backups: `AGENTS.md` → *Môi trường, quy trình phát hành và vận hành*.
- Never modify or commit `ios-uikit-lvt.zip`, archives, `.derivedData`, runtime caches, logs, secrets, credentials, or local environment files.
- Do not read macOS Keychain, `.env*`, token stores, OAuth data, private backups, or files outside this repository unless the owner explicitly asks for a narrowly scoped operational task.
- Do not commit, push, deploy, restart services, delete external data, or change production configuration unless explicitly requested.
- If discovery is needed, inspect this repository only. Prefer targeted file reads/searches over broad filesystem scans.

## Project map

- Web: React 19 + Vite under `src/`.
- Backend: self-hosted Convex under `convex/`.
- Private file gateway and production static server: `scripts/serve-production.mjs` plus `scripts/lib/`.
- Standalone native UIKit app: `ios-uikit-lvt/` (`vn.lvt.crm.uikit`).
- Existing SwiftUI workspace: `ios-app/`; preserve it unless the task explicitly targets it.
- Android app: `android-app/`; touch only when explicitly in scope.
- Any Android / iOS UIKit change must bump the Profile version (`versionName` / `MARKETING_VERSION`) and build number. See `.cursor/rules/native-app-version.mdc`.
- Tests: Node test runner under `tests/*.test.mjs`.
- Production frontend: `https://thcslevantam.ai.vn` (official domain since 2026-11). `https://lvt.vscgroup.io.vn` serves the same app and must stay up: Android ≤ 3.0.1 / iOS ≤ 4.0.2 load it in their WebView, and it is the passkey RP id (`DEFAULT_RP_ID`, `.well-known` association files). Never redirect it or change the RP id without new app releases.
- Convex is **self-hosted on the Mac mini since 2026-11-08** (Convex Cloud retired): each checkout runs its own backend from `infra/convex-local` (Docker/colima), exposed through the Cloudflare tunnel `n8n-macMini` — prod `https://convex.thcslevantam.ai.vn` / `https://convex-site.thcslevantam.ai.vn`, sandbox `https://sandbox-convex.thcslevantam.ai.vn` / `https://sandbox-convex-site.thcslevantam.ai.vn`. Deploy/codegen only through `scripts/lvt-convex-local-env.sh` (the npm scripts: `convex:dev` only from a `LVT_CONVEX_ROLE=sandbox` checkout, `convex:deploy` only from `LVT_CONVEX_ROLE=prod` with `LVT_CONVEX_CONFIRM_PROD=local-prod` and a clean tree). Admin keys live in the Keychain (`LVT_CONVEX_ADMIN_KEY_ITEM`); never print, inline or commit them. Android ≥ 3.0.2 / iOS ≥ 4.0.3 talk to the self-hosted prod; older builds pointed at Convex Cloud. **Machine-local values (Convex ports, compose project name) live only in the untracked `infra/convex-local/.env` of each checkout (template `infra/convex-local/.env.example`, registry `~/ops/docs/convex-ports.md`). Never write a port number or a per-checkout name into a tracked file: sandbox and prod are separate checkouts and commits move between them, so a literal would conflict or point the other copy at the wrong port (`tests/machine-local-config.test.mjs` fails on it). Never use 3210/3211/6791 (another project's backend).**
- **Phones first** (owner 2026-12-22): teachers almost only use phones. Design and verify every UI change at 360 and 390 px through the real workflow before desktop.
- UI changes (web, Android, iOS) follow `DESIGN.md`; read it before touching screens or styles.
- Cursor agents also load `.cursor/rules/*.mdc` (core + import always-on; work/auth rules by glob). Keep those rules in sync when changing invariants.

## Engineering discipline

1. Read the relevant implementation, schema, tests, and call sites before editing.
2. State assumptions when the source does not establish a business rule; do not invent one.
3. Make the smallest coherent change and preserve unrelated work.
4. Backend authorization and invariants are the source of truth. UI visibility is only UX and never sufficient enforcement.
5. Treat external storage, database state, cache state, and client state as separate failure domains.
6. Prefer staged operations, atomic publication, soft-delete, and compensating cleanup over destructive in-place flows.
7. Do not report completion without real tests/builds and relevant end-to-end verification.
8. Never fabricate command output, deployment state, live behavior, or test results.

## Authorization and privacy invariants

- `admin` and `moderator` are operational managers; only `admin` has supreme settings/account authority.
- A `moderator` with a `departmentId` is scoped to that department in Công việc (create/list/edit/delete/review/archive only documents whose every assignment is that department or its members; plus anything they see as creator/assignee), Báo cáo (`view_all` narrows to department + self), Đánh giá nhân sự and Ghi nhận lỗi (targets in that department only; level rules unchanged). Out-of-scope writes fail with `MODERATOR_DEPARTMENT_SCOPE`. A moderator without a department stays school-wide; `admin` is never scoped; duties, homeroom/attendance, boarding, notifications, hub/group chat and settings stay school-wide. Enforce server-side via `convex/moderatorScope.ts` (`moderatorDepartmentScope`).
- **Giám thị** is menu access `supervisor` on `attendance` (menu **Điểm danh**, `/diem-danh`) only — never a fourth `users.role`. Create/update of permission groups must reject `supervisor` on any other menu (including `homeroom`) with `INVALID_MENU_ACCESS`; `attendance` itself accepts only `hidden` or `supervisor` for ordinary users (admin/mod get it by role). Legacy `edit` normalizes to `view` and must not be reused as Giám thị. `supervisor` makes the Điểm danh menu visible but does not satisfy generic `view_all` checks or grant another module (no homeroom access). Old `homeroom=supervisor` groups are moved by `permissionGroups:migrateSupervisorToAttendance`.
- **Bảo mẫu** — owner 2026-12-11: the one deliberate fourth `users.role`, value `nanny` (label "Bảo mẫu"), for seasonal Bán trú staff; the "never a fourth role" rule above is about Giám thị only. A Bảo mẫu has fixed access Nghiệp vụ bán trú (`nannyMenuAccess`, never read from a permission group, every other menu at the no-group default) and never keeps a Tổ chuyên môn, chức vụ, nhóm quyền or Phòng ban: `users.create/update` strip them and delete `unitMembers` (duty rosters resynced). Bảo mẫu are hidden from every school staff list and rejected as targets elsewhere (`isStaffDirectoryUser`, `NANNY_NOT_ALLOWED`): work, duties, people-review, ghi nhận lỗi, reports, teachers/timetable/GVCN, Tổ/Phòng ban, chức vụ counts, chat pickers. They stay visible only in Thiết lập người dùng (and its export), Bán trú Phân công and Đánh giá bảo mẫu. A Bảo mẫu signs in with a **tên đăng nhập** instead of email (owner 2026-12-21, `convex/loginId.ts`: 3–32 lowercase a–z/0–9, stored in `users.email` / the password account id; create/update require it for `nanny` and email for every other role — `INVALID_USERNAME` / `INVALID_EMAIL`; sign-in accepts either; forgot-password refuses it with `PASSWORD_RESET_USERNAME`, the admin resets instead). Each lớp bán trú's Phân công has two groups, Giáo viên phụ trách bán trú (non-nanny with Nghiệp vụ/Quản lý or admin/mod) and Bảo mẫu bán trú (role `nanny`); the group follows the account role (`boardingStaffKind`), and saving needs at least one person (`BOARDING_STAFF_REQUIRED`). Đánh giá bảo mẫu lists active Bảo mẫu accounts (plus anyone already scored that year); only Bảo mẫu can receive a violation.
- **Bán trú (lớp bán trú, phần ăn)** — owner 2026-12-11, `convex/boardingMeals.ts` + `convex/boardingPolicy.ts`: menu `boarding` has two extra levels valid on that menu only, `boarding_staff` (**Nghiệp vụ bán trú**) and `boarding_manager` (**Quản lý bán trú**); legacy `view`/`view_all` there still only mean the Kỳ bán trú list. admin/mod count as Quản lý. Quản lý sees every lớp bán trú and alone creates/edits/deletes lớp (delete blocked while it has students), assigns Nghiệp vụ users, adds/moves/removes students, imports the school's Excel (matches existing students only, never creates one) and sets the Phật giáo / Công giáo chay calendars. Nghiệp vụ works only on the lớp assigned to them (`boardingClassStaff`): view, each student's meal (diet, manual chay / ăn mặn days, **Lưu ý dị ứng**). One active lớp bán trú per student and school year. Chay cả năm eats the Phật giáo menu. Regular classes are never listed in Bán trú. The allergy note must stay the most prominent element on every Bán trú screen and export. Đợt 2: one school-wide **Thực đơn** per day (Bình thường / Chay Phật giáo / Chay Công giáo + tráng miệng), Quản lý only writes it; **báo cơm** (chốt ăn / không ăn) is Quản lý only (góp ý tập huấn 2026-12-21, `mealEditState`; the old 09:00 cut-off no longer applies), Nghiệp vụ read it; **điểm danh cuối buổi** never for a future day, Nghiệp vụ today only, Quản lý also earlier days (`boardingClassDays`). Nghỉ học (`homeroomClasses.withdrawStudent`) ends bán trú from that date (`leaveBoardingOnWithdraw`) and notifies Quản lý + the lớp's Nghiệp vụ (bell + push); push and bell text never carry the student's name. **Đánh giá bảo mẫu** (`convex/boardingEval.ts`): Quản lý bán trú (and admin/mod) record violations against an editable criteria list (seeded with the school's 18; events snapshot label + points), write a comment and decide Tiếp tục / Ngưng hợp tác **by hand** (no automatic threshold); Bán trú `view_all` (BGH) reads and exports; Nghiệp vụ bán trú / bảo mẫu never see evaluations, not even their own; the list is Bảo mẫu accounts **plus everyone in that school year's Phân công, giáo viên phụ trách included** (góp ý tập huấn 2026-12-21, `isEvalTarget`); a violation may carry an optional private photo (JPG/PNG, purpose `boarding-eval`, `/api/boarding-eval/files/:eventId`, readable by whoever reads the evaluations). Score = 100 − Σ points × count per school year (month filter).
- **Góp ý** (owner 2026-12-12, `convex/feedback.ts` + `convex/feedbackPolicy.ts`): menu `feedback` (`/gop-y`) is not a permission-group menu. Only Ban giám hiệu (active `role === "user"`, position level 4–5, no pending password change) read entries, statistics and the web-only bell, mark Đã xem / Đã xử lý and soft-hide spam (`FEEDBACK_FORBIDDEN` otherwise). Administrator sees the menu and manages the two public links (copy, QR, pause, new link) but never the content, counts or averages; moderators and Bảo mẫu get nothing (the sidebar rule ignores `canManageOperations`). Public form `/gui-gop-y/<token>` (192-bit token, rendered outside `ConvexAuthProvider`): 1–5 stars required, text optional ≤ 2000, fully anonymous — `submit` never reads identity and entries store no submitter field; the per-browser key only feeds the separate `feedbackRate` counters (3 per browser per day, 120 per link per hour). "Tạo link mới" invalidates the old link at once. New entries notify BGH in the web bell only (`feedback:bell`, never `notifications:feed`, which the Android app turns into phone notifications); bell text never carries the comment.
- **Sổ văn bản** (owner 2026-12-16, `convex/officeRegister.ts` + `convex/officeRegisterPolicy.ts`, menu `register` `/so-van-ban`, not a permission-group menu): sổ đăng ký văn bản đến / đi per Nghị định 30. Văn thư (admin/mod) write; Ban giám hiệu (active `role === "user"`, level 4–5) read; nobody else (`REGISTER_FORBIDDEN`). `seq` = số trong sổ per direction and calendar year, never reused (deleted rows count). Fields are suggested by `/api/register/extract` (gateway, văn thư only): `scripts/lib/document-extract.mjs` reads the file **on this server only** — pdftotext for electronic PDFs, pdftoppm + Tesseract `vie` for scans/photos, DOCX XML — through stdin/stdout, never writing the document to disk, then `scripts/lib/document-fields.mjs` parses the NĐ30 layout; the UI always shows the note that scans may be recognised less accurately than electronic PDFs. Files are private `cvx_` objects staged through the gateway (purpose `register`), downloaded via `/api/register/files/:entryId` (`authorizeFileDownload`). **Công khai** (`isPublic`) shows an entry in Hồ sơ công khai and then lets every staff member (never Bảo mẫu) download its file. **Chia sẻ** (góp ý tập huấn 2026-12-21, `registerShares`): văn thư shares one entry with people / Tổ chuyên môn / Phòng ban (never Bảo mẫu); those people see the Sổ văn bản menu with only "Văn bản được chia sẻ với tôi" (`sharedWithMe`, session `hasSharedRegister`) and may download that file (`sharedEntryIdsFor`), never the books.
- **Hồ sơ công khai** (owner 2026-12-16, `convex/publicRecords.ts` + `convex/publicRecordsPolicy.ts`, menu `records` `/ho-so-cong-khai`): Thành tích, Biên bản tập thể, Hội nghị viên chức và người lao động (per school year) plus the Sổ văn bản entries marked Công khai. Every active staff account except Bảo mẫu reads; văn thư (admin/mod) add/edit/soft-delete (`RECORDS_FORBIDDEN`). Minh chứng files: private `cvx_` objects, purpose `records`, `/api/records/files/:recordId`. Tabs are managed by văn thư (góp ý tập huấn 2026-12-21, `recordCategories` + `mergeCategories`): add (`cat_…` keys), rename, reorder, remove only when no active record uses the tab in any year (`RECORDS_CATEGORY_NOT_EMPTY`); Công văn công khai stays the fixed last tab.
- Điểm danh: Giám thị saves **today** only; admin/mod today or a past date of the school year; never the future. Saving a class writes every enrolled student (absent → `excused` unless the GVCN already set `unexcused`), records a correction for each changed status, and upserts `attendanceClassDays` (no row = "Chưa điểm danh"). GVCN (or admin/mod) only toggles absent rows between `excused` / `unexcused`; reason/note is optional. The camera import is retired (`ATTENDANCE_CAMERA_IMPORT_RETIRED`); its old rows stay readable.
- App shell (Android / iOS WebView of the web app): sign-in stays native (password, vân tay / Face ID, passkey). The WebView gets its own Convex Auth session only via `appHandoff:issue` (signed-in, active, no pending mandatory password change) → single-use 60 s code, only its SHA-256 stored → `signIn("app-handoff", { code })`. The code travels over the origin-restricted native bridge (`src/lib/appBridge.js`), never in a URL; never share one refresh token between app and WebView (Convex Auth reuse detection ends the session). "Đăng xuất" in the WebView ends the web session and the app then ends its own. Outside the app the bridge is a no-op.
- Do not disable, delete, or demote the last active admin (`LAST_ACTIVE_ADMIN`).
- Login failures stay distinct and blocking: invalid credentials, `ACCOUNT_LOCKED`, `USER_NOT_ACTIVE`.
- `loginLockedAt` is enforced at sign-in **and** on authenticated calls (`currentUserOrThrow`).
- Forgot-password sends email **before** rotating credentials. Mail failure must not leave an unknown password. Per-user cooldown only; do not add IP rate limits.
- Profile password change requires `currentPassword`. The forced `mustChangePassword` gate (web / Android / iOS) only sends `newPassword`.
- Work access requires an active account with no pending mandatory password change. Ordinary users also require the `work` menu not to be hidden.
- "Việc của tôi" (`personalTodos`) is owner-only (not even admin/mod) — except the optional **Người duyệt** (owner 2026-12-21, `canApproveTodoFor`: active `role === "user"` at level ≥ 4, or a strictly higher level in the owner's Tổ chuyên môn; never self): that one approver sees only the todos naming them (`listToApprove`), and decides **Duyệt trước khi làm** (the owner cannot tick done until approved, `TODO_PLAN_NOT_APPROVED`) and/or **Duyệt khi hoàn thành** (ticking sends it for approval; approve sets `completedAt`, return needs a reason); bell + push carry the owner name and step only, never the todo text; omitted approver fields on update keep the settings (older app builds) and independent of the `work` menu access and work-document approval; the Công việc menu is shown to every active user except Bảo mẫu (role `nanny`), with only that tab when `work` is hidden. The same owner-only items show as **Lịch riêng của tôi** in Lịch công tác cá nhân (`PersonalScheduleSection`, Tổ IT report 2026-12): never sent to BGH, never on the shared sheet; since 2026-12-22 the only create button on that tab is **Tạo lịch công tác cá nhân** (the owner's private item, merged into the calendar in the browser only, never in the schedule cache).
- Work-document create/update/delete operations require the operational-manager `work:write` gate.
- Every protected Convex mutation/query must re-check authorization server-side.
- Every private-file metadata/download request must authenticate and authorize the current user.
- Never put bearer tokens, OAuth tokens, Drive IDs intended to remain private, passwords, or secrets in public URLs, logs, source, bundles, commits, or error messages.
- Cached file content is never public. Authorization is checked before serving server cache and before clients reuse local cache.
- A revoked session or removed file permission must not be bypassed by browser/iOS cache.
- Ghi nhận lỗi: `recordFault` pushes the evaluated person only (never the recorder self-recording) with the date only — never the reason ("Ghi nhận lỗi mới"). The derived bell item (`people:staff_fault:{faultId}`, kind `people`, 30 days) goes to that person only, opens **Lỗi của tôi** (`staff-faults`, else Hồ sơ của tôi in `people-review`) and is omitted when they can open neither. Feed title/description never carry the reason (Android shows feed text on the lock screen). The Android/iOS apps have no Ghi nhận lỗi / Đánh giá nhân sự screens: a kind `people` bell or push opens that web page (`/ghi-nhan-loi` or `/danh-gia-nhan-su`, from the feed `menu`, else by `sourceType`) in Custom Tabs / Safari View Controller.
- Evaluation files (`canUploadTeamEvaluation`, owner 2026-12-22): tổ trưởng / tổ phó upload for subordinates of their Tổ **by position level, whatever either account's role** — members with an admin/văn thư account included, and a tổ trưởng who is admin/mod too.
- "BGH đánh giá" approval (`convex/peopleReviewPolicy.ts`): a comment written by admin/mod (văn thư, allowed for 1–3★ targets) is stored `pending` (`writtenOnBehalf`); one written by BGH (active non-ops, level ≥ 4) is `approved` at once; rows without `status` are legacy approved. Only approved comments lock the period file (`EVALUATION_FILE_LOCKED`) and fill the one-per-evaluator slot; an approved on-behalf comment counts as the approving BGH member's. Pending/returned comments are visible only to the writer, in-scope admin/mod and eligible BGH approvers — never the evaluated person or tổ trưởng. Approve/return (`reviewEvaluationText`) needs a BGH member who could write that comment for the target under the existing rule, not already counted on that file, matching `submittedAt` (`EVALUATION_TEXT_CHANGED`); return needs a reason (`EVALUATION_RETURN_REASON_INVALID`); the writer edits and resubmits (`resubmitEvaluationText`, back to `pending`). Approvers get bell "Nhận xét chờ duyệt" + push; the writer gets bell + push on approve/return. Pushes and feed text never include the comment or the return reason.

## Góp ý tập huấn 2026-12-21 (owner decisions)

- **Cỡ chữ** (owner 2026-12-22, `src/lib/textSize.js`): the app never follows the phone's system font size (Android WebView textZoom broke the screens); people choose Vừa / Lớn / Rất lớn in the avatar menu, saved per device. CSS keeps plain px: `scripts/lib/text-scale-css.mjs` multiplies every font-size / fixed line-height by `--lvt-text` at build time (choice ÷ measured system zoom). Never set text sizes in inline styles, and check new screens at 360 px with Rất lớn.
- **Approved completions stay viewable** (owner 2026-12-22): `reviewedCompletions` (latest 100, "Xem lại việc đã duyệt hoàn thành") and the member rows of Việc tôi tạo carry the file bằng chứng for whoever may review that submission.

- **Tự duyệt 18:00** (`convex/autoApprovePolicy.ts`, `convex/crons.ts` every 10 min): a Lịch công tác tuần still `submitted` or a work document still `pending` (not returned) is approved by the system at 18:00 Vietnam time of its submission day (submitted at/after 18:00 → 18:00 next day). Stored as `autoApprovedAt` (no approver id), shown "Duyệt tự động bởi hệ thống lúc 18:00", locks a work document like a BGH approval (`isWorkApprovalLocked`); an edit clears it.
- **No new Bảo mẫu accounts** (`NANNY_ROLE_RETIRED`, `ASSIGNABLE_ROLES`): the school's bảo mẫu are teachers. Phân công of a lớp bán trú picks Giáo viên phụ trách and Bảo mẫu from the same teacher pool; the slot is stored per `boardingClassStaff.kind` (older rows: from the role). Đánh giá covers everyone in Phân công. Legacy nanny accounts keep working.
- **Chay Phật giáo 1-15 / 14-30** (`buddhistLunarDays`, `convex/lunarCalendar.ts`): computed from the lunar day (a 29-day month has no 30); legacy `buddhist` reads as 1-15. Lịch ngày chay keeps only Công giáo.
- **Lớp học and Điểm danh are hidden for everyone** (`RETIRED_MENUS`), as are Thiết lập giáo viên / lịch dạy / môn học / loại kiểm tra (`RETIRED_SETTINGS`, owner 2026-12-22); data and rules stay. The student list lives in Bán trú: the import creates missing students with their lớp chính for that school year (`createMissing`, `createSchoolStudent`, creating the homeroom class when missing) and Quản lý can add one "Học sinh mới".
- **Phòng ban leaders assign work** (`canAssignViaUnit`): Trưởng phòng → every other member, Phó phòng → plain members; never admin/mod accounts or a BGH member above the leader; a leader may create work even below 2★. Documents store `sourceKind` (`bgh` | `department` | `unit`, `workSourceKind`); Việc được giao is split into Việc từ BGH / Tổ chuyên môn / Phòng ban.
- **Thiết lập AI** (owner 2026-12-21, `convex/ai.ts` + `convex/aiPolicy.ts`, menu `ai-settings` `/thiet-lap-ai`): visible only to the Super Admin emails in the Convex env `LVT_AI_SUPER_ADMINS` (never by role, never in git). The VSC Anthropic key is the Convex env `ANTHROPIC_API_KEY` (set from `~/ops/secrets/anthropic-vsc.env` with `convex env set`, never printed, stored or returned). Default model `claude-haiku-5-5`, default limit 10 USD/month; `runClaude()` is the only caller of the API: refuses once the month's spend (Vietnam month) reaches the limit (`AI_BUDGET_EXCEEDED`) and logs every call in `aiCalls` (tokens, cost, success).
- **Tóm tắt AI** of a Sổ văn bản entry (~100 words, `registerEntries.aiSummary`): văn thư only, via the gateway `POST /api/register/summarize/:entryId` (reads the stored file in memory, extracts text on this server, then `officeRegister.summarizeFromText`); shown in Sổ văn bản, Văn bản được chia sẻ and Hồ sơ công khai.
- **Hồ sơ công khai lists only Sổ văn bản entries marked Công khai**: no new hồ sơ from that menu. "Chưa phân loại" is the fixed leftmost tab (entries without a valid `recordCategory`); "Thêm hồ sơ" in a tab puts chosen Công khai entries in that tab (`assignToCategory`); removing a tab moves its entries back to Chưa phân loại.
- **Trợ lý** (chat bottom right, `src/assistant/`): rule-based only, never AI. Data answers come from the person's own data (`assistant.myDay`: approved công tác, own việc riêng, own lỗi, thực đơn; `work.listMine`); how-to answers from `src/assistant/guideIndex.json` (built by `npm run guide:build`); anything else gets "Xin lỗi bạn, tôi chỉ có thể trả lời các câu hỏi trong hệ thống Lê Văn Tám DMS".
- App name: **THCS Lê Văn Tám DMS** (subtitle "Hệ thống quản lý số"); the installed phone apps keep their store name until a new release.

- **Báo cáo → Bán trú** (owner 2026-12-22, `boardingMeals.dayReport`, `boardingReportScope`): today's menu (mặn / chay) and học sinh không ăn = absent in điểm danh cuối buổi. Quản lý bán trú, admin/mod and BGH see every lớp; Nghiệp vụ only assigned lớp (either slot); other menu holders see the menu only. A lớp without điểm danh is listed as such. The teacher list stays in Bán trú → Giáo viên tham gia.
- **Nghỉ bán trú** (owner 2026-12-22): `boardingMenus.closed` holds the reason of a day without meals (Quản lý: one day in Thực đơn, a period with `setClosedDays`, or "Nghỉ …" in the menu Excel — the caterer's monthly file is imported as it is, `parseCatererSheet`, chay columns missing there keep what was entered, and weekdays of that month without a menu become nghỉ "Không có thực đơn" (`menuGaps`, a preview checkbox, preselected only when the file covers at least half the month; never a day with điểm danh or, when the day is not in the file, a menu already entered)); a weekend without a menu counts as nghỉ. Everything goes through `closedReasonOn`: portions 0, điểm danh refused (`BOARDING_DAY_CLOSED`), no "chưa điểm danh". Marking keeps the dishes.
- **One lớp bán trú = one bảo mẫu** (owner 2026-12-22, replaces every earlier "Giáo viên phụ trách + Bảo mẫu, two groups" rule): "giáo viên phụ trách bán trú" and "bảo mẫu" are the same person; the UI says Bảo mẫu, the nhóm quyền keeps its name. A bảo mẫu has no other lớp that school year (`BOARDING_NANNY_BUSY`), a lớp has exactly one (`BOARDING_NANNIES_MAX`), is named Cô / Thầy + given name from `users.gender` (Thiết lập người dùng; `boardingClassName`, a name that still fits is kept by `keepsClassName`; earlier names stay in `importNames` for the school's Excel), is all **NAM** or all **NỮ** (required, always shown with `BoardingGenderBadge`; a male bảo mẫu keeps only lớp NAM, a female one either — `canKeepBoardingClass`, also when the class or the account changes gender) and has a required phòng ngủ fixed for the year; several lớp may share one phòng (Hội trường, 7/5).
- **Kỳ bán trú → nhóm quyền** (owner 2026-12-22): teachers newly added to a kỳ (admin/mod, `boarding.create/update`) move to nhóm quyền code `GVPTBT`; ordinary accounts only, never when it lowers a menu level (`keepsMenuAccess`), audited `user.boarding_teacher_group`; removing them changes no group.
- **Lịch công tác: where to create, and colours** (owner 2026-12-22): Lịch công tác cá nhân creates only the owner's private item; văn thư, tổ trưởng/tổ phó and Trưởng/Phó phòng ban create for others on **Lịch công tác chung** (create button + Import Excel). A Phòng ban leader creates like a tổ trưởng (`scope: "team"`, live at once, never on the sheet or PDF) for the members `dutyTargetRoute` allows (`canAssignViaUnit`; never admin/mod or BGH at/above their level; no whole-unit pick). `duties.sourceKind` (`school` | `department` | `unit`, `dutySourceKind` for older rows) drives the colours `--lvt-src-*`, always with a label. `duties.teamSchedule` lists tổ / phòng ban rows under the shared sheet for creator, participants and view-all only.

## Tổ chuyên môn and Phòng ban

- **Tổ chuyên môn** = table `departments` / `users.departmentId` (UI label only changed; code keeps "department"). One per user; drives moderator scope, tổ trưởng rules, permissions and Tổ work rosters.
- **Phòng ban** = table `units` + `unitMembers` (many-to-many, no permissions, admin-only settings `/thiet-lap-phong-ban`, `units:write`). Delete is blocked while it has members. Thiết lập người dùng also edits them (owner 2026-12-22): one row per Phòng ban with its own chức vụ (`users.create/update` `units`, omitted = unchanged → `units.setUserUnits`); one Trưởng phòng per Phòng ban, a new one replaces the old.
- Công tác: văn thư (admin/mod, and BGH in the reviewer editor) may pick `unitIds`; team leads may not (`DUTY_UNIT_FORBIDDEN`). Members are stored as `unitUserIds` (working + approved copy) and resynced on every membership change for duties ending today or later (`convex/unitRoster.ts`); `unitUserIds` never triggers weekly re-approval, `unitIds` does. The sheet shows the Phòng ban name.
- Công việc: admin/mod rows are Tổ / Phòng ban / Cá nhân. A Phòng ban row (`type: "unit"`, member snapshot in `userIds`, approvers excluded, `WORK_UNIT_EMPTY` / `WORK_UNIT_DUPLICATE`, non-ops `WORK_UNIT_FORBIDDEN`) becomes an individual-type work item labelled with `unitId`. Owner rule for duplicates (`convex/workAssignmentPlan.ts`): a person reached by more than one row gets personal work belonging to no Tổ/Phòng ban — they drop out of the Tổ roster (individual-assignee exclusion) and of the Phòng ban item, and each Phòng ban task that reached them becomes their own individual item, merged with an identical Cá nhân row. Edits compare the planned items (`workAssignmentsUnchanged`); the edit form reads the saved rows (`formAssignments`).

## Work-document business invariants

- Approval is **creator-based** (`workDocumentRequiresApproval`, stored as `officeDocuments.requiresApproval`; legacy rows without the flag fall back to the creator's current role):
  - Created by **admin/moderator** (văn thư): requires Ban giám hiệu approval. At least one approver is mandatory (`WORK_APPROVER_REQUIRED`). Status stays `pending` until **every** designated approver approves, then becomes `approved` (released).
  - Created by anyone else: released immediately (`status: "approved"`, no approvers).
  - Exception: a văn thư document whose only assignee is the creator (individual assignment(s) holding just the creator, no department) is released immediately with no approvers (`workDocumentNeedsApproval`, re-decided on every edit); creator plus anyone else or any department follows the normal BGH approval.
  - Exception (owner 2026-12-22, `isOwnTeamWorkAssignment`): an admin/mod who is also **tổ trưởng** (3★) or **Trưởng phòng** of a Phòng ban (not Phó) giving work only to individual people they lead (`ownTeamMemberIds`: their Tổ below 3★; every member of that Phòng ban below 4★, admin/mod accounts of any Tổ included and outside a moderator's department scope too; plus self) releases it immediately, like any leader (`sourceKind: "department"` / `"unit"`). They review completions of the `unit` ones as Trưởng phòng. Their whole own Tổ counts as those people (2026-12-22). Anyone else, another whole Tổ or a whole Phòng ban in the document → normal BGH approval. Their own edit keeps this unless Ban giám hiệu (or the 18:00 rule) had approved the document; an edit by another admin goes to BGH.
- Who may create work (`canCreateWorkDocuments`): admin/mod and any non-ops user at level ≥ 2. Level 1 and users without a position cannot (`ASSIGNMENT_CREATE_FORBIDDEN`). Công tác keeps its own rule (`canCreateAssignments`: admin/mod + 2/3★).
- Non-ops assignment targets (`canAssignWorkToUser`): strictly lower position level, never self or a peer. Ban giám hiệu (level ≥ 4) may assign individuals in any department and whole departments (`canAssignWorkDepartment`); other creators assign only individuals in their own department (`WORK_ASSIGNEE_NOT_SUBORDINATE`, `WORK_DEPARTMENT_FORBIDDEN`), except that a tổ trưởng (3★) may choose their **whole own Tổ** (góp ý tập huấn 2026-12-22, `canAssignOwnDepartment`): it becomes one individual-type item for its members below 3★ at save time (`wholeDepartment`), never the tổ trưởng, BGH or another Tổ. Admin/mod keep moderator department scope for assignments; approvers are school-wide.
- Released = `active && status === "approved"` (`isWorkReleased`). Until release, assignees do not see the document, its chat, its file, or bell/push items. While `pending`/`rejected` it is visible only to the creator, its designated approvers, and in-scope admin/mod (school visibility mode).
- Approvers get the bell item "Công việc chờ duyệt" + push on submit and resubmit; the creator gets bell + push on final approval and on return; assignees get push only when the document is released.
- Edit/delete decisions go through `workDocumentEditPolicy` (`convex/workDocumentPolicy.ts`); list payloads expose per-document `canEdit`, `canDelete`, `editRequiresReapproval`, `hasSubmissions`, `lastEditedByName`, `lastEditedAt` for web and native clients.
- **Submissions lock everything**: once any assignee has submitted a completion/evidence (`pending_approval`) or been marked complete (`approved` / legacy `completedUserIds`) on an active work item or personal task of the document (`workHasSubmissions`), the document is read-only for **everyone** — admin, moderator, BGH, tổ trưởng and the creator — including documents released immediately without approval. Update and delete fail with `WORK_HAS_SUBMISSIONS`. Reviewing/approving those submissions keeps working (it does not edit the document).
- Moderators, BGH and every other non-admin may edit or delete a work document only while `approvedByUserIds` is empty (and nothing was submitted). `pending`, `rejected`, and overdue documents remain editable/deletable under those rules.
- The first approval permanently locks editing and deletion for every non-admin, even when:
  - another approver is still pending;
  - aggregate `status` remains `pending`;
  - the deadline later passes.
- **Admin exception (owner rule)**: `role === "admin"` only (never a moderator) may edit **any** active work document — any creator, any department — including approval-locked ones, as long as nothing was submitted. When the document is approval-locked or `status === "approved"` (released by BGH approval, or released immediately because BGH/a superior created it), the admin edit (`editRequiresReapproval`) sends it back to Ban giám hiệu: at least one approver is mandatory (`WORK_APPROVER_REQUIRED`, level ≥ 4 non-ops), every decision is reset, status becomes `pending`, the document is hidden from assignees until every approver approves again, approvers get "Công việc chờ duyệt" (bell + push) and assignees are notified again on release. Only exception: the editing admin is the only assignee (self-only) → stays released without approval (`workEditNeedsApproval`). When an admin edits, the same-department rule (`WORK_ASSIGNEE_OPS_FORBIDDEN`) does not block keeping/assigning admin/mod accounts of any department (`allowOpsAnyDepartment`, edit only — create keeps the rule); `WORK_ASSIGNEE_BGH_FORBIDDEN` and every other validation still apply.
- Delete of an approval-locked document stays forbidden for everyone, admin included (`WORK_DOCUMENT_IMMUTABLE`).
- Every successful update stores `lastEditedBy` + `lastEditedAt` (never on create/approve/reject); everyone who can see the document sees "Đã chỉnh sửa bởi {Họ tên} lúc HH:mm dd/MM/yyyy" (Vietnam time). The editor name is resolved server-side; never return emails for it.
- Reject ("Trả lại") is allowed only while `approvedByUserIds` is empty (`canRejectWorkDocument`) and requires a reason (`WORK_RETURN_REASON_INVALID`). A later reject would leave the document both rejected and immutable. A returned document stays unreleased; the creator edits and resubmits it.
- Do not implement the lock using only `status === "approved"`. Use the shared policy in `convex/workDocumentPolicy.ts`.
- Approvers must be active **non-admin, non-moderator** users at position level 4 or above. Operational managers manage documents; they cannot be designated approvers (`ADMIN_USE_MANAGEMENT`).
- Admin/mod (Văn thư) may not assign work individually to Ban giám hiệu (position level ≥ 4) — `WORK_ASSIGNEE_BGH_FORBIDDEN`, hidden from the ops assignee picker; BGH stay approvers, department assignments stay allowed, Lịch công tác participants are unaffected.
- Admin/mod may assign work to themselves, and to another admin/moderator only when both have the same non-empty `departmentId` — otherwise `WORK_ASSIGNEE_OPS_FORBIDDEN` (`opsWorkAssigneeError`); the ops picker shows self always and other ops only from the same department. Exception: an admin **editing** an existing document may keep/assign admin/mod of any department (`formOptions` marks them `editOnly`).
- **Admin and văn thư never approve** (school rule, owner 2026-12-22, `completionReviewerIds`): a completion of work created by admin/mod is reviewed by any one of the BGH members designated on that document, the tổ trưởng (3★ position) of the submitter's Tổ, or the Trưởng phòng of the item's Phòng ban; work created by anyone else by its creator. An admin/mod who submits is reviewed the same way (their tổ trưởng, or the Trưởng phòng of any Phòng ban they belong to), even for a task they gave themself; only without any such leader do they close their own task. The submitted file bằng chứng opens only for the submitter and those reviewers (`work.authorizeEvidenceDownload`, `/api/work-evidence/:workItemId/:userId`).
- Completing or reviewing work/personal tasks requires the parent document to still be `active` and `status === "approved"`.
- Editing a mutable document resets prior approval/rejection decisions and sends the revised document through approval again.
- Replacing assignments deactivates superseded work items/personal tasks and creates the new active work graph atomically with the document update. An edit that keeps exactly the same assignments (type, department/assignees, content, deadline) keeps the existing work items and personal tasks (`workAssignmentsUnchanged`).
- Deletion is soft-delete first. Once inactive, authorization must deny access even if Drive/cache cleanup is delayed.
- File replacement is staged: upload and validate the new file before publishing metadata. Never delete the old Drive file before the database update succeeds.
- Superseded Drive files are removed through purpose-scoped cleanup jobs. Keep `work` and `people-review` cleanup authorization separate.
- Department and individual assignees must be active, assignment deadlines use `YYYY-MM-DD`, and duplicate department assignments are invalid.
- New files must pass the shared extension allowlist, be non-empty, and remain within the 20 MiB limit.
- New work / people-review uploads go to **Convex File Storage** (since 2026-10): the gateway `/api/files/upload` relays the bytes to the Convex HTTP route `/lvt-files/upload` (`convex/fileHttp.ts`) with the user's bearer token; Convex re-authorizes, stores the object and registers its staged-upload row in the same request. Records keep the column `driveFileId` as an opaque object key: `cvx_<storageId>` = Convex object, anything else = legacy Drive object (`convex/fileObjects.ts`). Legacy Drive keys and the older `fileId` records stay valid and readable.

## Private file and cache invariants

- New work uploads are private Convex Storage objects (`cvx_` keys); a `cvx_` key can be staged only for a fresh (≤10 min), non-empty, ≤20 MiB object no other stage owns (`storedObjectRegistrable`). Convex deletes the object inside the authorized cleanup mutation (staged-upload cleanup / cleanup job), never while an active record references it.
- Never return Drive links or Convex `storage.getUrl()` to the browser. Preview/download always go through `/api/files/:documentId` after authorization. Only exception: the public user-guide tutorial videos (`convex/guideVideos.ts`, fictional data, no school records) — `/huong-dan/video/<id>.mp4|webp` redirects to their Convex storage URL; they are published only with the deploy-key CLI (`npm run guide:videos:publish -- <dev|prod>`), never stored in git. The redirect is `no-store` (Cloudflare must not keep a redirect to a replaced object); viewers keep the media 24 h through the guide-only service worker `public/huong-dan-sw.js` (scope `/huong-dan`, only `/huong-dan/video/*`, stores only complete downloads). Never widen that worker to the app or to private files. For `cvx_` objects the gateway fetches bytes from the Convex HTTP route `/lvt-files/object`, which re-runs `authorizeFileDownload` with the user's token; no storage URL is minted.
- Files stored in Convex (`cvx_` objects and legacy `fileId` rows) pass through the gateway in memory only and are never written to its disk (no server cache, no upload prewarm); ETag stays the former cache key so client copies remain valid. Only legacy Drive objects still use the 24-hour disk cache.
- Prefer SHA-256 checksum as `fileVersion`; fallback is Drive identity plus size, or `convex-storage:{fileId}:{size}` for unmigrated files.
- Shared cache remains authorize-first, atomic, bounded by TTL/size, single-flight, and concurrency-limited.
- Do not cache failed, partial, empty, unauthorized, forbidden, or not-found responses.
- Each web/iOS preview of a private work file must first call the authenticated no-store metadata endpoint and compare `fileVersion`.
- A matching version may use device/browser cache. A changed version must download and replace the local copy. Failed authorization/version checks must not fall back to stale local content.
- Metadata responses are `private, no-store`. Cacheable content responses are private, use ETag/revalidation, and vary by `Authorization`; authorization still runs before a `304` response.
- Browser metadata failure removes related Cache API entries. UIKit cache identity includes `documentId` plus `fileVersion`, uses staged writes, rejects empty files, is excluded from backup, and remains TTL/LRU bounded.
- Updating/deleting a Drive object invalidates related shared cache entries. Cleanup failure must not reactivate an inactive document.
- Do not weaken these metadata/content cache semantics without a security review.

## Upload and cleanup safety

- Preserve staged-upload settlement semantics: once the Convex mutation commits, retry settlement without repeating the business mutation.
- If the business mutation definitively did not commit, clean up the staged upload.
- Cleanup endpoints must be purpose-scoped and authorize the exact cleanup job/object.
- Never use a broad fallback from one module's authorization to another module.
- Drive downloads retry only transient network/rate-limit failures with bounded exponential backoff and jitter; never retry authorization/not-found failures as if they were transient.
- A cleanup failure after upload registration fails must not replace or hide the original registration error.
- Derive download MIME/disposition from the validated filename rather than client/storage MIME claims; preserve `nosniff` and sandboxed content policy.
- Do not make optional maintenance work a prerequisite for a successful core transaction.

## Generated code and schema

- Treat `convex/_generated/` as generated output; do not hand-edit it.
- Schema/function changes must typecheck and, when deployment/codegen is explicitly requested, use repository scripts:
  - `npm run typecheck:convex-codegen`
  - `npm run convex:dev -- --once` (sandbox checkout only)
  - `LVT_CONVEX_CONFIRM_PROD=local-prod npm run convex:deploy -- -y` (prod checkout; clean tree of the reviewed commit only)
- Never run a Convex deploy merely to make generated files change unless deployment is in scope.

## Required verification

For web/backend/server changes, run:

```bash
npm test
npm run build:production
git diff --check
```

For standalone UIKit changes, also run from `ios-uikit-lvt/`:

```bash
xcodebuild -project LvtCrmUIKit.xcodeproj -scheme LvtCrmUIKit \
  -destination 'generic/platform=iOS Simulator' \
  -configuration Debug \
  -derivedDataPath /tmp/lvt-uikit-build \
  build CODE_SIGNING_ALLOWED=NO
```

Additional rules:

- Run focused tests first when useful, then the full required gate.
- A simulator build validates compilation/configuration, not APNs or physical-device behavior.
- For live/deployment tasks, verify health, live hashed assets/routes, authorization failure behavior, and the actual changed workflow before reporting success.
- Before finishing, show `git status --short`, confirm `ios-app` was untouched unless explicitly scoped, and report remaining risks honestly.

## Trao đổi hub (web)

- **Trao đổi** (`/trao-doi`) and **Thông báo** open from the header icons (not the left sidebar: `SIDEBAR_HIDDEN_MENUS`); Trao đổi is visible to every active signed-in user. Work/duty threads still use the existing access rules; groups are membership-based. Only the Super Admin emails (`isChatSuperAdmin`, env `LVT_AI_SUPER_ADMINS`, owner 2026-12-22) may view and dissolve groups they are not in; an ordinary admin sees just their own groups.
- Do not scan `workMessages` / `dutyMessages` to build the conversation list. Maintain `chatThreads` + per-user `chatInbox` (index `by_user_active_activity`) and `chatCounters` on send, recall, and group membership changes. Message history stays paginated on the existing per-entity indexes.
- Popup Trao đổi on Công tác/Công việc and the hub read the same message tables. Bell items `work_chat` / `duty_chat` / `group_chat` open the hub thread. `chatHubSync` is a one-time backfill cursor for threads that existed before the hub; new messages update the inbox directly.
- Group owner adds/removes/renames/dissolves. Members may leave (owner leave transfers to the earliest remaining member, or dissolves if nobody remains). Recall window stays 15 minutes.

## Lịch công tác chung weekly approval

Canonical detail: `README.md` → **Duyệt Lịch công tác chung theo tuần**.

- Văn thư = admin/mod writes the school sheet; Thành phần is optional for them only. BGH = active, non-admin/mod, position level 4–5; one approval covers the whole Monday-based week.
- Teachers only ever read the approved copy (`projectPublicDuty`, `loadPublicDutiesFromEndDate`): shared sheet, personal lists (web/native), attendance, chat, reminders, bell. Never return working fields of an unapproved school duty to them.
- Any create/edit/delete of a school duty needs re-approval; teachers keep seeing the old approved copy meanwhile. Editing a submitted week pulls it back to draft; `approve` must match the `submittedAt` the reviewer saw.
- Team-lead (level 2/3) and Phòng ban leader duties are `scope: "team"`: live at once for their members, not on the shared sheet, never part of approval.

## Bulk user import invariants (SYS-011)

Canonical product detail lives in `README.md` → **Import user hàng loạt**. Do not weaken these rules without owner confirmation:

- Admin-only; bulk create **`user` role only** (never admin/moderator).
- Excel `.xlsx` only, ≤ 2 MiB. Columns: `ho_ten`, `email`, `ma_phong_ban`, `ma_chuc_vu`, `ma_nhom_quyen`, `mat_khau_tam_thoi`.
- **Upload to Convex Storage first**, then server parse/validate/commit from that `uploadId`. Never trust client-supplied rows for commit.
- Keep staged files **1 hour** (success or validation failure), then purge. Validate/commit must also reject when `Date.now() > expiresAt` or the stored blob exceeds 2 MiB.
- Commit is single-use (`committed` / `committing`). Never trust client-supplied rows.
- All-or-nothing validation; preview only when every row is valid; duplicate emails (file + active/disabled-non-rollback DB) block import.
- Mid-batch failure soft-disables created rows (`importRollbackAt`); a retry may reactivate those emails. Ordinary disabled accounts still block.
- Duplicate active catalog codes block import.
- Entity codes (department / position / permission group): ≤20, `A–Z0–9_-`, stored uppercase; case-insensitive match on import.
- Soft-delete catalogs; **block delete while users are assigned**; recreate with same **code** reactivates.

## Bulk user export invariants (SYS-012)

Canonical detail: `README.md` → **Xuất danh sách người dùng**.

- Admin-only client-side `.xlsx` of **active** users only; never export role or password.
- Headers use Vietnamese diacritics (office use, not re-import).
- Admin/moderator rows: empty permission-group code, name `Quản trị viên`.
- Filename `danh_sach_nguoi_dung_YYYYMMDD_NN.xlsx` with daily browser counter reset.

## How to ask questions

- First answer questions that the repository source, tests, schema, README, or this file can resolve.
- Ask the owner only when a business/product decision is genuinely missing or conflicting.
- Group unresolved questions by impact: blocking, security/data integrity, then UX/non-blocking.
- Do not silently choose a destructive, irreversible, permission-expanding, or privacy-weakening interpretation.
