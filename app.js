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
 try{const response=await fetch("/api/members/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});const result=await response.json();if(!response.ok)throw new Error(result.error||"Sign in failed");sessionStorage.setItem(memberTokenKey,result.token);setMemberSession(result.member);showMemberMessage(loginMessage,"Welcome back!");}
 catch(error){showMemberMessage(loginMessage,error.message,true);}
});
registerForm.addEventListener("submit",async event=>{
 event.preventDefault();showMemberMessage(registerMessage,"Creating your account...");
 const data=Object.fromEntries(new FormData(registerForm).entries());
 try{const response=await fetch("/api/members/register",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});const result=await response.json();if(!response.ok)throw new Error(result.error||"Registration failed");showMemberMessage(registerMessage,result.message);registerForm.reset();}
 catch(error){showMemberMessage(registerMessage,error.message,true);}
});
document.querySelector("#member-logout").addEventListener("click",()=>{sessionStorage.removeItem(memberTokenKey);memberSession.hidden=true;loginForm.hidden=false;registerForm.hidden=false;showMemberMessage(loginMessage,"You have signed out.");});
async function memberActivity(){const token=sessionStorage.getItem(memberTokenKey);if(!token)return;try{const response=await fetch("/api/members/activity",{method:"POST",headers:{Authorization:"Bearer "+token}});if(response.status===401){sessionStorage.removeItem(memberTokenKey);memberSession.hidden=true;loginForm.hidden=false;registerForm.hidden=false;}}catch{}}
if(sessionStorage.getItem(memberTokenKey)){fetch("/api/members/me",{headers:{Authorization:"Bearer "+sessionStorage.getItem(memberTokenKey)}}).then(r=>r.ok?r.json():Promise.reject()).then(member=>{setMemberSession(member);memberActivity();}).catch(()=>sessionStorage.removeItem(memberTokenKey));}
setInterval(memberActivity,60000);

const sportTabs=document.querySelectorAll(".sport-tab");sportTabs.forEach(tab=>tab.addEventListener("click",()=>{sportTabs.forEach(t=>t.classList.remove("active"));tab.classList.add("active");}));
const viewTabs=document.querySelectorAll(".view-tab");viewTabs.forEach(tab=>tab.addEventListener("click",()=>{viewTabs.forEach(t=>t.classList.remove("active"));tab.classList.add("active");const games=tab.dataset.view==="games";document.querySelector("#score-games").hidden=!games;document.querySelector("#score-leagues").hidden=games;}));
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
function isLiveFixture(f){const status=String(fixtureValue(f,"matchStatus","status","match_status")).toLowerCase();return ["live","1h","2h","ht","extra time","penalties","first_half","second_half","in_play"].some(v=>status.includes(v))||String(fixtureValue(f,"matchPeriod")).match(/FIRST_HALF|SECOND_HALF|EXTRA_TIME|PENALTIES/);}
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
async function loadFixtures(){
 scoreNotice.querySelector("b").textContent="Loading football fixtures…";
 scoreNotice.querySelector("span").textContent="Fetching the selected date.";
 try{const response=await fetch("/api/scores/fixtures?date="+scoreDateInput());const result=await response.json();if(!response.ok)throw new Error(result.error||"Could not load fixtures.");loadedFixtures=Array.isArray(result.data)?result.data:[];scoreNotice.querySelector("b").textContent=result.cached?"Football fixtures":"Football data connected";scoreNotice.querySelector("span").textContent=result.cached?"Showing recently cached fixtures to protect the free API request allowance.":"Scores and fixtures are supplied by GOAL API. Data refresh is limited to protect the free plan.";renderFixtures();}
 catch(error){scoreNotice.querySelector("b").textContent="Football data unavailable";scoreNotice.querySelector("span").textContent=error.message;scoreList.innerHTML='<div class="score-empty"><h3>Could not load matches</h3><p>Please try again later.</p></div>';}
}

async function loadLiveFixtures(){
 scoreNotice.querySelector("b").textContent="Loading live matches…";
 scoreNotice.querySelector("span").textContent="Checking matches currently in play.";
 try{const response=await fetch("/api/scores/live");const result=await response.json();if(!response.ok)throw new Error(result.error||"Could not load live matches.");loadedFixtures=Array.isArray(result.data)?result.data:[];scoreNotice.querySelector("b").textContent="Live football scores";scoreNotice.querySelector("span").textContent=loadedFixtures.length? "Live scores supplied by GOAL API." : "No football matches are live right now.";renderFixtures();}
 catch(error){scoreNotice.querySelector("b").textContent="Live scores unavailable";scoreNotice.querySelector("span").textContent=error.message;scoreList.innerHTML='<div class="score-empty"><h3>Could not load live scores</h3><p>Please try again later.</p></div>';}
}

