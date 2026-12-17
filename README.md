# Fire Perf – Shot Timer

Application de chronométrage de tir pour téléphone (Android et iPhone), installable depuis le navigateur et utilisable hors ligne au stand.

## Fonctions

- **Départ** : manuel (signal 1 s après l'appui), minuteur réglable avec compte à rebours, ou délai aléatoire (min–max). Option d'annonce « Shooter ready… Stand by ».
- **Arrêt au son du tir** : vous enregistrez d'abord le son de votre tir. L'app mémorise son niveau (dB) et son empreinte sonore, puis place le seuil juste en dessous. La voix, les pas et les petits bruits ne déclenchent pas le chrono.
- **Signal** : bip, **directions** (LEFT / RIGHT / FRONT / BACK / UP / DOWN), **numéros de cible** (1 à 5) ou **couleurs**, en voix anglaise intégrée, avec votre propre voix enregistrée, ou en tonalités (grave = gauche, aigu = droite…).
- **Répétitions** : 1 à 200 signaux, avec un intervalle aléatoire (ex. 0,5 à 7 s) ou fixe.
- **Fin de série** : nombre de tirs par signal (avec les splits), temps max, **par time** avec double bip.
- **Tout se combine** : par exemple 10 signaux aléatoires « Left/Right », 2 tirs chacun, par time de 1,5 s, avec l'annonce.
- **Mode réflexe sans tir** : vous touchez l'écran au signal au lieu de tirer.
- **Signal visuel plein écran** (flèche, numéro ou couleur), pratique avec un casque.
- **Détection des faux départs** (tir avant le signal).
- **Résultats** : moyenne, meilleur, pire, régularité (σ), moyenne par direction, splits, tirs hors par time.
- **Historique** avec courbe de progression, export CSV, sauvegarde et restauration en JSON.
- **Mesure de latence** du téléphone (haut-parleur → micro), qui corrige les temps au centième.
- Plusieurs **profils de tir** (ex. 9 mm, .22, tir à sec), 10 exercices modèles et vos propres exercices.

## Tester sur l'ordinateur

```powershell
node serve.js
```
Ouvrir ensuite http://localhost:8080.

## APK Android

Dernière version : https://github.com/lunaquestld/fire-perf/releases/latest/download/fire-perf.apk

Ouvrez ce lien sur le téléphone, puis ouvrez le fichier téléchargé. Si Android le demande, autorisez l'installation depuis cette source.

L'APK est compilé et publié automatiquement par GitHub (`.github/workflows/android.yml`) à chaque envoi sur `main`. Le projet Android est généré par Capacitor dans `android/`, à partir du dossier `app/`. La clé de signature est dans le dossier `signing/`, qui reste sur le PC et n'est pas envoyé sur GitHub ; une copie est enregistrée dans les secrets du dépôt. **Ne la perds pas** : sans elle, les mises à jour ne pourront plus s'installer par-dessus l'ancienne version.

## Installer en version web (sans APK)

Le micro ne fonctionne qu'en **HTTPS**. Il faut donc héberger le dossier `app/`. C'est gratuit, et deux méthodes simples existent :

1. **Netlify Drop** : ouvrez https://app.netlify.com/drop sur l'ordinateur, glissez-y le dossier `app`, puis ouvrez l'adresse obtenue sur le téléphone.
2. **GitHub Pages** : mettez le contenu de `app/` dans un dépôt GitHub, puis activez Pages dans *Settings → Pages*.

Sur le téléphone :
- **Android (Chrome)** : menu ⋮, puis **Installer l'application** (ou *Ajouter à l'écran d'accueil*).
- **iPhone (Safari)** : bouton Partager, puis **Sur l'écran d'accueil**.

Après la première ouverture, l'app fonctionne sans réseau.

## Premier réglage au stand

1. **Son du tir → Mesurer la latence**, au calme et volume au maximum (une seule fois par téléphone).
2. **Son du tir → Démarrer l'enregistrement**, puis tirez 3 à 5 fois, téléphone posé à sa place. Appuyez ensuite sur **Terminer**.
3. **Test de détection** : parlez, tapez des mains, tirez. Vérifiez que seuls vos tirs sont acceptés. Ajustez la marge ou le seuil si besoin.
4. Choisissez un exercice, puis **DÉMARRER**.

## Fichiers

| Fichier | Rôle |
|---|---|
| `app/index.html`, `style.css` | Interface |
| `app/app.js` | Logique : exercices, calibration, historique, réglages |
| `app/detector-worklet.js` | Détecteur de tir dans le thread audio (horodatage à l'échantillon, empreinte FFT) |
| `app/voice/*.wav` | Voix anglaise intégrée (left, right, front, back…) |
| `app/sw.js`, `manifest.webmanifest` | Installation et fonctionnement hors ligne |
| `serve.js` | Serveur local de test |
