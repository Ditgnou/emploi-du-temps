// Script du tableur « Emploi du temps (appli) » pour l'appli Emploi du temps.
// Les noms arrivent par une formule IMPORTRANGE dans l'onglet « Élèves (lecture) » de ce tableur.
// Le Sheet des élèves n'est ouvert que pour une seule chose : ajouter un nouvel élève sur une
// ligne vide tout en bas de la colonne A (fonction ajouterEleve). Rien d'autre n'y est jamais modifié.
// Une case qui contient deux noms séparés par une virgule compte pour deux élèves.
//
// Après une mise à jour de ce fichier : coller, enregistrer, exécuter « installer » (pour accepter
// les autorisations), puis Déployer > Gérer les déploiements > crayon > Nouvelle version > Déployer.
// Installation :
// 1. Dans ce tableur : Extensions > Apps Script, coller ce fichier.
// 2. Exécuter « installer » une fois. La clé s'affiche dans le journal d'exécution.
// 3. Ouvrir l'onglet « Élèves (lecture) » : si la case A1 affiche #REF!, cliquer dessus puis « Autoriser l'accès ».
// 4. Déployer > Nouveau déploiement > Application Web : exécuter en tant que Moi, accès Tout le monde.
//    Copier l'adresse qui finit par /exec et la clé dans Réglages de l'appli.

var SOURCE_ELEVES = '18O3_Uj5rAlNJaatGhAxgyJPbD3JaFuA_ryPyYraRVXI';
var ONGLET_EDT = 'Emploi du temps';
var ONGLET_NOMS = 'Élèves (lecture)';
var ENTETE = ['Élève', 'Durée', 'Jour', 'Début', 'Ordre', 'Cours', 'Couleur', 'Modifié'];
var JOURS = ['Mardi', 'Mercredi', 'Jeudi', 'Vendredi'];
var VERSION = 2;

function installer() {
  var ss = SpreadsheetApp.getActive();
  var edt = ss.getSheetByName(ONGLET_EDT) || ss.insertSheet(ONGLET_EDT);
  edt.getRange(1, 1, 1, ENTETE.length).setValues([ENTETE]).setFontWeight('bold');
  edt.setFrozenRows(1);
  var noms = ss.getSheetByName(ONGLET_NOMS) || ss.insertSheet(ONGLET_NOMS);
  // Le séparateur des formules dépend de la langue du tableur (« ; » en français)
  var sep = /^(en|ja|zh|ko|th|he|hi)/.test(ss.getSpreadsheetLocale()) ? ',' : ';';
  if (!/IMPORTRANGE/i.test(noms.getRange('A1').getFormula()) || noms.getRange('A1').getDisplayValue() === '#ERROR!')
    noms.getRange('A1').setFormula('=IMPORTRANGE("' + SOURCE_ELEVES + '"' + sep + '"\'Élèves\'!A2:A400")');
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('CLE')) creerCle(); else Logger.log('Clé déjà créée : ' + props.getProperty('CLE'));
}

function creerCle() {
  var cle = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  PropertiesService.getScriptProperties().setProperty('CLE', cle);
  Logger.log('Clé à copier dans l’appli : ' + cle);
}

function doGet() {
  return reponse({ ok: true, version: VERSION, info: 'Script Emploi du temps en service.' });
}

