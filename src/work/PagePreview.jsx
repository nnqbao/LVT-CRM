import React, { useEffect, useRef, useState } from 'react';

const ZOOMS = [1, 1.5, 2, 3];

/** One page picture, fetched when it comes near the screen. */
function Page({ number, width, ratio, scroller, loadPage }) {
  const holder = useRef(null);
  const [near, setNear] = useState(number <= 2);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState({ url: '', failed: false });

  useEffect(() => {
    if (near) return undefined;
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) setNear(true); }, { root: scroller.current, rootMargin: '1200px 0px' });
    if (holder.current) observer.observe(holder.current);
    return () => observer.disconnect();
  }, [near, scroller]);

  useEffect(() => {
    if (!near) return undefined;
    let cancelled = false;
    let url = '';
    setState({ url: '', failed: false });
    loadPage(number).then((blob) => {
      if (cancelled) return;
      url = URL.createObjectURL(blob);
      setState({ url, failed: false });
    }).catch((error) => {
      console.error('Preview page failed', error);
      if (!cancelled) setState({ url: '', failed: true });
    });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [near, number, loadPage, attempt]);

  return (
    <div ref={holder} className="work-page-image" style={{ width, minHeight: Math.round(width * ratio) }}>
      {state.url ? <img src={state.url} alt={`Trang ${number}`} /> : null}
      {!state.url && !state.failed ? <span>Đang tải trang {number}…</span> : null}
      {state.failed ? <button type="button" className="work-outline-button" onClick={() => setAttempt((value) => value + 1)}>Tải lại trang {number}</button> : null}
    </div>
  );
}

/** A document as page pictures drawn by the server (scripts/lib/document-pages.mjs). */
export default function PagePreview({ ratios, loadPage }) {
  const scroller = useRef(null);
  const [width, setWidth] = useState(0);
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    const element = scroller.current;
    if (!element) return undefined;
    const measure = () => setWidth(Math.min(element.clientWidth - 16, 1000));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const at = ZOOMS.indexOf(zoom);
  return (
    <div className="work-page-preview">
      <div className="work-page-scroll" ref={scroller}>
        {width > 0 ? ratios.map((ratio, index) => (
          <Page key={index + 1} number={index + 1} width={Math.round(width * zoom)} ratio={ratio} scroller={scroller} loadPage={loadPage} />
        )) : null}
      </div>
      <div className="work-page-zoom" role="group" aria-label="Phóng to, thu nhỏ">
        <button type="button" disabled={at <= 0} onClick={() => setZoom(ZOOMS[at - 1])} aria-label="Thu nhỏ">−</button>
        <span>{Math.round(zoom * 100)}% · {ratios.length} trang</span>
        <button type="button" disabled={at >= ZOOMS.length - 1} onClick={() => setZoom(ZOOMS[at + 1])} aria-label="Phóng to">+</button>
      </div>
    </div>
  );
}
