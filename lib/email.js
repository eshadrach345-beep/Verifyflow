"use strict";
const { createHash } = require("node:crypto");
function htmlEscape(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
}
function emailConfiguration() {
  const apiKey=String(process.env.RESEND_API_KEY||"").trim();
  const from=String(process.env.VERIFYFLOW_EMAIL_FROM||"").trim();
  if(!apiKey||!from){const e=new Error("Transactional email is not configured.");e.code="EMAIL_NOT_CONFIGURED";throw e;}
  const mailbox=from.includes("<")?((from.match(/<([^<>]+)>/)||[])[1]||""):from;
  if(from.length>254||!/^[^\s<>@]+@[^\s@]+\.[^\s@]+$/.test(mailbox)){const e=new Error("Invalid sender address.");e.code="EMAIL_SENDER_INVALID";throw e;}
  return {apiKey,from};
}
function publicAppUrl(){
  const value=String(process.env.PUBLIC_APP_URL||"https://www.verifyflow.live").trim();
  try{const url=new URL(value);if(url.protocol!=="https:"||url.username||url.password)throw new Error("invalid");return url.origin;}
  catch{const e=new Error("The public application URL must be a valid HTTPS origin.");e.code="EMAIL_APP_URL_INVALID";throw e;}
}
async function sendTransactionalEmail({to,subject,html,text,idempotencyKey}){
  const {apiKey,from}=emailConfiguration();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(to||""))||!subject||!html||!text||typeof idempotencyKey!=="string"||!/^[A-Za-z0-9._:-]{8,256}$/.test(idempotencyKey)){
    const e=new Error("Invalid transactional email request.");e.code="EMAIL_REQUEST_INVALID";throw e;
  }
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),12000);
  try{
    const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{
      Authorization:"Bearer "+apiKey,"Content-Type":"application/json",Accept:"application/json","Idempotency-Key":idempotencyKey
    },body:JSON.stringify({from,to:[to],subject,html,text}),signal:controller.signal});
    const payload=await response.json().catch(()=>({}));
    if(!response.ok||!payload.id){const e=new Error("The email provider did not accept the message.");e.code=response.status===401?"EMAIL_PROVIDER_AUTH_FAILED":response.status===403?"EMAIL_SENDER_NOT_AUTHORIZED":response.status===429?"EMAIL_PROVIDER_RATE_LIMITED":"EMAIL_PROVIDER_ERROR";throw e;}
    return {id:String(payload.id)};
  }finally{clearTimeout(timer);}
}
function idem(kind,token){return "verifyflow-"+kind+"-"+createHash("sha256").update(kind+":"+token).digest("hex").slice(0,48);}
// ---------------------------------------------------------------------------
// Branded email layout. Table-based with inline styles so it renders the same
// in Gmail, Outlook, Apple Mail and mobile apps. The logo is a PNG because many
// email apps do not display SVG images.
// ---------------------------------------------------------------------------
const BRAND = { ink: "#0f1111", text: "#3c4447", muted: "#6b7477", lime: "#c8f000", dark: "#131313", paper: "#eef1ea", line: "#e4e8e1" };
function renderBrandedEmail({ preheader = "", title, greeting, paragraphs = [], cta = null, details = [], note = "", secondary = null }) {
  const base = publicAppUrl();
  const p = text => '<p style="margin:0 0 14px;font-size:15px;line-height:1.65;color:' + BRAND.text + '">' + text + "</p>";
  const rows = details.filter(row => row && row.value != null && String(row.value) !== "").map(row =>
    '<tr><td style="padding:10px 14px;font-size:13px;color:' + BRAND.muted + ';border-bottom:1px solid ' + BRAND.line + ';white-space:nowrap">' + htmlEscape(row.label) +
    '</td><td align="right" style="padding:10px 14px;font-size:14px;font-weight:700;color:' + BRAND.ink + ';border-bottom:1px solid ' + BRAND.line + '">' + htmlEscape(row.value) + "</td></tr>").join("");
  const button = cta ? '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 8px"><tr><td bgcolor="' + BRAND.lime + '" style="border-radius:12px;background:' + BRAND.lime + '">' +
    '<a href="' + htmlEscape(cta.url) + '" style="display:inline-block;padding:14px 26px;font-size:15px;font-weight:800;color:' + BRAND.ink + ';text-decoration:none;border-radius:12px;font-family:Arial,Helvetica,sans-serif">' + htmlEscape(cta.label) + " &rarr;</a></td></tr></table>" : "";
  const secondaryLink = secondary ? '<p style="margin:6px 0 0;font-size:13px;color:' + BRAND.muted + '"><a href="' + htmlEscape(secondary.url) + '" style="color:#5f7400;font-weight:700;text-decoration:underline">' + htmlEscape(secondary.label) + "</a></p>" : "";
  const html = '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>' + htmlEscape(title) + "</title></head>" +
    '<body style="margin:0;padding:0;background:' + BRAND.paper + ';font-family:Arial,Helvetica,sans-serif;-webkit-text-size-adjust:100%">' +
    '<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">' + htmlEscape(preheader) + "</div>" +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="' + BRAND.paper + '" style="background:' + BRAND.paper + '"><tr><td align="center" style="padding:28px 12px">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:580px;border-collapse:separate">' +
    // Header
    '<tr><td align="center" bgcolor="' + BRAND.dark + '" style="background:' + BRAND.dark + ';border-radius:18px 18px 0 0;padding:22px 24px 16px">' +
    '<a href="' + base + '" style="text-decoration:none"><img src="' + base + '/assets/email/verifyflow-logo.png" width="168" height="92" alt="VerifyFlow" style="display:block;border:0;width:168px;height:92px"></a></td></tr>' +
    '<tr><td bgcolor="' + BRAND.lime + '" style="background:' + BRAND.lime + ';height:4px;line-height:4px;font-size:0">&nbsp;</td></tr>' +
    // Body
    '<tr><td bgcolor="#ffffff" style="background:#ffffff;padding:32px 30px 26px;border-radius:0 0 18px 18px">' +
    '<h1 style="margin:0 0 16px;font-size:24px;line-height:1.3;color:' + BRAND.ink + ';font-weight:800">' + htmlEscape(title) + "</h1>" +
    (greeting ? p(htmlEscape(greeting)) : "") + paragraphs.map(p).join("") +
    (rows ? '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0 6px;background:#f7f9f4;border:1px solid ' + BRAND.line + ';border-radius:12px;border-collapse:separate;overflow:hidden">' + rows + "</table>" : "") +
    button + secondaryLink +
    (note ? '<p style="margin:22px 0 0;padding-top:16px;border-top:1px solid ' + BRAND.line + ';font-size:12.5px;line-height:1.6;color:' + BRAND.muted + '">' + note + "</p>" : "") +
    "</td></tr>" +
    // Footer
    '<tr><td align="center" style="padding:20px 18px 8px;font-size:12px;line-height:1.7;color:' + BRAND.muted + '">' +
    '<a href="' + base + '/account.html" style="color:' + BRAND.ink + ';font-weight:700;text-decoration:none">My account</a> &nbsp;·&nbsp; ' +
    '<a href="' + base + '/faq.html" style="color:' + BRAND.ink + ';font-weight:700;text-decoration:none">Help &amp; FAQ</a> &nbsp;·&nbsp; ' +
    '<a href="' + base + '/terms.html" style="color:' + BRAND.ink + ';font-weight:700;text-decoration:none">Terms</a><br>' +
    "You are receiving this email because of activity on your VerifyFlow account.<br>&copy; " + new Date().getUTCFullYear() + " VerifyFlow. All rights reserved.</td></tr>" +
    "</table></td></tr></table></body></html>";
  const stripTags = value => String(value || "").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&rarr;/g, "->").replace(/&middot;/g, "·").replace(/&copy;/g, "(c)").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");
  const text = [title, "", greeting || "", ...paragraphs.map(stripTags),
    ...(details.length ? ["", ...details.filter(row => row && row.value != null && String(row.value) !== "").map(row => row.label + ": " + row.value)] : []),
    ...(cta ? ["", cta.label + ": " + cta.url] : []), ...(secondary ? [secondary.label + ": " + secondary.url] : []),
    ...(note ? ["", stripTags(note)] : []), "", "VerifyFlow · " + base].filter((line, i, all) => !(line === "" && all[i - 1] === "")).join("\n");
  return { html, text };
}

