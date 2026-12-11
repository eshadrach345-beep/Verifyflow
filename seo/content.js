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
    a: "Fund your VerifyFlow wallet once with crypto through NOWPayments, or in Naira by card, bank transfer or USSD through Flutterwave or a direct bank transfer, then pay for numbers from your balance. The wallet page always shows the payment methods open right now."
  },
  rentalTip: "A one-time number is for receiving a code once. If the app may ask you to verify the same number again later, rent a number for 3 to 30 days instead.",
};

function otpPage(o) {
  return {
    kind: "otp",
    parent: OTP_PARENT,
    marketplace: "/dashboard?category=sms" + (o.search ? "&search=" + encodeURIComponent(o.search) : "") + (o.country ? "&country=" + o.country : "") + "#catalogue",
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
    title: "Virtual Numbers in Nigeria | OTP & SMS Verification Numbers for Nigerians — VerifyFlow",
    description: "Buy virtual numbers for WhatsApp, Telegram, Google and other apps from Nigeria. Top up your VerifyFlow wallet with crypto, or in Naira via Flutterwave or bank transfer, and get codes.",
    kicker: "FOR NIGERIA",
    h1: ["Virtual numbers for ", "verification in Nigeria", ""],
    lead: "VerifyFlow is built for Nigerian buyers: fund your wallet with crypto, or in Naira by card, bank transfer or USSD through Flutterwave or a direct bank transfer, then buy numbers from many countries to receive verification codes for WhatsApp, Telegram, Google, TikTok and hundreds of other apps.",
    steps: [
      ["Fund your wallet", "Top up from just $1 with crypto, or in Naira by card, bank transfer or USSD through Flutterwave or a direct bank transfer. Your balance is held in US dollars."],
      ["Choose the app and country", "Search for the app you need, pick a country with numbers in stock and see the price before you pay."],
      ["Read your code", "The code appears on your VerifyFlow orders page as soon as the SMS arrives."],
    ],
    sections: [
      ["Paying from Nigeria", [
        "Many verification services only take foreign cards or crypto. VerifyFlow works with Flutterwave and direct bank transfer so Nigerians can also top up the way they already pay for things: debit card, bank transfer or USSD. Crypto through NOWPayments is always available, and the wallet page shows which methods are open right now.",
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
      { q: "What is the minimum top-up?", a: "$1 with every payment method: crypto, Flutterwave (card, bank transfer or USSD) or a direct bank transfer. In Naira that is today's rate for $1. The maximum is $1,000 per deposit." },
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
  otpPage({
    slug: "x-twitter-verification-number",
    app: "X (Twitter)",
    search: "twitter",
    title: "X (Twitter) Verification Number | Receive the X SMS Code Online — VerifyFlow",
    description: "Receive the X (Twitter) verification code on a temporary number. Choose a country, pay from your VerifyFlow wallet and read the code in your account.",
    kicker: "X (TWITTER)",
    h1: ["A number for ", "X (Twitter) verification", ""],
    lead: "X can ask for a phone number when you sign up or when it wants to confirm an account. Buy an X number, enter it on the verification screen and read the code in your VerifyFlow account.",
    steps: [
      ["Pick X and a country", "Search the marketplace for Twitter and choose a country with numbers in stock. The price shows before you pay."],
      ["Enter it on X", "Type the number with its country code where X asks for a phone number and request a text message."],
      ["Copy the code", "The code appears on your VerifyFlow orders page as soon as the SMS arrives."],
    ],
    sections: [
      ["When X asks for a phone number", [
        "X may ask for a phone number at sign-up, when you turn on some features, or when it notices unusual activity and wants to confirm the account is real. Brands and social media managers often keep work accounts on a separate number instead of a personal one.",
        "A VerifyFlow number receives that one SMS for you. If X rejects the number or no code arrives before it expires, the amount goes back to your wallet."
      ]],
      ["Keep the account secure", [
        "Once you are in, add an email address and turn on two-factor authentication with an authenticator app in X's security settings, so you never depend on the temporary number to sign in."
      ]],
    ],
    tips: [
      "Ask X for a text message, not a call.",
      "If X says the number cannot be used, try another country instead of the same number again.",
    ],
    faqs: [
      { q: "How fast is the X code?", a: "The number is assigned when you pay, and most codes arrive within a few minutes of X sending the SMS." },
      { q: "Can I grow the account after?", a: "Yes. VerifyFlow also offers X followers, likes and views. See our X growth page." },
      { q: "Is it the same number for twitter.com and x.com?", a: "Yes. They are the same service, so search for Twitter in the marketplace." },
    ],
  }),
  otpPage({
    slug: "discord-verification-number",
    app: "Discord",
    search: "discord",
    title: "Discord Phone Verification Number | Receive the Discord SMS Code — VerifyFlow",
    description: "Need a phone number to join a Discord server or verify your account? Get a temporary Discord number from VerifyFlow and read the SMS code in your account.",
    kicker: "DISCORD",
    h1: ["Verify ", "Discord", " with a temporary number"],
    lead: "Some Discord servers only let members with a verified phone number chat. Buy a Discord number, add it in your account settings and read the code in your VerifyFlow account.",
    steps: [
      ["Pick Discord and a country", "Search the marketplace for Discord and choose a country with numbers in stock."],
      ["Add it in Discord", "Open User Settings > My Account, choose to add a phone number, enter it with the country code and send the code."],
      ["Copy the code", "The code appears on your VerifyFlow orders page as soon as the SMS arrives."],
    ],
    sections: [
      ["Why Discord asks for a phone number", [
        "Server owners can set a verification level that requires members to have a verified phone number before they can send messages. Discord itself may also ask for one if it sees unusual activity on an account.",
        "If you would rather not link your personal number to a gaming or community account, a VerifyFlow number receives the code for you."
      ]],
      ["Good to know", [
        "Discord lets one phone number be linked to one account at a time. Use the number for the account you are verifying, then protect that account with two-factor authentication in User Settings."
      ]],
    ],
    tips: [
      "Make sure the country you pick in Discord matches the number's country.",
      "If Discord says the number is not supported, cancel and try another country.",
    ],
    faqs: [
      { q: "Will it let me chat in phone-verified servers?", a: "Once the number is verified on your account, Discord treats the account as phone-verified, which is what those servers check for." },
      { q: "How fast is the code?", a: "The number is assigned when you pay, and most codes arrive within a few minutes of Discord sending the SMS." },
      { q: "Can I reuse the number for another account?", a: "Discord links a number to one account. Buy a new number for each account." },
    ],
  }),
  otpPage({
    slug: "snapchat-verification-number",
    app: "Snapchat",
    search: "snapchat",
    title: "Snapchat Verification Number | Get the Snapchat SMS Code Online — VerifyFlow",
    description: "Sign up or verify Snapchat with a temporary number. Choose a country, pay from your VerifyFlow wallet and read the Snapchat code in your account.",
    kicker: "SNAPCHAT",
    h1: ["A number for your ", "Snapchat", " account"],
    lead: "Create a Snapchat account for a brand or a second profile without sharing your personal number. Buy a Snapchat number and read the code in your VerifyFlow account.",
    steps: [
      ["Pick Snapchat and a country", "Search the marketplace for Snapchat and choose a country with numbers in stock."],
      ["Enter it in Snapchat", "When Snapchat asks for a phone number, enter it with its country code and request the code."],
      ["Copy the code", "The code appears on your VerifyFlow orders page as soon as the SMS arrives."],
    ],
    sections: [
      ["Keep your personal number private", [
        "Snapchat can suggest your account to people who have your phone number saved. A separate number keeps a brand or creator account apart from your personal contacts.",
        "Pick the country that matches the account, pay from your wallet and copy the code from your orders page."
      ]],
      ["After sign-up", [
        "Add an email address and turn on two-factor authentication in Snapchat's settings, so you can always get back into the account."
      ]],
    ],
    tips: ["Request the code by SMS.", "Keep the number's country and the country code in Snapchat the same."],
    faqs: [
      { q: "How fast is the Snapchat code?", a: "The number is assigned when you pay, and most codes arrive within a few minutes of Snapchat sending the SMS." },
      { q: "Can I use one number for several apps?", a: "No. Each number is reserved for one app, so buy a Snapchat number for Snapchat." },
      { q: "Which country should I choose?", a: "Usually the country where you or your audience are. Availability and price are shown live in the marketplace." },
    ],
  }),
  otpPage({
    slug: "microsoft-outlook-verification-number",
    app: "Microsoft",
    search: "microsoft",
    title: "Microsoft & Outlook Verification Number | Receive the Microsoft SMS Code — VerifyFlow",
    description: "Receive the SMS code Microsoft sends when you create an Outlook or Microsoft account. Choose a country, pay from your VerifyFlow wallet and get the code.",
    kicker: "MICROSOFT & OUTLOOK",
    h1: ["A number for ", "Microsoft and Outlook", ""],
    lead: "Microsoft sometimes asks for a phone number before it lets you finish a new Outlook, Hotmail or Microsoft account. Buy a Microsoft number and read the code in your VerifyFlow account.",
    steps: [
      ["Pick Microsoft and a country", "Search the marketplace for Microsoft and choose a country with numbers in stock."],
      ["Enter it on the Microsoft screen", "When Microsoft asks you to verify with a phone, choose the country, enter the number and ask for a text."],
      ["Copy the code", "The code appears on your VerifyFlow orders page as soon as the SMS arrives."],
    ],
    sections: [
      ["When Microsoft asks for a phone number", [
        "Microsoft may ask for a phone number while you create an account, or later when it wants to confirm a sign-in. A Microsoft number lets you finish that step without using your own SIM.",
        "The same Microsoft account is used for Outlook, Teams, OneDrive, Xbox and more."
      ]],
      ["Keep the account recoverable", [
        "Add a recovery email and turn on two-step verification with the Microsoft Authenticator app. You can then sign in and recover the account without the temporary number."
      ]],
    ],
    tips: ["Choose \"Text\" rather than \"Call\" on the Microsoft screen.", "If Microsoft refuses the number, try a different country."],
    faqs: [
      { q: "Does it work for Outlook and Hotmail?", a: "Yes. Outlook and Hotmail addresses are Microsoft accounts, so a Microsoft number covers the sign-up." },
      { q: "How fast is the code?", a: "The number is assigned when you pay, and most codes arrive within a few minutes of Microsoft sending the SMS." },
      { q: "Can I use it for Xbox or Teams?", a: "They all use your Microsoft account, so one verified account works across them." },
    ],
  }),
  otpPage({
    slug: "amazon-verification-number",
    app: "Amazon",
    search: "amazon",
    title: "Amazon Verification Number | Receive the Amazon OTP by SMS — VerifyFlow",
    description: "Get a temporary number to receive the Amazon one-time password (OTP) by SMS. Choose a country, pay from your VerifyFlow wallet and read the code in your account.",
    kicker: "AMAZON",
    h1: ["Receive the ", "Amazon OTP", " online"],
    lead: "Amazon sends a one-time password by SMS to confirm a mobile number on new accounts. Buy an Amazon number, enter it on the sign-up screen and read the OTP in your VerifyFlow account.",
    steps: [
      ["Pick Amazon and a country", "Search the marketplace for Amazon and choose a country with numbers in stock."],
      ["Enter it on Amazon", "Type the number with its country code where Amazon asks for a mobile number."],
      ["Copy the OTP", "The code appears on your VerifyFlow orders page as soon as the SMS arrives."],
    ],
    sections: [
      ["Which Amazon store?", [
        "Amazon runs separate stores in different countries. Pick a number from the country of the store you are signing up for, because Amazon often expects a local mobile number.",
        "If Amazon does not send the code before the number expires, the amount goes back to your wallet and you can try again."
      ]],
      ["Protect your account", [
        "Turn on Amazon's two-step verification with an authenticator app after sign-up, and keep your email address up to date so you can always recover the account."
      ]],
    ],
    tips: ["Use a number from the same country as the Amazon store.", "Ask for the code by text message."],
    faqs: [
      { q: "How fast is the Amazon OTP?", a: "The number is assigned when you pay, and most codes arrive within a few minutes of Amazon sending the SMS." },
      { q: "Will Amazon text me again later?", a: "It may, for example when you sign in on a new device. Add an authenticator app, or rent a number for 3 to 30 days if you need to receive more texts." },
      { q: "Does it work for Amazon seller accounts?", a: "Seller sign-up has its own identity checks beyond SMS. A number only helps with the SMS step." },
    ],
  }),
  otpPage({
    slug: "linkedin-verification-number",
    app: "LinkedIn",
    search: "linkedin",
    title: "LinkedIn Verification Number | Receive the LinkedIn SMS Code — VerifyFlow",
    description: "Receive the LinkedIn verification code on a temporary number. Choose a country, pay from your VerifyFlow wallet and read the code in your account.",
    kicker: "LINKEDIN",
    h1: ["A number for ", "LinkedIn verification", ""],
    lead: "LinkedIn may ask you to confirm a phone number to secure an account. Buy a LinkedIn number, enter it when asked and read the code in your VerifyFlow account.",
    steps: [
      ["Pick LinkedIn and a country", "Search the marketplace for LinkedIn and choose a country with numbers in stock."],
      ["Enter it on LinkedIn", "Type the number with its country code when LinkedIn asks for a phone number."],
      ["Copy the code", "The code appears on your VerifyFlow orders page as soon as the SMS arrives."],
    ],
    sections: [
      ["When LinkedIn asks for a phone number", [
        "LinkedIn can ask for a phone number to confirm a new account or to secure an existing one. Recruiters, agencies and businesses sometimes keep company accounts on a separate number.",
        "A VerifyFlow number receives that SMS for you. If no code arrives before it expires, the amount returns to your wallet."
      ]],
      ["Keep the account secure", [
        "Add a backup email and turn on two-step verification with an authenticator app in LinkedIn's sign-in and security settings."
      ]],
    ],
    tips: ["Ask for the code by SMS.", "Use the same country for the number and the country code on LinkedIn."],
    faqs: [
      { q: "How fast is the LinkedIn code?", a: "The number is assigned when you pay, and most codes arrive within a few minutes of LinkedIn sending the SMS." },
      { q: "Can I use it for a company page?", a: "Company pages are managed from a personal LinkedIn account, which you can verify with the number." },
      { q: "Which country should I pick?", a: "Usually the country of the account. Availability and price are shown live in the marketplace." },
    ],
  }),
  ...[
    ["usa", "us", "USA", "US", "+1", "United States"],
    ["uk", "gb", "UK", "UK", "+44", "United Kingdom"],
    ["canada", "ca", "Canada", "Canadian", "+1", "Canada"],
    ["malaysia", "my", "Malaysia", "Malaysian", "+60", "Malaysia"],
    ["indonesia", "id", "Indonesia", "Indonesian", "+62", "Indonesia"],
    ["india", "in", "India", "Indian", "+91", "India"],
    ["philippines", "ph", "Philippines", "Philippine", "+63", "the Philippines"],
    ["thailand", "th", "Thailand", "Thai", "+66", "Thailand"],
    ["vietnam", "vn", "Vietnam", "Vietnamese", "+84", "Vietnam"],
    ["south-africa", "za", "South Africa", "South African", "+27", "South Africa"],
    ["ghana", "gh", "Ghana", "Ghanaian", "+233", "Ghana"],
    ["kenya", "ke", "Kenya", "Kenyan", "+254", "Kenya"],
    ["germany", "de", "Germany", "German", "+49", "Germany"],
    ["france", "fr", "France", "French", "+33", "France"],
    ["netherlands", "nl", "Netherlands", "Dutch", "+31", "the Netherlands"],
    ["poland", "pl", "Poland", "Polish", "+48", "Poland"],
    ["brazil", "br", "Brazil", "Brazilian", "+55", "Brazil"],
  ].map(([slugPart, code, short, adj, dial, full]) => otpPage({
    slug: slugPart + "-number-for-verification",
    app: adj + " numbers",
    name: adj + " number for verification",
    note: "Temporary " + dial + " numbers",
    search: "",
    country: code,
    cta: "See " + adj + " numbers",
    title: `${adj} Phone Number for Verification | Temporary ${dial} Numbers for SMS Codes — VerifyFlow`,
    description: `Get a temporary ${full} (${dial}) number to receive SMS verification codes for WhatsApp, Telegram, Google and other apps. Pay from your VerifyFlow wallet.`,
    kicker: short.toUpperCase(),
    h1: ["", adj + " phone numbers", " for verification"],
    lead: `Some apps and websites only accept a ${full} phone number. Pick the app, choose ${full} and receive the SMS code on a temporary ${dial} number in your VerifyFlow account.`,
    chips: ["Pick the app", `${dial} numbers when in stock`, "Code shows in your account", "Refund if no code"],
    steps: [
      [`Choose ${full}`, `Open the SMS verification marketplace with ${full} selected, then search for the app that will send the code.`],
      ["Enter the number in the app", `Copy the number, select ${full} (${dial}) as the country in the app and request a text message.`],
      ["Copy the code", "The code appears on your VerifyFlow orders page as soon as the SMS arrives."],
    ],
    sections: [
      [`When you need a ${adj} number`, [
        `Some services are only available in ${full}, or only accept local numbers when you sign up. People abroad, travellers and businesses testing a ${full} launch use a temporary ${adj} number to receive that one code.`,
        `Each number is reserved for the app you choose. Stock and prices for ${full} change during the day, and the marketplace always shows what is available right now.`
      ]],
      ["One-time number or rental?", [
        "A one-time number receives a code once. If the service will text you again on the same number, rent a number for 3 to 30 days instead."
      ]],
    ],
    tips: [
      `Turn on a VPN or proxy set to ${short} before you request the code and while you use the app. Without it the code may not work, or the app may disable the number.`,
      `If ${full} is out of stock for your app, check again later: stock changes through the day.`,
      "Search for the app first: price and stock are different for every app in " + full + ".",
    ],
    faqs: [
      { q: `Is it a real ${adj} number?`, a: `It is a temporary number with the ${full} country code (${dial}), used to receive SMS codes for the app you pick. It cannot make calls.` },
      { q: "Can I receive calls?", a: "No. Verification numbers receive SMS only, so always ask the app for a text message." },
      { q: `Is ${full} always available?`, a: "Not always. Stock depends on the app and changes during the day. The marketplace shows live availability and prices." },
    ],
  })),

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
    description: "Top up your VerifyFlow wallet in Naira through Flutterwave or a direct bank transfer, or with crypto through NOWPayments. Minimums, limits and what to do if a payment is pending.",
    summary: "Open your account, choose Wallet, enter an amount ($1 minimum with every method, up to $1,000 per deposit) and pay. Your balance works for every service.",
    body: [
      ["Why VerifyFlow uses a wallet", [
        "Instead of paying for each order separately, you add money to your VerifyFlow wallet once and pay for numbers, boosters, proxies, domains and more from the same balance. Orders go through faster, and refunds for undelivered orders go straight back to the wallet."
      ]],
      ["Option 1: Naira by bank transfer or Flutterwave", [
        "Pay in Naira by direct bank transfer from any Nigerian bank app, or through Flutterwave with a debit card, bank transfer or USSD. Open your account, go to Wallet, enter the amount and choose Bank transfer or Flutterwave. The minimum is $1 per deposit (in Naira at today's rate).",
        "Your wallet balance is held in US dollars because suppliers price in dollars; the Naira amount for your top-up is shown before you pay."
      ]],
      ["Option 2: Crypto (NOWPayments)", [
        "Choose Crypto to pay with a supported cryptocurrency through NOWPayments. The minimum is $1 per deposit, though some coins need more on the NOWPayments side. Send the exact amount shown to the address on the payment page; the wallet is credited once the network confirms the payment."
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
  {
    slug: "refer-and-earn-cash",
    title: "VerifyFlow Referral Program: Earn 5% Cash on Every Order — How It Works",
    h1: "VerifyFlow referral program: earn 5% cash on every order",
    description: "How the VerifyFlow refer-and-earn program works: get your link, earn 5% of each order your referrals place, and withdraw to your bank account or USDT wallet from $10.",
    summary: "Share your personal link. When people who join through it place orders, you earn 5% of each order's value, and you can withdraw to a bank account or USDT wallet once you have $10.",
    body: [
      ["How it works", [
        "Every VerifyFlow account has a personal referral link. Anyone who creates an account through your link is linked to you, and every product order they place earns you a commission of 5% of the order value.",
        "You can follow link visits, sign-ups, referred orders and your earnings on the Refer & earn page in your account."
      ]],
      ["When you get paid", [
        "Earnings become available 7 days after an order is completed. Once you have at least $10 available, request a payout to your bank account or to a USDT wallet (TRC20, BEP20 or ERC20). Payouts are made within 3 business days."
      ]],
      ["What counts", [
        "Commission is earned on product orders such as verification numbers, number rentals, social boosters and proxies. Domain names and Website Builder plans are not included. Orders that fail, are cancelled or are refunded do not earn commission."
      ]],
      ["Where to share your link", [
        "The people most likely to use VerifyFlow are those who already need verification numbers or social growth: small businesses, social media managers, creators and tech communities. Share honestly: explain what VerifyFlow does and how you use it.",
        "Referring yourself, creating extra accounts or using misleading promotion is not allowed and forfeits your earnings."
      ]],
    ],
    related: ["/otp-verification", "/social-media-boosters", "/guides/fund-wallet-naira-card-transfer-ussd-crypto"],
  },
  {
    slug: "whatsapp-business-separate-number",
    title: "How to Set Up WhatsApp Business With a Separate Number — VerifyFlow Guide",
    h1: "How to set up WhatsApp Business with a separate number",
    description: "Keep customer chats away from your personal WhatsApp: a step-by-step guide to registering WhatsApp Business on a separate number and keeping the account secure.",
    summary: "Install WhatsApp Business, register it with a separate number, confirm the SMS code, then set up your business profile and two-step verification.",
    body: [
      ["Why use a separate number", [
        "Mixing customers and family in one WhatsApp gets messy fast. A separate WhatsApp Business account gives you a business profile, catalogue, quick replies and away messages, while your personal chats stay private."
      ]],
      ["Step 1: Choose the number", [
        "WhatsApp Business needs a number that is not already registered on another WhatsApp account. Use a second SIM, or a VerifyFlow WhatsApp number. If you will need to verify the same number again later, for example on a new phone, rent the number for 3 to 30 days rather than buying a one-time number."
      ]],
      ["Step 2: Register WhatsApp Business", [
        "Install WhatsApp Business, accept the terms and enter the number with the correct country code. Choose to receive the code by SMS, then type the 6-digit code when it arrives."
      ]],
      ["Step 3: Set up your profile", [
        "Add your business name, category, description, opening hours and website. Customers see this before they message you, so keep it clear and accurate."
      ]],
      ["Step 4: Secure the account", [
        "Turn on two-step verification in Settings > Account and add an email address. That PIN protects your business account if anyone ever tries to register your number on another phone."
      ]],
    ],
    related: ["/whatsapp-verification-number", "/virtual-numbers", "/guides/one-time-number-vs-number-rental"],
  },
  {
    slug: "choose-country-for-verification-number",
    title: "Which Country Should I Choose for a Verification Number? — VerifyFlow Guide",
    h1: "Which country should you choose for a verification number?",
    description: "How to pick the right country for an SMS verification number: matching the app's region, price and stock differences, and what to do if a country does not work.",
    summary: "Pick the country the app or account belongs to. If it is out of stock or the app rejects the number, try a nearby or widely accepted country. Expired numbers are refunded.",
    body: [
      ["Start with the account's country", [
        "Many apps link your account to the country of your phone number: the language, the content you see and sometimes which features you get. If the account is for a particular market, choose a number from that country."
      ]],
      ["Price and stock differ by country", [
        "Each app and country combination has its own price and stock, and both change during the day. The marketplace shows live prices and what is in stock before you pay."
      ]],
      ["If the app rejects the number", [
        "Some apps limit how often a number can be used, or do not accept numbers from certain countries. If the app says the number cannot be used, do not keep retrying it: cancel or let it expire, and try another country. If no code arrives before the number expires, the amount goes back to your wallet."
      ]],
      ["Match the country code in the app", [
        "Whatever you choose, select the same country in the app's country list before typing the number. A mismatched country code is the most common reason a code never arrives."
      ]],
    ],
    related: ["/otp-verification", "/usa-number-for-verification", "/guides/otp-code-not-received"],
  },
  {
    slug: "are-virtual-numbers-safe",
    title: "Are Virtual Phone Numbers Safe? Privacy Tips for SMS Verification — VerifyFlow Guide",
    h1: "Are virtual phone numbers safe to use for verification?",
    description: "What a temporary verification number protects, what it does not, and simple steps to keep accounts you create with one secure and recoverable.",
    summary: "A temporary number keeps your personal number private, but it is only meant for receiving a code. Secure every account with an email and two-step verification so you never depend on the number again.",
    body: [
      ["What a temporary number protects", [
        "Every app you give your personal number to can link it to your identity, show it to contacts or use it for marketing. A temporary number lets you receive the sign-up code without handing out your own number."
      ]],
      ["What it does not do", [
        "A temporary number is not a long-term phone line. After it expires, you cannot receive new codes on it. If an app ever needs to text you again to sign in or recover the account, you will not get that message."
      ]],
      ["Make the account independent of the number", [
        "Right after signing up, add an email address you control and turn on two-step verification with an authenticator app. Then the account no longer depends on the temporary number. If an app keeps asking for SMS codes, rent a number for 3 to 30 days instead."
      ]],
      ["Use it lawfully", [
        "Use numbers only for accounts you are allowed to create, and follow each app's rules. VerifyFlow's Acceptable Use Policy explains what our services may not be used for. Never share a verification code with anyone else."
      ]],
    ],
    related: ["/guides/one-time-number-vs-number-rental", "/acceptable-use", "/otp-verification"],
  },

  {
    slug: "smm-panel-reseller-api",
    updated: "2026-12-11",
    title: "SMM Panel Reseller API (Standard v2) with 15% Off — VerifyFlow Guide",
    h1: "Connect your SMM panel to VerifyFlow with the reseller API",
    description: "Resell VerifyFlow followers, likes and views from your own panel. Standard SMM API v2 (services, add, status, balance), keys in your account and 15% off retail prices.",
    summary: "Create an API key in your account, point your panel at https://www.verifyflow.live/api/v2 and use the usual services, add, status and balance actions. Orders placed with a key get 15% off.",
    body: [
      ["Who the reseller API is for", [
        "If you run your own SMM panel, website or bot, the reseller API lets your customers' orders go straight to VerifyFlow. You keep your own prices and branding; VerifyFlow delivers the followers, likes and views."
      ]],
      ["It speaks the standard SMM API v2", [
        "Most panel scripts already support it. Send POST requests to https://www.verifyflow.live/api/v2 with your key and one of these actions: services (the list with prices), add (place an order), status (one or many orders) and balance (your wallet).",
        "Refill and cancel are not offered through the API. The full reference, with examples, is on the API docs page."
      ]],
      ["Get your key", [
        "Sign in, open your account and go to Reseller API. To create a key, your wallet needs at least $15. The key is shown once, so store it safely; you can make a new one at any time and the old one stops working."
      ]],
      ["Reseller pricing", [
        "Orders placed with an API key are charged 15% less than the prices shown on the website. Accounts with an active key top up from $15 at a time."
      ]],
    ],
    related: ["/api-docs", "/social-media-boosters", "/instagram-followers"],
  },
  {
    slug: "grow-social-media-followers-safely",
    updated: "2026-12-11",
    title: "How to Order Followers, Likes and Views Safely — VerifyFlow Guide",
    h1: "How to order followers, likes and views without risking your account",
    description: "A practical guide to social media boosters: what to order first, how to give the right link, how delivery works and how to keep your Instagram, TikTok or YouTube account safe.",
    summary: "Keep the account public, paste the exact profile or post link, start with a small order and spread larger ones over time. Orders start automatically after payment from your VerifyFlow wallet.",
    body: [
      ["Pick the right service", [
        "Followers raise the number on a profile; likes and views go on one post or video. In the marketplace, open Social media boosters, choose the platform (Instagram, TikTok, YouTube, Facebook, Telegram, X and more) and read each service's description for its speed and start time."
      ]],
      ["Give the exact link", [
        "For followers, paste the profile link. For likes or views, paste the link to that one post or video. The account must be public while the order runs, or it cannot be delivered."
      ]],
      ["Start small, then scale", [
        "Try a small quantity first to see how the service behaves on your account. For big numbers, place several smaller orders over a few days instead of one huge order, so growth looks natural."
      ]],
      ["Paying and tracking", [
        "Fund your wallet once (from $1) and pay for any order from it. The order starts automatically, and its status updates in your account. If an order cannot be delivered, the unused amount goes back to your wallet."
      ]],
    ],
    related: ["/social-media-boosters", "/instagram-followers", "/tiktok-followers"],
  },
  {
    slug: "domain-and-business-email",
    updated: "2026-12-11",
    title: "Register a Domain and Get Business Email on Your Own Name — VerifyFlow Guide",
    h1: "How to get a domain name and a business email address",
    description: "Search and register a domain, renew it on time and set up email inboxes like hello@yourbrand.com, all paid from one VerifyFlow wallet.",
    summary: "Search your name in Domains, register it from your wallet, then add Business email to create inboxes on that domain.",
    body: [
      ["Find a name", [
        "Open Domains on VerifyFlow and type the name you want. Available endings such as .com show with their yearly price. Short, easy-to-spell names work best for customers."
      ]],
      ["Register and renew", [
        "Pay from your wallet to register the domain. It appears in your account, where you can renew it before it expires so you never lose the name."
      ]],
      ["Add business email", [
        "With Business email you can create inboxes on your own domain, for example hello@yourbrand.com or sales@yourbrand.com, which look more trustworthy than a free email address."
      ]],
      ["Put a website on it", [
        "Hosting and the website builder let you publish a site on the same domain, so your name, email and website all match."
      ]],
    ],
    related: ["/domains", "/business-email", "/hosting"],
  },

  {
    slug: "grow-youtube-channel-views",
    updated: "2026-12-11",
    title: "How to Grow YouTube Views and Subscribers for a New Channel — VerifyFlow Guide",
    h1: "How to get more views on a new YouTube channel",
    description: "Practical steps for a new YouTube channel: titles and thumbnails that get clicks, Shorts, posting rhythm, and how to use view and subscriber boosters sensibly.",
    summary: "Make the first seconds and the thumbnail count, post Shorts regularly, link your videos everywhere you already have an audience, and use small boosts to help good videos get noticed.",
    body: [
      ["Win the click first", [
        "A video only gets watched if people click it. Use a clear, specific title (what the viewer gets) and a thumbnail with one face or object and a few large words. Look at what already works in your topic and make yours clearer, not longer."
      ]],
      ["Keep people watching", [
        "Start with the most interesting moment, not a long introduction. Cut pauses. YouTube recommends videos people watch for longer, so a tight 4-minute video often beats a slow 15-minute one."
      ]],
      ["Post Shorts and keep a rhythm", [
        "Shorts reach new viewers quickly. Turn the best moment of each long video into a Short with a link to the full video. Posting on the same days every week helps viewers come back."
      ]],
      ["Share where your audience already is", [
        "Put the link in your WhatsApp status, Telegram channel, Instagram bio and X posts. Early views from real people tell YouTube the video is worth showing to more."
      ]],
      ["Using boosters sensibly", [
        "On VerifyFlow you can order YouTube views, likes and subscribers. Use them on your best videos, start with small amounts, paste the exact video or channel link and keep the video public while the order runs. Content still matters most: boosts help good videos get noticed, they do not replace them."
      ]],
    ],
    related: ["/youtube-views", "/social-media-boosters", "/guides/grow-social-media-followers-safely"],
  },
  {
    slug: "grow-telegram-channel-members",
    updated: "2026-12-11",
    title: "How to Grow a Telegram Channel or Group — VerifyFlow Guide",
    h1: "How to grow your Telegram channel or group",
    description: "Steps to grow a Telegram channel: a clear name and description, a pinned welcome post, regular posting, cross-promotion and how to use member boosters.",
    summary: "Make the channel easy to understand at a glance, post on a schedule, promote it on your other platforms and partner with similar channels; add members boosts once there is content worth staying for.",
    body: [
      ["Make it clear in five seconds", [
        "Use a name people would search for, a simple profile picture and a one-line description of what members get (for example \"Daily Lagos job openings\"). Pin a welcome post that explains the rules and what to expect."
      ]],
      ["Post on a schedule", [
        "Channels that post at the same times every day keep members. Mix useful posts, short videos and polls. Ask questions so people reply and share."
      ]],
      ["Promote it everywhere you already are", [
        "Add the t.me link to your WhatsApp status, Instagram bio, X profile and YouTube descriptions. Swap shout-outs with channels of a similar size in your topic."
      ]],
      ["Using member boosters", [
        "VerifyFlow offers Telegram members and post views. Add them after the channel has a good set of posts, start small and paste the public channel or group link. Real members stay when the content is useful, so keep posting."
      ]],
    ],
    related: ["/telegram-members", "/telegram-verification-number", "/guides/grow-social-media-followers-safely"],
  },

];

module.exports = { pages, guides };
