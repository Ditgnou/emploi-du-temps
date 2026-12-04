// Change VERSION à chaque mise à jour de l'appli (et APP_VERSION dans app.js)
var VERSION='v15';
var SHELL='shell-'+VERSION;
var FILES=['./','index.html','style.css','app.js','manifest.webmanifest','icon-192.png','icon-512.png','icon-maskable-512.png','demo.html','demo-data.js'];
// Tous les fichiers d'une version sont téléchargés ensemble, jamais mélangés avec ceux d'une autre version
self.addEventListener('install',function(e){
  e.waitUntil(caches.open(SHELL).then(function(c){
    return c.addAll(FILES.map(function(f){return new Request(f,{cache:'reload'})}));
  }).then(function(){return self.skipWaiting()}));
});
self.addEventListener('activate',function(e){
  e.waitUntil(caches.keys().then(function(k){
    // On garde aussi la version précédente, en secours si la nouvelle copie venait à manquer
    var shells=k.filter(function(n){return /^shell-v\d+$/.test(n)}).sort(function(a,b){return +b.slice(7)- +a.slice(7)});
    var keep=[SHELL].concat(shells.filter(function(n){return n!==SHELL}).slice(0,1));
    return Promise.all(k.filter(function(n){return keep.indexOf(n)<0}).map(function(n){return caches.delete(n)}));
  }).then(function(){return self.clients.claim()}));
});
// Chrome refuse d'afficher une page mise en cache après une redirection : on la recopie
function clean(r){
  if(!r||!r.redirected)return Promise.resolve(r);
  return r.blob().then(function(b){return new Response(b,{status:r.status,statusText:r.statusText,headers:r.headers})});
}
function lookup(key){
  return caches.open(SHELL).then(function(c){return c.match(key,{ignoreSearch:true})})
    .then(function(hit){return hit||caches.match(key,{ignoreSearch:true})})
    .then(function(hit){return hit||(key==='index.html'?caches.match('./',{ignoreSearch:true}):hit)});
}
function wait(ms){return new Promise(function(r){setTimeout(r,ms)})}
// Juste après l'allumage, la mémoire de la tablette peut mettre un instant à répondre : on réessaie
var diag='';
function fromCache(key,tries){
  tries=tries==null?4:tries;
  return lookup(key).then(function(hit){
    if(hit||!tries)return hit;
    return wait(400).then(function(){return fromCache(key,tries-1)});
  },function(err){
    diag='erreur cache : '+(err&&err.message||err);
    if(!tries)throw err;
    return wait(400).then(function(){return fromCache(key,tries-1)});
  });
}
function offlinePage(){
  return caches.keys().then(function(k){
    return Promise.all(k.map(function(n){return caches.open(n).then(function(c){return c.keys()}).then(function(x){return n+' ('+x.length+')'})}))
      .then(function(l){return 'copies : '+(l.join(', ')||'aucune')});
  }).catch(function(e){return 'copies illisibles : '+(e&&e.message||e)})
    .then(function(d){
      return new Response(OFFLINE.replace('__DIAG__',(diag?diag+' · ':'')+d+' · '+VERSION),{headers:{'Content-Type':'text/html;charset=utf-8'}});
    });
}
var OFFLINE='<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
  '<title>Emploi du temps</title><body style="font-family:system-ui;padding:24px;background:#f6f7f9;color:#1b2430">'+
  '<h1 style="font-size:1.3rem">Emploi du temps</h1><p>L’appli n’a pas pu s’ouvrir sans réseau.</p>'+
  '<p>Vos données sont toujours dans l’appareil. Nouvel essai automatique dans quelques secondes.</p>'+
  '<p><button onclick="location.reload()" style="font:inherit;padding:10px 16px">Réessayer</button></p>'+
  '<p style="color:#6a7584;font-size:.8rem">__DIAG__</p>'+
  '<script>setTimeout(function(){location.reload()},4000)</script></body>';
self.addEventListener('fetch',function(e){
  var req=e.request; if(req.method!=='GET')return;
  var u=new URL(req.url); if(u.origin!==location.origin)return;
  var key=/\/demo\.html$/.test(u.pathname)?'demo.html':(req.mode==='navigate'||u.pathname.endsWith('/'))?'index.html':req;
  e.respondWith(
    fromCache(key).then(function(hit){return hit&&hit.ok?clean(hit):fetch(req)})
      .catch(function(){return fetch(req)})
      .catch(function(){
        if(req.mode==='navigate')return offlinePage();
        return Response.error();
      })
  );
});
