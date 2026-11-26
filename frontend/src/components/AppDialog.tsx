"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Fenêtres de confirmation et d'information du site, à la place de celles du navigateur
 * (« www.roumbusiness.com indique… ») : mêmes couleurs que le site, des mots simples.
 *
 *   if (await confirmDialog({ title: "Supprimer cette photo ?", confirmLabel: "Supprimer", danger: true })) …
 *   noticeDialog({ title: "Numéro copié", message: "…" });
 */

interface DialogOptions {
  title: string;
  message?: string;
  confirmLabel: string;
  /** Absent : simple message, un seul bouton. */
  cancelLabel?: string;
  /** Action qui efface quelque chose : bouton rouge, et la touche Entrée ne la déclenche pas. */
  danger?: boolean;
}

interface DialogRequest extends DialogOptions {
  id: number;
  resolve: (ok: boolean) => void;
}

let show: ((request: DialogRequest) => void) | null = null;
let nextId = 1;

function openDialog(options: DialogOptions): Promise<boolean> {
  return new Promise((resolve) => {
    const request = { ...options, id: nextId++, resolve };
    if (show) {
      show(request);
      return;
    }
    // La fenêtre du site n'est pas encore prête (tout premier affichage) : celle du navigateur prend le relais.
    const text = [options.title, options.message].filter(Boolean).join("\n\n");
    if (options.cancelLabel) resolve(window.confirm(text));
    else {
      window.alert(text);
      resolve(true);
    }
  });
}

export function confirmDialog(options: {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}): Promise<boolean> {
  return openDialog({ ...options, confirmLabel: options.confirmLabel || "Confirmer", cancelLabel: options.cancelLabel || "Annuler" });
}

export function noticeDialog(options: { title: string; message?: string; buttonLabel?: string }): Promise<void> {
  return openDialog({ title: options.title, message: options.message, confirmLabel: options.buttonLabel || "D'accord" }).then(() => undefined);
}

/** Placé une fois dans la mise en page générale : affiche les fenêtres demandées, une à la fois. */
export function AppDialogHost() {
  const [queue, setQueue] = useState<DialogRequest[]>([]);
  const confirmRef = useRef<HTMLButtonElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const current = queue[0];

  useEffect(() => {
    show = (request) => setQueue((q) => [...q, request]);
    return () => {
      show = null;
    };
  }, []);

  const answer = (ok: boolean) => {
    if (!current) return;
    current.resolve(ok);
    setQueue((q) => q.slice(1));
  };

  useEffect(() => {
    if (!current) return;
    // Pour une suppression, le bouton prêt est « Annuler » : un appui sur Entrée n'efface rien par erreur.
    (current.danger && current.cancelLabel ? cancelRef.current : confirmRef.current)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        answer(!current.cancelLabel);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id]);

  if (!current) return null;

  return (
    <div className="adg-backdrop" onMouseDown={(e) => e.target === e.currentTarget && answer(!current.cancelLabel)}>
      <div className="adg-card" role={current.cancelLabel ? "alertdialog" : "dialog"} aria-modal="true" aria-labelledby={`adg-title-${current.id}`}>
        <h2 id={`adg-title-${current.id}`}>{current.title}</h2>
        {current.message && <p>{current.message}</p>}
        <div className="adg-actions">
          {current.cancelLabel && (
            <button ref={cancelRef} type="button" className="adg-btn adg-soft" onClick={() => answer(false)}>
              {current.cancelLabel}
            </button>
          )}
          <button ref={confirmRef} type="button" className={`adg-btn ${current.danger ? "adg-danger" : "adg-main"}`} onClick={() => answer(true)}>
            {current.confirmLabel}
          </button>
        </div>
      </div>
      <style dangerouslySetInnerHTML={{ __html: APP_DIALOG_STYLES }} />
    </div>
  );
}

const APP_DIALOG_STYLES = `
  .adg-backdrop {
    position: fixed; inset: 0; z-index: 10000; display: flex; align-items: center; justify-content: center; padding: 20px;
    background: rgba(27, 20, 17, 0.38); backdrop-filter: blur(3px); -webkit-backdrop-filter: blur(3px);
    animation: adg-fade 0.14s ease-out;
  }
  .adg-card {
    width: min(420px, 100%); box-sizing: border-box; padding: 24px 24px 20px; border-radius: 24px;
    background: #FFFBF4; border: 1px solid #EADDCB; box-shadow: 0 30px 60px -28px rgba(58, 42, 33, 0.55);
    color: #3A2A21; font-family: inherit; animation: adg-rise 0.18s ease-out;
  }
  .adg-card h2 { margin: 0; font-size: 1.12rem; font-weight: 800; line-height: 1.3; letter-spacing: -0.01em; color: #1B1411; }
  .adg-card p { margin: 10px 0 0; font-size: 0.95rem; line-height: 1.5; color: #5C4F48; white-space: pre-line; }
  .adg-actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 22px; }
  .adg-btn {
    min-height: 44px; padding: 0 20px; border: 0; border-radius: 9999px; font: inherit; font-size: 0.92rem; font-weight: 700;
    cursor: pointer; touch-action: manipulation; transition: background 0.15s ease, transform 0.1s ease;
  }
  .adg-btn:active { transform: scale(0.98); }
  .adg-btn:focus-visible { outline: none; box-shadow: 0 0 0 3px rgba(107, 88, 68, 0.3); }
  .adg-soft { background: #EADDCB; color: #3A2A21; }
  .adg-soft:hover { background: #E0D1BB; }
  .adg-main { background: #3A2A21; color: #FFFBF4; }
  .adg-main:hover { background: #2A1E17; }
  .adg-danger { background: #A12B2B; color: #FFFFFF; }
  .adg-danger:hover { background: #8A2222; }
  @keyframes adg-fade { from { opacity: 0; } to { opacity: 1; } }
  @keyframes adg-rise { from { opacity: 0; transform: translateY(8px) scale(0.98); } to { opacity: 1; transform: none; } }
  @media (max-width: 520px) {
    .adg-backdrop { align-items: flex-end; padding: 12px; }
    .adg-actions { flex-direction: column-reverse; }
    .adg-btn { width: 100%; }
  }
  @media (prefers-reduced-motion: reduce) {
    .adg-backdrop, .adg-card { animation: none; }
  }
`;
