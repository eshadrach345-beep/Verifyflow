"use strict";

const PLATFORM_RULES = [
  ["Instagram", /instagram|\big\b|ig\s+(?:followers?|likes?|views?)/i],
  ["TikTok", /tiktok|tik tok/i],
  ["YouTube", /youtube|\byt\b|subscribers?\s+(?:on|for)\s+youtube/i],
  ["Facebook", /facebook|\bfb\b/i],
  ["Telegram", /telegram/i],
  ["X (Twitter)", /twitter|\bx\s*(?:\(|platform)|retweets?|tweet/i],
  ["Spotify", /spotify/i],
  ["Twitch", /twitch/i],
  ["Discord", /discord/i],
  ["Snapchat", /snapchat/i],
  ["Threads", /threads/i],
  ["LinkedIn", /linkedin/i],
  ["Pinterest", /pinterest/i]
];
const ACTION_RULES = [
  ["Followers", /followers?|follow(?:ing)?|profile visits?/i],
  ["Likes", /likes?|hearts?|favourites?|favorites?/i],
  ["Story Views", /story\s+views?/i],
  ["Views", /views?|impressions?|reach/i],
  ["Comments", /comments?|replies?/i],
  ["Shares", /shares?|reposts?|retweets?/i],
  ["Subscribers", /subscribers?|subs\b/i],
  ["Members", /members?|group joins?|channel joins?/i],
  ["Reactions", /reactions?|votes?/i],
  ["Saves", /saves?|bookmarks?/i],
  ["Watch Time", /watch\s*time|hours?\s*watch/i],
  ["Live Viewers", /live\s*viewers?|stream\s*viewers?/i],
  ["Plays", /plays?|streams?/i],
  ["Reviews", /reviews?|ratings?/i],
  ["Website Traffic", /website\s*(?:traffic|visitors?)|organic\s*traffic/i],
  ["SEO", /seo|backlinks?|domain\s*authority/i]
];

function classifySmmService(service = {}) {
  const source = [service.category, service.type, service.name, service.description]
    .map(value => String(value || "")).join(" ").replace(/\s+/g, " ").trim();
  const platformMatch = PLATFORM_RULES.find(([, pattern]) => pattern.test(source));
  const actionMatch = ACTION_RULES.find(([, pattern]) => pattern.test(source));
  const hasPlatformEvidence = Boolean(platformMatch);
  const hasActionEvidence = Boolean(actionMatch);
  const platform = platformMatch ? platformMatch[0] : "Other";
  const subcategory = actionMatch ? actionMatch[0] : "Other";
  const confidence = hasPlatformEvidence && hasActionEvidence ? "high"
    : hasPlatformEvidence || hasActionEvidence ? "medium" : "low";
  return {
    platform,
    category: platform,
    subcategory,
    classificationStatus: confidence === "low" ? "needs_review" : confidence,
    confidence
  };
}

function describeSmmServiceName(value,suppliedDescription="",platform=""){
 const fullName=String(value||"").replace(/[\u0000-\u001f\u007f]/g," ").replace(/\s+/g," ").trim();
 const specStart=fullName.search(/\s+\[(?:\s*(?:max|start(?:\s+time)?|speed|refill|drop|guarantee|duration|quality|limit|average|delivery|time)\s*(?::|\b))/i);
 const summary=(specStart>0?fullName.slice(0,specStart):fullName).trim()||fullName;
 const provided=String(suppliedDescription||"").replace(/\s+/g," ").trim();
 const description=provided||summary||"Social media service";
 let displayName=summary;
 const p=String(platform||"").trim();
 if(p){const at=displayName.toLowerCase().indexOf(p.toLowerCase());if(at>=0)displayName=(displayName.slice(0,at)+" "+displayName.slice(at+p.length)).replace(/\s+/g," ").trim().replace(/^[\s|:·–—-]+/,"");}
 return {displayName:displayName||summary||"Service",summary:description,fullName,
  fullDescription:[provided,fullName&&fullName.toLowerCase()!==provided.toLowerCase()?fullName:""].filter(Boolean).join(" · ")||fullName||description};
}
module.exports={classifySmmService,describeSmmServiceName,PLATFORM_RULES,ACTION_RULES};
