// Relais « Photo de l'assiette » pour My Coach — Cloudflare Workers
// Reçoit une photo depuis l'appli, ajoute la clé Mistral (gardée secrète
// dans Cloudflare) et renvoie la liste des aliments avec leurs grammes.
// La clé se règle dans Cloudflare : Settings > Variables and Secrets >
// Add > Type « Secret », nom MISTRAL_API_KEY.

const MODEL = "mistral-small-latest";      // modèle Mistral qui lit les images
const ORIGINES = [                         // sites autorisés à appeler le relais
  "https://foireauje-gif.github.io",
];
const DELAI_MAX = 20000;                   // 20 s au plus pour Mistral
const ESSAIS = 3;                          // 1 envoi + 2 nouvelles tentatives si 429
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
    if (!env.MISTRAL_API_KEY) return reponse({ erreur: "cle" }, 500, origin);

    let corps;
    try { corps = await req.json(); } catch { return reponse({ erreur: "format" }, 400, origin); }
    const image = String(corps.image || "");
    if (!/^data:image\/(jpeg|png|webp);base64,/.test(image) || image.length > TAILLE_MAX)
      return reponse({ erreur: "image" }, 400, origin);
    const liste = (Array.isArray(corps.liste) ? corps.liste : []).slice(0, 800)
      .map((x) => String(x).slice(0, 80)).join("\n");

    const demande = JSON.stringify({
      model: MODEL,
      temperature: 0.2,
      max_tokens: 700,
      response_format: { type: "json_object" },
      messages: [{
        role: "user",
        content: [
          { type: "text", text: CONSIGNE + "\n\nLISTE :\n" + liste },
          { type: "image_url", image_url: image },
        ],
      }],
    });

    const fin = Date.now() + DELAI_MAX;
    for (let essai = 1; essai <= ESSAIS; essai++) {
      const reste = fin - Date.now();
      if (reste < 1500) break;
      const ctl = new AbortController();
      const minuteur = setTimeout(() => ctl.abort(), reste);
      let r;
      try {
        r = await fetch("https://api.mistral.ai/v1/chat/completions", {
          method: "POST",
          headers: { "Authorization": "Bearer " + env.MISTRAL_API_KEY, "Content-Type": "application/json" },
          body: demande,
          signal: ctl.signal,
        });
      } catch {
        clearTimeout(minuteur);
        return reponse({ erreur: "occupe" }, 503, origin);   // délai dépassé ou réseau
      }
      clearTimeout(minuteur);
      if (r.status === 429 || r.status >= 500) {             // Mistral saturé : on réessaie
        if (essai < ESSAIS) { await pause(1000 + Math.random() * 1000); continue; }
        return reponse({ erreur: "occupe" }, 503, origin);
      }
      if (!r.ok) return reponse({ erreur: "mistral", statut: r.status }, 502, origin);
      try {
        const js = await r.json();
        const texte = js.choices?.[0]?.message?.content || "{}";
        const brut = JSON.parse(String(texte).replace(/^```(?:json)?|```$/g, "").trim());
        const items = (Array.isArray(brut.items) ? brut.items : []).slice(0, 12).map((x) => ({
          id: String(x.id || "").slice(0, 40),
          nom: String(x.nom || "").slice(0, 60),
          g: Math.max(0, Math.min(1500, Math.round(Number(x.g) || 0))),
        })).filter((x) => x.nom);
        return reponse({ items }, 200, origin);
      } catch {
        return reponse({ erreur: "lecture" }, 502, origin);
      }
    }
    return reponse({ erreur: "occupe" }, 503, origin);
  },
};