function reponse(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function T(v) { return v == null ? '' : String(v).trim(); }

// Requête : { cle, ops: [{ id, t, n, r }] }, r = fiche de l'élève ou null ; { id, t, n, add: true } ajoute un élève.
// Fiche : { d: durée ou '', j: jour (0 à 3) ou -1, s: début en minutes, o: ordre, c: cours, k: couleur }
function doPost(e) {
  var q;
  try { q = JSON.parse(e.postData.contents); } catch (x) { return reponse({ ok: false, error: 'requete' }); }
  var props = PropertiesService.getScriptProperties();
  var cle = props.getProperty('CLE');
  if (!cle || q.cle !== cle) return reponse({ ok: false, error: 'cle' });
  var verrou = LockService.getScriptLock();
  verrou.waitLock(25000);
  try {
    var ss = SpreadsheetApp.getActive();
    var fiches = lireFiches(ss), modifie = false;
    var renoms = JSON.parse(props.getProperty('RENOMS') || '{}');

    // Noms du Sheet des élèves (lecture seule, via IMPORTRANGE)
    var noms = lireNoms(ss), ancien = JSON.parse(props.getProperty('NOMS') || 'null');
    if (noms && ancien) {
      var paires = renommages(ancien, noms);
      paires.forEach(function (p) {
        renoms[p[0]] = p[1];
        if (fiches[p[0]] && !fiches[p[1]]) { fiches[p[1]] = fiches[p[0]]; delete fiches[p[0]]; modifie = true; }
      });
      if (paires.length) props.setProperty('RENOMS', JSON.stringify(dernieres(renoms, 200)));
    }
    if (noms) props.setProperty('NOMS', JSON.stringify(noms));
    if (noms && separerPaires(fiches, noms)) modifie = true;
    var ajouts = JSON.parse(props.getProperty('AJOUTS') || '[]');

    // Modifications : la plus récente gagne, chacune n'est appliquée qu'une fois
    var faits = JSON.parse(props.getProperty('FAITS') || '[]'), done = [];
    (q.ops || []).forEach(function (op) {
      if (!op || !op.id || !T(op.n)) return;
      done.push(op.id);
      if (faits.indexOf(op.id) >= 0) return;
      faits.push(op.id);
      if (op.add) {
        var nom = T(op.n).replace(/\s+/g, ' ');
        if (nom.length <= 80 && ajouterEleve(nom) && ajouts.indexOf(nom) < 0) ajouts.push(nom);
        return;
      }
      var n = T(op.n), k = 0;
      while (renoms[n] && k++ < 10) n = renoms[n];
      var cur = fiches[n], t = +op.t || 0;
      if (cur && cur.t > t) return;
      fiches[n] = fiche(op.r, t);
      modifie = true;
    });
    props.setProperty('FAITS', JSON.stringify(faits.slice(-400)));
    if (modifie) ecrireFiches(ss, fiches);

    // Un élève ajouté reste dans la liste tant que l'IMPORTRANGE ne l'a pas encore recopié
    if (noms) ajouts = ajouts.filter(function (a) { return noms.indexOf(a) < 0; });
    props.setProperty('AJOUTS', JSON.stringify(ajouts));
    var liste = noms ? noms.concat(ajouts.length ? [''].concat(ajouts) : []) : null;

    var rows = Object.keys(fiches).map(function (n) { var f = fiches[n]; f.n = n; return f; });
    return reponse({ ok: true, version: VERSION, noms: liste, rows: rows, done: done });
  } finally {
    verrou.releaseLock();
  }
}

function dernieres(o, max) {
  var k = Object.keys(o);
  if (k.length <= max) return o;
  var r = {};
  k.slice(-max).forEach(function (x) { r[x] = o[x]; });
  return r;
}

function fiche(r, t) {
  r = r || {};
  var d = parseInt(r.d, 10), j = parseInt(r.j, 10), s = parseInt(r.s, 10);
  var place = j >= 0 && j < 4 && s >= 0;
  return {
    d: d > 0 ? d : '',
    j: place ? j : -1,
    s: place ? s : '',
    o: place ? (parseInt(r.o, 10) || 0) : '',
    c: place ? T(r.c) : '',
    k: place ? (parseInt(r.k, 10) || 0) : '',
    t: t
  };
}

function hhmm(m) { return ('0' + Math.floor(m / 60)).slice(-2) + ':' + ('0' + (m % 60)).slice(-2); }

function onglet(ss) {
  var f = ss.getSheetByName(ONGLET_EDT);
  if (!f) { f = ss.insertSheet(ONGLET_EDT); f.getRange(1, 1, 1, ENTETE.length).setValues([ENTETE]); f.setFrozenRows(1); }
  return f;
}

function lireFiches(ss) {
  var f = onglet(ss), out = {};
  var g = f.getDataRange().getDisplayValues();
  for (var i = 1; i < g.length; i++) {
    var r = g[i], n = T(r[0]);
    if (!n) continue;
    var m = /^(\d{1,2})[:h](\d{2})/.exec(T(r[3]));
    out[n] = fiche({
      d: r[1], j: JOURS.indexOf(T(r[2])), s: m ? (+m[1]) * 60 + (+m[2]) : -1,
      o: r[4], c: r[5], k: r[6]
    }, parseInt(r[7], 10) || 0);
    if (out[n].j >= 0 && !out[n].c) out[n].c = 'l' + i;
  }
  return out;
}

function ecrireFiches(ss, fiches) {
  var f = onglet(ss);
  var noms = Object.keys(fiches).sort(function (a, b) {
    var x = fiches[a], y = fiches[b];
    var kx = x.j < 0 ? 9e9 : x.j * 1e6 + x.s * 10 + x.o, ky = y.j < 0 ? 9e9 : y.j * 1e6 + y.s * 10 + y.o;
    return kx - ky || (a < b ? -1 : 1);
  });
  var vals = noms.map(function (n) {
    var x = fiches[n];
    return [n, x.d, x.j >= 0 ? JOURS[x.j] : '', x.j >= 0 ? hhmm(x.s) : '', x.o, x.c, x.k, String(x.t)];
  });
  var last = f.getLastRow();
  if (last > 1) f.getRange(2, 1, last - 1, ENTETE.length).clearContent();
  if (vals.length) {
    var rg = f.getRange(2, 1, vals.length, ENTETE.length);
    rg.setNumberFormat('@');
    rg.setValues(vals);
  }
}

// Liste des noms, avec '' pour les lignes vides (séparateurs). null si l'import n'est pas lisible.
function lireNoms(ss) {
  var f = ss.getSheetByName(ONGLET_NOMS);
  if (!f) return null;
  var g = f.getRange('A1:A400').getDisplayValues().map(function (r) { return T(r[0]); });
  if (!g[0] || g[0].charAt(0) === '#' || /^(Loading|Chargement)/i.test(g[0])) return null;
  while (g.length && !g[g.length - 1]) g.pop();
  // « Alexandre AUBRAY, Pascale ISOLERI » : deux élèves
  var out = [];
  g.forEach(function (x) {
    if (!x) { out.push(''); return; }
    x.split(',').forEach(function (p) { p = T(p); if (p) out.push(p); });
  });
  g = out;
  var pleins = g.filter(function (x) { return x; }).length;
  return pleins ? g : null;
}

// Une fiche au nom d'une case double (« A, B ») devient deux fiches de 20 min dans le même cours.
function separerPaires(fiches, noms) {
  var change = false;
  Object.keys(fiches).forEach(function (n) {
    if (n.indexOf(',') < 0) return;
    var parts = n.split(',').map(T).filter(function (p) { return p; });
    if (parts.length < 2 || parts.some(function (p) { return noms.indexOf(p) < 0 || fiches[p]; })) return;
    var f = fiches[n], t = Date.now();
    parts.forEach(function (p) {
      fiches[p] = { d: 20, j: f.j, s: f.s, o: f.o, c: f.c, k: f.k, t: t };
    });
    delete fiches[n];
    change = true;
  });
  return change;
}

// Ajoute un élève sur une ligne vide tout en bas du Sheet des élèves. Ne touche à rien d'autre.
function ajouterEleve(nom) {
  if (!nom) return false;
  var f = SpreadsheetApp.openById(SOURCE_ELEVES).getSheetByName('Élèves');
  if (!f) return false;
  var last = f.getLastRow();
  var col = last ? f.getRange(1, 1, last, 1).getDisplayValues() : [];
  var deja = col.some(function (r) {
    return T(r[0]).split(',').some(function (p) { return T(p).toLowerCase() === nom.toLowerCase(); });
  });
  if (deja) return true;
  var cel = f.getRange(last + 1, 1);
  cel.setNumberFormat('@');
  cel.setValue(nom);
  return true;
}

// Repère les renommages : un nom disparu remplacé, au même endroit de la liste, par un nom nouveau.
function renommages(a, b) {
  var setA = {}, setB = {};
  a.forEach(function (x) { if (x) setA[x] = 1; });
  b.forEach(function (x) { if (x) setB[x] = 1; });
  var pleinsA = Object.keys(setA).length, pleinsB = Object.keys(setB).length;
  // Liste anormalement réduite : on ne touche à rien
  if (pleinsB < pleinsA / 2) return [];
  var n = a.length, m = b.length, L = [];
  for (var i = 0; i <= n; i++) { L.push([]); for (var j = 0; j <= m; j++) L[i].push(0); }
  for (i = n - 1; i >= 0; i--) for (j = m - 1; j >= 0; j--)
    L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  var out = [], del = [], add = [];
  function vider() {
    var d = del.filter(function (x) { return x && !setB[x]; }), ad = add.filter(function (x) { return x && !setA[x]; });
    if (d.length && d.length === ad.length) d.forEach(function (x, k) { out.push([x, ad[k]]); });
    del = []; add = [];
  }
  i = 0; j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) { vider(); i++; j++; }
    else if (j < m && (i >= n || L[i][j + 1] >= L[i + 1][j])) { add.push(b[j]); j++; }
    else { del.push(a[i]); i++; }
  }
  vider();
  return out;
}