document.querySelector("#date-prev").addEventListener("click",()=>{scoreDay.setDate(scoreDay.getDate()-1);updateScoreDate();loadFixtures();});
document.querySelector("#date-next").addEventListener("click",()=>{scoreDay.setDate(scoreDay.getDate()+1);updateScoreDate();loadFixtures();});
document.querySelector("#live-filter").addEventListener("click",()=>{if(document.querySelector("#live-filter").getAttribute("aria-pressed")==="true")loadLiveFixtures();else loadFixtures();});
document.querySelector("#hide-finished").addEventListener("change",renderFixtures);
document.querySelector("#only-favourites").addEventListener("change",renderFixtures);
loadFixtures();
setInterval(()=>{if(document.visibilityState==="visible")loadFixtures();},15*60*1000);

const matchOverlay=document.querySelector("#match-detail-overlay");
const matchContent=document.querySelector("#match-detail-content");
const matchScore=document.querySelector("#match-detail-score");
let currentMatchData=null;
let activeMatchTab="events";
function prettyKey(key){return String(key).replace(/([A-Z])/g," $1").replace(/[_-]/g," ").replace(/\\b\\w/g,c=>c.toUpperCase());}
function matchValue(obj,...keys){return fixtureValue(obj,...keys);}
function renderMatchNode(value){
 if(value===null||value===undefined||value==="")return '<span class="match-muted">Not available</span>';
 if(Array.isArray(value)){if(!value.length)return '<p class="match-muted">No data published yet.</p>';return '<div class="match-data-list">'+value.map(item=>'<article class="match-data-card">'+renderMatchNode(item)+'</article>').join("")+'</div>';}
 if(typeof value==="object"){const entries=Object.entries(value).filter(([k,v])=>!["id","apiId","fixtureId","playerId","teamId"].includes(k)&&v!==null&&v!==""&&typeof v!=="object");const nested=Object.entries(value).filter(([k,v])=>v&&typeof v==="object");return '<div class="match-data-grid">'+entries.map(([k,v])=>'<div class="match-data-field"><small>'+escapeScore(prettyKey(k))+'</small><b>'+escapeScore(v)+'</b></div>').join("")+nested.map(([k,v])=>'<section class="match-nested"><h4>'+escapeScore(prettyKey(k))+'</h4>'+renderMatchNode(v)+'</section>').join("")+'</div>';}
 return '<span>'+escapeScore(value)+'</span>';
}
function showMatchTab(tab){
 activeMatchTab=tab;document.querySelectorAll("[data-match-tab]").forEach(b=>b.classList.toggle("active",b.dataset.matchTab===tab));
 if(!currentMatchData)return;
 const d=currentMatchData;
 const sections={events:["Match timeline",d.events],lineups:["Starting lineups & substitutes",d.lineups],statistics:["Match statistics",d.statistics],cards:["Cards and substitutions",{cards:d.cards,substitutions:d.substitutions}]};
 const [title,data]=sections[tab];matchContent.innerHTML='<h3>'+title+'</h3>'+renderMatchNode(data);
}
async function openMatchDetails(id){
 if(!id)return;matchOverlay.hidden=false;document.body.classList.add("match-modal-open");matchScore.innerHTML="<p>Loading match details…</p>";matchContent.innerHTML="<p>Loading lineups, events and statistics…</p>";currentMatchData=null;
 try{const response=await fetch("/api/scores/match/"+encodeURIComponent(id));const result=await response.json();if(!response.ok)throw new Error(result.error||"Match details unavailable.");currentMatchData=result.data;const f=result.data.fixture||{};const home=matchValue(f,"homeTeamName","homeTeam.name")||"Home";const away=matchValue(f,"awayTeamName","awayTeam.name")||"Away";const hs=matchValue(f,"homeTeamScore","homeScore")??"–";const as=matchValue(f,"awayTeamScore","awayScore")??"–";const status=matchValue(f,"matchMinute","matchStatus","matchPeriod")||"Match details";matchScore.innerHTML='<small>'+escapeScore(matchValue(f,"leagueName","league.name")||"FOOTBALL")+'</small><h2 id="match-detail-title">'+escapeScore(home)+' <strong>'+escapeScore(hs)+' - '+escapeScore(as)+'</strong> '+escapeScore(away)+'</h2><p>'+escapeScore(status)+'</p>';showMatchTab(activeMatchTab);}
 catch(error){matchScore.innerHTML='<h2>Match details</h2><p>'+escapeScore(error.message)+'</p>';matchContent.innerHTML='<p>Try again shortly. Some competitions may not publish lineups or statistics.</p>';}
}
scoreList.addEventListener("click",event=>{if(event.target.closest("[data-fav]"))return;const row=event.target.closest("[data-match-id]");if(row)openMatchDetails(row.dataset.matchId);});
scoreList.addEventListener("keydown",event=>{if((event.key==="Enter"||event.key===" ")&&event.target.matches("[data-match-id]")){event.preventDefault();openMatchDetails(event.target.dataset.matchId);}});
document.querySelectorAll("[data-match-tab]").forEach(button=>button.addEventListener("click",()=>showMatchTab(button.dataset.matchTab)));
function closeMatchDetails(){matchOverlay.hidden=true;document.body.classList.remove("match-modal-open");}
document.querySelector("#match-detail-close").addEventListener("click",closeMatchDetails);document.querySelector("#match-detail-back").addEventListener("click",closeMatchDetails);matchOverlay.addEventListener("click",e=>{if(e.target===matchOverlay)closeMatchDetails();});
