/**
 * Bán trú (student meals) rules — pure functions shared by convex/boardingMeals.ts and the tests.
 * Owner decisions 2026-12-11: Quản lý bán trú (or admin/mod) sees every lớp bán trú, creates lớp,
 * adds/removes students and sets the chay calendars; Nghiệp vụ bán trú works only on the lớp a
 * Quản lý assigned to them (meals, chay corrections, allergy note).
 */

export type BoardingRole = "manager" | "staff";
/**
 * Chay Phật giáo split by lunar days (góp ý tập huấn 2026-12-21): "buddhist_1_15" eats chay on lunar
 * mùng 1 and rằm 15, "buddhist_14_30" on lunar 14 and 30 (a 29-day lunar month has no 30: only 14).
 * Legacy "buddhist" (before the split) reads as 1-15.
 */
export type Diet = "none" | "all_year" | "buddhist_1_15" | "buddhist_14_30" | "catholic" | "buddhist";
export type MealMenu = "normal" | "buddhist" | "catholic";

export const DIETS: readonly Diet[] = ["none", "all_year", "buddhist_1_15", "buddhist_14_30", "catholic"];

/** Chay Phật giáo lunar days of a diet (empty for other diets). */
export function buddhistLunarDays(diet: string): number[] {
  if (diet === "buddhist_1_15" || diet === "buddhist") return [1, 15];
  if (diet === "buddhist_14_30") return [14, 30];
  return [];
}
export const RELIGIONS = ["buddhist", "catholic"] as const;
export type Religion = (typeof RELIGIONS)[number];

export const BOARDING_FORBIDDEN = "BOARDING_FORBIDDEN";
export const BOARDING_MANAGER_REQUIRED = "BOARDING_MANAGER_REQUIRED";
export const BOARDING_CLASS_NOT_FOUND = "BOARDING_CLASS_NOT_FOUND";
export const BOARDING_CLASS_HAS_STUDENTS = "BOARDING_CLASS_HAS_STUDENTS";
export const BOARDING_CLASS_NAME_INVALID = "BOARDING_CLASS_NAME_INVALID";
export const BOARDING_CLASS_DUPLICATE = "BOARDING_CLASS_DUPLICATE";
export const BOARDING_STUDENT_ALREADY = "BOARDING_STUDENT_ALREADY";
export const BOARDING_STUDENT_INVALID = "BOARDING_STUDENT_INVALID";
export const BOARDING_STAFF_INVALID = "BOARDING_STAFF_INVALID";
/** A lớp bán trú needs at least one giáo viên phụ trách bán trú or bảo mẫu (owner 2026-12-11). */
export const BOARDING_STAFF_REQUIRED = "BOARDING_STAFF_REQUIRED";

/** Stored slot of older rows. Since 2026-12-22 the two are one: everybody assigned is the bảo mẫu of the lớp. */
export function boardingStaffKind(role: string | undefined): "nanny" | "teacher" {
  return role === "nanny" ? "nanny" : "teacher";
}
export const BOARDING_DIET_INVALID = "BOARDING_DIET_INVALID";
export const BOARDING_NOTE_TOO_LONG = "BOARDING_NOTE_TOO_LONG";
export const BOARDING_DATE_INVALID = "BOARDING_DATE_INVALID";
export const BOARDING_YEAR_NOT_FOUND = "BOARDING_YEAR_NOT_FOUND";

const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** admin/mod and Quản lý bán trú are managers; Nghiệp vụ bán trú is staff; anyone else has no role. */
export function boardingRoleFor(role: string | undefined, boardingAccess: string | undefined): BoardingRole | null {
  if (role === "admin" || role === "moderator") return "manager";
  if (boardingAccess === "boarding_manager") return "manager";
  if (boardingAccess === "boarding_staff") return "staff";
  return null;
}

/**
 * Báo cáo Bán trú (owner 2026-12-22): whose students the "không ăn hôm nay" list shows. Quản lý bán trú,
 * admin / văn thư and Ban giám hiệu (4–5★) see every lớp; Nghiệp vụ only the lớp they are assigned to
 * (giáo viên phụ trách or bảo mẫu); anyone else sees the menu only.
 */
