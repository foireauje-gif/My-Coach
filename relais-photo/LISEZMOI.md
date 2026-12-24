# Relais « Photo de l'assiette »

Ce petit programme tourne gratuitement chez Cloudflare. Il reçoit la photo envoyée par My Coach, ajoute la clé Mistral (qui reste secrète) et renvoie la liste des aliments avec leurs grammes.

## 1. Créer la clé Mistral (gratuit)

1. Va sur https://console.mistral.ai et crée un compte.
2. Dans l'abonnement, choisis l'offre gratuite **Experiment** et accepte les conditions. Avec cette offre, les photos envoyées peuvent servir à entraîner les modèles de Mistral.
3. Ouvre **API Keys**, puis **Create new key**. Copie la clé et garde-la pour l'étape 2.4.

Ne colle jamais cette clé dans l'appli, sur GitHub ou dans un message : elle va uniquement dans Cloudflare.

## 2. Créer le relais Cloudflare (gratuit, sans carte bancaire)

1. Crée un compte sur https://dash.cloudflare.com/sign-up.
2. Ouvre **Workers & Pages**, puis **Create**, puis **Create Worker** (modèle « Hello World »). Nomme-le `mycoach-photo` et clique sur **Deploy**.
3. Clique sur **Edit code**, efface tout le code, colle le contenu du fichier `worker.js` de ce dossier, puis clique sur **Deploy**.
4. Dans le Worker, ouvre **Settings**, puis **Variables and Secrets**, puis **Add** :
   - Type : **Secret**
   - Nom : `MISTRAL_API_KEY`
   - Valeur : la clé Mistral copiée à l'étape 1.3

   Enregistre avec **Deploy**.
5. Copie l'adresse du Worker, du type `https://mycoach-photo.ton-nom.workers.dev`. Cette adresse n'est pas secrète : c'est elle qu'on met dans l'appli.

## Ce que fait le relais

- Il n'accepte que les appels venant de `https://foireauje-gif.github.io`.
- Il refuse ce qui n'est pas une photo, ou une photo trop lourde.
- Si Mistral est saturé, il réessaie 1 à 2 secondes plus tard, deux fois au plus.
- Après 20 secondes environ, il abandonne et l'appli affiche « Service occupé, réessaie dans un instant ».
- Il utilise le modèle `mistral-small-latest`, qui lit les images.
