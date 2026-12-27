import { useEffect, useRef } from 'react'
import { AlertTriangle, X } from 'lucide-react'
import { createPortal } from 'react-dom'

/** Modal confirmation used before deleting a source record from a calendar projection. */
export default function ConfirmationDialog({ title = 'Delete this record?', message = 'This will remove the original record from GudzzOS.', confirmLabel = 'Delete', busy = false, onCancel, onConfirm }) {
  const cancelButton = useRef(null)
  useEffect(() => { cancelButton.current?.focus(); const escape = event => { if (event.key === 'Escape') onCancel() }; addEventListener('keydown', escape); return () => removeEventListener('keydown', escape) }, [onCancel])
  return createPortal(<div className="modal-backdrop confirmation-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onCancel() }}>
    <section className="confirmation-dialog glass-panel" role="alertdialog" aria-modal="true" aria-labelledby="confirmation-title" aria-describedby="confirmation-message">
      <button className="icon-btn confirmation-close" aria-label="Cancel deletion" onClick={onCancel}><X size={15}/></button>
      <span className="confirmation-icon"><AlertTriangle size={18}/></span>
      <h2 id="confirmation-title">{title}</h2><p id="confirmation-message">{message}</p>
      <div className="confirmation-actions"><button ref={cancelButton} className="secondary-btn" disabled={busy} onClick={onCancel}>Cancel</button><button className="danger-btn" disabled={busy} onClick={onConfirm}>{busy ? 'Deleting…' : confirmLabel}</button></div>
    </section>
  </div>, document.body)
}
