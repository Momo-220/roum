"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Check, Edit3, Eye, EyeOff, ImagePlus, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { apiRequest, friendlyError } from "@/shared/api";
import { confirmDialog } from "@/components/AppDialog";
import {
  PAYMENT_KIND_LABELS,
  PaymentMethodLogo,
  accountNumberLabel,
  type PaymentKind,
  type PaymentMethod,
} from "@/shared/paymentMethods";

type Notify = (message: string, title?: string, type?: "success" | "error" | "info") => void;

interface Draft {
  name: string;
  kind: PaymentKind;
  accountNumber: string;
  accountHolder: string;
  note: string;
  link: string;
  active: boolean;
}

const NEW_ID = "__nouveau__";
const KINDS: PaymentKind[] = ["MOBILE", "BANK", "OTHER"];
const EMPTY_DRAFT: Draft = { name: "", kind: "MOBILE", accountNumber: "", accountHolder: "", note: "", link: "", active: true };

const toDraft = (m: PaymentMethod): Draft => ({
  name: m.name,
  kind: m.kind,
  accountNumber: m.accountNumber,
  accountHolder: m.accountHolder,
  note: m.note,
  link: m.link,
  active: m.active,
});

const trimmed = (d: Draft): Draft => ({
  ...d,
  name: d.name.trim(),
  accountNumber: d.accountNumber.trim(),
  accountHolder: d.accountHolder.trim(),
  note: d.note.trim(),
  link: d.link.trim(),
});

/**
 * Réduit le logo à 256 px. Un PNG garde sa transparence ; une photo passe en JPEG sur fond blanc.
 */
function prepareLogo(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
      reject(new Error("Ce fichier n'est pas une image : choisissez un JPG, PNG ou WEBP."));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, 256 / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        reject(new Error("Cette image n'a pas pu être lue. Essayez-en une autre."));
        return;
      }
      const keepTransparency = file.type === "image/png" || file.type === "image/webp";
      if (!keepTransparency) {
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(keepTransparency ? canvas.toDataURL("image/png") : canvas.toDataURL("image/jpeg", 0.88));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Cette image n'a pas pu être lue. Essayez-en une autre."));
    };
    img.src = url;
  });
}

/**
 * Moyens de paiement de l'entreprise : la direction en ajoute, change les numéros et les logos,
 * les range et les masque. Les clients voient la même liste côté transit et côté boutique.
 */
