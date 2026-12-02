/* ---------- environment, state, database ---------- */
// On this computer or the home network the app talks to the private local copy
// of Firebase (demo- project). It can never reach the real data from there.
const LOCAL = /^(localhost$|127\.|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.|.*\.local$)/.test(location.hostname);

const firebaseConfig = LOCAL ?
  { apiKey: 'demo-key', projectId: 'demo-golf', authDomain: 'demo-golf.firebaseapp.com' } :
  {
    apiKey: "AIzaSyC1y2xdbl6GPq3nNhufw0H9t699hDNPDk0",
    authDomain: "golf-bet-tracker-cba58.firebaseapp.com",
    projectId: "golf-bet-tracker-cba58",
    storageBucket: "golf-bet-tracker-cba58.firebasestorage.app",
    messagingSenderId: "121614929120",
    appId: "1:121614929120:web:6091ed1ea8fb52c9885485"
  };
const FUNCTIONS_BASE = LOCAL ?
  `http://${location.hostname}:5001/demo-golf/us-central1` :
  'https://us-central1-golf-bet-tracker-cba58.cloudfunctions.net';
// The photo reader needs the paid Gemini key, which only the deployed function
// has, so the local copy keeps using that one.
const PARSE_SCORECARD_URL = 'https://us-central1-golf-bet-tracker-cba58.cloudfunctions.net/parseScorecard';

let db = null, auth = null;
let me = null;           // signed-in Firebase user
let profile = null;      // {displayName, scorecardName}
let isAppAdmin = false;
let groups = [];
let currentGroupId = null;
let groupData = {};      // gid -> {players, events, rounds, shared}
let personalRounds = [];
let ownRounds = [];      // every round this person started
let memberEvents = [];   // events this person belongs to directly
let eventRounds = {};    // eid -> rounds filed in that event
let eventListeners = {};
let courses = [];        // {id, name, city, state, par, strokeIndex, tees, createdBy}
let players = [];        // current group's players
let rounds = [];         // current group's team rounds (not removed), newest first
let route = { view: 'home', params: {} };
let listeners = [];
let groupListeners = {};
let renderTimer = null;

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-'+Date.now()+'-'+Math.random().toString(36).slice(2));
function setStatus(msg){ document.getElementById('statusLine').textContent = msg; }
// Local calendar date, not UTC, so an evening round is not dated tomorrow.
function todayStr(){ const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset()*60000).toISOString().slice(0,10); }
function store(key, value){ try{ if(value===undefined) return localStorage.getItem(key); localStorage.setItem(key, value); }catch(e){ return null; } }

function init(){
  try{
    firebase.initializeApp(firebaseConfig);
    db = firebase.firestore();
    auth = firebase.auth();
    if(LOCAL){
      db.useEmulator(location.hostname, 8080);
      auth.useEmulator(`http://${location.hostname}:9099`, {disableWarnings:true});
      document.getElementById('testBadge').style.display = 'inline-block';
    }
  }catch(e){ setStatus('Storage unavailable'); return; }
  setStatus('Loading…');
  auth.onAuthStateChanged(user=>{
    stopListening();
    me = user;
    if(user) startListening();
    else { setStatus(''); render(); }
  });
}

function stopListening(){
  listeners.forEach(off=>off());
  Object.values(groupListeners).forEach(offs=>offs.forEach(off=>off()));
  Object.values(eventListeners).forEach(off=>off());
  listeners = []; groupListeners = {}; eventListeners = {};
  ownRounds = []; memberEvents = []; eventRounds = {};
  profile = null; isAppAdmin = false; groups = []; groupData = {}; personalRounds = []; courses = [];
  players = []; rounds = []; currentGroupId = null;
  route = { view:'home', params:{} };
  Object.keys(window).filter(k=>k.startsWith('__')).forEach(k=>{ delete window[k]; });
}

function scheduleRender(){
  if(renderTimer) return;
  renderTimer = setTimeout(()=>{ renderTimer = null; render(); }, 30);
}

