"use strict";
// Content for the search landing pages and guides built by scripts/build-seo-pages.js.
// Every statement here must match how VerifyFlow actually works: no invented prices, stock, reviews or
// delivery promises. Prices and availability always come from the live marketplace.

const OTP_PARENT = { name: "OTP verification numbers", href: "/otp-verification" };
const SMM_PARENT = { name: "Social media boosters", href: "/social-media-boosters" };

const otpShared = {
  howItWorksIntro: "",
  refundFaq: {
    q: "What if the code never arrives?",
    a: "If no code arrives before the number expires, the number is cancelled and the amount goes back to your VerifyFlow wallet, so you can try another country or number."
  },
  payFaq: {
    q: "How do I pay?",
    a: "Fund your VerifyFlow wallet once with a card, bank transfer or USSD through Squad, or with crypto through NOWPayments, then pay for numbers from your balance. The same wallet works for every VerifyFlow service."
  },
  rentalTip: "A one-time number is for receiving a code once. If the app may ask you to verify the same number again later, rent a number for 3 to 30 days instead.",
};

function otpPage(o) {
  return {
    kind: "otp",
    parent: OTP_PARENT,
    marketplace: o.search ? "/dashboard?category=sms&search=" + encodeURIComponent(o.search) + "#catalogue" : "/dashboard?category=sms#catalogue",
    cta: "See " + o.app + " numbers",
    chips: ["Number in seconds", "Choose the country", "Code shows in your account", "Refund if no code"],
    ...o,
    faqs: [...o.faqs, otpShared.refundFaq, otpShared.payFaq],
    tips: [...o.tips, otpShared.rentalTip],
  };
}

function smmPage(o) {
  return {
    kind: "smm",
    parent: SMM_PARENT,
    marketplace: "/dashboard?category=marketing&search=" + encodeURIComponent(o.search) + "#catalogue",
    cta: "See " + o.platform + " services",
    chips: ["Starts after payment", "Public link only", "No password needed", "Wallet refund if not delivered"],
    ...o,
    faqs: [
      ...o.faqs,
      { q: "Do you need my password?", a: "No. You only paste the public link of the profile, post or video. VerifyFlow never asks for your " + o.platform + " password, and you should never share it with anyone." },
      { q: "What if the order cannot be completed?", a: "If an order cannot be delivered, the amount goes back to your VerifyFlow wallet, and you can use it for another service." },
    ],
    caution: "Paid followers, likes and views make a profile or post look more active, but they are not a promise of real customers, sales or reach. Platforms can remove engagement they consider inauthentic, and each platform has its own rules about it. Start with a small order, keep posting good content, and read " + o.platform + "'s terms before you buy.",
  };
}

