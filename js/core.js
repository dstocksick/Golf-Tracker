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
let groups = [];         // groups I belong to: they only connect people
let currentGroupId = null;
let visiblePlayers = []; // every player I can see: me, my groupmates and their guests
let visibleRounds = [];  // every round I can see, newest first
let visibleEvents = [];  // every event I can see
let personalRounds = []; // my own personal rounds
let courses = [];        // {id, name, city, state, par, strokeIndex, tees, createdBy}
let players = [];        // the chosen group's people (on round screens, anyone who could be in it)
let rounds = [];         // team rounds the chosen group's people were in, newest first
let route = { view: 'home', params: {} };
let listeners = [];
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
  listeners = [];
  profile = null; isAppAdmin = false; groups = []; courses = [];
  visiblePlayers = []; visibleRounds = []; visibleEvents = []; personalRounds = [];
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

function listen(query, apply){
  return query.onSnapshot(snap=>{ apply(snap); setStatus('Synced'); scheduleRender(); },
    err=>{ console.warn(err); setStatus('Sync error — reload to retry'); });
}

function startListening(){
  const id = me.uid;
  const mine = col => db.collection(col).where('viewerIds','array-contains',id);
  listeners.push(listen(db.collection('users').doc(id), s=>{ profile = s.exists ? s.data() : null; if(profile) ensureMyPlayer(); }));
  listeners.push(listen(db.collection('admins').doc(id), s=>{ isAppAdmin = s.exists; }));
  listeners.push(listen(db.collection('courses'), s=>{ courses = docsOf(s); }));
  listeners.push(listen(mine('players'), s=>{ visiblePlayers = docsOf(s); }));
  listeners.push(listen(mine('events'), s=>{ visibleEvents = docsOf(s); }));
  listeners.push(listen(mine('rounds'), s=>{
    visibleRounds = docsOf(s).sort(byDateDesc);
    personalRounds = visibleRounds.filter(r=>r.type==='personal' && r.ownerId===id);
  }));
  listeners.push(listen(db.collection('groups').where('memberIds','array-contains',id), s=>{
    groups = docsOf(s).sort((a,b)=>a.name.localeCompare(b.name));
    const ids = new Set(groups.map(g=>g.id));
    const saved = currentGroupId || store('golf.group');
    currentGroupId = ids.has(saved) ? saved : (groups[0] ? groups[0].id : null);
  }));
}

// My own player, the one friends pick when they start a round.
async function ensureMyPlayer(){
  if(window.__myPlayerChecked) return;
  window.__myPlayerChecked = true;
  const ref = db.collection('players').doc(me.uid);
  try{
    const snap = await ref.get({source:'server'});
    if(!snap.exists) await ref.set({name:myName(), scorecardName:profile.scorecardName||'', uid:me.uid, ownerId:me.uid, claimUid:null, viewerIds:[me.uid]});
  }catch(e){ console.warn(e); window.__myPlayerChecked = false; }
}
function createGuest(id, name){
  return guarded(()=>db.collection('players').doc(id).set({name, scorecardName:'', uid:null, ownerId:me.uid, claimUid:null, viewerIds:[me.uid]}));
}
function playerDoc(id){ return visiblePlayers.find(p=>p.id===id) || null; }
// Everyone I could play with, always including me.
function friends(){
  const list = visiblePlayers.slice();
  if(!list.some(p=>p.id===me.uid)) list.push({id:me.uid, name:myName(), scorecardName:(profile && profile.scorecardName)||'', uid:me.uid, ownerId:me.uid});
  return list;
}
// The people in a group: its members and the guests they added.
function peopleOfGroup(g){
  if(!g) return friends().filter(p=>p.id===me.uid || (!p.uid && p.ownerId===me.uid));
  return friends().filter(p=>g.memberIds.includes(p.uid || p.ownerId));
}
function involves(round, g){
  const ids = new Set(g.memberIds);
  return ids.has(round.ownerId) || (round.playerIds||[]).some(pid=>ids.has(pid));
}

function allEvents(){ return visibleEvents.slice().sort((a,b)=>(b.start||'').localeCompare(a.start||'')); }
function eventById(id){ return id ? visibleEvents.find(e=>e.id===id) || null : null; }

function playersOfEvent(event){
  return Object.entries((event && event.players) || {}).map(([id,p])=>({id, ...p}));
}
// Everyone who could be in a round: my friends, its event, and anyone already saved on it.
function playerPool(event, round){
  const seen = new Map();
  const add = p=>{ if(p.id && !seen.has(p.id)) seen.set(p.id, p); };
  friends().forEach(add);
  playersOfEvent(event).forEach(add);
  ((round && round.roundPlayers) || []).forEach(add);
  return [...seen.values()];
}
const ROUND_VIEWS = ['live','score','edit-round','player-round','round-summary','team-results'];

// Called at the top of every render. Round screens see everyone who could be in
// that round; everything else sees the chosen group.
function refreshDerived(){
  if(!me){ players = []; rounds = []; return; }
  const group = currentGroup();
  players = peopleOfGroup(group);
  rounds = visibleRounds.filter(r=>r.type==='team' && !r.deletedAt &&
    (group ? involves(r, group) : (r.ownerId===me.uid || (r.playerIds||[]).includes(me.uid))));
  if(ROUND_VIEWS.includes(route.view)){
    const id = route.view==='edit-round' ? window.__newRoundState && window.__newRoundState.editingId : route.params.id;
    const round = id ? findRound(id) : null;
    if(round) players = playerPool(eventById(round.eventId), round);
  }
}

