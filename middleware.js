// Website Builder custom domains.
// A visitor on a customer's own domain (bought on VerifyFlow and connected in the
// builder) is shown that customer's website. VerifyFlow's own addresses are
// passed straight through, untouched.
export const config = {
  runtime: "edge",
  // Page paths only: never API calls or files with an extension (scripts, styles, images).
  matcher: ["/((?!api/|.*\\.[A-Za-z0-9]{1,8}$).*)"]
};

// VerifyFlow's own domains are always platform hosts; VERIFYFLOW_PLATFORM_HOSTS can add more.
const PLATFORM = ["verifyflow.live", "verifyflow.us.ci", ...String(process.env.VERIFYFLOW_PLATFORM_HOSTS || "").split(",")].map(h => h.trim().toLowerCase()).filter(Boolean);

export function isPlatformHost(host) {
  const h = String(host || "").toLowerCase().split(":")[0];
  if (!h || h === "localhost" || h === "127.0.0.1" || h.endsWith(".vercel.app")) return true;
  return PLATFORM.some(own => h === own || h.endsWith("." + own));
}

const passThrough = () => new Response(null, { headers: { "x-middleware-next": "1" } });

export default function middleware(request) {
  const url = new URL(request.url);
  let host = request.headers.get("host") || url.hostname;
  // Preview deployments only: ?vf_host=example.com simulates a customer domain for testing.
  if (process.env.VERCEL_ENV === "preview" && url.searchParams.get("vf_host")) host = url.searchParams.get("vf_host");
  if (isPlatformHost(host) || url.pathname.startsWith("/s/")) return passThrough();
  return new Response(null, { headers: { "x-middleware-rewrite": new URL("/site", url).toString() } });
}