const docsOf = snap => (snap.docs||[]).filter(d=>d.exists).map(d=>({id:d.id, ...d.data()}));
const byDateDesc = (a,b)=> (b.date||'').localeCompare(a.date||'');

function listen(query, apply, options){
  return query.onSnapshot(options||{}, snap=>{ apply(snap); setStatus('Synced'); scheduleRender(); },
    err=>{ console.warn(err); setStatus('Sync error — reload to retry'); });
}
// Events also report whether the server has them yet: their rounds cannot be asked for before that.
const eventDocs = snap => (snap.docs||[]).filter(d=>d.exists).map(d=>({id:d.id, ...d.data(), pending:d.metadata.hasPendingWrites}));
const WITH_PENDING = {includeMetadataChanges:true};

function startListening(){
  const id = me.uid;
  listeners.push(listen(db.collection('users').doc(id), s=>{ profile = s.exists ? s.data() : null; }));
  listeners.push(listen(db.collection('admins').doc(id), s=>{ isAppAdmin = s.exists; }));
  listeners.push(listen(db.collection('courses'), s=>{ courses = docsOf(s); }));
  listeners.push(listen(db.collection('rounds').where('ownerId','==',id), s=>{
    ownRounds = docsOf(s).sort(byDateDesc);
    personalRounds = ownRounds.filter(r=>r.type==='personal');
  }));
  listeners.push(listen(db.collection('events').where('memberUids','array-contains',id), s=>{ memberEvents = eventDocs(s); watchEvents(); }, WITH_PENDING));
  listeners.push(listen(db.collection('groups').where('memberIds','array-contains',id), s=>{
    groups = docsOf(s).sort((a,b)=>a.name.localeCompare(b.name));
    const ids = new Set(groups.map(g=>g.id));
    Object.keys(groupListeners).forEach(gid=>{
      if(!ids.has(gid)){ groupListeners[gid].forEach(off=>off()); delete groupListeners[gid]; delete groupData[gid]; }
    });
    watchEvents();
    groups.forEach(g=>{ if(!groupListeners[g.id]) watchGroup(g.id); });
    const saved = currentGroupId || store('golf.group');
    currentGroupId = ids.has(saved) ? saved : (groups[0] ? groups[0].id : null);
  }));
}

function watchGroup(gid){
  const data = groupData[gid] = { players:[], events:[], rounds:[], shared:[] };
  const ref = db.collection('groups').doc(gid);
  groupListeners[gid] = [
    listen(ref.collection('players'), s=>{ data.players = docsOf(s); }),
    listen(db.collection('events').where('groupId','==',gid), s=>{ data.events = eventDocs(s); watchEvents(); }, WITH_PENDING),
    listen(db.collection('rounds').where('groupId','==',gid), s=>{ data.rounds = docsOf(s).sort(byDateDesc); }),
    listen(db.collection('rounds').where('sharedGroupId','==',gid), s=>{ data.shared = docsOf(s).sort(byDateDesc); })
  ];
}

// Every event this person can see: their own and their groups', newest first.
function allEvents(){
  const seen = new Map();
  Object.values(groupData).forEach(d=>d.events.forEach(e=>seen.set(e.id, e)));
  memberEvents.forEach(e=>seen.set(e.id, e));
  return [...seen.values()].sort((a,b)=>(b.start||'').localeCompare(a.start||''));
}
function eventById(id){ return id ? allEvents().find(e=>e.id===id) || null : null; }

// Keep one rounds listener per visible event.
function watchEvents(){
  if(!me) return;
  const ids = new Set(allEvents().map(e=>e.id));
  Object.keys(eventListeners).forEach(eid=>{
    if(!ids.has(eid)){ eventListeners[eid](); delete eventListeners[eid]; delete eventRounds[eid]; }
  });
  ids.forEach(eid=>{
    if(eventListeners[eid] || eventById(eid).pending) return;
    eventListeners[eid] = listen(db.collection('rounds').where('eventId','==',eid), s=>{ eventRounds[eid] = docsOf(s); });
  });
}