// An account holder's player id is their user id.
function myPidIn(){ return me.uid; }
function isEventManager(event){ return !!event && (isAppAdmin || event.ownerId===me.uid); }
// Who can remove or fully edit a round: whoever started it, or the app admin.
function isRoundAdmin(round){ return isAppAdmin || round.ownerId===me.uid; }
// Someone I can score for: I started it, I am in it, or I am in its event.
function inRound(round){
  const event = eventById(round.eventId);
  return round.ownerId===me.uid || (round.playerIds||[]).includes(me.uid) || !!(event && (event.memberUids||[]).includes(me.uid));
}

function currentGroup(){ return groups.find(g=>g.id===currentGroupId) || null; }
function groupOf(gid){ return groups.find(g=>g.id===gid) || null; }
function isGroupAdmin(gid){ const g = groupOf(gid || currentGroupId); return isAppAdmin || !!(g && g.adminIds.includes(me.uid)); }
function switchGroup(gid){
  currentGroupId = gid;
  store('golf.group', gid);
  ['__teamsState','__teamResultsState','__historyExpanded'].forEach(k=>{ delete window[k]; });
  go(['home','group','history','stats','events','courses','profile'].includes(route.view) ? route.view : 'home');
}
function myName(){ return (profile && profile.displayName) || (me && me.displayName) || 'Me'; }

function allRounds(){ return visibleRounds; }
function findRound(id){ return visibleRounds.find(r=>r.id===id) || null; }
function liveRounds(){ return visibleRounds.filter(r=>r.complete===false && !r.deletedAt && inRound(r)); }
function myTeamRounds(){ return visibleRounds.filter(r=>r.type==='team' && !r.deletedAt && (r.playerIds||[]).includes(me.uid)); }
function finishedRounds(){ return rounds.filter(r=>r.complete!==false); }
// Personal rounds of the chosen group's members (private ones are not visible to others).
function sharedRounds(){
  const g = currentGroup();
  return g ? visibleRounds.filter(r=>r.type==='personal' && !r.private && !r.deletedAt && r.complete!==false && g.memberIds.includes(r.ownerId)) : [];
}
// Whose score I may change: everything if I run the round, otherwise my own card
// and anyone who is not keeping their own.
function canScore(round, pid){ return isRoundAdmin(round) || pid===me.uid || !(round.ownCard||[]).includes(pid); }
// Say which cards I am keeping before writing to them.
function takeCards(round, pids){
  if(round.type!=='team' || round.complete!==false) return Promise.resolve(true);
  const fields = {};
  if(pids.includes(me.uid) && !(round.ownCard||[]).includes(me.uid)) fields.ownCard = firebase.firestore.FieldValue.arrayUnion(me.uid);
  const others = pids.filter(pid=>pid!==me.uid && !(round.ownCard||[]).includes(pid));
  if(others.length) fields['keeps.'+me.uid] = firebase.firestore.FieldValue.arrayUnion(...others);
  return Object.keys(fields).length ? updateRoundFields(round.id, fields) : Promise.resolve(true);
}
// Adding someone to a live round: I keep their card until they do.
function addToRound(round, id, name){
  return updateRoundFields(round.id, {
    playerIds: firebase.firestore.FieldValue.arrayUnion(id),
    roundPlayers: firebase.firestore.FieldValue.arrayUnion({id, name}),
    ['scores.'+id]: {holes:Array(18).fill(0), gross:0},
    ['keeps.'+me.uid]: firebase.firestore.FieldValue.arrayUnion(id)
  });
}
// Live rounds at this course on this day that I can see.
function roundsAt(courseId, date){
  return visibleRounds.filter(r=>r.type==='team' && r.complete===false && !r.deletedAt && r.date===date && courseIdOf(r)===courseId);
}
// New rounds keep my last amounts, with the money games switched off.
function newMoney(){ return {...lastMoney(), potOn:false, dotsOn:false}; }
// The money settings of my last team round.
function lastMoney(){
  const last = visibleRounds.find(r=>r.type==='team' && r.ownerId===me.uid && r.money);
  return {...DEFAULT_MONEY, ...((last && last.money) || {})};
}

function teamResultsOf(round){ return round.locked && round.results ? round.results.team : computeTeamResults(round); }
// "Team 2", or the player's name for a side in an individual round.
function sideLabel(round, side){ return side.pid ? nameOf(round, side.pid) : 'Team '+side.num; }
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
const playerRef = id => db.collection('players').doc(id);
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
// Indoor rounds are left out of the handicap. A round without the field was outdoors.
const INDOOR_LABEL = 'Played indoors (not counted for handicap)';
function checkRow(label, checked, onChange, disabled){
  const cb = el('input',{type:'checkbox', style:'width:auto;margin:0;', disabled: !!disabled});
  cb.checked = checked;
  cb.addEventListener('change', ()=>onChange(cb.checked));
  return el('label',{style:'display:flex;align-items:center;gap:8px;font-size:14px;padding:6px 0;cursor:pointer;'},[cb, el('span',{},label)]);
}
function formState(key, initial){ if(!window[key]) window[key] = initial(); return window[key]; }