function firstName(name) {
  const first = String(name || "").trim().split(/\s+/)[0];
  return first ? first.slice(0, 40) : "there";
}
function usdAmount(minor, currency = "USD") {
  if (minor == null || minor === "") return "";
  const amount = Number(minor);
  if (!Number.isFinite(amount)) return "";
  try { return new Intl.NumberFormat("en-US", { style: "currency", currency: String(currency || "USD").toUpperCase() }).format(amount / 100); }
  catch { return "$" + (amount / 100).toFixed(2); }
}
function dateLabel(value) {
  const date = value ? new Date(value) : new Date();
  return Number.isNaN(date.getTime()) ? "" : date.toUTCString().replace(" GMT", " UTC");
}

async function sendVerificationEmail({email,name,token}){
  const link=publicAppUrl()+"/verify-email.html?token="+encodeURIComponent(token);
  const {html,text}=renderBrandedEmail({
    preheader:"Confirm your email to activate your VerifyFlow account.",
    title:"Confirm your email address",
    greeting:"Hi "+firstName(name)+",",
    paragraphs:["Welcome to VerifyFlow! Tap the button below to confirm your email address and activate your account."],
    cta:{label:"Verify my email",url:link},
    note:"This link expires in 24 hours. If you did not create a VerifyFlow account, you can safely ignore this email.<br><br>Button not working? Paste this link into your browser:<br>"+htmlEscape(link)
  });
  return sendTransactionalEmail({to:email,subject:"Confirm your email to start using VerifyFlow",html,text,idempotencyKey:idem("verify",token)});
}
async function sendPasswordResetEmail({email,name,token}){
  const link=publicAppUrl()+"/reset-password.html?token="+encodeURIComponent(token);
  const {html,text}=renderBrandedEmail({
    preheader:"Use this secure link to choose a new password.",
    title:"Reset your password",
    greeting:"Hi "+firstName(name)+",",
    paragraphs:["We received a request to reset the password for your VerifyFlow account. Tap the button below to choose a new one."],
    cta:{label:"Choose a new password",url:link},
    note:"This link expires in 1 hour. If you did not ask to reset your password, ignore this email and your password will stay the same.<br><br>Button not working? Paste this link into your browser:<br>"+htmlEscape(link)
  });
  return sendTransactionalEmail({to:email,subject:"Reset your VerifyFlow password",html,text,idempotencyKey:idem("reset",token)});
}
async function sendWelcomeEmail({email,name,userId}){
  const base=publicAppUrl();
  const {html,text}=renderBrandedEmail({
    preheader:"Your account is ready. Fund your wallet and order in seconds.",
    title:"Welcome to VerifyFlow",
    greeting:"Hi "+firstName(name)+",",
    paragraphs:[
      "Your email is confirmed and your account is ready.",
      "<strong>Get started in three steps:</strong><br>1. Fund your wallet with Squad (card, bank, USSD or transfer) or crypto.<br>2. Choose a service: OTP verification numbers, number rentals, dedicated numbers, mobile proxies, social media boosters, domains, business email and hosting.<br>3. Track every order and receive your codes in your account."
    ],
    cta:{label:"Fund my wallet",url:base+"/account.html?panel=wallet#panel-wallet"},
    secondary:{label:"Browse all services",url:base+"/dashboard.html"},
    note:"Need help? Visit the Help &amp; FAQ page or use Help &amp; support on any page."
  });
  return sendTransactionalEmail({to:email,subject:"Welcome to VerifyFlow, your account is ready",html,text,idempotencyKey:idem("welcome",String(userId||email))});
}
async function sendPasswordChangedEmail({email,name,userId,changedAt}){
  const base=publicAppUrl();
  const {html,text}=renderBrandedEmail({
    preheader:"Security notice: your password was changed.",
    title:"Your password was changed",
    greeting:"Hi "+firstName(name)+",",
    paragraphs:["The password for your VerifyFlow account was just changed. If this was you, no further action is needed.",
      "<strong>Didn't change it?</strong> Reset your password straight away and contact support so we can help secure your account."],
    details:[{label:"Changed",value:dateLabel(changedAt)}],
    cta:{label:"Secure my account",url:base+"/forgot-password.html"}
  });
  return sendTransactionalEmail({to:email,subject:"Your VerifyFlow password was changed",html,text,idempotencyKey:idem("password-changed",String(userId||email)+":"+String(changedAt||Date.now()))});
}
async function sendDepositCreditedEmail({email,name,amountMinor,currency,method,reference,creditedAt}){
  const base=publicAppUrl();
  const amount=usdAmount(amountMinor,currency);
  const {html,text}=renderBrandedEmail({
    preheader:amount+" is now available in your VerifyFlow wallet.",
    title:"Funds added to your wallet",
    greeting:"Hi "+firstName(name)+",",
    paragraphs:["Your payment was verified and <strong>"+htmlEscape(amount)+"</strong> has been added to your VerifyFlow wallet. You can use it for any service right away."],
    details:[{label:"Amount",value:amount},{label:"Payment method",value:method},{label:"Reference",value:reference},{label:"Date",value:dateLabel(creditedAt)}],
    cta:{label:"Start shopping",url:base+"/dashboard.html"},
    secondary:{label:"View wallet history",url:base+"/account.html?panel=wallet#panel-wallet"}
  });
  return sendTransactionalEmail({to:email,subject:amount+" added to your VerifyFlow wallet",html,text,idempotencyKey:idem("deposit",String(reference||"")+":"+String(amountMinor))});
}
const ORDER_NEXT_STEP={
  sms_otp:"Your number is being prepared. Keep your account page open: the verification code appears there as soon as it arrives.",
  long_term_number:"Your rental number is being set up. Your number and incoming messages appear in your account.",
  dedicated_number:"Your dedicated number is being set up. Your number and incoming messages appear in your account.",
  mobile_proxy:"Your proxy is being set up. Connection details appear in your account when it is ready.",
  smm_service:"Your social media order has been sent for delivery. Delivery usually starts within minutes and progress is shown in your account.",
  manual_service:"Our team will set up your service and update your order in your account.",
  business_email:"Your business mailboxes are being set up. Setup details appear in your account.",
  domain_registration:"Your domain registration is being processed. Updates appear in your account.",
  domain_renewal:"Your domain renewal is being processed. Updates appear in your account.",
  domain_transfer:"Your domain transfer has started. Updates appear in your account."
};
async function sendOrderEmail(kind,{email,name,orderNumber,productName,productType,amountMinor,currency,refundMinor,at}){
  const base=publicAppUrl();
  const orderUrl=base+"/account.html?panel=orders#panel-orders";
  const product=String(productName||"your service");
  const shared={greeting:"Hi "+firstName(name)+","};
  let subject,content;
  if(kind==="confirmed"){
    subject="Order "+orderNumber+" confirmed";
    content={preheader:"We have received your order and payment.",title:"Thank you, your order is confirmed",
      paragraphs:["We have received your payment from your VerifyFlow wallet.",htmlEscape(ORDER_NEXT_STEP[productType]||"We are processing your order now and will keep you updated.")],
      details:[{label:"Order",value:orderNumber},{label:"Service",value:product},{label:"Paid from wallet",value:usdAmount(amountMinor,currency)},{label:"Date",value:dateLabel(at)}],
      cta:{label:"View my order",url:orderUrl}};
  }else if(kind==="completed"){
    subject="Your order "+orderNumber+" is ready";
    content={preheader:"Good news: your order is complete.",title:"Your order is ready",
      paragraphs:["Good news! Your <strong>"+htmlEscape(product)+"</strong> order is complete. Open your account to see the details."],
      details:[{label:"Order",value:orderNumber},{label:"Service",value:product},{label:"Completed",value:at?dateLabel(at):""}],
      cta:{label:"View my order",url:orderUrl},
      note:"For your security, codes, passwords and connection details are only shown inside your account."};
  }else if(kind==="refunded"){
    const refund=usdAmount(refundMinor??amountMinor,currency);
    const refundText=refund?"<strong>"+htmlEscape(refund)+"</strong>":"the amount you paid";
    subject="Refund for order "+orderNumber;
    content={preheader:(refund||"Your payment")+" has been returned to your wallet.",title:"We have refunded your order",
      paragraphs:["We could not complete your <strong>"+htmlEscape(product)+"</strong> order, so "+refundText+" has been returned to your VerifyFlow wallet. You can use it for another order right away."],
      details:[{label:"Order",value:orderNumber},{label:"Service",value:product},{label:"Refunded to wallet",value:refund},{label:"Date",value:at?dateLabel(at):""}],
      cta:{label:"Choose another service",url:base+"/dashboard.html"},
      secondary:{label:"View my orders",url:orderUrl}};
  }else{
    const e=new Error("Unknown order email type.");e.code="EMAIL_REQUEST_INVALID";throw e;
  }
  const {html,text}=renderBrandedEmail({...shared,...content});
  return sendTransactionalEmail({to:email,subject,html,text,idempotencyKey:idem("order-"+kind,String(orderNumber))});
}
function isEmailConfigured(){try{emailConfiguration();publicAppUrl();return true;}catch{return false;}}
// ---------------------------------------------------------------------------
// Wallet funding invoice (sent the moment a customer starts a payment) and
// reminders for payments that were started but not completed.
// ---------------------------------------------------------------------------
function payAmount(minor, currency) {
  const code = String(currency || "USD").trim().toUpperCase();
  const amount = Number(minor);
  if (minor == null || !Number.isFinite(amount)) return "";
  if (code === "NGN") return "₦" + (amount / 100).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  return usdAmount(amount, code);
}
const METHOD_LABELS = { squad: "Squad (card, bank, USSD or transfer)", flutterwave: "Flutterwave (card, bank transfer or USSD)", zenithpay: "Bank transfer (ZenithPay)", banktransfer: "Bank transfer", nowpayments: "Crypto (NOWPayments)", card: "Card" };
function invoiceDetails({ reference, walletAmountMinor, paymentAmountMinor, paymentCurrency, method, createdAt }) {
  const credit = usdAmount(walletAmountMinor, "USD");
  const toPay = payAmount(paymentAmountMinor, paymentCurrency);
  return {
    credit, toPay,
    rows: [
      { label: "Invoice", value: reference },
      { label: "Wallet top-up", value: credit },
      { label: "Amount to pay", value: toPay && toPay !== credit ? toPay : credit },
      { label: "Payment method", value: METHOD_LABELS[method] || method },
      { label: "Status", value: "Awaiting payment" },
      { label: "Issued", value: dateLabel(createdAt) }
    ]
  };
}
async function sendPaymentInvoiceEmail({ email, name, reference, walletAmountMinor, paymentAmountMinor, paymentCurrency, method, payUrl, createdAt }) {
  const base = publicAppUrl();
  const { credit, toPay, rows } = invoiceDetails({ reference, walletAmountMinor, paymentAmountMinor, paymentCurrency, method, createdAt });
  const amountText = toPay && toPay !== credit ? toPay + " (" + credit + " wallet credit)" : credit;
  const { html, text } = renderBrandedEmail({
    preheader: "Invoice " + reference + ": " + amountText + " to fund your VerifyFlow wallet.",
    title: "Your payment invoice",
    greeting: "Hi " + firstName(name) + ",",
    paragraphs: [
      "Thank you for funding your VerifyFlow wallet. Here is your invoice for <strong>" + htmlEscape(amountText) + "</strong>.",
      "Complete the payment to add <strong>" + htmlEscape(credit) + "</strong> to your wallet. Your balance is credited automatically as soon as the payment is confirmed."
    ],
    details: rows,
    cta: { label: "Pay now", url: payUrl || base + "/account.html?panel=wallet#panel-wallet" },
    secondary: { label: "View my wallet", url: base + "/account.html?panel=wallet#panel-wallet" },
    note: "Keep this email for your records. If you have already paid, no action is needed."
  });
  return sendTransactionalEmail({ to: email, subject: "Invoice " + reference + ": " + amountText + " for your VerifyFlow wallet", html, text, idempotencyKey: idem("invoice", String(reference)) });
}
async function sendPaymentReminderEmail({ email, name, reference, walletAmountMinor, paymentAmountMinor, paymentCurrency, method, resumeUrl, createdAt, reminderNumber, finalReminder }) {
  const { credit, toPay, rows } = invoiceDetails({ reference, walletAmountMinor, paymentAmountMinor, paymentCurrency, method, createdAt });
  const amountText = toPay && toPay !== credit ? toPay + " (" + credit + " wallet credit)" : credit;
  const { html, text } = renderBrandedEmail({
    preheader: "Your payment of " + amountText + " is still waiting. Complete it in a minute.",
    title: finalReminder ? "Last reminder: your payment is still waiting" : "Your payment is still waiting",
    greeting: "Hi " + firstName(name) + ",",
    paragraphs: [
      "You started funding your VerifyFlow wallet with <strong>" + htmlEscape(amountText) + "</strong>, but we have not received the payment yet.",
      "Finish it now and <strong>" + htmlEscape(credit) + "</strong> is added to your wallet, ready for OTP numbers, rentals, proxies, social boosters, domains and more."
    ],
    details: rows,
    cta: { label: "Complete payment", url: resumeUrl },
    note: "If you have already paid, no action is needed: your wallet is credited automatically once the payment is confirmed." +
      (finalReminder ? " This is the last reminder for this invoice." : "")
  });
  return sendTransactionalEmail({
    to: email,
    subject: (finalReminder ? "Last reminder: " : "Reminder: ") + "complete your " + amountText + " wallet payment",
    html, text, idempotencyKey: idem("payment-reminder", String(reference) + ":" + Number(reminderNumber))
  });
}
module.exports={sendPaymentInvoiceEmail,sendPaymentReminderEmail,payAmount,sendTransactionalEmail,sendVerificationEmail,sendPasswordResetEmail,sendWelcomeEmail,sendPasswordChangedEmail,sendDepositCreditedEmail,sendOrderEmail,renderBrandedEmail,isEmailConfigured,htmlEscape};
