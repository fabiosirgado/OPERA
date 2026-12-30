// OPERA Leads: API para integrações de clientes (por exemplo Notion).
//
// Autenticação: cabeçalho Authorization: Bearer <chave> (ou x-api-key). Cada chave pertence a um cliente
// e só vê as leads desse cliente. Limite: 120 pedidos por minuto por chave.
//
//   POST  /leads                 cria uma lead (ou devolve a que já existe com o mesmo external_id)
//   GET   /leads/{ref}           lê uma lead; ref é o external_id do cliente ou o id da OPERA
//   PATCH /leads/{ref}           corrige name, phone, email e interest
//   POST  /leads/{ref}/outcome   resultado da reunião: compareceu, nao_compareceu, fechado ou perdido
//   POST  /leads/{ref}/notes     nota da reunião
//
// As restantes etapas e a qualificação são da OPERA: a API não as aceita. Os logs nunca levam dados da lead.
import { createClient } from "npm:@supabase/supabase-js@2.118.0";

const SECRET_KEY = (() => {
  const keys = Deno.env.get("SUPABASE_SECRET_KEYS");
  return keys ? JSON.parse(keys).default : Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
})();
const db = createClient(Deno.env.get("SUPABASE_URL")!, SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const MAX_BODY = 100_000;
const ACTIONS: Record<string, string> = { outcome: "leads_api_outcome", notes: "leads_api_note" };

function json(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extra },
  });
}

async function readBody(req: Request): Promise<{ body?: unknown; error?: string }> {
  const text = await req.text();
  if (text.length > MAX_BODY) return { error: "O corpo do pedido é demasiado grande." };
  try {
    return { body: JSON.parse(text) };
  } catch {
    return { error: "O corpo tem de ser JSON válido." };
  }
}

Deno.serve(async (req) => {
  const parts = new URL(req.url).pathname.split("/").filter(Boolean);
  const route = parts.slice(parts.indexOf("leads-api") + 1);

  const bearer = (req.headers.get("authorization") ?? "").match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  const key = bearer || (req.headers.get("x-api-key") ?? "").trim();
  if (!key) return json({ error: "Falta a chave. Envia o cabeçalho Authorization: Bearer <chave>." }, 401);

  const auth = await db.rpc("leads_api_auth", { p_key: key });
  if (auth.error) {
    console.error("leads-api: autenticação:", auth.error.message);
    return json({ error: "Erro interno." }, 500);
  }
  const a = auth.data as { ok: boolean; client_id?: string; limited?: boolean; limit?: number; remaining?: number };
  if (!a?.ok) return json({ error: "Chave inválida." }, 401);
  const rate = { "X-RateLimit-Limit": String(a.limit ?? ""), "X-RateLimit-Remaining": String(a.remaining ?? "") };
  if (a.limited) return json({ error: "Limite de pedidos atingido. Tenta de novo dentro de um minuto." }, 429, { ...rate, "Retry-After": "60" });

  const action = route.length === 3 && Object.hasOwn(ACTIONS, route[2]) ? ACTIONS[route[2]] : "";
  if (route[0] !== "leads" || route.length > 3 || (route.length === 3 && !action)) {
    return json({ error: "Endereço desconhecido." }, 404, rate);
  }
  let ref = "";
  try {
    ref = route[1] ? decodeURIComponent(route[1]) : "";
  } catch {
    return json({ error: "Referência inválida." }, 400, rate);
  }

  let call: PromiseLike<{ data: unknown; error: { message: string } | null }>;
  if (action && req.method === "POST") {
    const b = await readBody(req);
    if (b.error) return json({ error: b.error }, 400, rate);
    call = db.rpc(action, { p_client: a.client_id, p_ref: ref, p: b.body });
  } else if (!ref && req.method === "POST") {
    const b = await readBody(req);
    if (b.error) return json({ error: b.error }, 400, rate);
    call = db.rpc("leads_api_create", { p_client: a.client_id, p: b.body });
  } else if (!action && ref && req.method === "GET") {
    call = db.rpc("leads_api_get", { p_client: a.client_id, p_ref: ref });
  } else if (!action && ref && req.method === "PATCH") {
    const b = await readBody(req);
    if (b.error) return json({ error: b.error }, 400, rate);
    call = db.rpc("leads_api_update", { p_client: a.client_id, p_ref: ref, p: b.body });
  } else {
    return json({ error: "Método não permitido neste endereço." }, 405, rate);
  }

  const { data, error } = await call;
  if (error) {
    console.error("leads-api:", req.method, error.message.slice(0, 300));
    return json({ error: "Erro interno. O pedido não foi aplicado; pode ser repetido." }, 500, rate);
  }
  const { http, ...out } = data as { http: number } & Record<string, unknown>;
  return json(out, http ?? 200, rate);
});
