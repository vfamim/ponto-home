// Edge function ponto-mcp: conector de IA (MCP + API REST) so de leitura,
// para os responsaveis consultarem o ponto das suas funcionarias pelo Muse.
// Publicar com --no-verify-jwt: a autenticacao e a chave pessoal do
// responsavel (Authorization: Bearer ph_...), conferida no banco.
//   supabase functions deploy ponto-mcp --no-verify-jwt
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { handleHttp } from "./handler.ts";
import { createSupabaseBackend } from "./backend.ts";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

const backend = createSupabaseBackend(supabase);

Deno.serve(async (req: Request) => {
  try {
    return await handleHttp(req, backend);
  } catch (err) {
    console.error("ponto-mcp error", err);
    return new Response(
      JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32603, message: "Erro interno" } }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }
});