function playersOfEvent(event){
  return Object.entries((event && event.players) || {}).map(([id,p])=>({id, ...p}));
}
// Everyone who could be in a round: its group, its event, and anyone already saved on it.
function playerPool(gid, event, round){
  const seen = new Map();
  const add = p=>{ if(p.id && !seen.has(p.id)) seen.set(p.id, p); };
  ((gid && groupData[gid] && groupData[gid].players) || []).forEach(add);
  playersOfEvent(event).forEach(add);
  ((round && round.roundPlayers) || []).forEach(add);
  return [...seen.values()];
}
const ROUND_VIEWS = ['live','score','edit-round','player-round','round-summary','team-results'];

// Called at the top of every render. Round screens see that round's players;
// everything else sees the chosen group.
function refreshDerived(){
  const data = currentGroupId && groupData[currentGroupId];
  players = data ? data.players : [];
  rounds = data ? data.rounds.filter(r=>!r.deletedAt) : [];
  if(ROUND_VIEWS.includes(route.view)){
    const id = route.view==='edit-round' ? window.__newRoundState && window.__newRoundState.editingId : route.params.id;
    const round = id ? findRound(id) : null;
    if(round) players = playerPool(round.groupId, eventById(round.eventId), round);
  }
}

// This person's player id within a round.
function myPidIn(round){
  const g = round.groupId ? groupOf(round.groupId) : null;
  if(g && g.playerOf && g.playerOf[me.uid]) return g.playerOf[me.uid];
  const e = eventById(round.eventId);
  return (e && e.playerOf && e.playerOf[me.uid]) || me.uid;
}
function isEventManager(event){
  return !!event && (isAppAdmin || event.ownerId===me.uid || !!(event.groupId && isGroupAdmin(event.groupId)));
}
// Who can remove or fully edit a team round.
function isRoundAdmin(round){
  if(isAppAdmin) return true;
  if(round.groupId) return isGroupAdmin(round.groupId);
  const e = eventById(round.eventId);
  return round.ownerId===me.uid || !!(e && e.ownerId===me.uid);
}

function currentGroup(){ return groups.find(g=>g.id===currentGroupId) || null; }
function groupOf(gid){ return groups.find(g=>g.id===gid) || null; }
function isGroupAdmin(gid){ const g = groupOf(gid || currentGroupId); return isAppAdmin || !!(g && g.adminIds.includes(me.uid)); }
function myPlayerId(gid){ const g = groupOf(gid || currentGroupId); return g && g.playerOf ? g.playerOf[me.uid] : null; }
function switchGroup(gid){
  currentGroupId = gid;
  store('golf.group', gid);
  ['__teamsState','__teamResultsState','__historyExpanded','__newRoundState','__startState','__eventState'].forEach(k=>{ delete window[k]; });
  go(['home','group','history','stats','events','courses','profile'].includes(route.view) ? route.view : 'home');
}
function myName(){ return (profile && profile.displayName) || (me && me.displayName) || 'Me'; }

function allRounds(){
  const seen = new Map();
  ownRounds.forEach(r=>seen.set(r.id, r));
  Object.values(eventRounds).forEach(list=>list.forEach(r=>seen.set(r.id, r)));
  Object.values(groupData).forEach(d=>{ d.rounds.forEach(r=>seen.set(r.id, r)); d.shared.forEach(r=>seen.set(r.id, r)); });
  return [...seen.values()];
}
function findRound(id){ return allRounds().find(r=>r.id===id) || null; }
// Live rounds this person can open: their own and those of their groups and events.
function liveRounds(){
  const mine = new Set(groups.map(g=>g.id));
  return allRounds().filter(r=>r.complete===false && !r.deletedAt &&
    (r.ownerId===me.uid || (r.type==='team' && (mine.has(r.groupId) || !!eventById(r.eventId))))).sort(byDateDesc);
}
function myTeamRounds(){
  return allRounds().filter(r=>r.type==='team' && !r.deletedAt && (r.playerIds||[]).includes(myPidIn(r)));
}
function finishedRounds(){ return rounds.filter(r=>r.complete!==false); }
function sharedRounds(){ const d = currentGroupId && groupData[currentGroupId]; return d ? d.shared.filter(r=>r.complete!==false) : []; }