export function PaymentMethodsManager({
  token,
  notify,
  onChange,
}: {
  token: string | null;
  notify: Notify;
  /** Prévient la page admin (messages WhatsApp des devis, pastilles du tableau de bord). */
  onChange?: (methods: PaymentMethod[]) => void;
}) {
  const [methods, setMethods] = useState<PaymentMethod[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const logoTarget = useRef<string | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const publish = useCallback((next: PaymentMethod[]) => {
    setMethods(next);
    onChangeRef.current?.(next);
  }, []);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      const data = await apiRequest<{ paymentMethods: PaymentMethod[] }>("/api/admin/payment-methods", { token });
      publish(data.paymentMethods || []);
      setLoadError(null);
    } catch (err) {
      setLoadError(friendlyError(err, "La liste des moyens de paiement n'a pas pu s'afficher. Rechargez la page."));
    }
  }, [token, publish]);

  useEffect(() => {
    void load();
  }, [load]);

  const replace = (method: PaymentMethod) => {
    if (!methods) return;
    publish(methods.map((m) => (m.id === method.id ? method : m)));
  };

  const startEdit = (method: PaymentMethod) => {
    setEditingId(method.id);
    setDraft(toDraft(method));
    setFieldError(null);
  };

  const startNew = () => {
    setEditingId(NEW_ID);
    setDraft(EMPTY_DRAFT);
    setFieldError(null);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setFieldError(null);
  };

  const draftProblem = (d: Draft): string | null => {
    if (d.name.length < 2) return "Donnez un nom à ce moyen de paiement (par exemple : MTN MoMo).";
    if (d.active && !d.accountNumber) {
      return d.kind === "BANK"
        ? "Indiquez le RIB ou l'IBAN : c'est lui que vos clients utiliseront pour payer."
        : "Indiquez le numéro : c'est lui que vos clients utiliseront pour payer.";
    }
    return null;
  };

  const save = async () => {
    const body = trimmed(draft);
    const problem = draftProblem(body);
    if (problem) {
      setFieldError(problem);
      return;
    }
    const isNew = editingId === NEW_ID;
    setBusy(editingId);
    try {
      const data = await apiRequest<{ paymentMethod: PaymentMethod }>(
        isNew ? "/api/admin/payment-methods" : `/api/admin/payment-methods/${encodeURIComponent(editingId!)}`,
        { method: isNew ? "POST" : "PUT", token, body }
      );
      if (isNew) publish([...(methods || []), data.paymentMethod]);
      else replace(data.paymentMethod);
      setEditingId(null);
      setFieldError(null);
      notify(
        isNew ? `${body.name} est ajouté. Les clients le voient déjà.` : `${body.name} est enregistré.`,
        "Moyens de paiement",
        "success"
      );
    } catch (err) {
      setFieldError(friendlyError(err, "L'enregistrement n'a pas abouti. Vérifiez votre connexion puis réessayez."));
    } finally {
      setBusy(null);
    }
  };

  const toggleVisible = async (method: PaymentMethod) => {
    const next = !method.active;
    if (next && !method.accountNumber.trim()) {
      startEdit(method);
      setDraft({ ...toDraft(method), active: true });
      setFieldError(method.kind === "BANK" ? "Indiquez d'abord le RIB ou l'IBAN." : "Indiquez d'abord le numéro.");
      return;
    }
    setBusy(method.id);
    try {
      const data = await apiRequest<{ paymentMethod: PaymentMethod }>(
        `/api/admin/payment-methods/${encodeURIComponent(method.id)}`,
        { method: "PUT", token, body: { ...toDraft(method), active: next } }
      );
      replace(data.paymentMethod);
      notify(next ? `${method.name} est de nouveau visible par les clients.` : `${method.name} est masqué aux clients.`, "Moyens de paiement", "success");
    } catch (err) {
      notify(friendlyError(err, "Le changement n'a pas abouti. Réessayez."), "Moyens de paiement", "error");
    } finally {
      setBusy(null);
    }
  };

  const move = async (index: number, delta: number) => {
    if (!methods) return;
    const target = index + delta;
    if (target < 0 || target >= methods.length) return;
    const next = [...methods];
    [next[index], next[target]] = [next[target], next[index]];
    const previous = methods;
    publish(next);
    try {
      await apiRequest("/api/admin/payment-methods/order", { method: "PUT", token, body: { ids: next.map((m) => m.id) } });
    } catch (err) {
      publish(previous);
      notify(friendlyError(err, "Le nouvel ordre n'a pas été enregistré. Réessayez."), "Moyens de paiement", "error");
    }
  };

  const remove = async (method: PaymentMethod) => {
    const ok = await confirmDialog({
      title: `Retirer ${method.name} ?`,
      message: "Les clients ne le verront plus. Vous pourrez l'ajouter à nouveau plus tard. Pour le cacher sans le retirer, utilisez plutôt « Masquer ».",
      confirmLabel: "Retirer",
      danger: true,
    });
    if (!ok) return;
    setBusy(method.id);
    try {
      await apiRequest(`/api/admin/payment-methods/${encodeURIComponent(method.id)}`, { method: "DELETE", token });
      publish((methods || []).filter((m) => m.id !== method.id));
      if (editingId === method.id) setEditingId(null);
      notify(`${method.name} est retiré.`, "Moyens de paiement", "success");
    } catch (err) {
      notify(friendlyError(err, "Le retrait n'a pas abouti. Réessayez."), "Moyens de paiement", "error");
    } finally {
      setBusy(null);
    }
  };

  const pickLogo = (method: PaymentMethod) => {
    logoTarget.current = method.id;
    fileInput.current?.click();
  };

  const uploadLogo = async (file: File) => {
    const id = logoTarget.current;
    if (!id) return;
    setBusy(id);
    try {
      const dataUrl = await prepareLogo(file);
      const data = await apiRequest<{ paymentMethod: PaymentMethod }>(
        `/api/admin/payment-methods/${encodeURIComponent(id)}/logo`,
        { method: "PUT", token, body: { dataUrl } }
      );
      replace(data.paymentMethod);
      notify("Le nouveau logo est en place.", "Moyens de paiement", "success");
    } catch (err) {
      notify(friendlyError(err, "Le logo n'a pas pu être envoyé. Essayez une autre image."), "Moyens de paiement", "error");
    } finally {
      setBusy(null);
      logoTarget.current = null;
    }
  };

  const resetLogo = async (method: PaymentMethod) => {
    setBusy(method.id);
    try {
      const data = await apiRequest<{ paymentMethod: PaymentMethod }>(
        `/api/admin/payment-methods/${encodeURIComponent(method.id)}/logo`,
        { method: "DELETE", token }
      );
      replace(data.paymentMethod);
      notify(method.builtinLogo ? "Le logo d'origine est revenu." : "Le logo est retiré.", "Moyens de paiement", "success");
    } catch (err) {
      notify(friendlyError(err, "Le changement n'a pas abouti. Réessayez."), "Moyens de paiement", "error");
    } finally {
      setBusy(null);
    }
  };

  const renderForm = (method: PaymentMethod | null) => {
    const id = method?.id ?? NEW_ID;
    const saving = busy === id;
    const set = (patch: Partial<Draft>) => {
      setDraft((d) => ({ ...d, ...patch }));
      setFieldError(null);
    };
    return (
      <div className="pmx-form">
        <div className="pmx-field pmx-wide">
          <label htmlFor={`pmx-name-${id}`}>Nom affiché aux clients</label>
          <input
            id={`pmx-name-${id}`}
            className="input-clean"
            value={draft.name}
            maxLength={60}
            placeholder="Ex. : MTN MoMo, Moov Money, Ecobank…"
            onChange={(e) => set({ name: e.target.value })}
            autoFocus={!method}
          />
        </div>
        <div className="pmx-field pmx-wide">
          <span className="pmx-label">Type</span>
          <div className="pmx-kinds" role="radiogroup" aria-label="Type de moyen de paiement">
            {KINDS.map((kind) => (
              <button
                key={kind}
                type="button"
                role="radio"
                aria-checked={draft.kind === kind}
                className={`pmx-kind ${draft.kind === kind ? "on" : ""}`}
                onClick={() => set({ kind })}
              >
                {PAYMENT_KIND_LABELS[kind]}
              </button>
            ))}
          </div>
        </div>
        <div className="pmx-field">
          <label htmlFor={`pmx-num-${id}`}>{accountNumberLabel(draft.kind)}</label>
          <input
            id={`pmx-num-${id}`}
            className="input-clean"
            value={draft.accountNumber}
            maxLength={120}
            placeholder={draft.kind === "BANK" ? "RIB ou IBAN complet" : "+225 07 00 00 00 00"}
            onChange={(e) => set({ accountNumber: e.target.value })}
          />
        </div>
        <div className="pmx-field">
          <label htmlFor={`pmx-holder-${id}`}>Au nom de</label>
          <input
            id={`pmx-holder-${id}`}
            className="input-clean"
            value={draft.accountHolder}
            maxLength={120}
            placeholder="Nom du titulaire du compte"
            onChange={(e) => set({ accountHolder: e.target.value })}
          />
        </div>
        <div className="pmx-field">
          <label htmlFor={`pmx-note-${id}`}>Petite précision <em>(facultatif)</em></label>
          <input
            id={`pmx-note-${id}`}
            className="input-clean"
            value={draft.note}
            maxLength={120}
            placeholder="Ex. : Côte d'Ivoire, sans frais"
            onChange={(e) => set({ note: e.target.value })}
          />
        </div>
        <div className="pmx-field">
          <label htmlFor={`pmx-link-${id}`}>Lien de paiement en ligne <em>(facultatif)</em></label>
          <input
            id={`pmx-link-${id}`}
            className="input-clean"
            value={draft.link}
            maxLength={300}
            placeholder="Ex. : https://pay.wave.com/m/…"
            onChange={(e) => set({ link: e.target.value })}
          />
        </div>

        {fieldError && <p className="pmx-error" role="alert">{fieldError}</p>}

        <div className="pmx-form-actions">
          <button type="button" className="btn btn-secondary pmx-btn" onClick={cancelEdit} disabled={saving}>
            <X size={14} /> Annuler
          </button>
          <button type="button" className="btn btn-primary pmx-btn" onClick={save} disabled={saving}>
            {saving ? <RefreshCw size={14} className="animate-spin" /> : <Check size={14} />}
            {method ? "Enregistrer" : "Ajouter"}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="card-clean pmx-card">
      <style>{PMX_STYLES}</style>
      <input
        ref={fileInput}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void uploadLogo(file);
        }}
      />

      <div className="pmx-head">
        <div>
          <h3>Moyens de paiement</h3>
          <p>Ce que vos clients voient pour vous payer, côté transit et côté boutique. Ajoutez-en autant que vous voulez.</p>
        </div>
        <button type="button" className="btn btn-primary pmx-btn" onClick={startNew} disabled={editingId === NEW_ID || !methods}>
          <Plus size={15} /> Ajouter un moyen de paiement
        </button>
      </div>

      {loadError && (
        <div className="pmx-empty">
          <p>{loadError}</p>
          <button type="button" className="btn btn-secondary pmx-btn" onClick={() => void load()}>
            <RefreshCw size={14} /> Réessayer
          </button>
        </div>
      )}

      {!methods && !loadError && <p className="pmx-muted">Chargement…</p>}

      {methods && (
        <div className="pmx-list">
          {methods.length === 0 && editingId !== NEW_ID && (
            <div className="pmx-empty">
              <p>Aucun moyen de paiement pour l&apos;instant. Vos clients vous écrivent alors sur WhatsApp pour savoir comment payer.</p>
            </div>
          )}

          {methods.map((method, index) => {
            const editing = editingId === method.id;
            const working = busy === method.id;
            return (
              <div key={method.id} className={`pmx-item ${editing ? "editing" : ""} ${method.active ? "" : "hidden-client"}`}>
                <div className="pmx-row">
                  <div className="pmx-logo-wrap">
                    <button
                      type="button"
                      className="pmx-logo"
                      onClick={() => pickLogo(method)}
                      disabled={working}
                      title="Changer le logo"
                      aria-label={`Changer le logo de ${method.name}`}
                    >
                      <PaymentMethodLogo method={method} size={46} />
                      <span className="pmx-logo-overlay">
                        <ImagePlus size={16} />
                      </span>
                    </button>
                  </div>

                  <div className="pmx-info">
                    <div className="pmx-name">
                      {method.name}
                      {!method.active && <span className="pmx-tag">Masqué aux clients</span>}
                      {method.active && !method.accountNumber.trim() && (
                        <span className="pmx-tag warn">Invisible pour les clients : ajoutez le numéro</span>
                      )}
                    </div>
                    <div className="pmx-number">{method.accountNumber || <span className="pmx-muted">Aucun numéro</span>}</div>
                    <div className="pmx-sub">
                      {[PAYMENT_KIND_LABELS[method.kind], method.accountHolder, method.note].filter(Boolean).join(" · ")}
                    </div>
                    <div className="pmx-logo-links">
                      <button type="button" onClick={() => pickLogo(method)} disabled={working}>
                        {method.logoUrl ? "Changer le logo" : "Mettre un logo"}
                      </button>
                      {method.logoUrl && (
                        <button type="button" onClick={() => void resetLogo(method)} disabled={working}>
                          {method.builtinLogo ? "Remettre le logo d'origine" : "Retirer le logo"}
                        </button>
                      )}
                    </div>
                  </div>

                  {!editing && (
                    <div className="pmx-actions">
                      <button
                        type="button"
                        className="pmx-icon"
                        onClick={() => void move(index, -1)}
                        disabled={index === 0 || working}
                        title="Monter"
                        aria-label={`Monter ${method.name}`}
                      >
                        <ArrowUp size={15} />
                      </button>
                      <button
                        type="button"
                        className="pmx-icon"
                        onClick={() => void move(index, 1)}
                        disabled={index === methods.length - 1 || working}
                        title="Descendre"
                        aria-label={`Descendre ${method.name}`}
                      >
                        <ArrowDown size={15} />
                      </button>
                      <button
                        type="button"
                        className="pmx-icon"
                        onClick={() => void toggleVisible(method)}
                        disabled={working}
                        title={method.active ? "Masquer aux clients" : "Montrer aux clients"}
                        aria-label={method.active ? `Masquer ${method.name} aux clients` : `Montrer ${method.name} aux clients`}
                      >
                        {method.active ? <Eye size={15} /> : <EyeOff size={15} />}
                      </button>
                      <button
                        type="button"
                        className="pmx-icon"
                        onClick={() => startEdit(method)}
                        disabled={working || (editingId !== null && editingId !== method.id)}
                        title="Modifier"
                        aria-label={`Modifier ${method.name}`}
                      >
                        <Edit3 size={15} />
                      </button>
                      <button
                        type="button"
                        className="pmx-icon danger"
                        onClick={() => void remove(method)}
                        disabled={working}
                        title="Retirer"
                        aria-label={`Retirer ${method.name}`}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  )}
                </div>

                {editing && renderForm(method)}
              </div>
            );
          })}

          {editingId === NEW_ID && (
            <div className="pmx-item editing">
              <div className="pmx-row">
                <div className="pmx-logo-wrap">
                  <PaymentMethodLogo method={{ name: draft.name || "?", logoUrl: null, builtinLogo: null }} size={46} />
                </div>
                <div className="pmx-info">
                  <div className="pmx-name">Nouveau moyen de paiement</div>
                  <div className="pmx-sub">Vous pourrez ajouter son logo juste après.</div>
                </div>
              </div>
              {renderForm(null)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const PMX_STYLES = `
  .pmx-card { padding: 26px; border-radius: 20px; background: #FFFFFF; border: 1px solid var(--border-light); }
  .pmx-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; flex-wrap: wrap; padding-bottom: 14px; margin-bottom: 6px; border-bottom: 1px solid var(--border-light); }
  .pmx-head h3 { font-size: 1.15rem; font-weight: 800; color: var(--brown-dark); margin: 0 0 3px; }
  .pmx-head p { font-size: 0.8rem; color: var(--text-muted); margin: 0; max-width: 520px; }
  .pmx-btn { display: inline-flex; align-items: center; justify-content: center; gap: 7px; border-radius: 9999px; padding: 9px 18px; font-size: 0.84rem; font-weight: 700; }
  .pmx-btn:disabled { opacity: 0.6; cursor: not-allowed; }
  .pmx-list { display: grid; }
  .pmx-item { padding: 14px 4px; border-bottom: 1px solid var(--border-light); }
  .pmx-item:last-child { border-bottom: 0; }
  .pmx-item.editing { margin: 10px 0; padding: 16px; border: 1.5px solid var(--brown-dark); border-radius: 16px; box-shadow: 0 8px 24px rgba(28, 25, 23, 0.08); }
  .pmx-item.hidden-client .pmx-logo, .pmx-item.hidden-client .pmx-number { opacity: 0.5; }
  .pmx-row { display: flex; align-items: center; gap: 14px; }
  .pmx-logo-wrap { flex-shrink: 0; display: inline-flex; }
  .pmx-logo { position: relative; display: inline-flex; padding: 0; border: 0; background: none; cursor: pointer; border-radius: 13px; }
  .pmx-logo:disabled { cursor: wait; }
  .pmx-logo-overlay { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; border-radius: 13px; background: rgba(28, 25, 23, 0.55); color: #FFFFFF; opacity: 0; transition: opacity 0.15s ease; }
  .pmx-logo:hover .pmx-logo-overlay, .pmx-logo:focus-visible .pmx-logo-overlay { opacity: 1; }
  .pmx-info { flex: 1 1 auto; min-width: 0; display: grid; gap: 2px; }
  .pmx-name { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 0.92rem; font-weight: 800; color: var(--brown-dark); }
  .pmx-tag { padding: 2px 8px; border-radius: 9999px; background: #F3EEE7; color: #6B5844; font-size: 0.7rem; font-weight: 700; }
  .pmx-tag.warn { background: #FFF7ED; color: #9A3412; }
  .pmx-number { font-family: var(--font-mono, ui-monospace, monospace); font-size: 0.88rem; color: var(--brown-dark); overflow-wrap: anywhere; }
  .pmx-sub { font-size: 0.76rem; color: var(--text-muted); }
  .pmx-muted { color: var(--text-muted); font-size: 0.84rem; }
  .pmx-logo-links { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 2px; }
  .pmx-logo-links button { padding: 0; border: 0; background: none; color: #6B5844; font-size: 0.74rem; font-weight: 700; text-decoration: underline; text-underline-offset: 2px; cursor: pointer; }
  .pmx-logo-links button:disabled { opacity: 0.5; cursor: wait; }
  .pmx-actions { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
  .pmx-icon { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; padding: 0; border-radius: 8px; border: 1px solid var(--border-light); background: var(--bg-subtle); color: var(--brown-dark); cursor: pointer; }
  .pmx-icon:hover:not(:disabled) { border-color: var(--brown-dark); }
  .pmx-icon:disabled { opacity: 0.35; cursor: default; }
  .pmx-icon.danger { color: #B91C1C; }
  .pmx-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 14px; margin-top: 14px; }
  .pmx-field { display: grid; gap: 4px; min-width: 0; }
  .pmx-wide { grid-column: 1 / -1; }
  .pmx-field label, .pmx-label { font-size: 0.74rem; font-weight: 600; color: var(--text-secondary); }
  .pmx-field em { font-style: normal; color: var(--text-muted); font-weight: 500; }
  .pmx-kinds { display: flex; flex-wrap: wrap; gap: 8px; }
  .pmx-kind { padding: 8px 14px; border-radius: 9999px; border: 1px solid var(--border-light); background: #FFFFFF; color: var(--brown-dark); font-size: 0.8rem; font-weight: 700; cursor: pointer; }
  .pmx-kind.on { background: var(--brown-dark); border-color: var(--brown-dark); color: #FFFFFF; }
  .pmx-error { grid-column: 1 / -1; margin: 0; padding: 10px 12px; border-radius: 10px; background: #FEF2F2; color: #991B1B; font-size: 0.8rem; font-weight: 600; }
  .pmx-form-actions { grid-column: 1 / -1; display: flex; justify-content: flex-end; gap: 10px; flex-wrap: wrap; }
  .pmx-empty { display: grid; justify-items: start; gap: 10px; padding: 18px 4px; color: var(--text-muted); font-size: 0.86rem; }
  .pmx-empty p { margin: 0; }
  @media (max-width: 640px) {
    .pmx-card { padding: 18px; }
    .pmx-row { flex-wrap: wrap; }
    .pmx-info { flex-basis: calc(100% - 64px); }
    .pmx-actions { width: 100%; justify-content: flex-end; }
    .pmx-form { grid-template-columns: 1fr; }
    .pmx-head .pmx-btn { width: 100%; }
  }
`;
