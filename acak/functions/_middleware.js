// Sign-in for acak.gareth.my.id, the same shared-code gate as meals and videos.gareth.my.id. Runs before every request,
// so neither the page nor its script is served without a session.
//
// ACCESS_CODES   secret: {"name": sha256 of the normalised code}. Codes are never stored in clear; one name per code,
//                so a code can be retired on its own.
// SESSION_SECRET secret: signs the session cookie, "<name>.<expiry>.<hmac>", so it cannot be forged.

const COOKIE = "acak_session";
const DAYS = 30;
const enc = new TextEncoder();
const PUBLIC = new Set(["/favicon.svg", "/favicon.ico"]);

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const normalise = (code) => String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

async function sign(secret, msg) {
	const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
	return b64url(await crypto.subtle.sign("HMAC", key, enc.encode(msg)));
}

function same(a, b) {
	if (a.length !== b.length) return false;
	let d = 0;
	for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
	return d === 0;
}

const readCodes = (env) => {
	try {
		return JSON.parse(env.ACCESS_CODES);
	} catch {
		return null;
	}
};

async function sessionUser(request, env) {
	const m = (request.headers.get("cookie") || "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
	if (!m) return null;
	let value;
	try {
		value = decodeURIComponent(m[1]);
	} catch {
		return null;
	}
	// "<name>.<expiry>.<hmac>", split from the right so a name may contain a dot
	const b = value.lastIndexOf("."), a = value.lastIndexOf(".", b - 1);
	if (a <= 0) return null;
	const [name, exp, sig] = [value.slice(0, a), value.slice(a + 1, b), value.slice(b + 1)];
	if (!exp || !sig || Date.now() > +exp) return null;
	// the signature covers the code's current hash, so retiring the name or changing its code signs its holders out at once
	const codes = readCodes(env);
	if (!codes || !Object.hasOwn(codes, name)) return null;
	return same(sig, await sign(env.SESSION_SECRET, `${name}.${exp}.${codes[name]}`)) ? name : null;
}

async function matchCode(code, env) {
	const codes = readCodes(env);
	if (!codes) throw new Error("ACCESS_CODES is not valid JSON");
	const h = hex(await crypto.subtle.digest("SHA-256", enc.encode(normalise(code))));
	let who = null;
	for (const [name, want] of Object.entries(codes)) if (same(h, want)) who = name;
	return who;
}

// A same-site path only. Browsers read "/\\host" and "/<tab>/host" as "//host", so a prefix check is not
// enough: resolve against a placeholder origin and keep the result only if it stayed there.
const HERE_ORIGIN = "https://acak.invalid";
const safeNext = (n) => {
	if (typeof n !== "string" || !n.startsWith("/")) return "/";
	try {
		const u = new URL(n, HERE_ORIGIN);
		const out = u.pathname + u.search + u.hash;
		return u.origin === HERE_ORIGIN && !out.startsWith("//") ? out : "/";
	} catch {
		return "/";
	}
};

// served in place at the address asked for, so a link full of settings survives the sign-in untouched
function page(next, error = "", status = 401) {
	const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
	return new Response(
		`<!doctype html><html lang="id"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><title>Tantangan acak · masuk</title><style>
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:16px;background:#14120f;color:#ece8e1;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
form{width:100%;max-width:360px;display:grid;gap:14px;padding:28px 24px;border:1px solid #34302a;border-radius:14px;background:#1c1915}
small{color:#ef9b72;font-size:.75rem;letter-spacing:.14em;text-transform:uppercase}
h1{margin:0;font:400 1.9rem/1.15 Georgia,"Times New Roman",serif}p{margin:0;color:#a9a397}
input{min-height:48px;padding:10px 14px;border:1px solid #34302a;border-radius:10px;background:#14120f;color:#ece8e1;font:inherit;font-size:1.15rem;letter-spacing:.1em;text-transform:uppercase}
input:focus{outline:2px solid #ef9b72;outline-offset:1px}
button{min-height:48px;border:0;border-radius:999px;background:#ef9b72;color:#1a1208;font:inherit;font-weight:600;cursor:pointer}
.err{color:#ff8a7a}</style></head><body>
<form method="post" action="/login"><small>Tantangan acak</small><h1>Masukkan kode akses</h1><p>Kode ini dari tim kami. Cukup sekali, lalu tersimpan ${DAYS} hari di perangkat ini.</p>
<input name="code" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX" aria-label="Kode akses" required autofocus>
<input type="hidden" name="next" value="${esc(next)}">
${error ? `<p class="err" role="alert">${esc(error)}</p>` : ""}<button>Masuk</button></form></body></html>`,
		{
			status,
			headers: {
				"content-type": "text/html; charset=utf-8",
				"cache-control": "no-store",
				"x-robots-tag": "noindex",
				"content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
			},
		},
	);
}

export async function onRequest(ctx) {
	const { request, env } = ctx;
	const url = new URL(request.url);

	if (url.pathname === "/robots.txt") return new Response("User-agent: *\nDisallow: /\n", { headers: { "content-type": "text/plain" } });
	if (PUBLIC.has(url.pathname)) return ctx.next();
	if (!env.SESSION_SECRET || !env.ACCESS_CODES) return new Response("Sign-in is not configured.", { status: 503 });

	if (url.pathname === "/keluar") {
		return new Response(null, { status: 302, headers: { location: "/", "set-cookie": `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax` } });
	}
	if (url.pathname === "/login") {
		if (request.method !== "POST") return page(safeNext(url.searchParams.get("next")), "", 200);
		const form = await request.formData();
		const next = safeNext(form.get("next"));
		let who;
		try {
			who = await matchCode(form.get("code"), env);
		} catch {
			return new Response("Sign-in is not configured.", { status: 503 });
		}
		if (!who) {
			await new Promise((r) => setTimeout(r, 1000)); // slows guessing; the code is 60-bit random anyway
			return page(next, "Kodenya belum tepat. Cek lagi lalu coba ulang.");
		}
		const exp = Date.now() + DAYS * 864e5;
		const value = `${who}.${exp}.${await sign(env.SESSION_SECRET, `${who}.${exp}.${readCodes(env)[who]}`)}`;
		return new Response(null, {
			status: 303,
			headers: { location: next, "set-cookie": `${COOKIE}=${encodeURIComponent(value)}; Path=/; Max-Age=${DAYS * 86400}; HttpOnly; Secure; SameSite=Lax` },
		});
	}

	if (!(await sessionUser(request, env))) return page(url.pathname + url.search);

	const res = await ctx.next();
	const out = new Response(res.body, res);
	out.headers.set("cache-control", url.pathname.startsWith("/_astro/") ? "private, max-age=31536000, immutable" : "private, no-store");
	out.headers.set("x-robots-tag", "noindex");
	return out;
}