export function boardingReportScope(role: BoardingRole | null, isBgh: boolean): "all" | "assigned" | "menu" {
  if (role === "manager" || isBgh) return "all";
  return role === "staff" ? "assigned" : "menu";
}

/** A manager reaches every lớp bán trú; staff only the lớp they are assigned to. */
export function canWorkOnClass(role: BoardingRole | null, assignedClassIds: Set<string>, classId: string): boolean {
  if (role === "manager") return true;
  return role === "staff" && assignedClassIds.has(String(classId));
}

export function isDiet(value: string): value is Diet {
  return (DIETS as readonly string[]).includes(value);
}

export function isReligion(value: string): value is Religion {
  return (RELIGIONS as readonly string[]).includes(value);
}

export function cleanDates(dates: string[] | undefined, limit = 400): string[] {
  const unique = [...new Set((dates || []).map((d) => String(d).trim()).filter(Boolean))];
  if (unique.length > limit) throw new Error(BOARDING_DATE_INVALID);
  for (const date of unique) if (!YMD.test(date)) throw new Error(BOARDING_DATE_INVALID);
  return unique.sort();
}

/**
 * Which menu a student eats on `date`. A manual "không chay" for that day wins; a manual chay day
 * gives the Phật giáo menu (Công giáo for a Công giáo student); otherwise chay cả năm → Phật giáo
 * menu every day, Phật giáo / Công giáo → that religion's menu on the days of its calendar.
 */
export function mealMenuOn(
  member: { diet: string; extraChayDates?: string[]; noChayDates?: string[] },
  date: string,
  calendars: { buddhist: Set<string>; catholic: Set<string> },
  lunarDay?: number,
): MealMenu {
  if ((member.noChayDates || []).includes(date)) return "normal";
  if ((member.extraChayDates || []).includes(date)) return member.diet === "catholic" ? "catholic" : "buddhist";
  if (member.diet === "all_year") return "buddhist";
  const lunar = buddhistLunarDays(member.diet);
  if (lunar.length && lunarDay !== undefined && lunar.includes(lunarDay)) return "buddhist";
  if (member.diet === "catholic" && calendars.catholic.has(date)) return "catholic";
  return "normal";
}

export function cleanClassInput(args: { name: string; room?: string; gender?: string; note?: string }) {
  const name = String(args.name || "").replace(/\s+/g, " ").trim();
  if (!name || name.length > 80) throw new Error(BOARDING_CLASS_NAME_INVALID);
  const room = String(args.room || "").replace(/\s+/g, " ").trim();
  if (room.length > 80) throw new Error(BOARDING_CLASS_NAME_INVALID);
  const gender = args.gender === "nam" || args.gender === "nu" ? args.gender : undefined;
  const note = String(args.note || "").trim();
  if (note.length > 500) throw new Error(BOARDING_NOTE_TOO_LONG);
  return { name, room: room || undefined, gender, note: note || undefined };
}

export function cleanAllergyNote(value: string | undefined): string | undefined {
  const note = String(value || "").replace(/\s+/g, " ").trim();
  if (note.length > 300) throw new Error(BOARDING_NOTE_TOO_LONG);
  return note || undefined;
}

/**
 * Owner 2026-12-22: a lớp bán trú has exactly one bảo mẫu, who has no other lớp; the lớp is named after her.
 * A phòng ngủ may hold several lớp (Hội trường, 7/5), each with its own bảo mẫu.
 */
export const BOARDING_NANNIES_MAX = 1;
export const BOARDING_NANNY_BUSY = "BOARDING_NANNY_BUSY";
export const BOARDING_ROOM_REQUIRED = "BOARDING_ROOM_REQUIRED";
export const BOARDING_GENDER_REQUIRED = "BOARDING_GENDER_REQUIRED";

export const BOARDING_NANNY_GENDER = "BOARDING_NANNY_GENDER";

/**
 * Trường's rule (owner 2026-12-22): a male bảo mẫu keeps only lớp NAM; a female one lớp NAM or NỮ. An account
 * without giới tính cannot take a lớp NỮ until it is set.
 */
