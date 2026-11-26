/**
 * Accès unique à l'API.
 *
 * Règle : une action n'est présentée comme réussie que si le serveur l'a confirmée. Toute autre issue
 * lève une `ApiError` avec un message lisible, que l'écran doit afficher.
 */

export class ApiError extends Error {
  readonly status: number;
  readonly conflict: boolean;

  constructor(message: string, status: number, conflict = false) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.conflict = conflict;
  }
}

const NETWORK_ERROR_MESSAGE = "Connexion impossible. Vérifiez votre réseau puis réessayez.";
const SERVER_ERROR_MESSAGE = "Un petit souci est survenu. Réessayez dans un instant.";

/** Message montré quand celui du serveur n'est pas assez clair, selon ce qui s'est passé. */
const MESSAGE_BY_STATUS: Record<number, string> = {
  400: "Une information est manquante ou incorrecte. Vérifiez le formulaire puis réessayez.",
  401: "Votre connexion a expiré. Reconnectez-vous.",
  403: "Vous n'avez pas l'autorisation de faire cette action.",
  404: "Cette action n'est pas disponible pour le moment. Réessayez dans quelques minutes.",
  413: "Le fichier est trop lourd. Choisissez-en un plus léger.",
  429: "Trop de tentatives. Patientez quelques instants puis réessayez.",
};

/** Mots qui trahissent un message technique (base de données, code, anglais de développeur…). */
const TECHNICAL = /\b(API|ROUM_TRANSIT|SQLite|SQL|D1|JSON|JWT|[Tt]oken|Zod|HTTP|endpoint|payload|undefined|null|NaN|stack|fetch|[A-Za-z]*Error|Exception|Route)\b|Too (small|big)|[Ee]xpected|\bInvalid\b|\bRequired\b|Unrecognized|\([a-z_]+\.[a-z_.]+ requise/;

/** Messages du navigateur ou des bibliothèques, en anglais (« Failed to fetch », « Load failed »…). */
const ENGLISH = /\b(the|failed|cannot|could|not|load|network|aborted|unexpected|malformed|is|are|was|of|to|and|with|when|from|reading)\b/i;

const isReadable = (text: string) => Boolean(text) && !TECHNICAL.test(text) && !ENGLISH.test(text);

/**
 * Le message affiché à l'écran : celui du serveur s'il est rédigé pour la personne, sinon une phrase simple.
 * Aucune page, côté client comme côté admin, ne montre de message technique.
 */
export function friendlyApiMessage(message: string | null | undefined, status: number): string {
  const text = (message || "").trim();
  if (isReadable(text)) return text;
  if (status === 0) return NETWORK_ERROR_MESSAGE;
  return MESSAGE_BY_STATUS[status] || (status >= 400 && status < 500 ? MESSAGE_BY_STATUS[400] : SERVER_ERROR_MESSAGE);
}

/** Pour un `catch` : le message lisible d'une erreur de l'API, sinon la phrase prévue par l'écran. */
export function friendlyError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) return err.message;
  // Une erreur écrite par l'écran lui-même (« Cette photo est trop lourde. ») reste ; une erreur du navigateur, non.
  const text = err instanceof Error ? err.message.trim() : "";
  return isReadable(text) ? text : fallback;
}
const RETRYABLE_STATUS = new Set([429, 502, 503, 504]);

export interface ApiOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  token?: string | null;
  /**
   * Nombre de nouveaux essais automatiques. Par défaut, seules les lectures et les écritures rejouables
   * (GET, PUT, DELETE) sont retentées. Un POST ou PATCH ne doit l'être que s'il est idempotent côté serveur.
   */
  retries?: number;
  timeoutMs?: number;
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function apiRequest<T = any>(path: string, options: ApiOptions = {}): Promise<T> {
  const method = options.method || "GET";
  const defaultRetries = method === "GET" || method === "PUT" || method === "DELETE" ? 2 : 0;
  const maxRetries = options.retries ?? defaultRetries;
  const timeoutMs = options.timeoutMs ?? 20000;

  let lastError: ApiError = new ApiError(NETWORK_ERROR_MESSAGE, 0);

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    if (attempt > 0) await delay(400 * 2 ** (attempt - 1));

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(path, {
        method,
        signal: controller.signal,
        cache: "no-store",
        headers: {
          ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
          ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
        },
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      });

      const data: any = await res.json().catch(() => null);

      if (res.ok) return data as T;

      const message = friendlyApiMessage(readErrorMessage(data), res.status);
      lastError = new ApiError(message, res.status, Boolean(data?.conflict));
      const retryable = RETRYABLE_STATUS.has(res.status) || (res.status >= 500 && data === null);
      if (!retryable) throw lastError;
    } catch (err) {
      if (err instanceof ApiError && err === lastError && !RETRYABLE_STATUS.has(err.status) && err.status < 500) {
        throw err;
      }
      if (!(err instanceof ApiError)) {
        lastError = new ApiError(NETWORK_ERROR_MESSAGE, 0);
      }
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError;
}

/** Les erreurs de validation Zod arrivent sous forme d'objet : on en extrait le premier message utile. */
function readErrorMessage(data: any): string | null {
  if (!data) return null;
  if (typeof data.error === "string") return data.error;
  const issues = data.error?.issues || data.issues || zodIssuesFromMessage(data.error?.message);
  if (Array.isArray(issues) && typeof issues[0]?.message === "string") return issues[0].message;
  if (typeof data.message === "string") return data.message;
  return null;
}

/** Zod 4 range ses erreurs dans `error.message`, sous forme de liste JSON. */
function zodIssuesFromMessage(message: unknown): any[] | null {
  if (typeof message !== "string" || !message.trimStart().startsWith("[")) return null;
  try {
    const parsed = JSON.parse(message);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Identifiant unique, y compris hors contexte HTTPS où `crypto.randomUUID` n'existe pas. */
export function newUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
