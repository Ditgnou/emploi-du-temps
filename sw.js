// Change VERSION à chaque mise à jour de l'appli (et APP_VERSION dans app.js)
var VERSION='17';
// ditgnou.github.io héberge plusieurs applis qui partagent la même mémoire (Cache Storage).
// D'autres applis effacent parfois les copies qui ne sont pas les leurs : on garde donc
// aussi une copie de secours dans IndexedDB, que personne d'autre ne touche.
var PREFIX='emploi-du-temps-';
var SHELL=PREFIX+'v'+VERSION;
var FILES=['index.html','style.css','app.js','manifest.webmanifest','icon-192.png','icon-512.png','icon-maskable-512.png','demo.html','demo-data.js'];
var SCOPE=self.registration.scope;

/* ---------- Copie de secours dans IndexedDB ---------- */
function db(){
  return new Promise(function(res,rej){
    var q=indexedDB.open('emploi-du-temps-shell',1);
    q.onupgradeneeded=function(){q.result.createObjectStore('files')};
    q.onsuccess=function(){res(q.result)}; q.onerror=function(){rej(q.error)};
  });
}
function idbPut(entries){
  return db().then(function(d){return new Promise(function(res,rej){
    var t=d.transaction('files','readwrite'), s=t.objectStore('files');
    entries.forEach(function(e){s.put({type:e.type,body:e.body,version:VERSION},e.path)});
    t.oncomplete=function(){d.close();res()}; t.onerror=function(){d.close();rej(t.error)};
  })});
}
function idbGet(path){
  return db().then(function(d){return new Promise(function(res,rej){
    var q=d.transaction('files').objectStore('files').get(path);
    q.onsuccess=function(){d.close();res(q.result)}; q.onerror=function(){d.close();rej(q.error)};
  })});
}
function pathOf(url){
  var p=url.split('?')[0].split('#')[0];
  if(p.indexOf(SCOPE)!==0)return null;
  p=p.slice(SCOPE.length);
  return p===''?'index.html':p;
}

/* ---------- Installation : une version complète à la fois ---------- */
self.addEventListener('install',function(e){
  e.waitUntil(caches.open(SHELL).then(function(c){
    return Promise.all(FILES.map(function(f){
      return fetch(new Request(f,{cache:'reload'})).then(function(r){
        if(!r.ok)throw new Error(f+' '+r.status);
        return r.clone().arrayBuffer().then(function(b){
          return c.put(f,r).then(function(){return {path:f,type:r.headers.get('Content-Type')||'',body:b}});
        });
      });
    }));
  }).then(idbPut).then(function(){return self.skipWaiting()}));
});

/* ---------- Activation : on ne touche qu'à nos propres copies ---------- */
function ours(name){
  if(name.indexOf(PREFIX)===0)return Promise.resolve(true);
  // anciennes versions nommées "shell-vN" : on vérifie qu'elles ne contiennent que nos fichiers
  if(!/^shell-v\d+$/.test(name))return Promise.resolve(false);
  return caches.open(name).then(function(c){return c.keys()}).then(function(k){
    return k.length>0&&k.every(function(r){return r.url.indexOf(SCOPE)===0});
  });
}
self.addEventListener('activate',function(e){
  e.waitUntil(caches.keys().then(function(k){
    return Promise.all(k.map(function(n){
      if(n===SHELL)return null;
      return ours(n).then(function(o){if(o)return caches.delete(n)});
    }));
  }).catch(function(){}).then(function(){return self.clients.claim()}));
});

/* ---------- Réponses ---------- */
function clean(r){
  if(!r||!r.redirected)return Promise.resolve(r);
  return r.blob().then(function(b){return new Response(b,{status:r.status,statusText:r.statusText,headers:r.headers})});
}
function fromCache(path){
  return caches.open(SHELL).then(function(c){return c.match(path)})
    .then(function(hit){return hit||caches.match(new URL(path,SCOPE).href,{ignoreSearch:true})})
    .catch(function(){return null});
}
function fromIdb(path){
  return idbGet(path).then(function(x){
    if(!x)return null;
    var r=new Response(x.body,{headers:{'Content-Type':x.type}});
    // on remet la copie en place pour les prochaines fois
    caches.open(SHELL).then(function(c){return c.put(path,r.clone())}).catch(function(){});
    return r;
  }).catch(function(){return null});
}
function wait(ms){return new Promise(function(r){setTimeout(r,ms)})}
function local(path,tries){
  return fromCache(path).then(function(hit){return hit&&hit.ok?clean(hit):fromIdb(path)}).then(function(r){
    if(r||!tries)return r;
    return wait(400).then(function(){return local(path,tries-1)});
  });
}
var OFFLINE='<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
  '<title>Emploi du temps</title><body style="font-family:system-ui;padding:24px;background:#f6f7f9;color:#1b2430">'+
  '<h1 style="font-size:1.3rem">Emploi du temps</h1><p>L’appli n’a pas pu s’ouvrir sans réseau.</p>'+
  '<p>Vos données sont toujours dans l’appareil. Nouvel essai automatique dans quelques secondes.</p>'+
  '<p><button onclick="location.reload()" style="font:inherit;padding:10px 16px">Réessayer</button></p>'+
  '<p style="color:#6a7584;font-size:.8rem">__DIAG__</p>'+
  '<script>setTimeout(function(){location.reload()},4000)</script></body>';
function offlinePage(){
  return caches.keys().then(function(k){
    return Promise.all(k.map(function(n){return caches.open(n).then(function(c){return c.keys()}).then(function(x){return n+' ('+x.length+')'})}))
      .then(function(l){return 'copies : '+(l.join(', ')||'aucune')});
  }).catch(function(e){return 'copies illisibles : '+(e&&e.message||e)})
    .then(function(d){
      return idbGet('index.html').then(function(x){return d+' · secours : '+(x?'v'+x.version:'aucun')},function(){return d+' · secours illisible'});
    }).then(function(d){
      return new Response(OFFLINE.replace('__DIAG__',d+' · v'+VERSION),{headers:{'Content-Type':'text/html;charset=utf-8'}});
    });
}
self.addEventListener('fetch',function(e){
  var req=e.request; if(req.method!=='GET')return;
  var path=pathOf(req.url);
  if(req.mode==='navigate'&&path!=='demo.html')path='index.html';
  if(!path||FILES.indexOf(path)<0)return;
  e.respondWith(
    local(path,4).then(function(r){return r||fetch(req)})
      .catch(function(){return fetch(req)})
      .catch(function(){return req.mode==='navigate'?offlinePage():Response.error()})
  );
});
