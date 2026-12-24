# Relais « Photo de l'assiette »

Ce petit programme tourne gratuitement chez Cloudflare. Il reçoit la photo envoyée par My Coach, ajoute la clé Google Gemini (qui reste secrète) et renvoie la liste des aliments avec leurs grammes.

## 1. Créer la clé Gemini (gratuit, sans carte bancaire)

1. Va sur https://aistudio.google.com/apikey et connecte-toi avec ton compte Google.
2. Accepte les conditions si Google te le demande.
3. Clique sur **Create API key** (ou « Créer une clé API »). Si on te demande un projet, laisse celui proposé par défaut.
4. Copie la clé, une longue suite qui commence souvent par `AIza`, et garde-la pour l'étape 2.4.

Avec l'offre gratuite, Google indique que les données envoyées peuvent servir à améliorer ses produits.

Ne colle jamais cette clé dans l'appli, sur GitHub ou dans un message : elle va uniquement dans Cloudflare.

## 2. Créer ou mettre à jour le relais Cloudflare (gratuit)

1. Crée un compte sur https://dash.cloudflare.com/sign-up, si ce n'est pas déjà fait.
2. Ouvre **Workers & Pages**. Si le relais `mycoach-photo` n'existe pas encore : **Create**, puis **Create Worker**, nomme-le `mycoach-photo`, puis **Deploy**.
3. Ouvre `mycoach-photo`, puis **Edit code**. Efface tout le code, colle le contenu du fichier `worker.js` de ce dossier, puis clique sur **Deploy**.
4. Ouvre l'onglet **Settings**, puis **Variables and Secrets**, puis **Add** :
   - Type : **Secret**
   - Nom : `GEMINI_API_KEY`
   - Valeur : la clé Gemini copiée à l'étape 1.4

   Enregistre avec **Deploy**.
5. L'adresse du relais se trouve dans l'onglet **Domains**. Elle a la forme `https://mycoach-photo.ton-nom.workers.dev`. Ce n'est pas un secret : c'est elle qu'on met dans l'appli.

## Ce que fait le relais

- Il n'accepte que les appels venant de `https://foireauje-gif.github.io`.
- Il refuse ce qui n'est pas une photo, ou une photo trop lourde.
- Il utilise les modèles gratuits `gemini-3.5-flash-lite`, puis `gemini-3.1-flash-lite` si le premier est saturé. L'offre gratuite permet environ 500 photos par jour.
- Si Gemini est saturé, il réessaie 1 à 2 secondes plus tard, trois envois au plus.
- Après 20 secondes environ, il abandonne et l'appli affiche « Service occupé, réessaie dans un instant ».
- En cas d'erreur, l'appli affiche la raison exacte sous le message (clé refusée, clé absente, modèle saturé…).
