import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from 'convex/react';
import { anyApi } from 'convex/server';
import BoardingModal from '../boarding/BoardingModal.jsx';
import PrivateFileLink from '../work/PrivateFileLink.jsx';
import './register.css';

const dmy = (ymd) => (ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}` : '');

/** Xem trước / Tải xuống of a Sổ văn bản file (the gateway re-checks who may open it). */
export function RegisterFileButtons({ entry }) {
  return (
    <PrivateFileLink asButtons privateFile documentId={entry._id} path={`/api/register/files/${encodeURIComponent(entry._id)}`} fileName={entry.fileName} fileUrl={null}>
      {entry.fileName}
    </PrivateFileLink>
  );
}

// The bell item stays the page's focus target after closing; a remounted dialog must not open it again.
// Tapping the same bell item later carries a new token, so it still opens.
let closedToken = null;

/** "Văn bản mới" opened from the bell or a push: what it is, and its file, without looking for it in the lists. */
export default function RegisterEntryDialog({ focusTarget }) {
  const wanted = focusTarget?.sourceType === 'document_public' || focusTarget?.sourceType === 'document_shared' ? focusTarget : null;
  const [open, setOpen] = useState(null);
  useEffect(() => {
    if (wanted && wanted.token !== closedToken) setOpen({ id: wanted.sourceId, token: wanted.token });
  }, [wanted?.token, wanted?.sourceId]);
  const entry = useQuery(anyApi.officeRegister.openEntry, open ? { entryId: open.id } : 'skip');
  if (!open || entry === undefined) return null;
  return createPortal(
    <BoardingModal
      title={entry ? [entry.docTypeName || 'Văn bản', entry.numberCode].filter(Boolean).join(' ') : 'Không mở được văn bản'}
      subtitle={entry ? [entry.issuedDate || entry.registerDate ? `Ngày ${dmy(entry.issuedDate || entry.registerDate)}` : '', entry.issuer, entry.signer].filter(Boolean).join(' · ') : 'Văn thư đã thôi công khai hoặc thôi chia sẻ văn bản này.'}
      onClose={() => {
        closedToken = open.token;
        setOpen(null);
      }}
    >
      {entry ? (
        <div className="rg-entry">
          <p>{entry.summary}</p>
          {entry.aiSummary ? <p className="rg-ai-summary"><b>Tóm tắt AI</b> {entry.aiSummary}</p> : null}
          {entry.hasFile ? <div className="rg-actions rg-entry-files"><RegisterFileButtons entry={entry} /></div> : <p className="rg-muted">Văn bản này chưa đính kèm tệp.</p>}
        </div>
      ) : null}
    </BoardingModal>,
    document.body,
  );
}
