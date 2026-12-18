"use strict";
(() => {
 const root=document.getElementById("vf-support-widget");
 if(!root)return;
 const panel=root.querySelector(".vf-support-panel"),toggle=root.querySelector(".vf-support-toggle");
 const messages=root.querySelector(".vf-support-messages"),form=root.querySelector("form"),input=root.querySelector("textarea"),status=root.querySelector(".vf-support-status"),human=root.querySelector(".vf-support-human");
 // The chat stays open on this browser (even after logging out) until the customer ends it.
 const TOKEN_KEY="vf-support-token",OPEN_KEY="vf-support-open";
 const store={get:k=>{try{return localStorage.getItem(k);}catch{return null;}},set:(k,v)=>{try{v==null?localStorage.removeItem(k):localStorage.setItem(k,v);}catch{}}};
 let busy=false,guestMode=false,hasConversation=false,lastSignature="";
 const end=document.createElement("button");
 end.type="button";end.className="vf-support-human vf-support-end";end.textContent="End chat";end.hidden=true;
 human.after(end);
 // Customers can also reach support on WhatsApp.
 const WHATSAPP_NUMBER="2347010984750";
 const wa=document.createElement("a");
 wa.className="vf-support-human vf-support-whatsapp";
 wa.href="https://wa.me/"+WHATSAPP_NUMBER+"?text="+encodeURIComponent("Hi VerifyFlow, I need help with ");
 wa.target="_blank";wa.rel="noopener noreferrer";
 wa.textContent="💬 Chat with us on WhatsApp";
 for(const [k,v] of [["display","block"],["text-align","center"],["text-decoration","none"],["background","#25D366"],["border-color","#25D366"],["color","#fff"]])wa.style.setProperty(k,v,"important");
 human.after(wa);
 const label=role=>role==="admin"?"VerifyFlow support":role==="customer"?"":"AI assistant";
 const add=(role,text)=>{const el=document.createElement("div");el.className="vf-support-message "+(role==="customer"?"customer":"assistant")+(role==="admin"?" admin":"");if(label(role)){const b=document.createElement("b");b.textContent=label(role);b.style.display="block";b.style.fontSize="11px";el.append(b);}el.append(document.createTextNode(text));messages.append(el);messages.scrollTop=messages.scrollHeight;};
 const greet=()=>add("assistant","Hi! I'm VerifyFlow's AI assistant. Ask me about codes that haven't arrived, refunds, wallet top-ups, rentals, proxies, Social Media Boosters or your orders. Tap Talk to customer support any time to reach a person.");
 const request=async(url,options={})=>{const token=store.get(TOKEN_KEY);const r=await fetch(url,{credentials:"same-origin",cache:"no-store",...options,headers:{"Content-Type":"application/json",Accept:"application/json",...(token?{"X-Support-Token":token}:{}),...(options.headers||{})}});const d=await r.json().catch(()=>({}));if(d&&d.supportToken)store.set(TOKEN_KEY,d.supportToken);if(!r.ok||!d.ok){const error=new Error(d.error||"Support is temporarily unavailable.");error.signInUrl=d.signInUrl||null;throw error;}return d;};
 const showSignInPrompt=()=>{
  status.replaceChildren(document.createTextNode("To chat with a human support agent, "));
  const link=document.createElement("a");link.href="/account";link.textContent="sign in or create an account";
  status.append(link,document.createTextNode("."));
 };
 async function load(){
  try{
   const d=await request("/api/support/chat");
   guestMode=Boolean(d.guest)&&!d.linkedToAccount;
   hasConversation=Boolean(d.conversation);
   end.hidden=!hasConversation;
   const signature=JSON.stringify((d.messages||[]).map(m=>m.id))+String(d.conversation?.status||"");
   if(signature===lastSignature)return;
   lastSignature=signature;
   messages.replaceChildren();
   if(!d.conversation){
    greet();
    status.textContent=guestMode?"Instant help is available without signing in. Sign in to request a human reply.":"AI assistant is ready.";
    return;
   }
   d.messages.forEach(m=>add(m.sender_role,m.message));
   status.textContent=d.conversation.status==="human"?"You're chatting with our support team. This chat stays open until you end it.":"AI assistant is ready.";
  }catch(e){status.textContent=e.message;}
 }
 async function send(message,handoff=false){
  if(busy)return;
  busy=true;form.querySelector("button[type=submit]").disabled=true;
  try{
   const d=await request("/api/support/chat",{method:"POST",body:JSON.stringify({message,handoff})});
   input.value="";
   lastSignature="";
   await load();
   if(d.signInUrl)showSignInPrompt();
  }catch(e){
   status.textContent=e.message;
   if(e.signInUrl)showSignInPrompt();
  }finally{busy=false;form.querySelector("button[type=submit]").disabled=false;}
 }
 const setOpen=open=>{panel.hidden=!open;toggle.setAttribute("aria-expanded",String(open));store.set(OPEN_KEY,open?"1":null);if(open){lastSignature="";load();}};
 toggle.addEventListener("click",()=>setOpen(panel.hidden));
 setInterval(()=>{if(!panel.hidden&&!busy)load();},10000);
 form.addEventListener("submit",e=>{e.preventDefault();const value=input.value.trim();if(value)send(value);});
 human.addEventListener("click",()=>{if(guestMode&&!hasConversation){showSignInPrompt();return;}send("Please connect me to a human customer support agent.",true);});
 end.addEventListener("click",async()=>{
  if(!window.confirm("End this chat? Your conversation will be closed."))return;
  try{await request("/api/support/chat",{method:"POST",body:JSON.stringify({action:"end"})});}catch(e){status.textContent=e.message;return;}
  store.set(TOKEN_KEY,null);hasConversation=false;end.hidden=true;lastSignature="";messages.replaceChildren();greet();
  status.textContent="Chat ended. Send a message any time to start a new one.";
 });
 // Reopen the chat on every page while a conversation is in progress.
 if(store.get(OPEN_KEY)==="1")setOpen(true);
})();