function teamResultsOf(round){ return round.locked && round.results ? round.results.team : computeTeamResults(round); }
function betsOf(round, res){
  if(round.locked && round.results) return round.results.bets;
  return res && res.status==='ok' && moneyOf(round).potOn ? computeBets(round, res) : null;
}
function dotsOf(round){ return round.locked && round.results ? round.results.dots : computeDots(round); }

/* ---------- writes ---------- */
async function guarded(work, message){
  try{ await work(); return true; }
  catch(e){ console.warn(e); setStatus(e && e.code==='permission-denied' ? 'You do not have permission to do that' : (message||'Could not save — try again')); return false; }
}
const roundRef = id => db.collection('rounds').doc(id);
const groupRef = gid => db.collection('groups').doc(gid || currentGroupId);
function createRound(id, data){ return guarded(()=>roundRef(id).set(data)); }
// Field-level updates so two people adding scores cannot clobber each other.
function updateRoundFields(id, fields){ return guarded(()=>roundRef(id).update(fields)); }
function deleteRoundDoc(id){ return guarded(()=>roundRef(id).delete(), 'Could not remove — try again'); }
function saveCourse(id, data){ return guarded(()=>db.collection('courses').doc(id).set(data)); }
function deleteCourseDoc(id){ return guarded(()=>db.collection('courses').doc(id).delete(), 'Could not remove — try again'); }

async function idToken(){ return me ? me.getIdToken() : ''; }
async function api(action, body){
  const resp = await fetch(FUNCTIONS_BASE+'/api', {
    method:'POST',
    headers:{'Content-Type':'application/json', Authorization:'Bearer '+await idToken()},
    body: JSON.stringify({action, ...(body||{})})
  });
  const json = await resp.json().catch(()=>({}));
  if(!resp.ok) throw new Error(json.error || 'Something went wrong. Please try again.');
  return json;
}
async function parseHeaders(){
  const headers = {'Content-Type':'application/json'};
  if(!LOCAL) headers.Authorization = 'Bearer '+await idToken();
  return headers;
}

/* ---------- shared bits of UI ---------- */
function errorText(msg){ return msg ? el('div',{style:'color:var(--danger);font-weight:600;font-size:13.5px;margin:8px 0;'}, msg) : null; }
function okText(msg){ return msg ? el('div',{style:'color:var(--fairway);font-weight:600;font-size:13.5px;margin:8px 0;'}, msg) : null; }
function field(label, input){ return el('div',{class:'field'},[el('label',{},label), input]); }
// A text input that keeps its value in state, so a background sync cannot wipe it.
function boundInput(state, key, attrs){
  const input = el('input',{type:'text', id:'in-'+key, ...(attrs||{})});
  input.value = state[key] || '';
  input.addEventListener('input', ()=>{ state[key] = input.value; });
  return input;
}
function selectOf(options, value, onChange, attrs){
  const sel = el('select', attrs||{});
  options.forEach(([v,label])=>{ const o = el('option',{value:v}, label); if(String(v)===String(value)) o.selected = true; sel.appendChild(o); });
  sel.addEventListener('change', ()=>onChange(sel.value));
  return sel;
}
function checkRow(label, checked, onChange, disabled){
  const cb = el('input',{type:'checkbox', style:'width:auto;margin:0;', disabled: !!disabled});
  cb.checked = checked;
  cb.addEventListener('change', ()=>onChange(cb.checked));
  return el('label',{style:'display:flex;align-items:center;gap:8px;font-size:14px;padding:6px 0;cursor:pointer;'},[cb, el('span',{},label)]);
}
function formState(key, initial){ if(!window[key]) window[key] = initial(); return window[key]; }
