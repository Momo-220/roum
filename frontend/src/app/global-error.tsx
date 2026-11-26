"use client";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="fr">
      <body style={{ fontFamily: "sans-serif", padding: "40px", textAlign: "center" }}>
        <h2>Cette page n&apos;a pas pu s&apos;afficher</h2>
        <p style={{ color: "#666" }}>Rechargez-la : tout devrait rentrer dans l&apos;ordre.</p>
        <button
          onClick={() => reset()}
          style={{
            marginTop: "16px",
            padding: "10px 18px",
            background: "#111827",
            color: "#fff",
            borderRadius: "8px",
            border: "none",
            cursor: "pointer",
          }}
        >
          Recharger la page
        </button>
      </body>
    </html>
  );
}

