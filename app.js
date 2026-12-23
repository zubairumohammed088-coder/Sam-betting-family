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