export function canKeepBoardingClass(nannyGender: string | undefined, classGender: string | undefined): boolean {
  return classGender !== "nu" || nannyGender === "nu";
}

type NannyName = { name: string; gender?: string };
const words = (name: string) => name.normalize("NFC").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
const sameWord = (a: string, b: string) => a.toLocaleLowerCase("vi") === b.toLocaleLowerCase("vi");
const givenName = (name: string) => words(name).slice(-1)[0] || "";

/** Thầy / Cô from the account's giới tính; "" while nobody has set it. */
export function teacherTitle(gender: string | undefined): "Thầy" | "Cô" | "" {
  return gender === "nam" ? "Thầy" : gender === "nu" ? "Cô" : "";
}

/**
 * "Cô Cần", "Thầy Phong" (owner 2026-12-22). Another bảo mẫu with the same given name → "Cô Bích Thủy"; a name
 * still taken by another lớp → the full họ tên. Without giới tính the full họ tên is used until it is set.
 */
export function boardingClassName(people: NannyName[], others: { nannyNames: string[]; classNames: string[] } = { nannyNames: [], classNames: [] }): string {
  const taken = (label: string) => others.classNames.some((name) => sameWord(name.normalize("NFC").trim(), label));
  return people
    .map((person) => {
      const title = teacherTitle(person.gender);
      const all = words(person.name);
      if (!title || all.length < 2) return [title, ...all].filter(Boolean).join(" ");
      const shared = others.nannyNames.some((name) => sameWord(givenName(name), givenName(person.name)));
      const options = [...(shared ? [] : [1]), 2, all.length].map((count) => `${title} ${all.slice(-count).join(" ")}`);
      return options.find((label) => !taken(label)) || options[options.length - 1];
    })
    .join(" – ")
    .slice(0, 80);
}

/** The school's own "Cô Hạnh Vp", "Cô Tâm (cn)" stay as they are while they still name the bảo mẫu. */
export function keepsClassName(current: string, people: NannyName[]): boolean {
  const parts = words(current.replace(/[-–()]/g, " "));
  return people.every((person) => {
    const title = teacherTitle(person.gender);
    const titles = parts.filter((word) => word === "Cô" || word === "Thầy");
    return titles.length === people.length && (!title || titles.some((word) => word === title)) && parts.some((word) => sameWord(word, givenName(person.name)));
  });
}

/** Names the Excel import may use for a lớp after it is renamed; another bảo mẫu starts with a clean list. */
export function nextImportNames(current: { name: string; importNames?: string[] }, nextName: string, samePeople: boolean): string[] {
  if (!samePeople) return [];
  const names = [...(current.importNames || []), current.name].filter((name) => matchName(name) !== matchName(nextName));
  return [...new Set(names)];
}

