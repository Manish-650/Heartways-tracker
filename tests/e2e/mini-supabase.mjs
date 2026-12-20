// Local stand-in for the parts of Supabase this app uses (PostgREST data API + GoTrue auth),
// running on plain Postgres. It is ONLY for local end-to-end testing: production uses real Supabase.
//
// It executes every request as the signed-in user (role "authenticated" + request.jwt.claim.sub), so Row
// Level Security, triggers and database functions behave exactly as they will on Supabase.
//
// Usage: DATABASE_URL=postgres://... node tests/e2e/mini-supabase.mjs   (listens on :54321)
import http from "node:http";
import crypto from "node:crypto";
import pg from "pg";

const PORT = Number(process.env.PORT ?? 54321);
const SECRET = process.env.JWT_SECRET ?? "local-test-secret-not-for-production";
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
// Return numerics/dates as strings, like PostgREST does.
pg.types.setTypeParser(1082, (v) => v);
pg.types.setTypeParser(1700, (v) => v);
pg.types.setTypeParser(20, (v) => Number(v));

const IDENT = /^[a-z_][a-z0-9_]*$/;
const q = (id) => {
  if (!IDENT.test(id)) throw httpErr(400, `Bad identifier: ${id}`);
  return `"${id}"`;
};
function httpErr(status, message, code = "PGRST100") {
  return Object.assign(new Error(message), { status, code });
}

// ---------- JWT (HS256) ----------
const b64 = (o) => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");
function sign(payload) {
  const h = b64({ alg: "HS256", typ: "JWT" });
  const p = b64(payload);
  const s = crypto.createHmac("sha256", SECRET).update(`${h}.${p}`).digest("base64url");
  return `${h}.${p}.${s}`;
}
function verify(token) {
  if (!token) return null;
  const [h, p, s] = token.split(".");
  if (!s) return null;
  const good = crypto.createHmac("sha256", SECRET).update(`${h}.${p}`).digest("base64url");
  if (good.length !== s.length || !crypto.timingSafeEqual(Buffer.from(good), Buffer.from(s))) return null;
  const claims = JSON.parse(Buffer.from(p, "base64url").toString());
  if (claims.exp && claims.exp < Date.now() / 1000) return null;
  return claims;
}
const refreshTokens = new Map();
function session(user) {
  const now = Math.floor(Date.now() / 1000);
  const access_token = sign({ sub: user.id, email: user.email, role: "authenticated", aud: "authenticated", iat: now, exp: now + 3600, session_id: crypto.randomUUID() });
  const refresh_token = crypto.randomBytes(16).toString("hex");
  refreshTokens.set(refresh_token, user.id);
  return { access_token, token_type: "bearer", expires_in: 3600, expires_at: now + 3600, refresh_token, user: userJson(user) };
}
const userJson = (u) => ({
  id: u.id, aud: "authenticated", role: "authenticated", email: u.email, email_confirmed_at: new Date().toISOString(),
  user_metadata: u.raw_user_meta_data ?? {}, app_metadata: { provider: "email" }, created_at: new Date().toISOString(),
});

// ---------- schema metadata ----------
let fks = []; // { table, column, ref }
let pks = {}; // table -> [cols]
async function loadMeta() {
  const r = await pool.query(`
    select tc.table_name t, kcu.column_name c, ccu.table_name r
    from information_schema.table_constraints tc
    join information_schema.key_column_usage kcu on kcu.constraint_name = tc.constraint_name and kcu.table_schema = tc.table_schema
    join information_schema.constraint_column_usage ccu on ccu.constraint_name = tc.constraint_name and ccu.table_schema = tc.table_schema
    where tc.constraint_type = 'FOREIGN KEY' and tc.table_schema = 'public'`);
  fks = r.rows.map((x) => ({ table: x.t, column: x.c, ref: x.r }));
  const p = await pool.query(`
    select tc.table_name t, kcu.column_name c from information_schema.table_constraints tc
    join information_schema.key_column_usage kcu on kcu.constraint_name = tc.constraint_name and kcu.table_schema = tc.table_schema
    where tc.constraint_type = 'PRIMARY KEY' and tc.table_schema = 'public' order by kcu.ordinal_position`);
  pks = {};
  p.rows.forEach((x) => (pks[x.t] ??= []).push(x.c));
}