const pages = [
  otpPage({
    slug: "whatsapp-verification-number",
    app: "WhatsApp",
    search: "whatsapp",
    title: "WhatsApp Verification Number | Receive the WhatsApp SMS Code Online — VerifyFlow",
    description: "Get a temporary number to receive your WhatsApp verification code by SMS. Choose the country, pay from your VerifyFlow wallet and read the 6-digit code in your account.",
    kicker: "WHATSAPP",
    h1: ["Receive your ", "WhatsApp verification code", " online"],
    lead: "Need a number to activate WhatsApp or WhatsApp Business without using your personal SIM? Buy a temporary number for WhatsApp, type it into the app and the 6-digit code shows up in your VerifyFlow account.",
    steps: [
      ["Pick WhatsApp and a country", "Open the marketplace, search for WhatsApp and choose a country that has numbers in stock. The price is shown before you pay."],
      ["Enter the number in WhatsApp", "Copy the number from your order, choose the same country code in WhatsApp and ask for the code by SMS."],
      ["Read the code in your account", "The 6-digit code appears on your orders page as soon as the SMS arrives. Type it into WhatsApp to finish."],
    ],
    sections: [
      ["What is a WhatsApp verification number?", [
        "WhatsApp confirms every new account by sending a 6-digit code to the phone number you register. A WhatsApp verification number from VerifyFlow is a temporary number that receives that SMS for you, so you can set up an account for a business line, a second profile or a new phone without handing out your personal number.",
        "Each number is reserved for WhatsApp in the country you choose. The code arrives on the VerifyFlow orders page, where you can copy it straight into the app."
      ]],
      ["WhatsApp and WhatsApp Business", [
        "The same kind of number works for both apps, because both send the code by SMS. Many small businesses use a separate number for WhatsApp Business so customer chats stay away from their personal account."
      ]],
    ],
    tips: [
      "Choose \"Receive SMS\" in WhatsApp. A temporary number cannot answer the voice-call option.",
      "Make sure the country code in WhatsApp matches the country of the number you bought.",
      "Turn on two-step verification in WhatsApp (Settings > Account) once you are in, so your account stays protected.",
    ],
    faqs: [
      { q: "How long does the WhatsApp code take?", a: "The number is assigned as soon as you pay. Most codes arrive within a few minutes of WhatsApp sending the SMS, and the code appears on your orders page automatically." },
      { q: "Can I use the number for WhatsApp Business?", a: "Yes. WhatsApp Business sends its code the same way, so a WhatsApp number works for either app." },
      { q: "Will I be able to receive another code later?", a: "A one-time number is for this verification only. If you might need to verify the same number again, rent a number for 3 to 30 days instead." },
    ],
  }),
  otpPage({
    slug: "telegram-verification-number",
    app: "Telegram",
    search: "telegram",
    title: "Telegram Verification Number | Get the Telegram SMS Code Online — VerifyFlow",
    description: "Use a temporary number to receive the Telegram login code by SMS. Pick a country, pay from your VerifyFlow wallet and read the code in your account in moments.",
    kicker: "TELEGRAM",
    h1: ["Get a number for ", "Telegram verification", ""],
    lead: "Create a Telegram account for a channel, a community or a bot without tying it to your personal SIM. Buy a Telegram number, request the code and read it in your VerifyFlow account.",
    steps: [
      ["Choose Telegram and a country", "Search the marketplace for Telegram and pick a country with numbers in stock. You see the price before paying."],
      ["Sign up in Telegram", "Enter the number with its country code in Telegram and ask for the login code."],
      ["Copy the code", "The code appears on your VerifyFlow orders page once the SMS arrives. Enter it in Telegram to finish."],
    ],
    sections: [
      ["Why use a separate number for Telegram?", [
        "Telegram shows your phone number to your contacts by default and links every account to one number. People who run channels, groups or support accounts often keep them on a separate number so their personal number stays private.",
        "With VerifyFlow you pick the country, pay from your wallet and get a number reserved for Telegram. The login code is delivered to your account, not to a phone you have to carry."
      ]],
      ["Keep the account safe", [
        "Once you are signed in, set a Telegram cloud password (Settings > Privacy and Security > Two-Step Verification). Telegram then asks for that password on new devices, so the account stays yours even after the temporary number expires."
      ]],
    ],
    tips: [
      "If Telegram first sends the code to another device, choose to get it by SMS instead.",
      "Set your phone-number privacy to \"Nobody\" in Telegram if you do not want the number shown.",
    ],
    faqs: [
      { q: "How fast does the Telegram code arrive?", a: "The number is assigned the moment you pay. Most codes arrive within a few minutes after Telegram sends the SMS." },
      { q: "Can I use it for a Telegram bot or channel?", a: "Yes. Bots and channels are managed from a normal Telegram account, and you can register that account with a VerifyFlow number." },
      { q: "What happens when the number expires?", a: "You stay signed in on your devices. To sign in on a new device later, Telegram may need a code again, which is why a cloud password or a rented number is a good idea." },
    ],
  }),
  otpPage({
    slug: "google-verification-number",
    app: "Google",
    search: "google",
    title: "Google & Gmail Verification Number | Receive the Google SMS Code — VerifyFlow",
    description: "Receive the SMS code Google sends when you create a Gmail or Google account. Choose a country, pay from your VerifyFlow wallet and get the code in your account.",
    kicker: "GOOGLE & GMAIL",
    h1: ["A number for ", "Google and Gmail", " verification"],
    lead: "Google sometimes asks for a phone number before it lets you finish a new Gmail or Google account. Buy a Google number from VerifyFlow, enter it on the sign-up screen and read the code in your account.",
    steps: [
      ["Pick Google and a country", "Search the marketplace for Google and choose a country with numbers available."],
      ["Enter it on the Google screen", "Type the number with its country code when Google asks for a phone number and choose to get a text message."],
      ["Copy the code", "The code appears on your VerifyFlow orders page as soon as the SMS arrives. Enter it to finish."],
    ],
    sections: [
      ["When does Google ask for a phone number?", [
        "Google decides case by case. It often asks when it sees several accounts created from the same device or network, or when it wants extra proof that a real person is signing up. A Google verification number lets you get past that step without using your own SIM.",
        "Google can also refuse a number it has seen too often. If that happens, the code never arrives and the amount goes back to your wallet, so you can try a number from another country."
      ]],
      ["After you are in", [
        "Add a recovery email and turn on 2-Step Verification with an authenticator app in your Google account settings. That way you can always get back into the account, even after the temporary number has expired."
      ]],
    ],
    tips: [
      "If Google says the number cannot be used, cancel and try a different country rather than retrying the same number.",
      "Use the same network and device to finish sign-up once you have the code.",
    ],
    faqs: [
      { q: "Does this work for YouTube and other Google services?", a: "Yes. YouTube, Gmail, Google Play and other Google services all use the same Google account, so one Google number covers the account sign-up." },
      { q: "Why did Google reject the number?", a: "Google limits how often a number can be used. If it rejects one, the code will not arrive, and the amount returns to your wallet when the number expires. Try another country." },
      { q: "Is it the same as a Google Voice number?", a: "No. Google Voice is Google's own phone service. A VerifyFlow number is a temporary number used to receive the sign-up code." },
    ],
  }),
  otpPage({
    slug: "facebook-verification-number",
    app: "Facebook",
    search: "facebook",
    title: "Facebook Verification Number | Get the Facebook SMS Code Online — VerifyFlow",
    description: "Get a temporary number to receive the Facebook confirmation code by SMS. Choose a country, pay from your VerifyFlow wallet and read the code in your account.",
    kicker: "FACEBOOK",
    h1: ["Receive the ", "Facebook confirmation code", " online"],
    lead: "Setting up a Facebook account for a page, an ad account or a business? Buy a Facebook number, enter it on the sign-up or confirmation screen and the code appears in your VerifyFlow account.",
    steps: [
      ["Choose Facebook and a country", "Search the marketplace for Facebook and pick a country with numbers in stock."],
      ["Enter the number on Facebook", "Type it with the country code where Facebook asks for a mobile number and request the code by SMS."],
      ["Read the code", "The confirmation code appears on your VerifyFlow orders page as soon as the SMS arrives."],
    ],
    sections: [
      ["Why people use a separate number for Facebook", [
        "Facebook links your phone number to your account for sign-in, recovery and sometimes for people searching for you. Businesses and social media managers often register work accounts with a separate number so their personal number stays private.",
        "A VerifyFlow Facebook number receives the confirmation SMS for you. Pick the country, pay from your wallet and copy the code from your account."
      ]],
      ["Protect the account", [
        "After confirming, add an email address and turn on two-factor authentication with an authenticator app in Facebook's Accounts Center. That keeps the account recoverable after the temporary number expires."
      ]],
    ],
    tips: [
      "Use the same country for the number and for the country code you pick on Facebook.",
      "Facebook may also ask to confirm by email; a number is only needed when it asks for a mobile number.",
    ],
    faqs: [
      { q: "Does it work for Facebook pages and Meta Business Suite?", a: "Pages and Business Suite are managed from a personal Facebook account. You can confirm that account with a VerifyFlow number." },
      { q: "Can I use it for Instagram too?", a: "Instagram has its own sign-up code, so buy an Instagram number for Instagram. See our Instagram verification page." },
      { q: "How fast is the code?", a: "The number is assigned when you pay, and most codes arrive within a few minutes of Facebook sending the SMS." },
    ],
  }),
  otpPage({
    slug: "tiktok-verification-number",
    app: "TikTok",
    search: "tiktok",
    title: "TikTok Verification Number | Receive the TikTok SMS Code — VerifyFlow",
    description: "Sign up for TikTok with a temporary number. Pick a country, pay from your VerifyFlow wallet and read the TikTok verification code in your account.",
    kicker: "TIKTOK",
    h1: ["A number for your ", "TikTok sign-up", ""],
    lead: "Starting a TikTok account for a brand, a product or a second channel? Buy a TikTok number, request the code in the app and read it in your VerifyFlow account.",
    steps: [
      ["Pick TikTok and a country", "Search the marketplace for TikTok and choose a country with numbers available."],
      ["Sign up with the number", "In TikTok, choose \"Use phone\", enter the number with its country code and send the code."],
      ["Copy the 6-digit code", "It appears on your orders page as soon as the SMS arrives. Enter it in TikTok to finish."],
    ],
    sections: [
      ["Why a separate TikTok number helps", [
        "Each TikTok account is tied to one phone number or email. Creators and businesses who run more than one account, or who do not want a work account linked to their personal number, use a separate number for each one.",
        "Pick the country you want the account to belong to. TikTok shows content partly by region, so a number from your target country is usually the best choice."
      ]],
      ["Keep the account recoverable", [
        "After signing up, add an email address in TikTok's settings and turn on 2-step verification. You will then be able to sign in and recover the account without the temporary number."
      ]],
    ],
    tips: [
      "Do not request the code many times in a row; TikTok may slow down repeated requests.",
      "If TikTok says the number is not valid, try another country.",
    ],
    faqs: [
      { q: "How quickly does the TikTok code arrive?", a: "The number is yours as soon as you pay. Most codes arrive within a few minutes of TikTok sending the SMS." },
      { q: "Can I grow the account after sign-up?", a: "Yes. VerifyFlow also offers TikTok boosters such as followers, likes and views. See our TikTok growth page." },
      { q: "Which country should I choose?", a: "Usually the country where your audience is. Availability and price change by country and are shown live in the marketplace." },
    ],
  }),
  otpPage({
    slug: "instagram-verification-number",
    app: "Instagram",
    search: "instagram",
    title: "Instagram Verification Number | Get the Instagram SMS Code — VerifyFlow",
    description: "Receive the Instagram confirmation code on a temporary number. Choose a country, pay from your VerifyFlow wallet and read the code in your account.",
    kicker: "INSTAGRAM",
    h1: ["Receive your ", "Instagram code", " online"],
    lead: "Open an Instagram account for a business, a project or a second profile without using your personal number. Buy an Instagram number and read the confirmation code in your VerifyFlow account.",
    steps: [
      ["Pick Instagram and a country", "Search the marketplace for Instagram and choose a country with numbers in stock."],
      ["Enter the number in Instagram", "Choose to sign up with a mobile number, enter it with its country code and send the code."],
      ["Copy the code", "The code appears on your VerifyFlow orders page when the SMS arrives."],
    ],
    sections: [
      ["When a separate Instagram number makes sense", [
        "Instagram ties every account to an email or phone number and may ask to confirm a number when it sees unusual activity. A separate number keeps business and personal accounts apart and keeps your own number off a shared work account.",
        "Buy the number, use it on the Instagram sign-up or confirmation screen and copy the code from your orders page."
      ]],
      ["After sign-up", [
        "Add an email address and turn on two-factor authentication with an authenticator app in Instagram's Accounts Center. You can then recover the account without the temporary number."
      ]],
    ],
    tips: [
      "If Instagram offers a code by WhatsApp, choose SMS instead: an Instagram number receives SMS only.",
      "Keep the country of the number and the country code in Instagram the same.",
    ],
    faqs: [
      { q: "How long does the Instagram code take?", a: "The number is assigned when you pay, and most codes arrive within a few minutes of Instagram sending the SMS." },
      { q: "Can I boost the new account?", a: "Yes. VerifyFlow also offers Instagram followers, likes and views. See our Instagram growth page." },
      { q: "Can I use one number for Facebook and Instagram?", a: "Each app sends its own code, so buy a number for each app you want to verify." },
    ],
  }),
  otpPage({
    slug: "virtual-number-nigeria",
    app: "Nigerian buyers",
    search: "",
    cta: "Browse OTP numbers",
    title: "Virtual Numbers in Nigeria | Pay in Naira for OTP & SMS Verification — VerifyFlow",
    description: "Buy virtual numbers for WhatsApp, Telegram, Google and other apps from Nigeria. Fund your VerifyFlow wallet in Naira by card, bank transfer or USSD and get codes in your account.",
    kicker: "FOR NIGERIA",
    h1: ["Virtual numbers for ", "verification, paid in Naira", ""],
    lead: "VerifyFlow lets you fund your wallet in Naira with your card, a bank transfer or USSD, then buy numbers from many countries to receive verification codes for WhatsApp, Telegram, Google, TikTok and hundreds of other apps.",
    steps: [
      ["Fund your wallet in Naira", "Top up by card, bank transfer or USSD through Squad (from $10), or with crypto from $5. Your balance is held in US dollars."],
      ["Choose the app and country", "Search for the app you need, pick a country with numbers in stock and see the price before you pay."],
      ["Read your code", "The code appears on your VerifyFlow orders page as soon as the SMS arrives."],
    ],
    sections: [
      ["Paying from Nigeria", [
        "Many verification services only take foreign cards or crypto. VerifyFlow works with Squad, so you can fund your wallet the way you already pay for things in Nigeria: debit card, bank transfer or USSD. Crypto through NOWPayments is also available.",
        "Your wallet balance is kept in US dollars because suppliers price numbers in dollars. Prices you see in the marketplace are what you pay from that balance."
      ]],
      ["Which number should I choose?", [
        "Choose the country the app expects for your account. Availability and price change by app and by country, and the marketplace shows what is in stock right now. If a code does not arrive before the number expires, the amount goes back to your wallet."
      ]],
    ],
    tips: [
      "Top up a little more than one number's price so you can retry with another country if an app rejects a number.",
      "Keep your orders page open after buying: the code shows there automatically.",
    ],
    faqs: [
      { q: "What is the minimum top-up?", a: "$10 when you pay through Squad (card, bank transfer or USSD) and $5 with crypto. The maximum is $1,000 per deposit." },
      { q: "Can I get a Nigerian (+234) number?", a: "It depends on stock. The marketplace lists the countries available for each app at the moment you look." },
      { q: "Which apps can I verify?", a: "Hundreds, including WhatsApp, Telegram, Google, Facebook, Instagram and TikTok. Search the marketplace for the app you need." },
    ],
  }),
  smmPage({
    slug: "instagram-followers",
    platform: "Instagram",
    search: "instagram",
    title: "Buy Instagram Followers, Likes & Views | Instagram Growth Services — VerifyFlow",
    description: "Order Instagram followers, likes, views and comments from your VerifyFlow wallet. Paste a public link, choose a quantity and the order starts automatically after payment.",
    kicker: "INSTAGRAM GROWTH",
    h1: ["Instagram ", "followers, likes and views", ""],
    lead: "Give a new Instagram profile, post or Reel a starting push. Choose the service, paste the public link, pick a quantity and pay from your VerifyFlow wallet.",
    steps: [
      ["Pick an Instagram service", "Followers, likes, Reel views, comments and more, each with its own price per 1,000 shown in the marketplace."],
      ["Paste the public link", "Use your profile link for followers or the post or Reel link for likes and views. The account must be public."],
      ["Pay and track", "The order starts automatically after payment. Follow its progress on your orders page."],
    ],
    sections: [
      ["Which Instagram service do I need?", [
        "Followers go to a profile link. Likes, views and comments go to a specific post or Reel link. Each service in the marketplace says which link it expects, how the price is worked out and the minimum and maximum quantity.",
        "Make sure the account is public while the order runs. A private account or a wrong link can stop the order from being completed."
      ]],
    ],
    faqs: [
      { q: "How fast does delivery start?", a: "Most orders start automatically soon after payment. Speed depends on the service and quantity; each order's progress is shown on your orders page." },
      { q: "Can I change the link after ordering?", a: "Assume not. Check the link and quantity carefully before paying, and contact support straight away if you made a mistake." },
    ],
  }),
  smmPage({
    slug: "tiktok-followers",
    platform: "TikTok",
    search: "tiktok",
    title: "Buy TikTok Followers, Likes & Views | TikTok Growth Services — VerifyFlow",
    description: "Order TikTok followers, likes and video views from your VerifyFlow wallet. Paste the public profile or video link and the order starts after payment.",
    kicker: "TIKTOK GROWTH",
    h1: ["TikTok ", "followers, likes and views", ""],
    lead: "Help a new TikTok account or video get noticed. Pick a service, paste the public link, choose a quantity and pay from your VerifyFlow wallet.",
    steps: [
      ["Pick a TikTok service", "Followers, likes, views, shares and more, with prices per 1,000 shown live."],
      ["Paste the public link", "Use the profile link for followers, or the video link for likes, views and shares."],
      ["Pay and follow progress", "The order starts automatically after payment and you can follow it on your orders page."],
    ],
    sections: [
      ["Getting the link right", [
        "Open the profile or video in the TikTok app, tap Share and copy the link. Followers need a profile link; likes, views and shares need a video link. The account must stay public until the order is finished.",
        "Each service lists its minimum and maximum quantity and how the price is calculated, so you know the total before paying."
      ]],
    ],
    faqs: [
      { q: "How fast does it start?", a: "Most orders start automatically soon after payment. Speed depends on the service and quantity." },
      { q: "Do I need a new account first?", a: "No, you can boost an existing account. If you are starting a new one, see our TikTok verification number page." },
    ],
  }),
  smmPage({
    slug: "youtube-views",
    platform: "YouTube",
    search: "youtube",
    title: "Buy YouTube Views, Subscribers & Likes | YouTube Growth Services — VerifyFlow",
    description: "Order YouTube views, subscribers and likes from your VerifyFlow wallet. Paste the public video or channel link, choose a quantity and the order starts after payment.",
    kicker: "YOUTUBE GROWTH",
    h1: ["YouTube ", "views, subscribers and likes", ""],
    lead: "Give a new video or channel an early lift. Choose the YouTube service, paste the public link and pay from your VerifyFlow wallet.",
    steps: [
      ["Pick a YouTube service", "Views, subscribers, likes, Shorts views and more, priced per 1,000 in the marketplace."],
      ["Paste the link", "Use the video link for views and likes, or the channel link for subscribers. The video or channel must be public."],
      ["Pay and track", "The order starts automatically after payment. Progress shows on your orders page."],
    ],
    sections: [
      ["Views, subscribers or likes?", [
        "Views and likes go to one video, so paste that video's link. Subscribers go to a channel, so paste the channel link. Unlisted or private videos cannot receive views from a service.",
        "Each service lists its speed range, minimum and maximum quantity and the price, so you can compare before you choose."
      ]],
    ],
    faqs: [
      { q: "Will this make my channel monetised?", a: "No. YouTube decides monetisation through its Partner Programme and its own rules. Bought views or subscribers do not guarantee eligibility." },
      { q: "How fast does it start?", a: "Most orders start automatically soon after payment. Speed depends on the service and quantity." },
    ],
  }),
  smmPage({
    slug: "facebook-followers",
    platform: "Facebook",
    search: "facebook",
    title: "Buy Facebook Page Likes, Followers & Post Likes | Facebook Growth — VerifyFlow",
    description: "Order Facebook page likes, followers, post likes and video views from your VerifyFlow wallet. Paste a public link and the order starts after payment.",
    kicker: "FACEBOOK GROWTH",
    h1: ["Facebook ", "page likes, followers and views", ""],
    lead: "Make a new Facebook page or post look active from day one. Choose a service, paste the public link and pay from your VerifyFlow wallet.",
    steps: [
      ["Pick a Facebook service", "Page likes, followers, post likes, video views and more, priced per 1,000."],
      ["Paste the public link", "Use the page link for page likes and followers, or the post or video link for likes and views."],
      ["Pay and track", "The order starts after payment, and progress shows on your orders page."],
    ],
    sections: [
      ["Pages, profiles and posts", [
        "Facebook pages and personal profiles use different links. Check which one the service asks for, copy the link from the address bar or the Share button and make sure it opens without signing in.",
        "If you are setting up a new page, you first need a Facebook account. See our Facebook verification number page if you want to keep that account off your personal number."
      ]],
    ],
    faqs: [
      { q: "How fast does it start?", a: "Most orders start automatically soon after payment. Speed depends on the service and quantity." },
      { q: "Can I order for a private group?", a: "No. Services need a public page, profile or post link that anyone can open." },
    ],
  }),
  smmPage({
    slug: "telegram-members",
    platform: "Telegram",
    search: "telegram",
    title: "Buy Telegram Members, Post Views & Reactions | Telegram Growth — VerifyFlow",
    description: "Order Telegram channel and group members, post views and reactions from your VerifyFlow wallet. Paste the public t.me link and the order starts after payment.",
    kicker: "TELEGRAM GROWTH",
    h1: ["Telegram ", "members, views and reactions", ""],
    lead: "Help a new Telegram channel or group look established. Choose a service, paste the public t.me link and pay from your VerifyFlow wallet.",
    steps: [
      ["Pick a Telegram service", "Channel or group members, post views, reactions and more, priced per 1,000."],
      ["Paste the public link", "Use the public t.me link of the channel or group, or the link of a specific post for views."],
      ["Pay and track", "The order starts after payment, and you can follow it on your orders page."],
    ],
    sections: [
      ["Public links only", [
        "Services work with public channels and groups that have a t.me username link. Private invite links usually cannot be used. Check which link each service expects before paying.",
        "Running a channel from a separate account? See our Telegram verification number page to register one without your personal number."
      ]],
    ],
    faqs: [
      { q: "Do members stay forever?", a: "Not always. People and accounts can leave over time, and some services describe a refill period. Read each service's description before ordering." },
      { q: "How fast does it start?", a: "Most orders start automatically soon after payment. Speed depends on the service and quantity." },
    ],
  }),
  smmPage({
    slug: "x-twitter-followers",
    platform: "X (Twitter)",
    search: "twitter",
    title: "Buy X (Twitter) Followers, Likes & Views | X Growth Services — VerifyFlow",
    description: "Order X (Twitter) followers, likes, reposts and views from your VerifyFlow wallet. Paste the public profile or post link and the order starts after payment.",
    kicker: "X (TWITTER) GROWTH",
    h1: ["X (Twitter) ", "followers, likes and views", ""],
    lead: "Give a new X profile or post an early push. Choose the service, paste the public link and pay from your VerifyFlow wallet.",
    steps: [
      ["Pick an X service", "Followers, likes, reposts, views and more, priced per 1,000."],
      ["Paste the public link", "Use the profile link for followers, or the post link for likes, reposts and views."],
      ["Pay and track", "The order starts after payment, and progress shows on your orders page."],
    ],
    sections: [
      ["Profile or post link?", [
        "Followers go to a profile (x.com/username). Likes, reposts and views go to a single post: open it, tap Share and copy the link. Protected (private) accounts cannot receive orders.",
        "Each service lists the quantity range and how the price is worked out, so you know the total before you pay."
      ]],
    ],
    faqs: [
      { q: "How fast does it start?", a: "Most orders start automatically soon after payment. Speed depends on the service and quantity." },
      { q: "Does it work for twitter.com links?", a: "Yes. x.com and twitter.com links point to the same profiles and posts." },
    ],
  }),
];