/** Name used to match a student from the school's Excel file to the database ("Tên (NT)" → "tên"). */
export function matchName(value: string): string {
  return String(value || "")
    .normalize("NFC")
    .replace(/\([^)]*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("vi");
}

/** Same name without accents: the fallback when the file has a typo in the marks ("Ngoc" / "Ngọc"). */
export function foldedName(value: string): string {
  return matchName(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d");
}

/** "6/2", "6 / 2", "Lớp 6-2" (the name in Lớp học), "6.2" → "6/2". */
export function matchClassName(value: string): string {
  return String(value || "")
    .normalize("NFC")
    .trim()
    .toLowerCase()
    .replace(/^lớp\s*/u, "")
    .replace(/\s+/g, "")
    .replace(/[-–.]/g, "/");
}

/** dd/mm/yyyy (or an Excel serial day) → YYYY-MM-DD; "" when it cannot be read. */
export function parseSheetDate(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value) && value > 20000 && value < 80000) {
    const ms = Math.round((value - 25569) * 86400000);
    return new Date(ms).toISOString().slice(0, 10);
  }
  const text = String(value ?? "").trim();
  const m = text.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (!m) return YMD.test(text) ? text : "";
  const [, d, mo, y] = m;
  return `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
}

/**
 * The school's "Ghi chú" column → diet + allergy note. "Chay 1, 15" (lunar days) and "Chay Đạo" →
 * Phật giáo; "Chay trường" → cả năm; "Công giáo" / "CG" → Công giáo; "Bs <date>" (date added) is
 * dropped; whatever food is left is the allergy note. A bare "Chay" cannot be told apart, so it is
 * Phật giáo and `review` asks a person to confirm.
 */
export function parseSchoolNote(raw: string): { diet: Diet; allergyNote: string; review: boolean } {
  // Cells wrap lines anywhere ("Chay 1, 14,\n 15, 30"), so read the note as one line.
  // A line break separates two items ("Tôm, cua, mực\nĐồ cay"), so it reads as a comma.
  let text = ` ${String(raw || "").normalize("NFC").replace(/\s*\n\s*/g, ", ").replace(/\s+/g, " ").trim()} `;
  let diet: Diet = "none";
  let review = false;
  const take = (re: RegExp) => {
    const hit = re.test(text);
    if (hit) text = text.replace(re, " , ");
    return hit;
  };
  take(/\b(?:bs|bổ sung)\s*(?:từ đầu năm|\d{1,2}\/\d{1,2}\/\d{4})/giu);
  take(/phục sinh/giu);
  if (take(/chay[\s,]*trường/giu)) diet = "all_year";
  if (take(/chay[\s,]*đạo/giu) && diet === "none") diet = "buddhist_1_15";
  const lunar = /chay((?:[\s,]*\d{1,2})+)/giu;
  const lunarMatch = text.match(/chay((?:[\s,]*\d{1,2})+)/iu);
  if (take(lunar) && diet === "none") {
    // "Chay 14, 30" alone → 14-30; anything with mùng 1 or rằm 15 → 1-15 (the school's majority).
    const days = (lunarMatch?.[1].match(/\d{1,2}/g) || []).map(Number);
    diet = !days.includes(1) && !days.includes(15) && (days.includes(14) || days.includes(30)) ? "buddhist_14_30" : "buddhist_1_15";
  }
  if (take(/(?:^|[\s,])chay(?=[\s,]|$)/giu) && diet === "none") {
    diet = "buddhist_1_15";
    review = true;
  }
  if (take(/(?:^|[\s,])(?:công giáo|cg)(?=[\s,]|$)/giu) && diet === "none") diet = "catholic";
  const allergyNote = text
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .join(", ");
  return { diet, allergyNote, review };
}

/**
 * One sheet of the school's file: title row "DANH SÁCH LỚP BÁN TRÚ NAM  P.HỘI TRƯỜNG  THẦY TUẤN ĐẠT"
 * → gender + room + teacher label. Splits on runs of 2+ spaces, as the file does.
 */
export function parseSheetTitle(title: string): { gender?: "nam" | "nu"; room: string; teacher: string } {
  const text = String(title || "").normalize("NFC").replace(/\s+/g, " ").trim();
  // \b does not see "Ữ" as a word letter, so look for whitespace around the word.
  const gender = /(?:^|\s)NỮ(?=\s|$)/iu.test(text) ? "nu" : /(?:^|\s)NAM(?=\s|$)/iu.test(text) ? "nam" : undefined;
  const rest = text.replace(/DANH SÁCH LỚP BÁN TRÚ\s*(?:NAM|NỮ)?/iu, "").trim();
  const teacherAt = rest.search(/(?:^|\s)(?:THẦY|CÔ)\s/iu);
  if (teacherAt < 0) return { gender, room: rest, teacher: "" };
  return { gender, room: rest.slice(0, teacherAt).trim(), teacher: rest.slice(teacherAt).trim() };
}

/* ------------------------------ đợt 2: báo cơm, điểm danh ------------------------------ */

export const DEFAULT_MEAL_CUTOFF = "09:00";
export const MEAL_CUTOFF_SETTING = "boarding.mealCutoff";
export const BOARDING_MEAL_LOCKED = "BOARDING_MEAL_LOCKED";
export const BOARDING_ATTENDANCE_LOCKED = "BOARDING_ATTENDANCE_LOCKED";
export const BOARDING_CUTOFF_INVALID = "BOARDING_CUTOFF_INVALID";
export const BOARDING_MENU_TOO_LONG = "BOARDING_MENU_TOO_LONG";

/**
 * Báo cơm (chốt ăn / không ăn): only Quản lý bán trú (góp ý tập huấn 2026-12-21, replaces the
 * 09:00 cut-off for Nghiệp vụ). Nghiệp vụ bán trú only read it ("manager_only").
 */
export function mealEditState(
  role: BoardingRole | null,
  _date: string,
  _today: string,
  _nowTime: string,
  _cutoff: string,
): "open" | "manager_only" {
  return role === "manager" ? "open" : "manager_only";
}

/** Điểm danh cuối buổi: never ahead of time; Nghiệp vụ only today, Quản lý also earlier days. */
export function canTakeAttendance(role: BoardingRole | null, date: string, today: string): boolean {
  if (!role || date > today) return false;
  return role === "manager" || date === today;
}

/** A student still eats bán trú on `date` (a withdrawal keeps them until their last day). */
export function presentOn(member: { active?: boolean; endDate?: string }, date: string): boolean {
  if (member.endDate) return date <= member.endDate;
  return member.active !== false;
}

export function cleanCutoff(value: string): string {
  const text = String(value || "").trim();
  const m = text.match(/^(\d{1,2}):(\d{2})$/);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw new Error(BOARDING_CUTOFF_INVALID);
  return `${m[1].padStart(2, "0")}:${m[2]}`;
}

export function cleanMenuText(value: string | undefined): string | undefined {
  const text = String(value || "")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
  if (text.length > 600) throw new Error(BOARDING_MENU_TOO_LONG);
  return text || undefined;
}

/** Monday of the week of `date` (YYYY-MM-DD). */
export function mondayOf(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/* ------------------------------ Đánh giá bảo mẫu ------------------------------ */

export const EVAL_BASE_SCORE = 100;
export const BOARDING_EVAL_FORBIDDEN = "BOARDING_EVAL_FORBIDDEN";
export const BOARDING_EVAL_INVALID = "BOARDING_EVAL_INVALID";
export const EVAL_DECISIONS = ["continue", "stop"] as const;

/** The school's sheet (header points). Its row-2+ formulas disagree with the header; the header wins. */
export const DEFAULT_EVAL_CRITERIA: { group: string; label: string; points: number }[] = [
  { group: "Chuyên cần", label: "Trễ có phép", points: 1 },
  { group: "Chuyên cần", label: "Trễ không phép", points: 3 },
  { group: "Chuyên cần", label: "Vắng có phép", points: 7 },
  { group: "Chuyên cần", label: "Vắng không phép", points: 10 },
  { group: "Quản lý học sinh", label: "HS ở dưới sân nhưng không xếp hàng", points: 1 },
  { group: "Quản lý học sinh", label: "HS ở trên lớp đùa giỡn hoặc tụ tập trốn không xếp hàng", points: 2 },
  { group: "Quản lý học sinh", label: "Học sinh vào phòng ngủ muộn", points: 2 },
  { group: "Quản lý học sinh", label: "Mang đồ ăn vào sân trường", points: 1 },
  { group: "Quản lý học sinh", label: "HS bỏ khay không đúng nơi, không đúng cách", points: 4 },
  { group: "Phục vụ & phối hợp", label: "Có thái độ gắt gỏng, la mắng học sinh", points: 4 },
  { group: "Phục vụ & phối hợp", label: "Phối hợp không đồng bộ với GVCN", points: 3 },
  { group: "Phục vụ & phối hợp", label: "Phối hợp không đồng bộ với bếp ăn - căn tin", points: 2 },
  { group: "Nghiệp vụ & kỷ luật", label: "Thiếu trang phục (áo, nón, khẩu trang, bao tay)", points: 5 },
  { group: "Nghiệp vụ & kỷ luật", label: "Vào phòng ngủ sau học sinh", points: 5 },
  { group: "Nghiệp vụ & kỷ luật", label: "Không dọn dẹp chiếu, gối", points: 2 },
  { group: "Nghiệp vụ & kỷ luật", label: "Bỏ vị trí trực, phòng ngủ mà không có người thay thế", points: 20 },
  { group: "Nghiệp vụ & kỷ luật", label: "Lơ là trong công tác QL HS để xảy ra tai nạn, trốn bán trú", points: 50 },
  { group: "Nghiệp vụ & kỷ luật", label: "Bạo hành vật lý hoặc tinh thần với học sinh; gây mâu thuẫn nội bộ bán trú", points: 50 },
];

/** Who may read / write Đánh giá: Quản lý bán trú (and admin/mod) write; Xem tối cao (BGH) reads. */
export function evalAccess(role: string | undefined, boardingAccess: string | undefined) {
  const manager = boardingRoleFor(role, boardingAccess) === "manager";
  return { canView: manager || boardingAccess === "view_all", canEdit: manager };
}

export function cleanCriterion(args: { group: string; label: string; points: number }) {
  const group = String(args.group || "").replace(/\s+/g, " ").trim();
  const label = String(args.label || "").replace(/\s+/g, " ").trim();
  const points = Number(args.points);
  if (!group || group.length > 60 || !label || label.length > 160) throw new Error(BOARDING_EVAL_INVALID);
  if (!Number.isInteger(points) || points < 1 || points > 100) throw new Error(BOARDING_EVAL_INVALID);
  return { group, label, points };
}

/** Score = 100 − Σ(points × count) of the events in the period (may go below 0, like the sheet). */
export function evalScore(events: { points: number; count: number }[]) {
  const deduction = events.reduce((sum, e) => sum + e.points * e.count, 0);
  return { deduction, score: EVAL_BASE_SCORE - deduction };
}

/** Nhóm quyền "Giáo viên phụ trách bán trú", given to teachers added to a Kỳ bán trú (owner 2026-12-22). */
export const BOARDING_TEACHER_GROUP_CODE = "GVPTBT";

const ACCESS_RANK: Record<string, number> = { hidden: 0, view: 1, edit: 1, view_all: 2, boarding_staff: 2, boarding_manager: 3 };

/** True when moving from `current` to `target` takes no menu level away (Giám thị is never replaced). */
export function keepsMenuAccess(
  current: { menu: string; access: string }[],
  target: { menu: string; access: string }[],
): boolean {
  const next = new Map(target.map((entry) => [entry.menu, entry.access]));
  return current.every((entry) => {
    const access = next.get(entry.menu) || "hidden";
    if (entry.access === access) return true;
    if (entry.access === "supervisor") return false;
    // "view_all" on Bán trú is the whole-school list, which Nghiệp vụ does not include.
    if (entry.menu === "boarding" && entry.access === "view_all") return access === "boarding_manager";
    return (ACCESS_RANK[access] ?? 0) >= (ACCESS_RANK[entry.access] ?? 0);
  });
}

export const BOARDING_DAY_CLOSED = "BOARDING_DAY_CLOSED";
/** Reason of a weekday the caterer's monthly file has no menu for. */
export const BOARDING_NO_MENU_REASON = "Không có thực đơn";

/** Reason of a day without bán trú; "" = the day is open. */
export function cleanClosedReason(value: string | undefined): string | undefined {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (text.length > 120) throw new Error(BOARDING_NOTE_TOO_LONG);
  return text || undefined;
}

/**
 * Why nobody eats bán trú on `date`: marked by Quản lý, or a weekend without a menu (a Saturday the kitchen
 * cooks has one). "" = a normal day. Portions are 0, no điểm danh is expected or accepted.
 */
export function closedReasonOn(
  date: string,
  row: { closed?: string; normal?: string; buddhist?: string; catholic?: string; dessert?: string } | null | undefined,
): string {
  if (row?.closed) return row.closed;
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  const dishes = row?.normal || row?.buddhist || row?.catholic || row?.dessert;
  return (weekday === 0 || weekday === 6) && !dishes ? "Cuối tuần" : "";
}
