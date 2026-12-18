(function(){
'use strict';
var APP_VERSION='19';
var DAYS=['Mardi','Mercredi','Jeudi','Vendredi'],START=780,END=1260,STEP=5,PPM=1.6,DEF_DUR=20;
var ENS={day:2,s:1170,e:1260};
var PAL=['#bfe3f5','#f9d5a7','#cfe8b8','#f4c1d6','#d9c8f2','#fbe7a1','#b9e6d9','#f2c4b3','#c9d6f7','#e3e3b0','#efd0ec','#e8d5bc','#f8c9c9'];
var PART=['DE','DU','DES','LE','LA','VAN','VON','EL','DI','DA'];
var $=function(id){return document.getElementById(id)};
function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e}
function pad(n){return (n<10?'0':'')+n}
function fmt(m){return pad(Math.floor(m/60))+':'+pad(m%60)}
function uid(){return Date.now().toString(36)+Math.random().toString(36).slice(2,8)}

/* ---------- Stockage local (IndexedDB, localStorage en secours) ---------- */
/* Démo : données intégrées (demo-data.js), gardées seulement dans l'appareil, jamais envoyées */
var DEMO=window.EDT_DEMO||null;
var KEY=DEMO?'edt.demo.v2':'edt.state.v1',dbp=null;
function db(){
  if(!dbp)dbp=new Promise(function(res,rej){
    if(!window.indexedDB)return rej(new Error('idb'));
    var r=indexedDB.open('emploi-du-temps',1);
    r.onupgradeneeded=function(){r.result.createObjectStore('kv')};
    r.onsuccess=function(){res(r.result)};r.onerror=function(){rej(r.error)};
  });
  return dbp;
}
function kvGet(k){
  return db().then(function(d){return new Promise(function(res,rej){
    var q=d.transaction('kv','readonly').objectStore('kv').get(k);q.onsuccess=function(){res(q.result)};q.onerror=function(){rej(q.error)};
  })}).catch(function(){try{return JSON.parse(localStorage.getItem(k))}catch(_){return null}});
}
function kvSet(k,v){
  return db().then(function(d){return new Promise(function(res,rej){
    var tx=d.transaction('kv','readwrite');tx.objectStore('kv').put(v,k);tx.oncomplete=function(){res()};tx.onerror=function(){rej(tx.error)};
  })}).catch(function(){try{localStorage.setItem(k,JSON.stringify(v))}catch(_){}});
}

/* st.srv : fiches reçues du tableur ; st.ops : modifications pas encore confirmées par le script */
var st={names:[],srv:{},ops:[],lastSync:0,url:'',cle:''};
var saveQ=Promise.resolve();
function persist(){var copy=JSON.parse(JSON.stringify(st));saveQ=saveQ.then(function(){return kvSet(KEY,copy)})}

/* ---------- État affiché ---------- */
var names=[],place={},durs={},sel=null,gs=[],undoStack=[];
var cols=[],gridwrap=$('gridwrap'),trayEl=$('tray');
var press=null,drag=null,justDragged=false,pendingView=false;

function dur(n){return (durs[n]&&durs[n].d)||DEF_DUR}
function isUp(t){return t===t.toUpperCase()&&t!==t.toLowerCase()}
function shortOne(p,wide){
  if(wide)return p;
  var tk=p.split(/\s+/),g=tk.filter(function(t){return !isUp(t)}),s=tk.filter(isUp);
  if(!g.length)return s.join(' ');
  var k=s.filter(function(t){return PART.indexOf(t)<0})[0]||s[0];
  return g.join(' ')+(k?' '+k.charAt(0)+'.':'');
}
function shortName(n,wide){return n.split(',').map(function(x){return shortOne(x.trim(),wide)}).join(' + ')}

/* Fiche d'un élève, telle qu'elle part au tableur */
function rec(n){
  var p=place[n],u=durs[n];
  return {d:u&&u.c?u.d:'',j:p?p.day:-1,s:p?p.start:'',o:p?p.order:'',c:p?p.cid:'',k:p?p.color:''};
}
function applyRec(n,r){
  if(!r){delete place[n];delete durs[n];return}
  var d=parseInt(r.d,10);if(d>0)durs[n]={d:d,c:true};else delete durs[n];
  var j=parseInt(r.j,10),s=parseInt(r.s,10);
  if(j>=0&&j<4&&s>=0)place[n]={day:j,start:s,order:parseInt(r.o,10)||0,cid:String(r.c||'')||('x'+n),color:(parseInt(r.k,10)||0)%PAL.length};
  else delete place[n];
}

/* Groupes (cours) déduits des placements */
function groups(excl){
  var m={},out=[];
  allNames().forEach(function(n){
    if(n===excl)return; var p=place[n]; if(!p)return;
    var g=m[p.cid]; if(!g){g=m[p.cid]={cid:p.cid,day:p.day,start:p.start,color:p.color,members:[],dur:0};out.push(g)}
    if(p.start<g.start)g.start=p.start; g.members.push(n);
  });
  out.forEach(function(g){
    g.members.sort(function(a,b){return place[a].order-place[b].order||(a<b?-1:1)});
    g.dur=g.members.reduce(function(s,n){return s+dur(n)},0);
  });
  return out;
}
function allNames(){
  var seen={},out=[];
  names.forEach(function(n){if(!seen[n]){seen[n]=1;out.push(n)}});
  Object.keys(place).concat(Object.keys(durs)).forEach(function(n){if(!seen[n]){seen[n]=1;out.push(n)}});
  return out;
}
function normalize(){
  groups().forEach(function(g){g.members.forEach(function(n,i){place[n]={day:g.day,start:g.start,order:i,cid:g.cid,color:g.color}})});
}
function check(day,start,d,ignore,list){
  if(start<START||start+d>END)return 'En dehors des horaires (13h à 21h).';
  if(day===ENS.day&&start<ENS.e&&ENS.s<start+d)return 'L’ensemble du jeudi occupe ce créneau.';
  for(var i=0;i<list.length;i++){var g=list[i];
    if(g.day===day&&g.cid!==ignore&&start<g.start+g.dur&&g.start<start+d)return 'Pas assez de place : un autre cours est à '+fmt(g.start)+'.';}
  return null;
}
function newCid(){return 'c'+Date.now().toString(36)+Math.random().toString(36).slice(2,5)}
/* Teintes jaune / marron (pêche, jaune, saumon, kaki, beige) : jamais deux côte à côte */
var BRUN=[1,5,7,9,11];
function banColor(ban,c){ban[c]=1;if(BRUN.indexOf(c)>=0)BRUN.forEach(function(b){ban[b]=1})}
/* Couleur affichée : celle du cours, sauf si un cours voisin (même jour à moins de 30 min,
   ou jour d'à côté au même moment) a déjà la même ; on prend alors la moins utilisée. */
function displayColors(list){
  var out={},used=PAL.map(function(){return 0});
  var order=list.slice().sort(function(a,b){return a.day-b.day||a.start-b.start});
  function near(a,b){
    if(a.day===b.day)return a.start<b.start+b.dur+30&&b.start<a.start+a.dur+30;
    return Math.abs(a.day-b.day)===1&&a.start<b.start+b.dur&&b.start<a.start+a.dur;
  }
  order.forEach(function(g){
    var ban={};order.forEach(function(h){if(h!==g&&out[h.cid]!=null&&near(g,h))banColor(ban,out[h.cid])});
    var c=g.color%PAL.length;
    if(ban[c]){var best=-1;PAL.forEach(function(_,i){if(!ban[i]&&(best<0||used[i]<used[best]))best=i});if(best>=0)c=best}
    out[g.cid]=c;used[c]++;
  });
  return out;
}
function pickColor(list){
  var cnt=PAL.map(function(_,i){return list.filter(function(g){return g.color===i}).length});
  var best=0;cnt.forEach(function(c,i){if(c<cnt[best])best=i});return best;
}

/* Opérations (chacune renvoie {err} en cas d'échec) */
function opNew(n,day,start){
  delete place[n]; var list=groups(),e=check(day,start,dur(n),null,list); if(e)return {err:e};
  place[n]={day:day,start:start,order:0,cid:newCid(),color:pickColor(list)};
}
/* Place pour un cours qui grandit de « extra » minutes : d'abord vers le bas, sinon il avance son début */
function fit(g,d,extra,list){
  var ks=[];for(var k=0;k<extra;k+=STEP)ks.push(k);ks.push(extra);
  var e0=null;
  for(var i=0;i<ks.length;i++){var e=check(g.day,g.start-ks[i],d,g.cid,list);if(!e)return {start:g.start-ks[i]};if(!e0)e0=e}
  return {err:e0};
}
function opJoin(n,cid,idx){
  var cur=place[n]; if(cur&&cur.cid===cid){var same=groups().filter(function(g){return g.cid===cid})[0];if(same&&same.members.length===1)return {};
    var pos=same.members.indexOf(n); if(pos>=0&&pos<idx)idx--;}
  delete place[n]; var list=groups(),g=list.filter(function(x){return x.cid===cid})[0];
  if(!g)return {err:'Cours introuvable.'};
  var f=fit(g,g.dur+dur(n),dur(n),list); if(f.err)return {err:f.err};
  var mem=g.members.slice(); mem.splice(Math.max(0,Math.min(idx,mem.length)),0,n);
  mem.forEach(function(x,i){place[x]={day:g.day,start:f.start,order:i,cid:g.cid,color:g.color}});
  return {start:f.start};
}
function opMoveGroup(cid,day,start){
  var list=groups(),g=list.filter(function(x){return x.cid===cid})[0]; if(!g)return {err:'Cours introuvable.'};
  var e=check(day,start,g.dur,cid,list); if(e)return {err:e};
  g.members.forEach(function(n){place[n].day=day;place[n].start=start});
}
function opUnplace(n){delete place[n]}
function opUnplaceGroup(cid){Object.keys(place).forEach(function(n){if(place[n].cid===cid)delete place[n]})}
function opDur(n,d){
  var old=dur(n);durs[n]={d:d,c:true}; var p=place[n]; if(!p)return;
  var list=groups(),g=list.filter(function(x){return x.cid===p.cid})[0];
  var f=fit(g,g.dur,Math.max(0,d-old),list); if(f.err)return {err:f.err};
  g.members.forEach(function(x){place[x].start=f.start});
}
function snapshot(){return JSON.stringify({p:place,d:durs})}
function restore(s){var o=JSON.parse(s);place=o.p;durs=o.d}
function run(fn,keep){
  var bak=snapshot(),r;
  try{r=fn()||{}}catch(e){r={err:'Erreur inattendue.'}}
  if(r.err||!keep){restore(bak);return r}
  normalize();
  if(snapshot()===bak)return {noop:true};
  undoStack.push(bak); if(undoStack.length>30)undoStack.shift();
  r.before=bak;
  return r;
}
function doOp(fn){
  var r=run(fn,true);
  if(r.err){toast(r.err);return false}
  if(!r.noop)commit(r.before);
  return true;
}
/* Chaque élève dont la fiche a changé donne une modification à envoyer */
function commit(before){
  var old=JSON.parse(before),cur={p:place,d:durs},t=Date.now();
  var all={};[old.p,old.d,place,durs].forEach(function(o){Object.keys(o).forEach(function(n){all[n]=1})});
  var save={p:place,d:durs};
  Object.keys(all).forEach(function(n){
    place=old.p;durs=old.d;var a=JSON.stringify(rec(n));
    place=save.p;durs=save.d;var b=JSON.stringify(rec(n));
    if(a===b)return;
    var r=rec(n);
    st.ops=st.ops.filter(function(o){return o.n!==n||o.sent||o.add});
    st.ops.push({id:uid(),t:t,n:n,r:r});
  });
  place=cur.p;durs=cur.d;
  persist();render();status();scheduleSync();
}
function undo(){
  if(!undoStack.length)return; var before=snapshot(); restore(undoStack.pop()); normalize(); commit(before);
}

/* Vue = fiches du tableur + modifications en attente */
function buildView(){
  place={};durs={};
  Object.keys(st.srv).forEach(function(n){applyRec(n,st.srv[n])});
  st.ops.forEach(function(o){if(!o.add)applyRec(o.n,o.r)});
  names=st.names.slice();
  st.ops.forEach(function(o){if(o.add&&names.indexOf(o.n)<0)names.push(o.n)});
  normalize();
}

/* ---------- Affichage ---------- */
function pos(e,start,d){e.style.top=((start-START)*PPM)+'px';e.style.height=(d*PPM)+'px'}
var dts=[];
function duree(m){return Math.floor(m/60)+'h'+(m%60<10?'0':'')+(m%60)}
function renderTotals(){
  var t=[0,0,0,0];gs.forEach(function(g){t[g.day]+=g.dur});t[ENS.day]+=ENS.e-ENS.s;
  t.forEach(function(m,i){dts[i].textContent=m?duree(m):''});
  $('ttot').textContent='Semaine : '+duree(t.reduce(function(a,b){return a+b},0));
}
function buildSkeleton(){
  var days=$('days'),gb=$('gbody');
  days.appendChild(el('div'));
  gb.appendChild(el('div','axis'));
  var ax=gb.firstChild;
  for(var h=13;h<=21;h++){var s=el('span',null,h+'h');s.style.top=((h-13)*96)+'px';if(h===13)s.style.top='8px';if(h===21)s.style.top='760px';ax.appendChild(s)}
  DAYS.forEach(function(d,i){
    var dh=el('div',null,d);dh.appendChild(el('span','dt',''));days.appendChild(dh);dts.push(dh.lastChild);
    var c=el('div','col');c.dataset.day=i;gb.appendChild(c);cols.push(c);
    c.addEventListener('click',function(e){if(justDragged||e.target!==c&&!e.target.closest('.ens'))return;gridTap(i,e.clientY)});
  });
}
function render(){
  gs=groups();var dc=displayColors(gs);
  var wide=cols[0].clientWidth>=135;
  cols.forEach(function(c){c.textContent='';c.classList.toggle('wide',wide)});
  var ens=el('div','ens');ens.appendChild(el('span','tm','19:30'));ens.appendChild(el('span','nm','Ensemble de clarinettes'));pos(ens,ENS.s,ENS.e-ENS.s);cols[ENS.day].appendChild(ens);
  gs.forEach(function(g){
    var b=el('div','blk');pos(b,g.start,g.dur);b.style.background=PAL[dc[g.cid]];b.dataset.cid=g.cid;
    if(check(g.day,g.start,g.dur,g.cid,gs))b.classList.add('clash');
    if(sel&&sel.type==='group'&&sel.cid===g.cid)b.classList.add('sel');
    var hd=el('div','hd');hd.appendChild(el('span','ht',fmt(g.start)));hd.appendChild(el('span','hdots','⋮'));
    hd.title='Cours de '+fmt(g.start)+' à '+fmt(g.start+g.dur);bindDrag(hd,function(){return {type:'group',cid:g.cid}});
    hd.addEventListener('click',function(ev){ev.stopPropagation();if(justDragged)return;selectGroup(g.cid)});
    b.appendChild(hd);
    var sg=el('div','segs'),acc=g.start;
    g.members.forEach(function(n,i){
      var d=dur(n),s=el('div','seg'+(i?' sp':''));s.style.height=(d*PPM)+'px';s.dataset.name=n;
      if(sel&&sel.type==='student'&&sel.name===n)s.classList.add('sel');
      s.appendChild(el('span','nm',shortName(n,wide)));
      acc+=d;
      bindDrag(s,function(){return {type:'student',name:n}});
      s.addEventListener('click',function(ev){
        ev.stopPropagation();if(justDragged)return;
        selectStudent(n);
      });
      sg.appendChild(s);
    });
    b.appendChild(sg);cols[g.day].appendChild(b);
  });
  renderTotals();renderTray();renderInfo();
  $('undo').disabled=!undoStack.length;
}
function renderTray(){
  var q=$('filter').value.trim().toLowerCase(),box=$('chips');box.textContent='';
  var known={};names.forEach(function(n){known[n]=1});
  var free=allNames().filter(function(n){return !place[n]&&known[n]});
  $('tcount').textContent='À placer ('+free.length+')';
  var shown=free.filter(function(n){return !q||n.toLowerCase().indexOf(q)>=0});
  shown.forEach(function(n){
    var c=el('div','chip'+(sel&&sel.type==='student'&&sel.name===n?' sel':''));
    c.appendChild(el('span',null,shortName(n,false)));
    var conf=durs[n]&&durs[n].c;c.appendChild(el('i',conf?'':'q',dur(n)+(conf?'':'?')));
    c.dataset.name=n;bindDrag(c,function(){return {type:'student',name:n}});
    c.addEventListener('click',function(){if(justDragged)return;selectStudent(n)});
    box.appendChild(c);
  });
  if(!shown.length)box.appendChild(el('div','none',names.length?(free.length?'Aucun résultat.':'Tous les élèves sont placés.'):'Liste des élèves pas encore reçue. Vérifiez les réglages.'));
}
function renderInfo(){
  var inf=$('info');inf.textContent='';
  inf.hidden=!sel;
  if(!sel)return;
  var t=el('div','t');
  if(sel.type==='student'){
    var n=sel.name,p=place[n];
    if(names.indexOf(n)<0&&!p&&!durs[n]){sel=null;renderInfo();return}
    t.appendChild(el('b',null,n));
    var where=p?DAYS[p.day]+' à '+fmt(p.start+groupOffset(n))+' · '+dur(n)+' min':'Non placé';
    if(names.length&&names.indexOf(n)<0)where+=' · absent du Sheet des élèves';
    t.appendChild(el('span','h',where));
    inf.appendChild(t);
    var sg=el('div','seg2'),opts=[20,30];if(opts.indexOf(dur(n))<0)opts.push(dur(n));
    opts.forEach(function(d){var b=el('button',dur(n)===d&&durs[n]&&durs[n].c?'on':'',d+' min');b.type='button';
      b.addEventListener('click',function(){doOp(function(){return opDur(n,d)})});sg.appendChild(b)});
    inf.appendChild(sg);
    if(p){var r=el('button','btn','Retirer');r.type='button';r.addEventListener('click',function(){doOp(function(){return opUnplace(n)})});inf.appendChild(r)}
  }else{
    var g=gs.filter(function(x){return x.cid===sel.cid})[0];
    if(!g){sel=null;renderInfo();return}
    t.appendChild(el('b',null,'Cours du '+DAYS[g.day].toLowerCase()+' · '+fmt(g.start)+' à '+fmt(g.start+g.dur)));
    t.appendChild(el('span','h',g.members.length+' élève'+(g.members.length>1?'s':'')+'. Glissez la poignée ⋮ pour le déplacer.'));
    inf.appendChild(t);
    var rb=el('button','btn warn','Retirer le cours');rb.type='button';
    rb.addEventListener('click',function(){var c=g.cid;sel=null;doOp(function(){return opUnplaceGroup(c)})});inf.appendChild(rb);
  }
  var x=el('button','btn','✕');x.type='button';x.setAttribute('aria-label','Désélectionner');x.addEventListener('click',function(){sel=null;render()});inf.appendChild(x);
}
function groupOffset(n){
  var p=place[n];if(!p)return 0;var g=gs.filter(function(x){return x.cid===p.cid})[0];if(!g)return 0;
  var o=0;for(var i=0;i<g.members.length;i++){if(g.members[i]===n)break;o+=dur(g.members[i])}return o;
}
function selectStudent(n){sel=(sel&&sel.type==='student'&&sel.name===n)?null:{type:'student',name:n};render()}
function selectGroup(cid){sel=(sel&&sel.type==='group'&&sel.cid===cid)?null:{type:'group',cid:cid};render()}
/* Toucher la grille ne déplace rien : on désélectionne seulement (seul le glisser déplace) */
function gridTap(){if(sel){sel=null;render()}}
var toastT=0;
function toast(m){var t=$('toast');t.textContent=m;t.hidden=false;clearTimeout(toastT);toastT=setTimeout(function(){t.hidden=true},3200)}

/* ---------- Glisser-déposer : appui long au doigt, déplacement direct à la souris ---------- */
function bindDrag(elm,getPayload){
  elm.addEventListener('pointerdown',function(e){
    if(e.button>0||drag)return;
    var touch=e.pointerType==='touch';
    press={el:elm,e0:{x:e.clientX,y:e.clientY},id:e.pointerId,touch:touch,payload:getPayload(),timer:0};
    if(touch)press.timer=setTimeout(function(){if(press)startDrag(press,null)},280);
  });
}
function cancelPress(){if(press){clearTimeout(press.timer);press=null}}
document.addEventListener('pointermove',function(e){
  if(drag){if(e.pointerId===drag.id){drag.x=e.clientX;drag.y=e.clientY;updateDrag()}return}
  if(press&&e.pointerId===press.id){
    var dx=e.clientX-press.e0.x,dy=e.clientY-press.e0.y;
    if(Math.hypot(dx,dy)>(press.touch?9:5)){if(press.touch)cancelPress();else startDrag(press,e)}
  }
});
document.addEventListener('pointerup',function(e){if(drag){if(e.pointerId===drag.id){drag.x=e.clientX;drag.y=e.clientY;updateDrag();endDrag(false)}}else cancelPress()});
document.addEventListener('pointercancel',function(){if(drag)endDrag(true);else cancelPress()});
document.addEventListener('touchmove',function(e){if(drag&&e.cancelable)e.preventDefault()},{passive:false});
document.addEventListener('contextmenu',function(e){if(!e.target.closest('input'))e.preventDefault()});
function startDrag(p,e){
  clearTimeout(p.timer);var pl=p.payload;
  if(pl.type==='group'){
    var g=gs.filter(function(x){return x.cid===pl.cid})[0];if(!g){press=null;return}
    var cr=cols[g.day].getBoundingClientRect();pl.grabMin=START+(p.e0.y-cr.top)/PPM-g.start;
    if(pl.grabMin<0||pl.grabMin>g.dur)pl.grabMin=g.dur/2;
  }
  var ghost=el('div','ghost',pl.type==='student'?shortName(pl.name,false)+' · '+dur(pl.name)+' min':'Cours');
  document.body.appendChild(ghost);
  drag={label:ghost.textContent,pl:pl,id:p.id,x:e?e.clientX:p.e0.x,y:e?e.clientY:p.e0.y,ghost:ghost,tgt:null,prev:null,raf:0,lift:p.el.classList.contains('hd')?p.el.parentNode:p.el};
  drag.lift.classList.add('lifting');press=null;
  if(pl.type==='student'&&p.el.classList.contains('chip')&&window.innerWidth<700)setTray(true,false);
  try{if(navigator.vibrate)navigator.vibrate(12)}catch(_){}
  updateDrag();tick();
}
function snapT(t){return Math.round(t/STEP)*STEP}
function resolveTarget(x,y,pl){
  var tr=trayEl.getBoundingClientRect();
  if(x>=tr.left&&x<=tr.right&&y>=tr.top&&y<=tr.bottom)return {kind:'tray'};
  var gw=gridwrap.getBoundingClientRect();if(y<gw.top+28||y>gw.bottom)return null;
  var day=-1;cols.forEach(function(c,i){var r=c.getBoundingClientRect();if(x>=r.left&&x<r.right)day=i});if(day<0)return null;
  var t=START+(y-cols[day].getBoundingClientRect().top)/PPM;
  if(pl.type==='student'){
    for(var i=0;i<gs.length;i++){var g=gs[i];
      if(g.day===day&&t>=g.start&&t<g.start+g.dur){
        var acc=g.start,idx=0;for(var k=0;k<g.members.length;k++){var d=dur(g.members[k]);if(t<acc+d/2)break;acc+=d;idx++}
        return {kind:'join',cid:g.cid,idx:idx,day:day,g:g};}}
    var d2=dur(pl.name);return {kind:'new',day:day,start:Math.max(START,Math.min(END-d2,snapT(t-d2/2))),dur:d2};
  }
  var gg=gs.filter(function(x){return x.cid===pl.cid})[0];if(!gg)return null;
  return {kind:'move',day:day,start:Math.max(START,Math.min(END-gg.dur,snapT(t-pl.grabMin))),dur:gg.dur};
}
function targetFn(pl,t){
  if(t.kind==='tray')return pl.type==='student'?function(){return opUnplace(pl.name)}:function(){return opUnplaceGroup(pl.cid)};
  if(t.kind==='new')return function(){return opNew(pl.name,t.day,t.start)};
  if(t.kind==='join')return function(){return opJoin(pl.name,t.cid,t.idx)};
  return function(){return opMoveGroup(pl.cid,t.day,t.start)};
}
function updateDrag(){
  var d=drag;d.ghost.style.left=(d.x-28)+'px';d.ghost.style.top=(d.y-64)+'px';
  var t=resolveTarget(d.x,d.y,d.pl);d.tgt=t;
  if(d.prev){d.prev.remove();d.prev=null}
  trayEl.classList.toggle('drop',!!t&&t.kind==='tray');
  d.ghost.classList.remove('bad');
  if(!t){d.ghost.textContent=d.label;return}
  if(t.kind==='tray'){d.ghost.textContent='Retirer';return}
  var r=run(targetFn(d.pl,t),false),pv=el('div','prev'+(r.err?' bad':''));
  var s0=t.kind==='join'?(r.start!=null?r.start:t.g.start):t.start,len=t.kind==='join'?t.g.dur+dur(d.pl.name):t.dur;
  pos(pv,s0,len);
  /* L'étiquette montre l'heure de début (et de fin) là où le cours tomberait */
  d.ghost.textContent=DAYS[t.kind==='join'?t.g.day:t.day].slice(0,3)+'. '+fmt(s0)+' – '+fmt(s0+len);
  if(r.err)d.ghost.classList.add('bad');
  cols[t.kind==='join'?t.g.day:t.day].appendChild(pv);d.prev=pv;
}
function tick(){
  if(!drag)return;
  var r=gridwrap.getBoundingClientRect(),v=0;
  if(drag.y<r.top+64&&drag.y>r.top-60)v=-Math.ceil((r.top+64-drag.y)/4);
  else if(drag.y>r.bottom-50&&drag.y<r.bottom+60)v=Math.ceil((drag.y-(r.bottom-50))/4);
  if(v){gridwrap.scrollTop+=v;updateDrag()}
  drag.raf=requestAnimationFrame(tick);
}
function endDrag(cancel){
  var d=drag;drag=null;cancelAnimationFrame(d.raf);
  d.ghost.remove();if(d.prev)d.prev.remove();d.lift.classList.remove('lifting');trayEl.classList.remove('drop');
  justDragged=true;setTimeout(function(){justDragged=false},120);
  if(!cancel&&d.tgt)doOp(targetFn(d.pl,d.tgt));
  if(pendingView){pendingView=false;refreshView()}
}

/* ---------- Synchronisation avec le script du tableur ---------- */
var syncing=false,again=false,lastErr=null,syncT=0;
function scheduleSync(){clearTimeout(syncT);syncT=setTimeout(sync,800)}
function call(body){
  return fetch(st.url,{method:'POST',body:JSON.stringify(body),redirect:'follow'})
    .then(function(r){if(!r.ok)throw {code:'http'};return r.json()},function(){throw {code:'net'}});
}
function sync(){
  if(DEMO){status();return Promise.resolve()}
  if(syncing){again=true;return Promise.resolve()}
  if(!st.url||!st.cle){lastErr='noconf';status();return Promise.resolve()}
  if(!navigator.onLine){status();return Promise.resolve()}
  syncing=true;again=false;status();
  var sent=st.ops.map(function(o){o.sent=true;return o.add?{id:o.id,t:o.t,n:o.n,add:true}:{id:o.id,t:o.t,n:o.n,r:o.r}});
  return call({cle:st.cle,ops:sent}).then(function(res){
    if(!res||!res.ok)throw {code:res&&res.error==='cle'?'cle':'http'};
    var done={};(res.done||[]).forEach(function(id){done[id]=1});
    st.ops=st.ops.filter(function(o){return !done[o.id]});
    var srv={};(res.rows||[]).forEach(function(r){var n=String(r.n||'').trim();if(n)srv[n]=r});
    var first=!st.lastSync;st.srv=srv;
    if(res.noms)st.names=res.noms.filter(function(n){return n});
    st.lastSync=Date.now();lastErr=null;persist();
    refreshView(first);
  }).catch(function(e){
    lastErr=(e&&e.code)||'http';
  }).then(function(){
    st.ops.forEach(function(o){delete o.sent});
    syncing=false;status();
    if(again){again=false;return sync()}
  });
}
/* Recalcule la vue après une synchro ; si un autre appareil a changé quelque chose, on le dit */
function refreshView(quiet){
  if(drag){pendingView=true;return}
  var before=snapshot(),bn=JSON.stringify(names);
  buildView();
  if(snapshot()!==before){undoStack=[];if(!quiet)toast('Mis à jour depuis un autre appareil.')}
  if(snapshot()!==before||JSON.stringify(names)!==bn)render();
}
function hm(ts){return new Date(ts).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'})}
function status(){
  var wait=st.ops.length>0,t='',k='';
  if(!st.url||lastErr==='noconf'){t='À relier : touchez ⚙';k='bad'}
  else if(syncing)t='Synchronisation…';
  else if(!navigator.onLine){t=wait?'Hors ligne · '+st.ops.length+' en attente':'Hors ligne';k=wait?'bad':''}
  else if(lastErr==='cle'){t='Clé refusée';k='bad'}
  else if(lastErr){t='Tableur injoignable'+(wait?' · en attente':'');k='bad'}
  else if(wait)t='Modifications en attente…';
  else if(st.lastSync){t='Synchronisé à '+hm(st.lastSync);k='ok'}
  if(DEMO){t='Démo · rien n’est envoyé';k=''}
  var s=$('stat');s.textContent=t;s.className='pill'+(k?' '+k:'');
}
window.addEventListener('online',function(){sync()});
window.addEventListener('offline',status);
document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible')sync()});
setInterval(function(){if(document.visibilityState==='visible'&&navigator.onLine&&!drag)sync()},2*60*1000);
setInterval(function(){if(lastErr&&lastErr!=='cle'&&st.ops.length)sync()},30*1000);

/* ---------- Ajouter un élève (une ligne en bas du Sheet des élèves) ---------- */
function openDlg(which){$('rform').hidden=which!=='r';$('aform').hidden=which!=='a';$('dlg').hidden=false}
$('addst').addEventListener('click',function(){$('an').value='';$('amsg').textContent='';$('amsg').className='msg';openDlg('a');setTimeout(function(){$('an').focus()},50)});
$('aclose').addEventListener('click',function(){$('dlg').hidden=true});
$('aform').addEventListener('submit',function(e){
  e.preventDefault();
  var n=$('an').value.replace(/\s+/g,' ').trim(),m=$('amsg');
  if(!n){m.textContent='Écrivez le prénom et le nom.';m.className='msg err';return}
  if(n.indexOf(',')>=0){m.textContent='Un seul élève à la fois, sans virgule.';m.className='msg err';return}
  var low=n.toLowerCase();
  var ex=allNames().filter(function(x){return x.toLowerCase()===low})[0];
  if(ex&&(place[ex]||names.indexOf(ex)>=0)){
    /* Déjà connu : on le montre au lieu de refuser */
    $('dlg').hidden=true;sel={type:'student',name:ex};
    if(place[ex]){$('filter').value='';render();toast(ex+' est déjà sur l’emploi du temps ('+DAYS[place[ex].day]+' à '+fmt(place[ex].start+groupOffset(ex))+').');return}
    setTray(false,false);$('filter').value=ex;render();
    toast(ex+' est déjà dans la liste « À placer » : glissez-le sur l’emploi du temps.');return;
  }
  /* Ancien élève enlevé du Sheet : on le rajoute (sa fiche est gardée) */
  if(ex){n=ex;$('filter').value=''}
  st.ops.push({id:uid(),t:Date.now(),n:n,add:true});
  persist();buildView();render();status();scheduleSync();
  $('dlg').hidden=true;toast(DEMO?n+' ajouté (démo : rien n’est écrit ailleurs).':n+' ajouté. Il sera écrit en bas du Sheet des élèves.');
});

/* ---------- Réglages ---------- */
function setMsg(t,cls){var m=$('rmsg');m.textContent=t;m.className='msg'+(cls?' '+cls:'')}
$('reg').addEventListener('click',function(){
  $('ru').value=st.url||'';$('rk').value=st.cle||'';setMsg('');$('rver').textContent='Version '+APP_VERSION;openDlg('r');
});
$('rclose').addEventListener('click',function(){$('dlg').hidden=true});
$('rform').addEventListener('submit',function(e){
  e.preventDefault();
  var u=$('ru').value.trim(),k=$('rk').value.trim();
  if(!/^https:\/\/script\.google\.com\/.+\/exec$/.test(u)){setMsg('L’adresse doit commencer par https://script.google.com et finir par /exec.','err');return}
  if(!k){setMsg('Collez la clé.','err');return}
  st.url=u;st.cle=k;persist();setMsg('Test en cours…');
  sync().then(function(){
    if(lastErr==='cle')setMsg('Clé refusée par le script.','err');
    else if(lastErr)setMsg('Le script ne répond pas. Vérifiez l’adresse et le réseau.','err');
    else{setMsg('C’est relié.','ok');setTimeout(function(){$('dlg').hidden=true},900)}
  });
});

/* ---------- Démarrage ---------- */
buildSkeleton();
$('undo').addEventListener('click',undo);
var resetArm=0;
function resetDemo(){
  if(Date.now()-resetArm>4000){resetArm=Date.now();toast('Touchez encore ⟲ pour remettre la démo à zéro.');return}
  resetArm=0;st.ops=[];st.names=DEMO.names.slice();st.srv=JSON.parse(JSON.stringify(DEMO.srv));undoStack=[];sel=null;
  persist();buildView();render();status();toast('Démo remise à zéro.');
}
if(DEMO){$('refresh').textContent='⟲';$('refresh').setAttribute('aria-label','Remettre la démo à zéro');$('reg').hidden=true}
$('refresh').addEventListener('click',function(){if(DEMO)resetDemo();else sync()});
$('filter').addEventListener('input',renderTray);
/* Liste « À placer » repliable ; repliée par défaut sur téléphone */
function setTray(closed,save){
  document.body.classList.toggle('tc',closed);$('tgl').textContent=closed?'▾':'▴';
  if(save)try{localStorage.setItem('edt.tray',closed?'1':'0')}catch(_){}
}
(function(){var v=null;try{v=localStorage.getItem('edt.tray')}catch(_){}setTray(v==null?window.innerWidth<700:v==='1',false)})();
$('tgl').addEventListener('click',function(){setTray(!document.body.classList.contains('tc'),true)});
$('tcount').addEventListener('click',function(){setTray(!document.body.classList.contains('tc'),true)});

/* Zoom : pincer à deux doigts sur la grille élargit les colonnes, et les noms s'affichent en entier */
var zoom=1,pinch=null,zraf=0;
var zdef=window.innerWidth<700?2:1;try{var zs=localStorage.getItem('edt.zoom2');zoom=Math.max(1,Math.min(3,zs==null?zdef:(+zs||1)))}catch(_){zoom=zdef}
function applyZoom(){var w=gridwrap.clientWidth*zoom;$('days').style.width=$('gbody').style.width=zoom>1.01?w+'px':''}
function tdist(e){var a=e.touches[0],b=e.touches[1];return Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)}
gridwrap.addEventListener('touchstart',function(e){
  if(e.touches.length!==2||drag)return;cancelPress();
  var r=gridwrap.getBoundingClientRect();
  pinch={d0:tdist(e),z0:zoom,cx:(e.touches[0].clientX+e.touches[1].clientX)/2-r.left,sl:gridwrap.scrollLeft};
},{passive:true});
/* Pas de render() pendant le pincement : il remplacerait les éléments touchés et les événements suivants seraient perdus */
document.addEventListener('touchmove',function(e){
  if(!pinch||e.touches.length!==2)return;if(e.cancelable)e.preventDefault();
  zoom=Math.max(1,Math.min(3,pinch.z0*tdist(e)/pinch.d0));
  if(!zraf)zraf=requestAnimationFrame(function(){zraf=0;applyZoom();gridwrap.scrollLeft=(pinch?(pinch.sl+pinch.cx)*zoom/pinch.z0-pinch.cx:gridwrap.scrollLeft)});
},{passive:false});
function endPinch(e){if(pinch&&e.touches.length<2){pinch=null;render();try{localStorage.setItem('edt.zoom2',String(zoom))}catch(_){}}}
document.addEventListener('touchend',endPinch,true);document.addEventListener('touchcancel',endPinch,true);
applyZoom();
window.addEventListener('resize',function(){if(!drag){applyZoom();render()}});
if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().catch(function(){});

var needReload=false,reloaded=false;
if('serviceWorker' in navigator&&location.protocol!=='file:'){
  var hadCtl=!!navigator.serviceWorker.controller,swReg=null;
  navigator.serviceWorker.addEventListener('controllerchange',function(){if(hadCtl&&!reloaded&&!drag&&$('dlg').hidden){reloaded=true;location.reload()}});
  navigator.serviceWorker.register('sw.js',{updateViaCache:'none'}).then(function(r){swReg=r;r.update()}).catch(function(){});
  document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible'&&swReg&&navigator.onLine)swReg.update().catch(function(){})});
}

kvGet(KEY).then(function(s){
  if(s&&typeof s==='object')st=Object.assign(st,s);
  else if(DEMO){st.names=DEMO.names.slice();st.srv=JSON.parse(JSON.stringify(DEMO.srv));st.lastSync=1}
  st.ops.forEach(function(o){delete o.sent});
  buildView();render();status();sync();
});
window.__app={state:function(){return st},sync:sync,view:function(){return {place:place,durs:durs,names:names}}};
})();
