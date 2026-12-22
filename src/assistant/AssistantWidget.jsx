import React, { useEffect, useRef, useState } from 'react';
import { useConvex } from 'convex/react';
import { anyApi } from 'convex/server';
import guideIndex from './guideIndex.json';
import { OFF_TOPIC_REPLY, detectIntent, detectPeriod, personaTags, searchGuide, topicFits } from './assistantEngine.js';
import { filterWorksByTab, workListTabCounts } from '../work/workDisplay.js';
import './assistant.css';

const SUGGESTIONS = [
  'Hôm nay tôi có công tác gì?',
  'Tôi có bao nhiêu việc cần làm?',
  'Tuần này tôi có công tác gì?',
  'Tháng này tôi có công việc gì?',
  'Thực đơn hôm nay là gì?',
  'Hôm nay tôi có bị ghi nhận lỗi không?',
  'Làm sao tạo công việc?',
];

const todayVn = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
const dmy = (ymd) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}`;
const dm = (ymd) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
const WEEKDAYS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const wdm = (ymd) => `${WEEKDAYS[new Date(`${ymd}T00:00:00Z`).getUTCDay()]} ${dm(ymd)}`;

/**
 * Trợ lý (góp ý tập huấn 2026-12-21): a small chat at the bottom right. Answers come from rules and the
 * person's own data (assistant.myDay, work.listMine) or the user guide — never from AI, so it costs nothing.
 */
export default function AssistantWidget({ persona = {}, onChatPage = false, canSeeBoarding = false }) {
  const convex = useConvex();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState([
    { from: 'bot', parts: [{ text: 'Chào bạn! Mình là Clicky, trợ lý của Lê Văn Tám DMS. Bạn có thể hỏi lịch công tác, công việc, thực đơn, lỗi được ghi nhận của mình, hoặc cách dùng các menu.' }] },
  ]);
  const listRef = useRef(null);
  // The part of the screen above the phone keyboard: iOS does not shrink the page, so the panel follows it.
  const [visible, setVisible] = useState(null);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!open || !viewport) return undefined;
    const update = () => {
      // Pinch-zoomed on purpose: leave the panel where it is.
      if (viewport.scale > 1.05) return;
      setVisible({ top: Math.round(viewport.offsetTop), height: Math.round(viewport.height) });
      window.requestAnimationFrame(() => listRef.current?.scrollTo({ top: listRef.current.scrollHeight }));
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
    };
  }, [open]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, open]);

  const reply = (parts) => setMessages((prev) => [...prev, { from: 'bot', parts }]);

  const answer = async (question) => {
    const intent = detectIntent(question);
    const period = detectPeriod(question, todayVn());
    const { start: date, end: endDate, single } = period;
    // "hôm nay (21/12/2026)" or "tuần này (21/12 – 27/12)".
    const label = single ? `${period.label} (${dmy(date)})` : `${period.label} (${dm(date)} – ${dm(endDate)})`;
    if (intent === 'greeting') return reply([{ text: 'Chào bạn! Bạn cần tôi tra giúp điều gì?' }]);
    if (intent === 'thanks') return reply([{ text: 'Rất vui được giúp bạn!' }]);
    if (intent === 'about') return reply([{ text: 'Tôi là trợ lý của Lê Văn Tám DMS: trả lời về lịch công tác, công việc, thực đơn, lỗi được ghi nhận của bạn và cách dùng các menu.' }]);
    if (intent === 'boarding_absent') return reply(await absentAnswer(period, label));
    if (['menu', 'fault', 'duty', 'todo', 'day', 'work'].includes(intent)) {
      const parts = [];
      const needDay = intent !== 'work';
      const day = needDay ? await convex.query(anyApi.assistant.myDay, { startDate: date, endDate }) : null;
      if (intent === 'menu' && !single) {
        if (!day.menus.length) parts.push({ text: `Chưa có thực đơn bán trú ${label}.` });
        else {
          parts.push({ text: `Thực đơn bán trú ${label} (món bình thường):` });
          parts.push({ list: day.menus.slice(0, 31).map((m) => m.closed ? `${wdm(m.date)}: Nghỉ bán trú (${m.closed})` : `${wdm(m.date)}: ${m.normal || m.buddhist || '—'}${m.dessert ? ` · ${m.dessert}` : ''}`) });
          parts.push({ link: { href: '/ban-tru', label: 'Xem đủ 3 thực đơn ở Bán trú' } });
        }
      }
      if (intent === 'menu' && single) {
        if (day.menu?.closed) parts.push({ text: `Nghỉ bán trú ${label}: ${day.menu.closed}.` });
        else if (!day.menu || !(day.menu.normal || day.menu.buddhist || day.menu.catholic)) parts.push({ text: `Chưa có thực đơn bán trú ${label}.` });
        else {
          parts.push({ text: `Thực đơn bán trú ${label}:` });
          parts.push({ list: [
            `Bình thường: ${day.menu.normal || '—'}`,
            `Chay Phật giáo: ${day.menu.buddhist || '—'}`,
            `Chay Công giáo: ${day.menu.catholic || '—'}`,
            ...(day.menu.dessert ? [`Tráng miệng: ${day.menu.dessert}`] : []),
          ] });
        }
      }
      if (intent === 'fault') {
        parts.push({ text: day.faults.length ? `Bạn có ${day.faults.length} lỗi được ghi nhận ${label}:` : `Bạn không có lỗi nào được ghi nhận ${label}.` });
        if (day.faults.length) parts.push({ list: day.faults.map((f) => (single ? f.reason : `${wdm(f.date)}: ${f.reason}`)) }, { link: { href: '/ghi-nhan-loi', label: 'Mở Ghi nhận lỗi' } });
      }
      if (intent === 'duty' || intent === 'day') {
        parts.push({ text: day.duties.length ? `Công tác của bạn ${label} (${day.duties.length}):` : `Bạn không có công tác nào ${label}.` });
        if (day.duties.length) parts.push({ list: day.duties.slice(0, 40).map((d) => [single ? '' : wdm(d.date), d.time, d.title, d.location].filter(Boolean).join(' · ')) });
        if (day.duties.length > 40) parts.push({ link: { href: '/cong-tac', label: `Xem đủ ${day.duties.length} công tác ở Lịch công tác` } });
      }
      if (intent === 'todo' || intent === 'day') {
        if (day.todos.length) parts.push({ text: `Việc riêng ${label}:` }, { list: day.todos.map((t) => `${t.done ? '✓ ' : ''}${single || !t.dueAt ? '' : `${wdm(new Date(t.dueAt + 7 * 3600 * 1000).toISOString().slice(0, 10))}: `}${t.title}`) });
        else if (intent === 'todo') parts.push({ text: `Bạn không có việc riêng nào hạn ${label}.` });
      }
      if (intent === 'work' || intent === 'day') {
        try {
          const work = await convex.query(anyApi.work.listMine, {});
          const open = (work.myTasks || []).filter((task) => !['completed', 'completed_late', 'approved'].includes(task.status));
          const due = open.filter((task) => task.deadline >= date && task.deadline <= endDate).sort((a, b) => a.deadline.localeCompare(b.deadline));
          const overdue = open.filter((task) => task.deadline < date);
          if (!due.length && !overdue.length) parts.push({ text: `Bạn không có công việc nào đến hạn ${label}.` });
          if (due.length) parts.push({ text: `Công việc đến hạn ${label} (${due.length}):` }, { list: due.slice(0, 30).map((task) => (single ? task.content : `${wdm(task.deadline)}: ${task.content}`)) });
          if (overdue.length) parts.push({ text: `Công việc đã quá hạn chưa xong (${overdue.length}):` }, { list: overdue.slice(0, 5).map((task) => `${task.content} · hạn ${dmy(task.deadline)}`) });
          if (open.length) parts.push({ link: { href: '/cong-viec', label: `Mở Công việc (${open.length} việc chưa xong)` } });
        } catch {
          parts.push({ text: 'Tài khoản của bạn không dùng menu Công việc.' });
        }
      }
      return reply(parts);
    }
    if (intent.startsWith('work_')) return reply(await workStatusAnswer(intent.slice(5), period, label));
    const tags = personaTags(persona);
    const topics = searchGuide(question, guideIndex, 3, tags);
    if (!topics.length) return reply([{ text: OFF_TOPIC_REPLY }]);
    const [best, ...more] = topics;
    return reply([
      ...(topicFits(best, tags) ? [] : [{ text: `Mục này dành cho ${best.roles}; tài khoản của bạn có thể không dùng được.` }]),
      { text: `${best.title}${best.menu ? ` (menu ${best.menu})` : ''}` },
      ...(best.steps.length ? [{ steps: best.steps }] : [{ text: best.intro }]),
      { link: { href: `/huong-dan/bai/${best.id}.html`, label: 'Xem hướng dẫn đầy đủ', external: true } },
      ...(more.length ? [{ text: 'Có thể bạn cũng cần:' }, { links: more.map((t) => ({ href: `/huong-dan/bai/${t.id}.html`, label: t.title, external: true })) }] : []),
    ]);
  };

  /** Học sinh không ăn of one day (Báo cáo → Bán trú); the server limits it to the lớp this person may see. */
  const absentAnswer = async (period, label) => {
    if (!period.single) return [{ text: 'Mình tra được theo từng ngày. Bạn hỏi thử: “Hôm qua có bao nhiêu học sinh không ăn?” hoặc “Ngày 21/12 bạn nào không ăn?”.' }];
    if (period.start > todayVn()) return [{ text: `Chưa có điểm danh bán trú ${label}.` }];
    let report;
    try {
      report = await convex.query(anyApi.boardingMeals.dayReport, { date: period.start });
    } catch (error) {
      if (!String(error?.message || '').includes('BOARDING_FORBIDDEN') && canSeeBoarding) throw error;
      report = { scope: 'menu' };
    }
    if (report.scope === 'menu') return [{ text: 'Chỉ bảo mẫu, Quản lý bán trú, văn thư và Ban Giám hiệu xem được học sinh không ăn.' }];
    if (!report.classCount) return [{ text: report.scope === 'all' ? `Không có lớp bán trú nào ${label}.` : 'Bạn chưa được phân công lớp bán trú nào.' }];
    if (report.closed) return [{ text: `Nghỉ bán trú ${label}: ${report.closed}. Không có bữa ăn nên không điểm danh.` }];
    const where = report.scope === 'all' ? 'toàn trường' : 'lớp của bạn';
    const taken = report.classCount - report.notTaken.length;
    if (!taken) return [{ text: `Chưa có điểm danh cuối buổi ${label} (${where}), nên chưa biết học sinh nào không ăn.` }];
    const { absent } = report;
    /** @type {Array<any>} */
    const parts = [{ text: absent.length ? `Có ${absent.length} học sinh không ăn bán trú ${label} (${where}):` : `Không có học sinh nào vắng ăn bán trú ${label} (${where}).` }];
    if (absent.length) parts.push({ list: absent.slice(0, 30).map((row) => [row.fullName, row.mainClass, `bán trú ${row.className}`].filter(Boolean).join(' · ')) });
    if (absent.length > 30) parts.push({ text: `… và ${absent.length - 30} học sinh khác.` });
    if (report.notTaken.length) parts.push({ text: `Còn ${report.notTaken.length}/${report.classCount} lớp chưa điểm danh, số này có thể chưa đủ.` });
    if (period.start === todayVn()) parts.push({ link: { href: '/bao-cao/ban-tru', label: 'Mở Báo cáo Bán trú' } });
    return parts;
  };

  /** "Việc tôi tạo": the same four numbers as the tabs of that list. */
  const createdWorkAnswer = async () => {
    let documents;
    try {
      documents = (await convex.query(anyApi.work.listAdmin, {})).documents || [];
    } catch {
      return [{ text: 'Tài khoản của bạn không giao việc cho người khác. Việc của riêng bạn nằm ở Công việc → Việc của tôi.' }];
    }
    const counts = workListTabCounts(documents);
    const open = filterWorksByTab(documents, 'todo');
    return [
      { text: `Mục Việc tôi tạo có ${documents.length} công việc:` },
      { list: [`Cần làm: ${counts.todo}`, `Đang chờ duyệt: ${counts.pending}`, `Quá hạn: ${counts.overdue}`, `Đã duyệt hoàn thành: ${counts.completed}`] },
      ...(open.length ? [{ text: 'Đang cần làm:' }, { list: open.slice(0, 5).map((d) => d.title || d.content || 'Công việc') }] : []),
      { link: { href: '/cong-viec', label: 'Mở Công việc' } },
    ];
  };

  /** Counts of the person's work by status (góp ý 2026-12-21): chờ duyệt / quá hạn / đã duyệt / bị trả lại. */
  const workStatusAnswer = async (status, period, label) => {
    if (status === 'created') return createdWorkAnswer();
    let work;
    try {
      work = await convex.query(anyApi.work.listMine, {});
    } catch {
      return [{ text: 'Tài khoản của bạn không dùng menu Công việc.' }];
    }
    const tasks = work.myTasks || [];
    if (status === 'todo' || status === 'all') {
      // Same grouping as the tabs of Công việc → Việc được giao, so the numbers match the screen.
      const counts = workListTabCounts(tasks);
      const todo = filterWorksByTab(tasks, 'todo');
      const overdue = filterWorksByTab(tasks, 'overdue');
      /** @type {Array<any>} */
      const parts = [{ text: `Bạn có ${counts.todo} việc cần làm${counts.overdue ? ` và ${counts.overdue} việc quá hạn` : ''}.` }];
      if (overdue.length) parts.push({ text: 'Quá hạn:' }, { list: overdue.slice(0, 5).map((t) => `${t.content} · hạn ${dmy(t.deadline)}`) });
      if (todo.length) parts.push({ text: 'Cần làm:' }, { list: todo.slice(0, 10).map((t) => `${t.content} · hạn ${dmy(t.deadline)}`) });
      if (todo.length > 10) parts.push({ text: `… và ${todo.length - 10} việc khác.` });
      const waiting = (work.approvals || []).filter((d) => d.awaitingMyDecision).length + (work.pendingCompletionReviews || []).length;
      const more = [counts.pending ? `${counts.pending} việc đã nộp chờ duyệt` : '', status === 'all' && counts.completed ? `${counts.completed} việc đã duyệt hoàn thành` : '', waiting ? `${waiting} mục đang chờ bạn duyệt` : ''].filter(Boolean);
      if (more.length) parts.push({ text: 'Ngoài ra:' }, { list: more });
      parts.push({ link: { href: '/cong-viec', label: 'Mở Công việc' } });
      return parts;
    }
    // A period ("tuần này", "tháng này") narrows by deadline; no period = all the work assigned to you.
    const inPeriod = (task) => period.single && period.label === 'hôm nay' ? true : task.deadline >= period.start && task.deadline <= period.end;
    const scope = period.single && period.label === 'hôm nay' ? '' : ` ${label}`;
    const pick = {
      pending: (t) => t.status === 'pending_completion',
      overdue: (t) => t.status === 'overdue' || (t.status === 'rejected_completion' && t.deadline < todayVn()),
      done: (t) => t.status === 'completed' || t.status === 'completed_late',
      returned: (t) => t.status === 'rejected_completion',
    }[status];
    const rows = tasks.filter((t) => pick(t) && inPeriod(t)).sort((a, b) => a.deadline.localeCompare(b.deadline));
    const titles = {
      pending: `Bạn có ${rows.length} công việc đã nộp đang chờ duyệt${scope}.`,
      overdue: `Bạn có ${rows.length} công việc quá hạn chưa hoàn thành${scope}.`,
      done: `Bạn có ${rows.length} công việc đã được duyệt hoàn thành${scope}.`,
      returned: `Bạn có ${rows.length} công việc bị trả lại cần nộp lại${scope}.`,
    };
    /** @type {Array<any>} */
    const parts = [{ text: titles[status] }];
    if (rows.length) parts.push({ list: rows.slice(0, 10).map((t) => `${t.content} · hạn ${dmy(t.deadline)}`) });
    if (rows.length > 10) parts.push({ text: `… và ${rows.length - 10} việc khác.` });
    if (status === 'pending') {
      const toDecide = (work.approvals || []).filter((d) => d.awaitingMyDecision).length;
      const toReview = (work.pendingCompletionReviews || []).length;
      if (toDecide || toReview) {
        parts.push({ text: 'Đang chờ bạn duyệt:' });
        parts.push({ list: [
          ...(toDecide ? [`${toDecide} công việc Văn thư gửi chờ bạn duyệt`] : []),
          ...(toReview ? [`${toReview} bài nộp hoàn thành chờ bạn duyệt`] : []),
        ] });
      }
    }
    parts.push({ link: { href: '/cong-viec', label: 'Mở Công việc' } });
    return parts;
  };

  const ask = async (text) => {
    const question = text.trim();
    if (!question || busy) return;
    setInput('');
    setMessages((prev) => [...prev, { from: 'me', parts: [{ text: question }] }]);
    setBusy(true);
    try {
      await answer(question);
    } catch {
      reply([{ text: 'Xin lỗi, tôi chưa tra được lúc này. Bạn thử lại sau nhé.' }]);
    } finally {
      setBusy(false);
    }
  };

  const renderPart = (part, i) => {
    if (part.list) return <ul key={i}>{part.list.map((item, k) => <li key={k}>{item}</li>)}</ul>;
    if (part.steps) return <ol key={i}>{part.steps.map((item, k) => <li key={k}>{item}</li>)}</ol>;
    if (part.link) return <a key={i} href={part.link.href} target={part.link.external ? '_blank' : undefined} rel="noreferrer">{part.link.label} ›</a>;
    if (part.links) return <div key={i} className="lvt-bot-links">{part.links.map((l) => <a key={l.href} href={l.href} target="_blank" rel="noreferrer">{l.label}</a>)}</div>;
    return <p key={i}>{part.text}</p>;
  };

  return (
    <div
      className={`lvt-bot${open ? ' is-open' : ''}${onChatPage ? ' on-chat-page' : ''}${open && visible && visible.height < 520 ? ' is-short' : ''}`}
      style={open && visible ? /** @type {any} */ ({ '--bot-top': `${visible.top}px`, '--bot-height': `${visible.height}px` }) : undefined}
    >
      {open ? (
        <section className="lvt-bot-panel" role="dialog" aria-label="Trợ lý Lê Văn Tám DMS">
          <header>
            <span className="lvt-bot-title"><img src="/assets/clicky.webp" alt="" width="28" height="25" /><strong>Trợ lý Lê Văn Tám DMS</strong></span>
            <button type="button" onClick={() => setOpen(false)} aria-label="Đóng trợ lý">×</button>
          </header>
          <div className="lvt-bot-messages" ref={listRef} aria-live="polite">
            {messages.map((msg, i) => (
              <div key={i} className={`lvt-bot-msg from-${msg.from}`}>{msg.parts.map(renderPart)}</div>
            ))}
            {busy ? <div className="lvt-bot-msg from-bot"><p>Đang tra…</p></div> : null}
          </div>
          <div className="lvt-bot-suggest">
            {[...(canSeeBoarding ? ['Hôm nay bao nhiêu học sinh không ăn?'] : []), ...SUGGESTIONS].map((s) => <button key={s} type="button" onClick={() => void ask(s)} disabled={busy}>{s}</button>)}
          </div>
          <form onSubmit={(e) => { e.preventDefault(); void ask(input); }}>
            <input value={input} onChange={(e) => setInput(e.target.value)} maxLength={300} placeholder="Nhập câu hỏi…" aria-label="Câu hỏi cho trợ lý" />
            <button type="submit" disabled={busy || !input.trim()}>Gửi</button>
          </form>
        </section>
      ) : null}
      <button type="button" className="lvt-bot-toggle" onClick={() => setOpen((v) => !v)} aria-label={open ? 'Đóng trợ lý' : 'Mở trợ lý'} aria-expanded={open}>
        {/* Clicky, the VSC mascot (vscgroup.vn brand guidelines), owner request 2026-12-21. */}
        {open ? '×' : <img src="/assets/clicky.webp" alt="" width="44" height="39" />}
      </button>
    </div>
  );
}
