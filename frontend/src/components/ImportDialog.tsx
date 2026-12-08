import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CheckCircle2, FileSpreadsheet, Upload, X } from "lucide-react";
import { uploadPlanner } from "../lib/api";
import type { ImportResult } from "../types";

type Result = { kind: "success" | "warning"; data: ImportResult } | { kind: "error"; message: string } | null;

export function ImportDialog({ open, onClose, onImported }: { open: boolean; onClose: () => void; onImported: () => Promise<void> }) {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [result, setResult] = useState<Result>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setResult(null);
    setFile(null);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    try {
      const data = await uploadPlanner(file);
      setResult({ kind: data.warnings.length ? "warning" : "success", data });
      await onImported();
    } catch (err) {
      setResult({ kind: "error", message: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="modal-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => !busy && onClose()}>
          <motion.form
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="import-title"
            onSubmit={submit}
            onClick={(e) => e.stopPropagation()}
            initial={{ opacity: 0, y: 24, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.97 }}
            transition={{ type: "spring", damping: 26, stiffness: 320 }}
          >
            <button type="button" className="modal-close" onClick={onClose} aria-label="Fechar"><X size={18} /></button>
            <div className="eyebrow">Atualização de dados</div>
            <h2 id="import-title">Importar exportação do Planner</h2>
            <ol className="steps">
              <li>No Planner, abra o plano e clique em <b>⋯ → Exportar plano para Excel</b>.</li>
              <li>Arraste o arquivo <b>.xlsx</b> abaixo ou clique para escolher.</li>
              <li>Confira os avisos de qualidade, se houver.</li>
            </ol>
            <label
              className={`upload-zone ${dragging ? "dragging" : ""} ${file ? "has-file" : ""}`}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => { e.preventDefault(); setDragging(false); if (e.dataTransfer.files[0]) setFile(e.dataTransfer.files[0]); }}
            >
              {file ? <FileSpreadsheet size={30} /> : <Upload size={30} />}
              <strong>{file ? file.name : "Clique ou arraste o arquivo aqui"}</strong>
              <small>{file ? `${(file.size / 1024).toFixed(0)} KB` : ".xlsx, .xlsm ou .xls · até 15 MB"}</small>
              <input ref={inputRef} type="file" accept=".xlsx,.xlsm,.xls" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
            <p className="upload-note">A importação substitui a lista atual. O histórico de evolução continua salvo. Use apenas arquivos autorizados no piloto.</p>
            <AnimatePresence>
              {result && (
                <motion.div className={`upload-result ${result.kind}`} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }}>
                  {result.kind === "error" ? (
                    result.message
                  ) : (
                    <>
                      <strong><CheckCircle2 size={15} /> Pronto! {result.data.rows_loaded} de {result.data.rows_read} linhas carregadas.</strong>
                      {result.data.warnings.length > 0 && <ul>{result.data.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
                    </>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
            <div className="dialog-actions">
              <button type="button" className="btn btn-ghost" onClick={onClose}>{result && result.kind !== "error" ? "Fechar" : "Cancelar"}</button>
              <button type="submit" className="btn btn-primary" disabled={!file || busy}>
                {busy ? <span className="spinner" /> : <Upload size={16} />}
                {busy ? "Importando…" : "Importar dados"}
              </button>
            </div>
          </motion.form>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
