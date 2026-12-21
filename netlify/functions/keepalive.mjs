// Supabase pauses free projects after about a week with no database activity.
// This runs once a day on Netlify and asks the database the time, which counts as activity.
export default async () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return new Response("Supabase settings missing", { status: 500 });
  const res = await fetch(`${url}/rest/v1/rpc/keepalive`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: "{}",
  });
  console.log(`keepalive: ${res.status}`);
  return new Response(res.ok ? "ok" : `failed ${res.status}`, { status: res.ok ? 200 : 502 });
};

export const config = { schedule: "@daily" };
