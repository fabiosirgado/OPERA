// OPERA Leads: recebe da agenda do cliente o link para entrar na reunião e põe-no na lead.
// POST /leads-agenda?k=<código do cliente>, com JSON ou formulário. Aceita o webhook de um workflow do GoHighLevel
// (contacto na raiz, reunião em calendar e campos próprios em customData) ou { phone, email, link, starts_at }.
// Só se guardam telefone, email, hora e link. Os logs nunca levam dados da lead.
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { extrair } from "./extrair.js";

const SECRET_KEY = (() => {
  const keys = Deno.env.get("SUPABASE_SECRET_KEYS");
  return keys ? JSON.parse(keys).default : Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
})();
const db = createClient(Deno.env.get("SUPABASE_URL")!, SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Só POST." }, 405);
  const token = new URL(req.url).searchParams.get("k") ?? "";
  if (token.length < 32) return json({ error: "Endereço inválido." }, 401);
  let body: unknown;
  try {
    if ((req.headers.get("content-type") ?? "").includes("form")) body = Object.fromEntries(await req.formData());
    else {
      const text = await req.text();
      if (text.length > 100_000) return json({ error: "Pedido demasiado grande." }, 413);
      body = JSON.parse(text);
    }
  } catch { return json({ error: "O corpo tem de ser JSON ou um formulário." }, 400); }
  const x = extrair(body);
  if (x.cancelada) return json({ ok: true, status: "ignorado" });
  const { data, error } = await db.rpc("leads_reuniao_link_receber", {
    p_token: token, p_phone: x.phone, p_email: x.email, p_link: x.link, p_starts_at: x.starts_at,
  });
  if (error) { console.error("leads-agenda:", error.message.slice(0, 200)); return json({ error: "Erro interno." }, 500); }
  const { http, ...out } = data as { http: number } & Record<string, unknown>;
  if (http >= 400) console.error("leads-agenda: recusado", http, out.error);
  return json(out, http);
});
