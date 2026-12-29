/* WANTED booking + accounts store. Used by index.html.
   FIREBASE = null -> DEMO: accounts and bookings live in this browser only (localStorage).
   FIREBASE = {...} -> real accounts (email/password + Google) and shared bookings in Firestore. See firebase-setup.md. */
(function(){
  "use strict";
  var FIREBASE = {
    apiKey: "AIzaSyBompbkjrZQruK-6PxmyifCMuCo1oqHqEY",
    authDomain: "wanted-barbershop.firebaseapp.com",
    projectId: "wanted-barbershop",
    storageBucket: "wanted-barbershop.firebasestorage.app",
    messagingSenderId: "961031333846",
    appId: "1:961031333846:web:72d24a490a7490a2ece677"
  };  // public client keys (safe to ship)
  var ADMIN_EMAILS = ["pawelnossov@gmail.com", "salon@wanted-barbershop.firebaseapp.com", "admin2@wanted-barbershop.firebaseapp.com"];       // who sees the admin panel (must match firestore.rules)

  var CONFIG = {
    slotMin: 30,
    hours: {1:[10,20],2:[10,20],3:[10,20],4:[10,20],5:[10,20],6:[10,18]}, // 0 = неделя, почивен
    daysAhead: 60,
    // loyalty card (rewards are placeholders until the shop confirms them)
    // loyalty card + invite rewards: not agreed with the salon yet, so OFF on the live site, ON in the demo preview.
    // Stamps already given stay stored; switching this back on shows them again.
    loyalty: false,
    card: { size: 10, rewards: { 5: "Брада безплатно", 10: "Подстрижка безплатно" }, inviteBonus: 1 },
    remindWeeks: [2, 3, 4],
    tracks: [],          // preview only: own audio files [{src:"media/music/x.mp3", title:"…", artist:"…"}]; never on the live site
    maxAhead: 2          // upcoming bookings one client may hold from the site (admin: no limit)
  };
  var OFF = {};          // days off (vacation), filled from the store: {"2027-01-05": "Отпуск"}
  var SETTINGS = {accountOnly:false};

  function pad(n){ return (n<10?"0":"")+n; }
  function key(d){ return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate()); }
  function parse(k){ var p = k.split("-"); return new Date(+p[0], +p[1]-1, +p[2]); }
  function slotsFor(k, ignoreOff){
    var h = CONFIG.hours[parse(k).getDay()], out = [];
    if (!ignoreOff && OFF[k] != null) return out;
    if (!h) return out;
    for (var m = h[0]*60; m + CONFIG.slotMin <= h[1]*60; m += CONFIG.slotMin) out.push(pad(Math.floor(m/60))+":"+pad(m%60));
    return out;
  }
  function isAdminEmail(e){ return !!e && ADMIN_EMAILS.indexOf(String(e).toLowerCase()) > -1; }
  // notification choices: reminders on by default, news only if the client ticks it (opt-in)
  function notif(n){ n = n || {}; return {remind: n.remind !== false, news: n.news === true}; }
  // phone key: the same number typed as 0888…, +359888… or with spaces maps to one key
  function pkey(p){ var d = String(p||"").replace(/\D/g,""); return d.length >= 9 ? "0"+d.slice(-9) : d; }
  function pkeys(p){ var k = pkey(p); return k.length === 10 ? [k, "359"+k.slice(1)] : [k]; }
  function err(code){ var e = new Error(code); e.code = code; return e; }

  var listeners = [], current = null;
  function emit(u){ current = u; listeners.forEach(function(cb){ try{ cb(u); }catch(e){} }); }

  /* ================= DEMO (localStorage) ================= */
  function demo(){
    function read(k,def){ try { return JSON.parse(localStorage.getItem(k)) || def; } catch(e){ return def; } }
    function write(k,v){ try { localStorage.setItem(k, JSON.stringify(v)); } catch(e){} }
    function hash(s){
      if (window.crypto && crypto.subtle && window.TextEncoder)
        return crypto.subtle.digest("SHA-256", new TextEncoder().encode("wanted:"+s)).then(function(b){
          return Array.prototype.map.call(new Uint8Array(b), function(x){ return (x<16?"0":"")+x.toString(16); }).join(""); });
      return Promise.resolve("p:"+s);
    }
    function users(){ return read("wanted-users", []); }
    function bookings(){ return read("wanted-bookings", []); }
    function pub(u){ return u && {uid:u.uid, name:u.name, phone:u.phone, email:u.email, admin:isAdminEmail(u.email), notify:notif(u.notify)}; }
    function cards(){ return read("wanted-cards", {}); }
    function id(){ return Date.now().toString(36)+Math.random().toString(36).slice(2,6); }

    // seed the demo admin once so the panel can be tried
    if (!users().some(function(u){ return u.email==="admin@wanted.bg"; }))
      hash("wanted15").then(function(h){ var l = users(); l.push({uid:"admin",email:"admin@wanted.bg",pw:h,name:"WANTED",phone:""}); write("wanted-users", l); });

    // demo only: one client with a half-full card and a few past visits, so the card and reminders can be tried
    if (!read("wanted-seed-v5", false)){
      write("wanted-seed-v5", true);
      hash("wanted15").then(function(h){
        var l = users(); if (!l.some(function(u){ return u.email==="client@wanted.bg"; })) l.push({uid:"client",email:"client@wanted.bg",pw:h,name:"Иван Петров",phone:"0888 123 456"});
        write("wanted-users", l);
        var c = cards(); c.client = c.client || {stamps:3}; write("wanted-cards", c);
        function ago(n){ var d = new Date(); d.setDate(d.getDate()-n); return key(d); }
        var bk = bookings();
        [[ago(23),"12:00","Иван Петров","0888 123 456","сайт","client",3],[ago(30),"17:30","Георги","0899 555 010","телефон","",null],[ago(9),"11:00","Мартин","0877 222 333","сайт","",2]]
          .forEach(function(x){ var o = {id:x[0]+"_"+x[1], date:x[0], time:x[1], name:x[2], phone:x[3], src:x[4], uid:x[5], at:new Date().toISOString()}; if (x[6]!==null) o.remind = x[6]; bk.push(o); });
        write("wanted-bookings", bk);
      });
    }

    var sess = read("wanted-session", null);
    setTimeout(function(){ emit(pub(users().filter(function(u){ return u.uid===sess; })[0]) || null); }, 0);

    var auth = {
      google: false,
      signIn: function(email,pw){
        email = String(email).trim().toLowerCase();
        return hash(pw).then(function(h){
          var u = users().filter(function(x){ return x.email===email; })[0];
          if (!u || u.pw!==h) throw err("bad-login");
          write("wanted-session", u.uid); emit(pub(u)); return pub(u);
        });
      },
      signUp: function(d){
        var email = String(d.email).trim().toLowerCase();
        if (users().some(function(x){ return x.email===email; })) return Promise.reject(err("email-used"));
        return hash(d.password).then(function(h){
          var u = {uid:id(), email:email, pw:h, name:d.name, phone:d.phone, notify:{remind:true, news:!!d.news}}, l = users();
          if (d.ref && l.some(function(x){ return x.uid===d.ref; })) u.refBy = d.ref;
          l.push(u); write("wanted-users", l);
          write("wanted-session", u.uid); emit(pub(u)); return pub(u);
        });
      },
      signInGoogle: function(){ return Promise.reject(err("no-google")); },
      signOut: function(){ write("wanted-session", null); emit(null); return Promise.resolve(); },
      saveProfile: function(p){
        var l = users(); l.forEach(function(u){ if (current && u.uid===current.uid){ if (p.name!=null) u.name = p.name; if (p.phone!=null) u.phone = p.phone; if (p.notify) u.notify = notif(p.notify); } });
        write("wanted-users", l); emit(pub(l.filter(function(u){ return current && u.uid===current.uid; })[0])); return Promise.resolve();
      }
    };
    var api = {
      busy: function(from,to){ var o = {}; bookings().forEach(function(b){ if (b.date>=from && b.date<=to) (o[b.date] = o[b.date]||[]).push(b.time); }); return Promise.resolve(o); },
      add: function(b){
        var l = bookings(), adm = current && current.admin;
        if (l.some(function(x){ return x.date===b.date && x.time===b.time; })) return Promise.resolve({ok:false,error:"taken"});
        if (!adm){
          if (read("wanted-off", {})[b.date] != null) return Promise.resolve({ok:false,error:"off"});
          if (read("wanted-blocked", {})[pkey(b.phone)]) return Promise.resolve({ok:false,error:"refused"});
          if (read("wanted-settings", {}).accountOnly && !current) return Promise.resolve({ok:false,error:"account"});
        }
        b.id = b.date+"_"+b.time; b.uid = b.forOther ? (b.uid||"") : (current ? current.uid : ""); delete b.forOther; b.at = new Date().toISOString();
        l.push(b); write("wanted-bookings", l); return Promise.resolve({ok:true,id:b.id});
      },
      mine: function(){ if (!current) return Promise.resolve([]); var t = key(new Date());
        return Promise.resolve(bookings().filter(function(b){ return b.uid===current.uid && b.date>=t; }).sort(byWhen)); },
      list: function(from,to){ if (!current || !current.admin) return Promise.reject(err("not-admin"));
        return Promise.resolve(bookings().filter(function(b){ return b.date>=from && b.date<=to; }).sort(byWhen)); },
      cancel: function(bid){
        var l = bookings(), b = l.filter(function(x){ return x.id===bid; })[0];
        if (!b || !current || !(current.admin || b.uid===current.uid)) return Promise.reject(err("not-allowed"));
        write("wanted-bookings", l.filter(function(x){ return x.id!==bid; })); return Promise.resolve({ok:true});
      },
      offDays: function(){ OFF = read("wanted-off", {}); return Promise.resolve(OFF); },
      setOff: function(dates, on, note){ if (!current || !current.admin) return Promise.reject(err("not-admin"));
        var o = read("wanted-off", {}); dates.forEach(function(d){ if (on) o[d] = note||""; else delete o[d]; }); write("wanted-off", o); OFF = o; return Promise.resolve(o); },
      settings: function(){ SETTINGS = Object.assign({accountOnly:false}, read("wanted-settings", {})); return Promise.resolve(SETTINGS); },
      setSettings: function(p){ if (!current || !current.admin) return Promise.reject(err("not-admin"));
        SETTINGS = Object.assign({}, SETTINGS, p); write("wanted-settings", SETTINGS); return Promise.resolve(SETTINGS); },
      blocked: function(){ if (!current || !current.admin) return Promise.reject(err("not-admin"));
        var o = read("wanted-blocked", {}); return Promise.resolve(Object.keys(o).map(function(k){ return {key:k, name:o[k].name||"", at:o[k].at}; })); },
      block: function(phone, name, on){ if (!current || !current.admin) return Promise.reject(err("not-admin"));
        var o = read("wanted-blocked", {}), k = pkey(phone); if (on) o[k] = {name:name||"", at:new Date().toISOString()}; else delete o[k];
        write("wanted-blocked", o); return Promise.resolve({ok:true}); },
      clients: function(){
        if (!current || !current.admin) return Promise.reject(err("not-admin"));
        var c = cards();
        return Promise.resolve(users().filter(function(u){ return !isAdminEmail(u.email); }).map(function(u){
          return {uid:u.uid, name:u.name||"", phone:u.phone||"", email:u.email, notify:notif(u.notify), stamps:(c[u.uid]||{}).stamps||0}; })); },
      card: function(uid){ uid = uid || (current && current.uid); if (!uid) return Promise.resolve(null);
        if (!current || !(current.admin || current.uid===uid)) return Promise.reject(err("not-allowed"));
        var c = cards()[uid] || {}, u = users().filter(function(x){ return x.uid===uid; })[0] || {};
        return Promise.resolve({stamps:c.stamps||0, rounds:c.rounds||0, refBy:u.refBy||"", invited:c.invited||0}); },
      stamp: function(uid, delta){
        if (!current || !current.admin) return Promise.reject(err("not-admin"));
        var all = cards(), c = all[uid] = all[uid] || {stamps:0}, size = CONFIG.card.size, bonus = 0;
        if (delta === "reset"){ c.stamps = 0; c.rounds = (c.rounds||0)+1; }
        else {
          c.stamps = Math.max(0, Math.min(size, (c.stamps||0) + delta));
          var u = users().filter(function(x){ return x.uid===uid; })[0];
          // first real visit of an invited friend: inviter and friend each get a bonus stamp
          if (delta > 0 && !c.refPaid && u && u.refBy){
            c.refPaid = true; bonus = CONFIG.card.inviteBonus;
            c.stamps = Math.min(size, c.stamps + bonus);
            var r = all[u.refBy] = all[u.refBy] || {stamps:0}; r.stamps = Math.min(size, (r.stamps||0) + bonus); r.invited = (r.invited||0) + 1;
          }
        }
        write("wanted-cards", all); return Promise.resolve({stamps:c.stamps, bonus:bonus});
      }
    };
    return {auth:auth, api:api};
  }
  function byWhen(a,b){ return (a.date+a.time) < (b.date+b.time) ? -1 : 1; }

  /* ================= FIREBASE (Auth + Firestore) ================= */
  function firebase(){
    // bundled locally (vendor/firebase.mjs) so it also loads where third-party CDNs are blocked
    var src = (document.currentScript && document.currentScript.src) || "store.js";
    var ready = import(new URL("vendor/firebase.mjs", src).href).then(function(M){
      var app = M.initializeApp(FIREBASE), A = M, F = M;
      var a = A.getAuth(app), db = F.getFirestore(app);
      A.onAuthStateChanged(a, function(u){
        if (!u) return emit(null);
        F.getDoc(F.doc(db,"users",u.uid)).then(function(s){
          var p = s.exists() ? s.data() : {};
          emit({uid:u.uid, email:u.email, name:p.name||u.displayName||"", phone:p.phone||"", admin:isAdminEmail(u.email), notify:notif(p.notify)});
        }).catch(function(){ emit({uid:u.uid, email:u.email, name:u.displayName||"", phone:"", admin:isAdminEmail(u.email), notify:notif()}); });
      });
      return {A:A, F:F, a:a, db:db};
    });
    function map(e){ var c = (e && e.code)||"";
      if (/wrong-password|user-not-found|invalid-credential|invalid-email/.test(c)) return err("bad-login");
      if (/email-already-in-use/.test(c)) return err("email-used");
      if (/weak-password/.test(c)) return err("weak-password");
      if (/popup-closed|cancelled-popup/.test(c)) return err("cancelled");
      return e; }
    var auth = {
      google: true,
      signIn: function(email,pw){ return ready.then(function(f){ return f.A.signInWithEmailAndPassword(f.a, email.trim(), pw); }).catch(function(e){ throw map(e); }); },
      signUp: function(d){ return ready.then(function(f){
        return f.A.createUserWithEmailAndPassword(f.a, d.email.trim(), d.password).then(function(c){
          var p = {name:d.name, phone:d.phone, email:c.user.email, notify:{remind:true, news:!!d.news}}; if (d.ref && d.ref!==c.user.uid) p.refBy = String(d.ref).slice(0,64);
          return f.F.setDoc(f.F.doc(f.db,"users",c.user.uid), p)
            .then(function(){ emit({uid:c.user.uid, email:c.user.email, name:d.name, phone:d.phone, admin:isAdminEmail(c.user.email), notify:notif(p.notify)}); });
        }); }).catch(function(e){ throw map(e); }); },
      signInGoogle: function(ref){ return ready.then(function(f){ return f.A.signInWithPopup(f.a, new f.A.GoogleAuthProvider()).then(function(c){
        // first Google sign-in: create the profile and remember who invited them
        var r = f.F.doc(f.db,"users",c.user.uid);
        return f.F.getDoc(r).then(function(s){ if (s.exists()) return;
          var p = {name:c.user.displayName||"", phone:"", email:c.user.email, notify:{remind:true, news:false}}; if (ref && ref!==c.user.uid) p.refBy = String(ref).slice(0,64);
          return f.F.setDoc(r, p); });
      }); }).catch(function(e){ throw map(e); }); },
      signOut: function(){ return ready.then(function(f){ return f.A.signOut(f.a); }); },
      saveProfile: function(p){ return ready.then(function(f){
        var d = {email:current.email}; if (p.name!=null) d.name = p.name; if (p.phone!=null) d.phone = p.phone; if (p.notify) d.notify = notif(p.notify);
        return f.F.setDoc(f.F.doc(f.db,"users",current.uid), d, {merge:true})
          .then(function(){ emit(Object.assign({}, current, d)); }); }); }
    };
    // slots/{date_time}: public, no personal data. bookings/{date_time}: private (owner + admin).
    var api = {
      busy: function(from,to){ return ready.then(function(f){
        var q = f.F.query(f.F.collection(f.db,"slots"), f.F.where("date",">=",from), f.F.where("date","<=",to));
        return f.F.getDocs(q).then(function(s){ var o = {}; s.forEach(function(d){ var x = d.data(); (o[x.date] = o[x.date]||[]).push(x.time); }); return o; });
      }); },
      add: function(b){ return ready.then(function(f){
        var adm = current && current.admin;
        if (!adm && OFF[b.date] != null) return {ok:false,error:"off"};
        if (!adm && SETTINGS.accountOnly && !current) return {ok:false,error:"account"};
        var id = b.date+"_"+b.time, uid = b.forOther ? (b.uid||"") : (current ? current.uid : "");
        var batch = f.F.writeBatch(f.db);
        batch.set(f.F.doc(f.db,"slots",id), {date:b.date, time:b.time, uid:uid});
        batch.set(f.F.doc(f.db,"bookings",id), {date:b.date, time:b.time, name:b.name, phone:b.phone, src:b.src||"сайт", uid:uid, remind:+b.remind||0, at:f.F.serverTimestamp()});
        return batch.commit().then(function(){ return {ok:true,id:id}; })
          .catch(function(e){ if (!/permission-denied|already-exists/.test(e.code||"")) throw e;
            // denied: either the slot was just taken, or the rules refused (blocked number, day off, account-only)
            return f.F.getDoc(f.F.doc(f.db,"slots",id)).then(function(s){ return {ok:false, error: s.exists() ? "taken" : "refused"}; }, function(){ return {ok:false,error:"refused"}; });
          });
      }); },
      mine: function(){ if (!current) return Promise.resolve([]); return ready.then(function(f){
        var q = f.F.query(f.F.collection(f.db,"bookings"), f.F.where("uid","==",current.uid), f.F.where("date",">=",key(new Date())));
        return f.F.getDocs(q).then(function(s){ var l = []; s.forEach(function(d){ var x = d.data(); x.id = d.id; l.push(x); }); return l.sort(byWhen); });
      }); },
      list: function(from,to){ return ready.then(function(f){
        var q = f.F.query(f.F.collection(f.db,"bookings"), f.F.where("date",">=",from), f.F.where("date","<=",to));
        return f.F.getDocs(q).then(function(s){ var l = []; s.forEach(function(d){ var x = d.data(); x.id = d.id; l.push(x); }); return l.sort(byWhen); });
      }); },
      cancel: function(id){ return ready.then(function(f){
        var batch = f.F.writeBatch(f.db);
        batch.delete(f.F.doc(f.db,"bookings",id)); batch.delete(f.F.doc(f.db,"slots",id));
        return batch.commit().then(function(){ return {ok:true}; });
      }); },
      offDays: function(){ return ready.then(function(f){
        return f.F.getDocs(f.F.collection(f.db,"off")).then(function(s){ var o = {}; s.forEach(function(d){ o[d.id] = d.data().note||""; }); OFF = o; return o; });
      }); },
      setOff: function(dates, on, note){ return ready.then(function(f){
        var batch = f.F.writeBatch(f.db);
        dates.forEach(function(d){ var r = f.F.doc(f.db,"off",d); if (on) batch.set(r, {note:note||""}); else batch.delete(r); });
        return batch.commit().then(function(){ dates.forEach(function(d){ if (on) OFF[d] = note||""; else delete OFF[d]; }); return OFF; });
      }); },
      settings: function(){ return ready.then(function(f){
        return f.F.getDoc(f.F.doc(f.db,"settings","main")).then(function(s){ SETTINGS = Object.assign({accountOnly:false}, s.exists() ? s.data() : {}); return SETTINGS; });
      }); },
      setSettings: function(p){ return ready.then(function(f){
        var n = Object.assign({}, SETTINGS, p); return f.F.setDoc(f.F.doc(f.db,"settings","main"), {accountOnly:!!n.accountOnly, music:String(n.music||"").slice(0,300)}).then(function(){ SETTINGS = n; return n; });
      }); },
      blocked: function(){ return ready.then(function(f){
        return f.F.getDocs(f.F.collection(f.db,"blocked")).then(function(s){ var seen = {}, out = [];
          s.forEach(function(d){ var k = pkey(d.id); if (seen[k]) return; seen[k] = 1; out.push({key:k, name:d.data().name||"", at:d.data().at||""}); }); return out; });
      }); },
      // a number is blocked under both spellings (0888… and 359888…) so the rules can match what was typed
      block: function(phone, name, on){ return ready.then(function(f){
        var batch = f.F.writeBatch(f.db);
        pkeys(phone).forEach(function(k){ var r = f.F.doc(f.db,"blocked",k); if (on) batch.set(r, {name:name||"", at:new Date().toISOString()}); else batch.delete(r); });
        return batch.commit().then(function(){ return {ok:true}; });
      }); },
      clients: function(){ return ready.then(function(f){
        return Promise.all([f.F.getDocs(f.F.collection(f.db,"users")), f.F.getDocs(f.F.collection(f.db,"cards"))]).then(function(r){
          var c = {}; r[1].forEach(function(d){ c[d.id] = d.data(); }); var out = [];
          r[0].forEach(function(d){ var u = d.data(); if (isAdminEmail(u.email)) return;
            out.push({uid:d.id, name:u.name||"", phone:u.phone||"", email:u.email||"", notify:notif(u.notify), stamps:(c[d.id]||{}).stamps||0}); });
          return out;
        });
      }); },
      // cards/{uid}: stamps, only the admin writes; the owner can read their own
      card: function(uid){ uid = uid || (current && current.uid); if (!uid) return Promise.resolve(null); return ready.then(function(f){
        return Promise.all([f.F.getDoc(f.F.doc(f.db,"cards",uid)), f.F.getDoc(f.F.doc(f.db,"users",uid))]).then(function(r){
          var c = r[0].exists() ? r[0].data() : {}, u = r[1].exists() ? r[1].data() : {};
          return {stamps:c.stamps||0, rounds:c.rounds||0, refBy:u.refBy||"", invited:c.invited||0};
        });
      }); },
      stamp: function(uid, delta){ return ready.then(function(f){
        var size = CONFIG.card.size, cref = f.F.doc(f.db,"cards",uid);
        return Promise.all([f.F.getDoc(cref), f.F.getDoc(f.F.doc(f.db,"users",uid))]).then(function(r){
          var c = r[0].exists() ? r[0].data() : {stamps:0}, u = r[1].exists() ? r[1].data() : {}, bonus = 0, batch = f.F.writeBatch(f.db);
          if (delta === "reset"){ c.stamps = 0; c.rounds = (c.rounds||0)+1; }
          else c.stamps = Math.max(0, Math.min(size, (c.stamps||0) + delta));
          var next = function(){ batch.set(cref, c); return batch.commit().then(function(){ return {stamps:c.stamps, bonus:bonus}; }); };
          if (delta !== "reset" && delta > 0 && !c.refPaid && u.refBy){
            c.refPaid = true; bonus = CONFIG.card.inviteBonus; c.stamps = Math.min(size, c.stamps + bonus);
            var rref = f.F.doc(f.db,"cards",u.refBy);
            return f.F.getDoc(rref).then(function(s){ var x = s.exists() ? s.data() : {stamps:0};
              x.stamps = Math.min(size, (x.stamps||0) + bonus); x.invited = (x.invited||0) + 1; batch.set(rref, x); return next(); });
          }
          return next();
        });
      }); }
    };
    return {auth:auth, api:api};
  }

  if (!FIREBASE) CONFIG.loyalty = true;
  var impl = FIREBASE ? firebase() : demo();
  window.WantedStore = {
    demo: !FIREBASE,
    config: CONFIG,
    key: key, parse: parse, pad: pad, slotsFor: slotsFor, pkey: pkey,
    off: function(){ return OFF; }, settingsNow: function(){ return SETTINGS; },
    auth: impl.auth,
    api: impl.api,
    user: function(){ return current; },
    onUser: function(cb){ listeners.push(cb); cb(current); }
  };
})();