// ----------------------------------------------------------------------------------------------------------

const guides = [
  {
    slug: "receive-sms-verification-code-online",
    title: "How to Receive an SMS Verification Code Without Your Own Number — VerifyFlow Guide",
    h1: "How to receive an SMS verification code without using your own number",
    description: "A step-by-step guide to receiving WhatsApp, Telegram, Google and other SMS verification codes on a temporary number, and how to keep the account safe afterwards.",
    summary: "Use a temporary verification number: pick the app and country, enter the number on the app's sign-up screen and copy the code from your VerifyFlow account.",
    body: [
      ["Why apps ask for a phone number", [
        "Most apps confirm a new account by texting a one-time code (OTP) to a phone number. It proves a real person is signing up and gives the app a way to help you recover the account later.",
        "That is fine for your main account, but many people need more than one: a separate WhatsApp for a business, a Telegram account for a channel, a Gmail for a project. Using your personal number everywhere mixes these up and puts your number in places you may not want it."
      ]],
      ["Step 1: Choose the app and country", [
        "In the VerifyFlow marketplace, open SMS verification and search for the app, for example WhatsApp or Google. Each number is reserved for one app, so pick the exact app that will send the code.",
        "Choose a country with numbers in stock. If the app is meant for people in a certain country, a number from that country is usually the safest choice. The price for that app and country is shown before you pay."
      ]],
      ["Step 2: Enter the number in the app", [
        "Copy the number from your order. On the app's sign-up screen, select the same country code and type the rest of the number. Ask for the code by SMS: temporary numbers cannot answer voice calls."
      ]],
      ["Step 3: Copy the code from your account", [
        "Keep your VerifyFlow orders page open. When the SMS arrives, the code appears there automatically, often with the full message. Type it into the app and you are done.",
        "If no code arrives before the number expires, the number is cancelled and the amount goes back to your wallet, so you can try another country."
      ]],
      ["Step 4: Secure the account", [
        "A one-time number is for one code. Before it expires, add a recovery email and turn on two-step verification in the app. That way you never depend on the temporary number to sign in again. If you know the app will ask for the same number again, rent a number for 3 to 30 days instead."
      ]],
    ],
    related: ["/whatsapp-verification-number", "/telegram-verification-number", "/guides/one-time-number-vs-number-rental"],
  },
  {
    slug: "one-time-number-vs-number-rental",
    title: "One-Time Verification Number or Number Rental: Which Do You Need? — VerifyFlow Guide",
    h1: "One-time verification number or number rental: which do you need?",
    description: "The difference between a one-time OTP number and a rented virtual number, with simple examples to help you choose the right one before you pay.",
    summary: "Use a one-time number to receive a single sign-up code. Rent a number for 3 to 30 days if you need to receive messages on it more than once.",
    body: [
      ["One-time verification numbers", [
        "A one-time number is reserved for one app for a short time, long enough to receive a sign-up code. It is the cheapest option and the right one when you only need to get through the verification screen once.",
        "Good for: creating an account and securing it straight away with an email address and two-step verification."
      ]],
      ["Rented numbers", [
        "A rented number stays assigned to you for the period you choose: 3, 7, 14 or 30 days. Every SMS sent to it during that time appears on your orders page. Dedicated numbers are billed monthly.",
        "Good for: accounts that may ask you to verify again, receiving several codes over time, or testing an app or service for a few weeks."
      ]],
      ["A quick way to decide", [
        "Ask yourself: will this app send me another code on the same number later? If not, a one-time number is enough. If yes, or you are not sure, rent the number for the time you need.",
        "Either way, add a recovery email and two-step verification to the account. It is the best protection against losing access."
      ]],
    ],
    related: ["/otp-verification", "/virtual-numbers", "/guides/receive-sms-verification-code-online"],
  },
  {
    slug: "otp-code-not-received",
    title: "OTP Code Not Received? 7 Things to Check — VerifyFlow Guide",
    h1: "OTP code not received? Seven things to check",
    description: "What to do when a verification code does not arrive on your virtual number: common causes, quick fixes and what happens to your money if the number expires.",
    summary: "Check the country code, ask for SMS (not a call), wait a few minutes, refresh your order, and try another country if the app rejects the number. Expired numbers are refunded to your wallet.",
    body: [
      ["1. The country code does not match", [
        "Apps add the country code from the drop-down list on the sign-up screen. If it does not match the country of the number you bought, the SMS goes to a different number. Pick the right country and type the number again."
      ]],
      ["2. The app is calling instead of texting", [
        "Some apps offer a phone call or a code inside another app. Temporary numbers receive SMS only, so always choose \"Send SMS\" or \"Text me\"."
      ]],
      ["3. The SMS is simply slow", [
        "Most codes arrive within a few minutes, but senders are sometimes delayed. Wait a little before asking for a new code: asking again and again can make some apps slow down or block the request."
      ]],
      ["4. The page needs a refresh", [
        "Codes appear on your orders page automatically. If it has been a while, refresh the order status to make sure you are seeing the latest messages."
      ]],
      ["5. The app rejected the number", [
        "Apps limit how often a number can be used, and some do not accept numbers from certain countries. If the app says the number cannot be used, do not keep retrying it: buy one from another country."
      ]],
      ["6. You bought a number for a different app", [
        "Numbers are reserved for one app. A WhatsApp number will not receive a Telegram code. Check the app name on your order."
      ]],
      ["7. The number expired", [
        "If no code arrives before the number expires, it is cancelled and the amount goes back to your VerifyFlow wallet automatically. If something still looks wrong, contact support from any page with your order number. Never share a code you received with anyone, including support."
      ]],
    ],
    related: ["/otp-verification", "/faq", "/guides/receive-sms-verification-code-online"],
  },
  {
    slug: "fund-wallet-naira-card-transfer-ussd-crypto",
    title: "How to Fund Your VerifyFlow Wallet: Naira Card, Transfer, USSD or Crypto — VerifyFlow Guide",
    h1: "How to fund your VerifyFlow wallet with Naira or crypto",
    description: "Top up your VerifyFlow wallet by card, bank transfer or USSD through Squad, or with crypto through NOWPayments. Minimums, limits and what to do if a payment is pending.",
    summary: "Open your account, choose Wallet, enter an amount ($10 minimum with Squad, $5 with crypto, up to $1,000 per deposit) and pay. Your balance works for every service.",
    body: [
      ["Why VerifyFlow uses a wallet", [
        "Instead of paying for each order separately, you add money to your VerifyFlow wallet once and pay for numbers, boosters, proxies, domains and more from the same balance. Orders go through faster, and refunds for undelivered orders go straight back to the wallet."
      ]],
      ["Option 1: Card, bank transfer or USSD (Squad)", [
        "Squad lets you pay in Naira with a debit card, a bank transfer or USSD. Open your account, go to Wallet, enter the amount and choose Squad. The minimum is $10 per deposit.",
        "Your wallet balance is held in US dollars because suppliers price in dollars; the Naira amount for your top-up is shown before you pay."
      ]],
      ["Option 2: Crypto (NOWPayments)", [
        "Choose Crypto to pay with a supported cryptocurrency through NOWPayments. The minimum is $5 per deposit. Send the exact amount shown to the address on the payment page; the wallet is credited once the network confirms the payment."
      ]],
      ["Limits", [
        "Each deposit must be between the minimum for your method and $1,000."
      ]],
      ["If your bank says paid but the wallet is still pending", [
        "Some payments take a little time to confirm. Refresh your wallet after a few minutes. If it is still pending, contact support from any page with the top-up details from your wallet history, and do not pay a second time for the same top-up."
      ]],
    ],
    related: ["/virtual-number-nigeria", "/faq", "/otp-verification"],
  },
  {
    slug: "mobile-vs-residential-proxies",
    title: "Mobile vs Residential Proxies: What's the Difference? — VerifyFlow Guide",
    h1: "Mobile vs residential proxies: what is the difference?",
    description: "A plain-English explanation of mobile and residential proxies, rotating and static IPs, and how to choose the right proxy for your project.",
    summary: "Residential proxies use home internet connections; mobile proxies use mobile carrier networks. Rotating proxies change IP often, static ones keep the same IP.",
    body: [
      ["What a proxy does", [
        "A proxy is a server that sends your internet traffic on your behalf, so websites see the proxy's IP address instead of yours. People use proxies to see how a site looks from another country, to manage several accounts from different addresses, or to collect public data at scale."
      ]],
      ["Residential proxies", [
        "Residential proxies use IP addresses that internet providers give to homes. To a website, the traffic looks like it comes from an ordinary household connection in the chosen country. They are a good all-round choice for browsing and data collection."
      ]],
      ["Mobile proxies", [
        "Mobile proxies use IP addresses from mobile carriers (4G/5G networks). Many phones share the same carrier IP addresses, so websites tend to treat mobile IPs with care. Mobile proxies usually cost more than residential ones."
      ]],
      ["Rotating or static?", [
        "A rotating proxy changes its IP address regularly or on every request, which suits collecting data from many pages. A static proxy keeps the same IP address, which suits staying signed in to one account from one stable address."
      ]],
      ["Use proxies responsibly", [
        "Follow the rules of the sites you visit and the law where you are. VerifyFlow's Acceptable Use Policy explains what proxies may not be used for."
      ]],
    ],
    related: ["/mobile-proxies", "/acceptable-use", "/faq"],
  },
];

module.exports = { pages, guides };
