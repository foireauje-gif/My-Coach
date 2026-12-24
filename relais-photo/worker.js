// Relais « Photo de l'assiette » pour My Coach — Cloudflare Workers
// Reçoit une photo depuis l'appli, ajoute la clé Google Gemini (gardée
// secrète dans Cloudflare) et renvoie la liste des aliments avec leurs grammes.
// La clé se règle dans Cloudflare : Settings > Variables and Secrets >
// Add > Type « Secret », nom GEMINI_API_KEY.

// Modèles Gemini gratuits qui lisent les images : si le premier est saturé, on essaie le suivant.
const MODELES = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"];
const ORIGINES = [                         // sites autorisés à appeler le relais
  "https://foireauje-gif.github.io",
];
const DELAI_MAX = 20000;                   // 20 s au plus pour Gemini
const ESSAIS = 3;                          // 3 envois au plus si Gemini est saturé (429)
const TAILLE_MAX = 1_800_000;              // photo de 1,8 Mo au plus (déjà réduite par l'appli)

const CONSIGNE = `Tu es un assistant de nutrition. On te montre la photo d'une assiette ou d'un repas.
Liste chaque aliment visible et estime son poids en grammes tel qu'il est servi (poids cuit pour ce qui est cuit).
Pour chaque aliment, choisis dans la LISTE fournie l'identifiant le plus proche (format identifiant|nom). Si rien ne convient, mets "id": "".
Règles :
- N'invente pas d'aliment qui n'est pas visible. Ajoute l'huile ou une sauce seulement si on la voit nettement.
- Sépare les aliments d'un plat composé quand on les distingue (ex. riz, poulet, haricots verts).
- "nom" : nom court et simple en français (ex. "riz basmati cuit").
- "g" : un nombre entier de grammes, réaliste pour une portion.
Réponds uniquement avec ce JSON : {"items":[{"id":"...","nom":"...","g":0}]}
Si la photo ne montre pas de nourriture, réponds {"items":[]}.`;

const entetes = (origin) => ({
  "Access-Control-Allow-Origin": ORIGINES.includes(origin) ? origin : ORIGINES[0],
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
  "Vary": "Origin",
});
const reponse = (obj, statut, origin) =>
  new Response(JSON.stringify(obj), { status: statut, headers: { ...entetes(origin), "Content-Type": "application/json; charset=utf-8" } });
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

export default {
  async fetch(req, env) {
    const origin = req.headers.get("Origin") || "";
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: entetes(origin) });
    if (req.method !== "POST") return reponse({ erreur: "methode" }, 405, origin);
    if (!ORIGINES.includes(origin)) return reponse({ erreur: "origine" }, 403, origin);
    if (!env.GEMINI_API_KEY) return reponse({ erreur: "cle", detail: "secret GEMINI_API_KEY absent dans Cloudflare" }, 500, origin);

    let corps;
    try { corps = await req.json(); } catch { return reponse({ erreur: "format" }, 400, origin); }
    const image = String(corps.image || "");
    const m = image.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
    if (!m || image.length > TAILLE_MAX) return reponse({ erreur: "image" }, 400, origin);
    const liste = (Array.isArray(corps.liste) ? corps.liste : []).slice(0, 800)
      .map((x) => String(x).slice(0, 80)).join("\n");

    const demande = JSON.stringify({
      contents: [{
        role: "user",
        parts: [
          { text: CONSIGNE + "\n\nLISTE :\n" + liste },
          { inline_data: { mime_type: m[1], data: m[2] } },
        ],
      }],
      generationConfig: { temperature: 0.2, maxOutputTokens: 2048, responseMimeType: "application/json" },
    });

    const fin = Date.now() + DELAI_MAX;
    let detail = "";
    for (let essai = 1; essai <= ESSAIS; essai++) {
      const model = MODELES[(essai - 1) % MODELES.length];
      const reste = fin - Date.now();
      if (reste < 1500) break;
      const ctl = new AbortController();
      const minuteur = setTimeout(() => ctl.abort(), reste);
      let r;
      try {
        r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent", {
          method: "POST",
          headers: { "x-goog-api-key": env.GEMINI_API_KEY, "Content-Type": "application/json" },
          body: demande,
          signal: ctl.signal,
        });
      } catch (e) {
        clearTimeout(minuteur);
        return reponse({ erreur: "occupe", detail: ctl.signal.aborted ? "Gemini n'a pas répondu à temps (" + model + ")" : "réseau : " + e }, 503, origin);
      }
      clearTimeout(minuteur);
      if (r.status === 429 || r.status >= 500 || r.status === 404) {   // saturé, ou modèle indisponible : on essaie le suivant
        detail = "Gemini " + r.status + " (" + model + ") : " + (await r.text().catch(() => "")).slice(0, 160);
        if (essai < ESSAIS) { await pause(1000 + Math.random() * 1000); continue; }
        return reponse({ erreur: "occupe", detail }, 503, origin);
      }
      if (!r.ok) {
        const t = (await r.text().catch(() => "")).slice(0, 200);
        const quoi = /API_KEY|API key|PERMISSION_DENIED/i.test(t) || r.status === 401 || r.status === 403
          ? "clé Gemini refusée : vérifie le secret GEMINI_API_KEY"
          : "Gemini " + r.status + " (" + model + ") : " + t;
        return reponse({ erreur: "gemini", detail: quoi }, 502, origin);
      }
      try {
        const js = await r.json();
        const parts = js.candidates?.[0]?.content?.parts || [];
        const texte = parts.filter((p) => p.text && !p.thought).map((p) => p.text).join("") || "{}";
        const brut = JSON.parse(String(texte).replace(/^```(?:json)?|```$/g, "").trim());
        const items = (Array.isArray(brut.items) ? brut.items : []).slice(0, 12).map((x) => ({
          id: String(x.id || "").slice(0, 40),
          nom: String(x.nom || "").slice(0, 60),
          g: Math.max(0, Math.min(1500, Math.round(Number(x.g) || 0))),
        })).filter((x) => x.nom);
        return reponse({ items }, 200, origin);
      } catch {
        return reponse({ erreur: "lecture", detail: "réponse de Gemini illisible (" + model + ")" }, 502, origin);
      }
    }
    return reponse({ erreur: "occupe", detail: detail || "délai dépassé" }, 503, origin);
  },
};
