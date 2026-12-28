const API_BASE="https://sam-betting-family-app.onrender.com";
const menuButton=document.querySelector(".menu-toggle");const nav=document.querySelector(".nav");menuButton.addEventListener("click",()=>{const open=nav.classList.toggle("open");menuButton.setAttribute("aria-expanded",String(open));});document.querySelectorAll(".nav a").forEach(link=>link.addEventListener("click",()=>{nav.classList.remove("open");menuButton.setAttribute("aria-expanded","false");}));document.querySelector("#year").textContent=new Date().getFullYear();
const loginForm=document.querySelector("#member-login-form");
const registerForm=document.querySelector("#member-register-form");
const loginMessage=document.querySelector("#member-login-message");
const registerMessage=document.querySelector("#member-register-message");
const memberSession=document.querySelector("#member-session");
const memberTokenKey="sbf_member_token";
function showMemberMessage(node,message,isError=false){node.textContent=message;node.classList.toggle("error",isError);}
function setMemberSession(member){memberSession.hidden=false;document.querySelector("#member-welcome").textContent="Signed in as "+(member.email||member.phone);loginForm.hidden=true;registerForm.hidden=true;}
loginForm.addEventListener("submit",async event=>{
 event.preventDefault();showMemberMessage(loginMessage,"Signing in...");
 const data=Object.fromEntries(new FormData(loginForm).entries());
 try{const response=await fetch(API_BASE+"/api/members/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});const result=await response.json();if(!response.ok)throw new Error(result.error||"Sign in failed");sessionStorage.setItem(memberTokenKey,result.token);setMemberSession(result.member);showMemberMessage(loginMessage,"Welcome back!");}
 catch(error){showMemberMessage(loginMessage,error.message,true);}
});
registerForm.addEventListener("submit",async event=>{
 event.preventDefault();showMemberMessage(registerMessage,"Creating your account...");
 const data=Object.fromEntries(new FormData(registerForm).entries());
 try{const response=await fetch(API_BASE+"/api/members/register",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});const result=await response.json();if(!response.ok)throw new Error(result.error||"Registration failed");showMemberMessage(registerMessage,result.message);registerForm.reset();}
 catch(error){showMemberMessage(registerMessage,error.message,true);}
});
document.querySelector("#member-logout").addEventListener("click",()=>{sessionStorage.removeItem(memberTokenKey);memberSession.hidden=true;loginForm.hidden=false;registerForm.hidden=false;showMemberMessage(loginMessage,"You have signed out.");});
async function memberActivity(){const token=sessionStorage.getItem(memberTokenKey);if(!token)return;try{const response=await fetch(API_BASE+"/api/members/activity",{method:"POST",headers:{Authorization:"Bearer "+token}});if(response.status===401){sessionStorage.removeItem(memberTokenKey);memberSession.hidden=true;loginForm.hidden=false;registerForm.hidden=false;}}catch{}}
if(sessionStorage.getItem(memberTokenKey)){fetch(API_BASE+"/api/members/me",{headers:{Authorization:"Bearer "+sessionStorage.getItem(memberTokenKey)}}).then(r=>r.ok?r.json():Promise.reject()).then(member=>{setMemberSession(member);memberActivity();}).catch(()=>sessionStorage.removeItem(memberTokenKey));}
setInterval(memberActivity,60000);

const sportTabs=document.querySelectorAll(".sport-tab");sportTabs.forEach(tab=>tab.addEventListener("click",()=>{sportTabs.forEach(t=>t.classList.remove("active"));tab.classList.add("active");}));
const viewTabs=document.querySelectorAll(".view-tab");
viewTabs.forEach(tab=>tab.addEventListener("click",()=>{
 viewTabs.forEach(t=>t.classList.remove("active"));tab.classList.add("active");
 const games=tab.dataset.view==="games";
 document.querySelector("#score-games").hidden=!games;
 document.querySelector("#score-leagues").hidden=games;
 if(!games)loadLeagues();
}));
document.querySelector("#score-filter").addEventListener("click",()=>{const panel=document.querySelector("#score-filter-panel");panel.hidden=!panel.hidden;});
document.querySelector("#live-filter").addEventListener("click",event=>{const b=event.currentTarget;const on=b.getAttribute("aria-pressed")!=="true";b.setAttribute("aria-pressed",String(on));b.classList.toggle("active",on);});
let scoreDay=new Date();function updateScoreDate(){const now=new Date();document.querySelector("#score-date").textContent=scoreDay.toDateString()===now.toDateString()?"Today":scoreDay.toLocaleDateString(undefined,{weekday:"short",day:"numeric",month:"short"});}
updateScoreDate();

const scoreDateInput=()=>{const y=scoreDay.getFullYear();const m=String(scoreDay.getMonth()+1).padStart(2,"0");const d=String(scoreDay.getDate()).padStart(2,"0");return y+"-"+m+"-"+d;};
const scoreList=document.querySelector("#score-games");
const scoreNotice=document.querySelector("#score-notice");
const favouriteIds=new Set();
let loadedFixtures=[];
function fixtureValue(item,...keys){for(const key of keys){const value=key.split(".").reduce((o,k)=>o&&o[k],item);if(value!==undefined&&value!==null&&value!=="")return value;}return "";}
function isLiveFixture(f){
 const normalise=v=>String(v??"").toUpperCase().replace(/[\\s-]/g,"_");
 const status=normalise(fixtureValue(f,"matchStatus","status","match_status","status.short","status.code"));
 const period=normalise(fixtureValue(f,"matchPeriod","match_period","period"));
 const liveCodes=["LIVE","IN_PLAY","INPLAY","IN_PROGRESS","FIRST_HALF","SECOND_HALF","HALF_TIME","HT","1H","2H","EXTRA_TIME","ET","PENALTIES","PENALTY_SHOOTOUT","P"];
 return liveCodes.includes(status)||liveCodes.includes(period)||status.includes("LIVE")||status.includes("IN_PROGRESS")||period.includes("FIRST_HALF")||period.includes("SECOND_HALF")||period.includes("EXTRA_TIME")||period.includes("PENALT");
}
function renderFixtures(){
 const liveOnly=document.querySelector("#live-filter").getAttribute("aria-pressed")==="true";
 const favOnly=document.querySelector("#only-favourites").checked;
 const hideFinished=document.querySelector("#hide-finished").checked;
 let rows=loadedFixtures.filter(f=>!liveOnly||isLiveFixture(f)).filter(f=>!favOnly||favouriteIds.has(String(f.id||f.fixtureId))).filter(f=>!hideFinished||!["finished","ft","full_time"].includes(String(fixtureValue(f,"matchStatus","status")).toLowerCase()));
 if(!rows.length){scoreList.innerHTML='<div class="score-empty"><div class="score-empty-icon">⚽</div><h3>No matches to show</h3><p>There are no fixtures matching these filters for this date.</p></div>';return;}
 const groups=new Map();
 rows.forEach(f=>{const league=fixtureValue(f,"leagueName","league.name","league","competitionName")||"Other matches";if(!groups.has(league))groups.set(league,[]);groups.get(league).push(f);});
 scoreList.innerHTML=[...groups.entries()].map(([league,items])=>'<section class="score-league"><div class="score-league-heading"><b>'+escapeScore(league)+'</b><span>'+items.length+' matches</span></div>'+items.map(f=>{
 const id=String(f.id||f.fixtureId||"");const home=fixtureValue(f,"homeTeamName","homeTeam.name","home_team.name","home");const away=fixtureValue(f,"awayTeamName","awayTeam.name","away_team.name","away");const hs=fixtureValue(f,"homeTeamScore","homeScore","homeScore","goals.home","score.home");const as=fixtureValue(f,"awayTeamScore","awayScore","awayScore","goals.away","score.away");const status=fixtureValue(f,"matchStatus","status","matchMinute","matchElapsed")||"Scheduled";const live=isLiveFixture(f);const kickoff=fixtureValue(f,"kickoffUtc","matchTime","kickoffTime");const homeLogo=fixtureValue(f,"homeTeamLogo","homeTeam.logo","homeLogo");const awayLogo=fixtureValue(f,"awayTeamLogo","awayTeam.logo","awayLogo");
 return '<article class="score-match score-match-open" data-match-id="'+escapeAttr(id)+'" role="button" tabindex="0" aria-label="Open match details"><div class="score-match-time '+(live?'is-live':'')+'">'+escapeScore(live?(fixtureValue(f,"matchMinute","matchElapsed")||status):(kickoff||status))+'</div><div class="score-teams"><div class="score-team">'+(homeLogo?'<img src="'+escapeAttr(homeLogo)+'" alt="">':'<i>⚽</i>')+'<span>'+escapeScore(home||"Home team")+'</span></div><div class="score-team">'+(awayLogo?'<img src="'+escapeAttr(awayLogo)+'" alt="">':'<i>⚽</i>')+'<span>'+escapeScore(away||"Away team")+'</span></div></div><div class="score-numbers"><b>'+(hs!==""?escapeScore(hs):"–")+'</b><b>'+(as!==""?escapeScore(as):"–")+'</b></div><button class="score-fav '+(favouriteIds.has(id)?'selected':'')+'" data-fav="'+escapeAttr(id)+'" aria-label="Favourite match">☆</button></article>';
 }).join("")+'</section>').join("");
 scoreList.querySelectorAll("[data-fav]").forEach(button=>button.addEventListener("click",()=>{const id=button.dataset.fav;if(favouriteIds.has(id))favouriteIds.delete(id);else favouriteIds.add(id);renderFixtures();}));
}
function escapeScore(value){return String(value).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function escapeAttr(value){return escapeScore(value);}

let leagueRows=[];
let selectedLeague=null;
let selectedLeagueSection="fixtures";
const leagueListNode=document.querySelector("#league-list");
const leagueDetailNode=document.querySelector("#league-detail");
const leagueSearchNode=document.querySelector("#league-search");
function leagueArray(value){
 if(Array.isArray(value))return value;
 if(value&&typeof value==="object"){
  for(const key of ["leagues","countries","fixtures","results","standings","data","items","rows"])if(Array.isArray(value[key]))return value[key];
  return Object.values(value).filter(v=>v&&typeof v==="object");
 }
 return [];
}
function leagueName(item){return fixtureValue(item,"name","leagueName","league.name","title","competitionName")||"Competition";}
function leagueCountry(item){return fixtureValue(item,"countryName","country.name","country","country_name")||"International";}
function leagueId(item){return String(fixtureValue(item,"id","leagueId","league_id")||"");}
function renderLeagueList(){
 const query=String(leagueSearchNode?.value||"").trim().toLowerCase();
 const filtered=leagueRows.filter(l=>(leagueName(l)+" "+leagueCountry(l)).toLowerCase().includes(query));
 document.querySelector("#league-count").textContent=filtered.length;
 if(!filtered.length){leagueListNode.innerHTML='<div class="league-loading">No competitions match your search.</div>';return;}
 const groups=new Map();
 filtered.forEach(l=>{const c=leagueCountry(l);if(!groups.has(c))groups.set(c,[]);groups.get(c).push(l);});
 leagueListNode.innerHTML=[...groups.entries()].map(([country,items])=>'<section class="league-country-group"><h4>'+escapeScore(country)+'</h4>'+items.map(l=>{
  const id=leagueId(l);const active=selectedLeague&&leagueId(selectedLeague)===id;
  return '<button class="league-choice '+(active?'active':'')+'" data-league-id="'+escapeAttr(id)+'" '+(!id?'disabled':'')+'><span class="league-choice-icon">🏆</span><span><b>'+escapeScore(leagueName(l))+'</b><small>'+escapeScore(country)+'</small></span><i>›</i></button>';
 }).join("")+'</section>').join("");
 leagueListNode.querySelectorAll("[data-league-id]").forEach(button=>button.addEventListener("click",()=>selectLeague(button.dataset.leagueId)));
}
function selectLeague(id){
 selectedLeague=leagueRows.find(l=>leagueId(l)===String(id))||null;
 if(!selectedLeague)return;
 selectedLeagueSection="fixtures";renderLeagueList();loadLeagueSection();
}
function leagueSectionTabs(){
 return '<div class="league-detail-tabs">'+["fixtures","results","standings"].map(s=>'<button data-league-section="'+s+'" class="'+(selectedLeagueSection===s?'active':'')+'">'+(s==="standings"?"TABLE":s.toUpperCase())+'</button>').join("")+'</div>';
}
function renderLeagueFixtures(rows){
 if(!rows.length)return '<div class="league-empty-state">No fixtures are available for this competition right now.</div>';
 return '<div class="league-fixture-list">'+rows.map(f=>{
  const home=fixtureValue(f,"homeTeamName","homeTeam.name","home_team.name","home.name","home")||"Home";
  const away=fixtureValue(f,"awayTeamName","awayTeam.name","away_team.name","away.name","away")||"Away";
  const hs=fixtureValue(f,"homeTeamScore","homeScore","score.home","goals.home");
  const as=fixtureValue(f,"awayTeamScore","awayScore","score.away","goals.away");
  const status=fixtureValue(f,"matchStatus","status","kickoffUtc","matchTime")||"Scheduled";
  const id=fixtureValue(f,"id","fixtureId");
  return '<article class="league-fixture-row" '+(id?'data-league-match="'+escapeAttr(id)+'"':'')+'><div class="league-fixture-status">'+escapeScore(status)+'</div><div class="league-fixture-teams"><b>'+escapeScore(home)+'</b><b>'+escapeScore(away)+'</b></div><div class="league-fixture-score"><b>'+(hs!==""?escapeScore(hs):"–")+'</b><b>'+(as!==""?escapeScore(as):"–")+'</b></div></article>';
 }).join("")+'</div>';
}
function renderLeagueStandings(rows){
 if(!rows.length)return '<div class="league-empty-state">The provider has not supplied a table for this competition.</div>';
 const first=rows[0]||{};
 const keys=Object.keys(first);
 const preferred=["position","rank","teamName","team","played","matchesPlayed","won","drawn","lost","points","goalsFor","goalsAgainst","goalDifference"];
 const cols=preferred.filter(k=>keys.includes(k));
 const finalCols=cols.length?cols:keys.filter(k=>typeof first[k]!=="object").slice(0,8);
 return '<div class="league-table-scroll"><table class="league-table"><thead><tr>'+finalCols.map(k=>'<th>'+escapeScore(k.replace(/([A-Z])/g," $1"))+'</th>').join("")+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+finalCols.map(k=>'<td>'+escapeScore(typeof r[k]==="object"?(r[k]?.name||"—"):(r[k]??"—"))+'</td>').join("")+'</tr>').join("")+'</tbody></table></div>';
}
async function loadLeagueSection(){
 if(!selectedLeague)return;
 const id=leagueId(selectedLeague);
 leagueDetailNode.innerHTML='<div class="league-loading large">Loading '+selectedLeagueSection+'…</div>';
 try{
  const response=await fetch(API_BASE+"/api/scores/league/"+encodeURIComponent(id)+"/"+selectedLeagueSection);
  const result=await response.json();if(!response.ok)throw new Error(result.error||"Could not load league data.");
  const rows=leagueArray(result.data);
  const body=selectedLeagueSection==="standings"?renderLeagueStandings(rows):renderLeagueFixtures(rows);
  leagueDetailNode.innerHTML='<div class="league-detail-heading"><div><small>'+escapeScore(leagueCountry(selectedLeague))+'</small><h3>'+escapeScore(leagueName(selectedLeague))+'</h3></div><span>🏆</span></div>'+leagueSectionTabs()+body+'<p class="league-data-note">Competition data supplied by Sportmonks'+(result.cached?' · cached':'')+'. Some competitions may not publish every data type.</p>';
  leagueDetailNode.querySelectorAll("[data-league-section]").forEach(button=>button.addEventListener("click",()=>{selectedLeagueSection=button.dataset.leagueSection;loadLeagueSection();}));
 }catch(error){
  leagueDetailNode.innerHTML='<div class="league-detail-heading"><div><small>'+escapeScore(leagueCountry(selectedLeague))+'</small><h3>'+escapeScore(leagueName(selectedLeague))+'</h3></div></div>'+leagueSectionTabs()+'<div class="league-empty-state">'+escapeScore(error.message)+'</div>';
  leagueDetailNode.querySelectorAll("[data-league-section]").forEach(button=>button.addEventListener("click",()=>{selectedLeagueSection=button.dataset.leagueSection;loadLeagueSection();}));
 }
}
async function loadLeagues(){
 if(leagueRows.length){renderLeagueList();return;}
 leagueListNode.innerHTML='<div class="league-loading">Loading competitions…</div>';
 try{
  const response=await fetch(API_BASE+"/api/scores/leagues");const result=await response.json();if(!response.ok)throw new Error(result.error||"Could not load competitions.");
  leagueRows=leagueArray(result.data);
  leagueRows.sort((a,b)=>leagueCountry(a).localeCompare(leagueCountry(b))||leagueName(a).localeCompare(leagueName(b)));
  renderLeagueList();
  if(!leagueRows.length)leagueListNode.innerHTML='<div class="league-loading">No leagues were returned by the football data provider.</div>';
 }catch(error){leagueListNode.innerHTML='<div class="league-loading">'+escapeScore(error.message)+'</div>';}
}
leagueSearchNode?.addEventListener("input",renderLeagueList);

async function loadFixtures(){
 scoreNotice.querySelector("b").textContent="Loading football fixtures…";
 scoreNotice.querySelector("span").textContent="Fetching the selected date.";
 try{const response=await fetch(API_BASE+"/api/scores/fixtures?date="+scoreDateInput());const result=await response.json();if(!response.ok)throw new Error(result.error||"Could not load fixtures.");loadedFixtures=Array.isArray(result.data)?result.data:[];scoreNotice.querySelector("b").textContent=result.cached?"Football fixtures":"Football data connected";scoreNotice.querySelector("span").textContent=result.cached?"Showing recently cached fixtures to protect the free API request allowance.":"Scores and fixtures are supplied by Sportmonks. Data refresh is limited to protect the API request allowance.";renderFixtures();}
 catch(error){scoreNotice.querySelector("b").textContent="Football data unavailable";scoreNotice.querySelector("span").textContent=error.message;scoreList.innerHTML='<div class="score-empty"><h3>Could not load matches</h3><p>Please try again later.</p></div>';}
}

async function loadLiveFixtures(){
 scoreNotice.querySelector("b").textContent="Loading live matches…";
 scoreNotice.querySelector("span").textContent="Checking matches currently in play.";
 try{const response=await fetch(API_BASE+"/api/scores/live");const result=await response.json();if(!response.ok)throw new Error(result.error||"Could not load live matches.");loadedFixtures=Array.isArray(result.data)?result.data:[];scoreNotice.querySelector("b").textContent="Live football scores";scoreNotice.querySelector("span").textContent=loadedFixtures.length? "Live scores supplied by Sportmonks." : "No football matches are live right now.";renderFixtures();}
 catch(error){scoreNotice.querySelector("b").textContent="Live scores unavailable";scoreNotice.querySelector("span").textContent=error.message;scoreList.innerHTML='<div class="score-empty"><h3>Could not load live scores</h3><p>Please try again later.</p></div>';}
}

document.querySelector("#date-prev").addEventListener("click",()=>{scoreDay.setDate(scoreDay.getDate()-1);updateScoreDate();loadFixtures();});
document.querySelector("#date-next").addEventListener("click",()=>{scoreDay.setDate(scoreDay.getDate()+1);updateScoreDate();loadFixtures();});
document.querySelector("#live-filter").addEventListener("click",()=>{if(document.querySelector("#live-filter").getAttribute("aria-pressed")==="true")loadLiveFixtures();else loadFixtures();});
document.querySelector("#hide-finished").addEventListener("change",renderFixtures);
document.querySelector("#only-favourites").addEventListener("change",renderFixtures);
loadFixtures();
setInterval(()=>{
 if(document.visibilityState!=="visible")return;
 if(document.querySelector("#live-filter").getAttribute("aria-pressed")==="true")loadLiveFixtures();
 else loadFixtures();
},2*60*1000);

const matchOverlay=document.querySelector("#match-detail-overlay");
const matchContent=document.querySelector("#match-detail-content");
const matchScore=document.querySelector("#match-detail-score");
let currentMatchData=null;
let activeMatchTab="events";

function firstValue(obj,keys){for(const k of keys){const v=k.split(".").reduce((o,p)=>o&&o[p],obj);if(v!==undefined&&v!==null&&v!=="")return v;}return null;}
function asArray(value){if(Array.isArray(value))return value;if(value&&typeof value==="object")return Object.values(value);return [];}
function getTeams(f){return {home:firstValue(f,["homeTeamName","homeTeam.name","home_team.name","home.name"])||"Home",away:firstValue(f,["awayTeamName","awayTeam.name","away_team.name","away.name"])||"Away"};}


function asArray(value){return Array.isArray(value)?value:[];}
function unwrapRows(value){
 if(Array.isArray(value))return value;
 if(!value||typeof value!=="object")return [];
 for(const k of ["events","items","cards","substitutions","startingLineups","data"])if(Array.isArray(value[k]))return value[k];
 return [];
}


function matchStatRows(value){
 const source=value?.data||value;
 const match=source?.match||source?.statistics?.match||source?.stats?.match||source;
 const full=match?.fullTime||match?.full_time||match?.total||match?.statistics||[];
 const toRows=input=>{
  if(Array.isArray(input))return input;
  if(input&&typeof input==="object")return Object.entries(input).map(([type,v])=>v&&typeof v==="object"?{type,...v}:{type,home:v,away:null});
  return [];
 };
 const allowed=new Set([
  "ball possession","possession","total shots","shots on target","shots off target","blocked shots",
  "big chances","shots inside box","shots outside box","hit woodwork","corner kicks","corners",
  "offsides","fouls","yellow cards","red cards","goalkeeper saves","saves","total passes",
  "accurate passes","pass accuracy","key passes","crosses","tackles","interceptions",
  "clearances","duels won","aerial duels won"
 ]);
 return toRows(full).map(r=>({
  label:r.type||r.name||r.label||r.statistic||"",
  home:r.home??r.homeValue??r.value?.home??r.team1??null,
  away:r.away??r.awayValue??r.value?.away??r.team2??null
 })).filter(r=>{
  const key=String(r.label).toLowerCase().replace(/[_-]/g," ").trim();
  return allowed.has(key)&&(r.home!==null||r.away!==null);
 });
}
function renderStats(value){
 const rows=matchStatRows(value);
 if(!rows.length)return '<div class="match-empty-state"><b>Match statistics are not available for this fixture.</b><p>The provider has not supplied supported match statistics. We will not fill missing values with false 0–0 figures.</p></div>';
 const sections=[
  {title:"Possession",keys:["ball possession","possession"]},
  {title:"Attacking",keys:["total shots","shots on target","shots off target","blocked shots","big chances","shots inside box","shots outside box","hit woodwork"]},
  {title:"Passing",keys:["total passes","accurate passes","pass accuracy","key passes","crosses"]},
  {title:"Set pieces & discipline",keys:["corner kicks","corners","offsides","fouls","yellow cards","red cards"]},
  {title:"Defending",keys:["goalkeeper saves","saves","tackles","interceptions","clearances","duels won","aerial duels won"]}
 ];
 const norm=s=>String(s||"").toLowerCase().replace(/[_-]/g," ").trim();
 const renderRow=r=>{
  const numeric=v=>{const n=parseFloat(String(v??"").replace("%",""));return Number.isFinite(n)?Math.max(0,n):0;};
  const h=numeric(r.home),a=numeric(r.away),sum=h+a||1;
  const hp=Math.max(0,Math.min(100,h/sum*100)),ap=Math.max(0,Math.min(100,a/sum*100));
  return '<div class="stat-row"><div class="stat-values"><b>'+escapeScore(r.home??"—")+'</b><span>'+escapeScore(r.label)+'</span><b>'+escapeScore(r.away??"—")+'</b></div><div class="stat-bars"><i style="width:'+hp+'%"></i><i style="width:'+ap+'%"></i></div></div>';
 };
 let html='<section class="professional-stats"><h3>Match statistics</h3><p class="stats-team-labels">Home <span>VS</span> Away</p>';
 for(const section of sections){
  const matched=rows.filter(r=>section.keys.includes(norm(r.label)));
  if(matched.length)html+='<section class="stat-group"><h4>'+section.title+'</h4>'+matched.map(renderRow).join("")+'</section>';
 }
 return html+'</section>';
}
function commentaryRows(value){
 if(Array.isArray(value))return value;
 if(!value||typeof value!=="object")return [];
 for(const key of ["commentary","items","incidents","updates","events","data","timeline"])if(Array.isArray(value[key]))return value[key];
 if(typeof value.text==="string"||typeof value.commentary==="string"||typeof value.message==="string")return [value];
 return [];
}
function renderEvents(value, commentary){
 const events=unwrapRows(value?.events||value?.data||value);
 const notes=commentaryRows(commentary?.commentary||commentary?.data||commentary);
 const combined=[
  ...events.map(e=>({...e,_kind:"event"})),
  ...notes.map(n=>({...n,_kind:"commentary"}))
 ];
 if(!combined.length)return '<div class="match-empty-state">No commentary has been supplied for this match yet. Match updates will appear here when the provider publishes them.</div>';
 const minuteOf=e=>firstValue(e,["time","minute","eventMinute","matchMinute","elapsed","time.elapsed","elapsedMinute"])??"";
 const orderMinute=v=>{const n=parseInt(String(v).replace(/[^0-9]/g,""),10);return Number.isFinite(n)?n:9999;};
 combined.sort((a,b)=>orderMinute(minuteOf(a))-orderMinute(minuteOf(b)));
 return '<section class="commentary-feed">'+combined.map(e=>{
  const rawType=String(firstValue(e,["type","eventType","detail","kind","incidentType"])||"").toLowerCase();
  const homeScorer=firstValue(e,["homeScorer","home.scorer","homePlayer","homeFault"]);
  const awayScorer=firstValue(e,["awayScorer","away.scorer","awayPlayer","awayFault"]);
  const scorer=firstValue(e,["playerName","lineupPlayer","player.name","player","scorer.name","name"])||homeScorer||awayScorer||"";
  const assist=firstValue(e,["homeAssist","awayAssist","assistName","assist.name","assist","secondaryPlayer"]);
  const text=firstValue(e,["commentary","text","message","description","content","body","summary"]);
  const isGoal=rawType.includes("goal")||!!homeScorer||!!awayScorer;
  const isCard=rawType.includes("card")||rawType.includes("yellow")||rawType.includes("red");
  const isSub=rawType.includes("substitution")||rawType.includes("sub");
  const icon=isGoal?"⚽":isCard?(rawType.includes("red")?"🟥":"🟨"):isSub?"🔄":e._kind==="commentary"?"💬":"•";
  const title=isGoal?"GOAL":isCard?(rawType.includes("red")?"RED CARD":"YELLOW CARD"):isSub?"SUBSTITUTION":firstValue(e,["type","eventType","title","kind"])||"MATCH UPDATE";
  const detail=text||firstValue(e,["detail","comments","reason","assistText"])||"";
  const minute=minuteOf(e)||"—";
  const team=firstValue(e,["teamName","team.name","team","side"])|| (homeScorer?"Home":awayScorer?"Away":"");
  return '<article class="commentary-item '+(isGoal?"is-goal":"")+'"><time>'+escapeScore(minute)+(String(minute).includes("'")?"":"'")+'</time><div class="commentary-icon">'+icon+'</div><div class="commentary-copy"><b>'+escapeScore(title)+'</b>'+(scorer?'<strong>'+escapeScore(scorer)+'</strong>':"")+(assist?'<span>Assist: '+escapeScore(assist)+'</span>':"")+(team?'<small>'+escapeScore(team)+'</small>':"")+(detail?'<p>'+escapeScore(detail)+'</p>':"")+'</div></article>';
 }).join("")+'</section>';
}


function renderLineups(value,fixture){
 const root=value?.data||value||{};
 const homeName=firstValue(fixture||{},["homeTeamName","homeTeam.name"])||"Home";
 const awayName=firstValue(fixture||{},["awayTeamName","awayTeam.name"])||"Away";
 const homeId=String(firstValue(fixture||{},["homeTeamId","homeTeam.id"])??"");
 const awayId=String(firstValue(fixture||{},["awayTeamId","awayTeam.id"])??"");
 const home=root.home||root.homeTeam||root.teams?.home||{};
 const away=root.away||root.awayTeam||root.teams?.away||{};
 const homePlayers=home.startingLineups||home.startXI||home.lineups||root.homeStartingLineups||root.homeLineups||[];
 const awayPlayers=away.startingLineups||away.startXI||away.lineups||root.awayStartingLineups||root.awayLineups||[];
 if(homePlayers.length||awayPlayers.length){
  return renderLineupTeam(homeName,root.homeFormation||home.formation||home.teamFormation,homePlayers,home.substitutes||home.bench||root.homeSubstitutes||[])+
   renderLineupTeam(awayName,root.awayFormation||away.formation||away.teamFormation,awayPlayers,away.substitutes||away.bench||root.awaySubstitutes||[]);
 }
 const starters=Array.isArray(root.startingLineups)?root.startingLineups:Array.isArray(root.startXI)?root.startXI:Array.isArray(root.lineups)?root.lineups:[];
 const bench=Array.isArray(root.substitutes)?root.substitutes:Array.isArray(root.bench)?root.bench:[];
 if(starters.length){
  const sideOf=p=>String(p.teamSide??p.side??p.homeAway??p.location??p.teamType??"").toLowerCase();
  const teamOf=p=>String(p.teamId??p.team?.id??p.teamName??p.team?.name??"");
  const homeRows=starters.filter(p=>["home","h","1","local"].includes(sideOf(p))||(homeId&&teamOf(p)===homeId));
  const awayRows=starters.filter(p=>["away","a","2","visitor"].includes(sideOf(p))||(awayId&&teamOf(p)===awayId));
  const homeBench=bench.filter(p=>["home","h","1","local"].includes(sideOf(p))||(homeId&&teamOf(p)===homeId));
  const awayBench=bench.filter(p=>["away","a","2","visitor"].includes(sideOf(p))||(awayId&&teamOf(p)===awayId));
  if(homeRows.length||awayRows.length){
   return renderLineupTeam(homeName,root.homeFormation,homeRows,homeBench)+renderLineupTeam(awayName,root.awayFormation,awayRows,awayBench);
  }
  const ids=[...new Set(starters.map(teamOf).filter(Boolean))];
  if(ids.length===2){
   const first=starters.filter(p=>teamOf(p)===ids[0]),second=starters.filter(p=>teamOf(p)===ids[1]);
   const firstIsHome=homeId?ids[0]===homeId:true;
   return firstIsHome
    ?renderLineupTeam(homeName,root.homeFormation,first,bench.filter(p=>teamOf(p)===ids[0]))+renderLineupTeam(awayName,root.awayFormation,second,bench.filter(p=>teamOf(p)===ids[1]))
    :renderLineupTeam(homeName,root.homeFormation,second,bench.filter(p=>teamOf(p)===ids[1]))+renderLineupTeam(awayName,root.awayFormation,first,bench.filter(p=>teamOf(p)===ids[0]));
  }
 }
 return '<div class="match-empty-state"><b>Confirmed lineups are not available for this match.</b><p>Sportmonks has not supplied two identifiable team sheets for this fixture yet. We will not guess the players or split one team across both sides.</p></div>';
}
function renderLineupTeam(name,formation,starters,subs){
 starters=Array.isArray(starters)?starters:[];subs=Array.isArray(subs)?subs:[];
 if(!starters.length)return '<section class="lineup-team"><header><b>'+escapeScore(name)+'</b><span>Lineup not published</span></header><div class="match-empty-state">Starting XI not available yet.</div></section>';
 const sorted=[...starters].sort((a,b)=>Number(a.lineupPosition||99)-Number(b.lineupPosition||99));
 const digits=String(formation||"").split("-").map(Number).filter(Number.isFinite);
 let bands=[];
 if(digits.length&&digits.reduce((x,y)=>x+y,0)===sorted.length-1){bands=[[sorted[0]]];let offset=1;for(const count of digits){bands.push(sorted.slice(offset,offset+count));offset+=count;}}
 else{const groups=new Map();sorted.forEach(p=>{const pos=String(p.playerPosition||"Other").toLowerCase();if(!groups.has(pos))groups.set(pos,[]);groups.get(pos).push(p);});const rank=pos=>pos.includes("goal")?0:pos.includes("defen")?1:pos.includes("mid")?2:pos.includes("forward")||pos.includes("attack")?3:4;bands=[...groups.entries()].sort((a,b)=>rank(a[0])-rank(b[0])).map(x=>x[1]);}
 return '<section class="lineup-team"><header><b>'+escapeScore(name)+'</b><span>'+escapeScore(formation||"Starting XI")+'</span></header><div class="lineup-pitch"><div class="pitch-half"></div><div class="pitch-circle"></div><div class="pitch-formation">'+bands.map(row=>'<div class="pitch-row">'+row.map(p=>'<div class="pitch-player">'+(p.playerImage?'<img src="'+escapeAttr(p.playerImage)+'" alt="">':'<span>'+(p.lineupNumber||"•")+'</span>')+'<b>'+escapeScore(p.lineupPlayer||"Player")+'</b><small>'+(p.lineupNumber?"#"+escapeScore(p.lineupNumber)+" · ":"")+escapeScore(p.playerPosition||"")+'</small></div>').join("")+'</div>').join("")+'</div></div><h4>Substitutes ('+subs.length+')</h4><div class="sub-list">'+(subs.length?subs.map(p=>'<span>'+(p.lineupNumber?"#"+escapeScore(p.lineupNumber)+" ":"")+escapeScore(p.lineupPlayer||"Player")+'</span>').join(""):'<small>Substitutes not published</small>')+'</div></section>';
}function renderCards(value){
 const cards=unwrapRows(value?.cards||[]);const subs=unwrapRows(value?.substitutions||[]);
 return '<section class="match-event-columns"><div><h3>Cards</h3>'+(cards.length?cards.map(e=>'<p class="compact-event"><i class="'+(String(firstValue(e,["card","type","detail"])).toLowerCase().includes("red")?"red":"yellow")+'"></i>'+escapeScore(firstValue(e,["player.name","playerName","player"])||"Player")+' <small>'+escapeScore(firstValue(e,["minute","time"])??"")+'’</small></p>').join(""):'<p class="match-muted">No cards published.</p>')+'</div><div><h3>Substitutions</h3>'+(subs.length?subs.map(e=>'<p class="compact-event">↕ '+escapeScore(firstValue(e,["playerOut.name","out.name","playerOff","player.name"])||"Player")+' <small>'+escapeScore(firstValue(e,["minute","time"])??"")+'’</small></p>').join(""):'<p class="match-muted">No substitutions published.</p>')+'</div></section>';
}
function showMatchTab(tab){
 activeMatchTab=tab;document.querySelectorAll("[data-match-tab]").forEach(b=>b.classList.toggle("active",b.dataset.matchTab===tab));
 if(!currentMatchData)return;const d=currentMatchData;
 const renderers={events:()=>'<h3>Commentary & match events</h3>'+renderEvents(d.events,d.commentary),lineups:()=>'<h3>Starting XI & formation</h3>'+renderLineups(d.lineups,d.fixture),statistics:()=>renderStats(d.statistics),cards:()=>renderCards({cards:d.cards,substitutions:d.substitutions})};
 matchContent.innerHTML=(renderers[tab]||renderers.events)();
}
async function openMatchDetails(id){
 if(!id)return;matchOverlay.hidden=false;document.body.classList.add("match-modal-open");matchScore.innerHTML="<p>Loading match details…</p>";matchContent.innerHTML="<p>Loading lineups, events and statistics…</p>";currentMatchData=null;activeMatchTab="events";
 try{const response=await fetch(API_BASE+"/api/scores/match/"+encodeURIComponent(id));const result=await response.json();if(!response.ok)throw new Error(result.error||"Match details unavailable.");currentMatchData=result.data;const f=result.data.fixture||{};const t=getTeams(f);const hs=firstValue(f,["homeTeamScore","homeScore","score.home"])??"—";const as=firstValue(f,["awayTeamScore","awayScore","score.away"])??"—";const status=firstValue(f,["matchMinute","matchStatus","status","matchPeriod"])||"Match centre";const homeLogo=firstValue(f,["homeTeamLogo","homeTeam.logo","homeLogo"]);const awayLogo=firstValue(f,["awayTeamLogo","awayTeam.logo","awayLogo"]);matchScore.innerHTML='<small>'+escapeScore(firstValue(f,["leagueName","league.name","competitionName"])||"FOOTBALL")+'</small><div class="match-scoreboard"><div class="score-side">'+(homeLogo?'<img src="'+escapeAttr(homeLogo)+'" alt="">':'<i>⚽</i>')+'<b>'+escapeScore(t.home)+'</b></div><div class="score-centre"><strong>'+escapeScore(hs)+' - '+escapeScore(as)+'</strong><span>'+escapeScore(status)+'</span></div><div class="score-side">'+(awayLogo?'<img src="'+escapeAttr(awayLogo)+'" alt="">':'<i>⚽</i>')+'<b>'+escapeScore(t.away)+'</b></div></div>';showMatchTab("events");}
 catch(error){matchScore.innerHTML='<h2>Match details</h2><p>'+escapeScore(error.message)+'</p>';matchContent.innerHTML='<div class="match-empty-state">Match details could not be loaded. Please try again later.</div>';}
}
scoreList.addEventListener("click",event=>{if(event.target.closest("[data-fav]"))return;const row=event.target.closest("[data-match-id]");if(row)openMatchDetails(row.dataset.matchId);});
scoreList.addEventListener("keydown",event=>{if((event.key==="Enter"||event.key===" ")&&event.target.matches("[data-match-id]")){event.preventDefault();openMatchDetails(event.target.dataset.matchId);}});
document.querySelectorAll("[data-match-tab]").forEach(button=>button.addEventListener("click",()=>showMatchTab(button.dataset.matchTab)));
function closeMatchDetails(){matchOverlay.hidden=true;document.body.classList.remove("match-modal-open");}
document.querySelector("#match-detail-close").addEventListener("click",closeMatchDetails);document.querySelector("#match-detail-back").addEventListener("click",closeMatchDetails);matchOverlay.addEventListener("click",e=>{if(e.target===matchOverlay)closeMatchDetails();});