// ---------- select parsing ----------
function splitTop(s) {
  const out = [];
  let depth = 0, cur = "";
  for (const ch of s) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) { out.push(cur.trim()); cur = ""; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
function selectSql(table, alias, select) {
  const parts = splitTop(select || "*");
  const cols = [];
  for (const part of parts) {
    const m = part.match(/^(?:([a-z_][a-z0-9_]*):)?([a-z_][a-z0-9_]*)(?:!inner)?\((.*)\)$/s);
    if (m) {
      const [, as, child, inner] = m;
      const name = as ?? child;
      const sub = `${alias}_${name}`;
      const m2oAll = fks.filter((f) => f.table === table && f.ref === child);
      const m2o = m2oAll.find((f) => f.column.replace(/_id$/, "") === name) ?? m2oAll[0];
      const o2m = fks.find((f) => f.table === child && f.ref === table);
      if (m2o) {
        cols.push(`(select row_to_json(${sub}_r) from (select ${selectSql(child, sub, inner)} from public.${q(child)} ${sub} where ${sub}.id = ${alias}.${q(m2o.column)}) ${sub}_r) as ${q(name)}`);
      } else if (o2m) {
        cols.push(`coalesce((select json_agg(row_to_json(${sub}_r)) from (select ${selectSql(child, sub, inner)} from public.${q(child)} ${sub} where ${sub}.${q(o2m.column)} = ${alias}.id) ${sub}_r), '[]'::json) as ${q(name)}`);
      } else throw httpErr(400, `No relationship between ${table} and ${child}`, "PGRST200");
    } else if (part === "*") cols.push(`${alias}.*`);
    else {
      const [as, col] = part.includes(":") ? part.split(":") : [part, part];
      cols.push(`${alias}.${q(col.trim())} as ${q(as.trim())}`);
    }
  }
  return cols.join(", ");
}

// ---------- filters ----------
function unq(v) { return v.replace(/^"(.*)"$/, "$1"); }
function listVals(v) { return v.replace(/^\(|\)$/g, "").split(",").map((x) => unq(x.trim())); }
function cond(alias, col, expr, params) {
  let neg = false;
  if (expr.startsWith("not.")) { neg = true; expr = expr.slice(4); }
  const dot = expr.indexOf(".");
  const op = expr.slice(0, dot), val = expr.slice(dot + 1);
  const c = `${alias}.${q(col)}`;
  const P = (v) => { params.push(v); return `$${params.length}`; };
  let sql;
  switch (op) {
    case "eq": sql = `${c} = ${P(val)}`; break;
    case "neq": sql = `${c} <> ${P(val)}`; break;
    case "gt": sql = `${c} > ${P(val)}`; break;
    case "gte": sql = `${c} >= ${P(val)}`; break;
    case "lt": sql = `${c} < ${P(val)}`; break;
    case "lte": sql = `${c} <= ${P(val)}`; break;
    case "like": sql = `${c}::text like ${P(val.replace(/\*/g, "%"))}`; break;
    case "ilike": sql = `${c}::text ilike ${P(val.replace(/\*/g, "%"))}`; break;
    case "in": sql = `${c}::text = any(${P(listVals(val))}::text[])`; break;
    case "is": sql = `${c} is ${val === "null" ? "null" : val === "true" ? "true" : val === "false" ? "false" : "unknown"}`; break;
    default: throw httpErr(400, `Unsupported operator ${op}`);
  }
  return neg ? `not (${sql})` : sql;
}
function whereSql(alias, url, params) {
  const conds = [];
  for (const [k, v] of url.searchParams) {
    if (["select", "order", "limit", "offset", "on_conflict", "columns"].includes(k)) continue;
    if (k === "or" || k === "and") {
      const items = splitTop(v.replace(/^\(|\)$/g, "")).map((it) => {
        const i = it.indexOf(".");
        return cond(alias, it.slice(0, i), it.slice(i + 1), params);
      });
      conds.push(`(${items.join(k === "or" ? " or " : " and ")})`);
    } else conds.push(cond(alias, k, v, params));
  }
  return conds.length ? ` where ${conds.join(" and ")}` : "";
}
function orderSql(alias, url) {
  const o = url.searchParams.get("order");
  if (!o) return "";
  return " order by " + o.split(",").map((p) => {
    const [col, dir, nulls] = p.split(".");
    return `${alias}.${q(col)} ${dir === "desc" ? "desc" : "asc"}${nulls ? ` ${nulls === "nullsfirst" ? "nulls first" : "nulls last"}` : ""}`;
  }).join(", ");
}

// ---------- request execution ----------
async function asUser(claims, fn) {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query(`set local role ${claims ? "authenticated" : "anon"}`);
    if (claims) await c.query("select set_config('request.jwt.claim.sub', $1, true)", [claims.sub]);
    const out = await fn(c);
    await c.query("commit");
    return out;
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

async function readBody(req) {
  let s = "";
  for await (const chunk of req) s += chunk;
  return s ? JSON.parse(s) : null;
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*", ...headers });
  res.end(body === undefined ? "" : JSON.stringify(body));
}

async function rest(req, res, url, claims) {
  const path = url.pathname.replace(/^\/rest\/v1\//, "");
  const accept = req.headers.accept ?? "";
  const prefer = req.headers.prefer ?? "";
  const single = accept.includes("vnd.pgrst.object+json");

  if (path.startsWith("rpc/")) {
    const fn = path.slice(4);
    const args = (await readBody(req)) ?? {};
    const keys = Object.keys(args);
    const params = keys.map((k) => (args[k] !== null && typeof args[k] === "object" ? JSON.stringify(args[k]) : args[k]));
    const sql = `select public.${q(fn)}(${keys.map((k, i) => `${q(k)} => $${i + 1}`).join(", ")}) as r`;
    const r = await asUser(claims, (c) => c.query(sql, params));
    return send(res, 200, r.rows[0]?.r ?? null);
  }

  const table = path;
  q(table);
  const params = [];
  const select = url.searchParams.get("select") ?? "*";
  let rows;
  if (req.method === "GET" || req.method === "HEAD") {
    const limit = url.searchParams.get("limit");
    const offset = url.searchParams.get("offset");
    const sql = `select ${selectSql(table, "t0", select)} from public.${q(table)} t0${whereSql("t0", url, params)}${orderSql("t0", url)}${limit ? ` limit ${Number(limit)}` : ""}${offset ? ` offset ${Number(offset)}` : ""}`;
    rows = (await asUser(claims, (c) => c.query(sql, params))).rows;
  } else if (req.method === "POST") {
    let body = await readBody(req);
    const arr = Array.isArray(body) ? body : [body];
    const keys = [...new Set(arr.flatMap((o) => Object.keys(o)))];
    params.push(JSON.stringify(arr));
    let sql = `insert into public.${q(table)} as t0 (${keys.map(q).join(", ")}) select ${keys.map(q).join(", ")} from json_populate_recordset(null::public.${q(table)}, $1)`;
    if (prefer.includes("resolution=merge-duplicates")) {
      const target = (url.searchParams.get("on_conflict")?.split(",") ?? pks[table]).map(q);
      const upd = keys.filter((k) => !target.includes(q(k)));
      sql += ` on conflict (${target.join(", ")}) do ${upd.length ? `update set ${upd.map((k) => `${q(k)} = excluded.${q(k)}`).join(", ")}` : "nothing"}`;
    }
    sql += " returning *";
    rows = (await asUser(claims, (c) => c.query(sql, params))).rows;
  } else if (req.method === "PATCH") {
    const body = await readBody(req);
    const keys = Object.keys(body);
    params.push(JSON.stringify(body));
    const sql = `update public.${q(table)} t0 set ${keys.map((k) => `${q(k)} = r.${q(k)}`).join(", ")} from json_populate_record(null::public.${q(table)}, $1) r${whereSql("t0", url, params)} returning t0.*`;
    rows = (await asUser(claims, (c) => c.query(sql, params))).rows;
  } else if (req.method === "DELETE") {
    const sql = `delete from public.${q(table)} t0${whereSql("t0", url, params)} returning t0.*`;
    rows = (await asUser(claims, (c) => c.query(sql, params))).rows;
  } else throw httpErr(405, "Method not allowed");

  if (req.method !== "GET" && !prefer.includes("return=representation")) return send(res, req.method === "POST" ? 201 : 204);
  if (req.method !== "GET" && select !== "*") {
    const want = splitTop(select).map((s) => s.split(":").pop().trim());
    rows = rows.map((r) => Object.fromEntries(want.map((k) => [k, r[k]])));
  }
  if (single) {
    if (rows.length !== 1) return send(res, 406, { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned", details: `The result contains ${rows.length} rows`, hint: null });
    return send(res, 200, rows[0]);
  }
  return send(res, 200, rows);
}

async function auth(req, res, url, token) {
  const path = url.pathname.replace(/^\/auth\/v1/, "");
  if (path === "/token") {
    const body = await readBody(req);
    const grant = url.searchParams.get("grant_type");
    if (grant === "password") {
      const r = await pool.query("select * from auth.users where lower(email) = lower($1) and encrypted_password = crypt($2, encrypted_password)", [body.email, body.password]);
      if (!r.rows[0]) return send(res, 400, { code: "invalid_credentials", error: "invalid_grant", error_description: "Invalid login credentials", msg: "Invalid login credentials" });
      return send(res, 200, session(r.rows[0]));
    }
    if (grant === "refresh_token") {
      const uid = refreshTokens.get(body.refresh_token);
      if (!uid) return send(res, 400, { code: "refresh_token_not_found", msg: "Invalid Refresh Token" });
      refreshTokens.delete(body.refresh_token);
      const r = await pool.query("select * from auth.users where id = $1", [uid]);
      return send(res, 200, session(r.rows[0]));
    }
  }
  if (path === "/signup") {
    const body = await readBody(req);
    const exists = await pool.query("select 1 from auth.users where lower(email) = lower($1)", [body.email]);
    if (exists.rowCount) return send(res, 422, { code: "user_already_exists", msg: "User already registered" });
    const r = await pool.query(
      "insert into auth.users (email, encrypted_password, raw_user_meta_data) values ($1, crypt($2, gen_salt('bf')), $3) returning *",
      [body.email, body.password, JSON.stringify(body.data ?? {})],
    );
    return send(res, 200, session(r.rows[0]));
  }
  if (path === "/user") {
    const claims = verify(token);
    if (!claims) return send(res, 401, { code: "bad_jwt", msg: "invalid JWT" });
    const r = await pool.query("select * from auth.users where id = $1", [claims.sub]);
    if (!r.rows[0]) return send(res, 404, { code: "user_not_found", msg: "User not found" });
    return send(res, 200, userJson(r.rows[0]));
  }
  if (path === "/logout") return send(res, 204);
  return send(res, 404, { msg: `Not implemented in local stand-in: ${path}` });
}

await pool.query("alter table auth.users add column if not exists encrypted_password text");
await loadMeta();

http
  .createServer(async (req, res) => {
    if (req.method === "OPTIONS") {
      res.writeHead(204, { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" });
      return res.end();
    }
    const url = new URL(req.url, `http://localhost:${PORT}`);
    const token = (req.headers.authorization ?? "").replace(/^Bearer /i, "");
    if (process.env.DEBUG && req.method !== "GET") console.log(req.method, url.pathname + url.search);
    try {
      if (url.pathname.startsWith("/rest/v1/")) await rest(req, res, url, verify(token));
      else if (url.pathname.startsWith("/auth/v1/")) await auth(req, res, url, token);
      else send(res, 404, { msg: "not found" });
    } catch (e) {
      const status = e.status ?? (e.code === "42501" ? 403 : 400);
      if (process.env.DEBUG) console.error(req.method, req.url, e.message);
      send(res, status, { code: e.code ?? "XX000", message: e.message, details: e.detail ?? null, hint: e.hint ?? null });
    }
  })
  .listen(PORT, () => console.log(`mini-supabase listening on :${PORT}`));
