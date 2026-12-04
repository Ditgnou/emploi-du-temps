# Emploi du temps

Appli web installable (PWA) pour organiser l'emploi du temps des cours de musique, hors connexion, synchronisée entre téléphone, tablette et ordinateur.

- Grille du mardi au vendredi, de 13h à 21h, par pas de 5 minutes. Ensemble de clarinettes fixe le jeudi de 19h30 à 21h, affiché comme un cours mais non déplaçable.
- Un cours regroupe un ou plusieurs élèves, sans limite ; sa durée est la somme des leurs (20 ou 30 min par élève, 20 par défaut).
- Seul le glisser déplace : à la souris directement, au doigt en maintenant appuyé puis en glissant. Toucher un élève affiche sa durée (20 ou 30 min) et le bouton Retirer.
- La liste « À placer » est en haut sur tous les appareils, repliée par défaut sur téléphone (toucher « À placer » ou ▾ pour l'ouvrir), pour rester loin de la zone de gestes d'Android et se referme pendant un glisser. Pincer la grille à deux doigts l'élargit pour lire les noms en entier.
- Tout est gardé dans l'appareil (IndexedDB) et l'appli s'ouvre sans réseau (service worker).

## Données

- Les noms viennent du Sheet des élèves par une formule `IMPORTRANGE` du tableur dédié (onglet « Élèves (lecture) »). Une case avec deux noms séparés par une virgule compte pour deux élèves.
- Le bouton + ajoute un élève : le script l'écrit sur une ligne vide tout en bas de la colonne A du Sheet des élèves. C'est la seule écriture faite dans ce Sheet.
- L'emploi du temps est dans l'onglet « Emploi du temps » du tableur dédié.
- Aucune donnée d'élève ni aucune clé n'est dans ce dépôt. L'adresse du script et la clé se saisissent dans Réglages (⚙), sur chaque appareil.

## Synchronisation

- Chaque modification d'un élève part avec son heure. Le script garde, pour chaque élève, la modification la plus récente : la dernière modification gagne.
- Les modifications faites hors connexion attendent dans l'appareil et partent au retour du réseau. Chacune porte un identifiant, le script ne l'applique jamais deux fois.
- Si un nom change dans le Sheet des élèves au même endroit de la liste, l'emploi du temps suit le nouveau nom.

## Installation du script

Voir l'en-tête de `apps-script/Code.gs`.

Après une modification du code, changer `VERSION` dans `sw.js` et `APP_VERSION` dans `app.js`.

## Démo

`demo.html` (https://ditgnou.github.io/emploi-du-temps/demo.html) est une copie de démonstration, avec les vrais noms des élèves (`demo-data.js`, choix d'Auguste le 2026-12-04). Elle n'est reliée à aucun tableur : les changements restent dans l'appareil de la personne qui l'essaie. Le bouton ⟲ (deux touchers) remet la démo à zéro.
