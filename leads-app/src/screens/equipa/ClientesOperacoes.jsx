import { useCallback, useEffect, useState } from "react";
import { equipaClientes, equipaClienteUtilizadores, equipaCriarCliente } from "../../lib/equipaApi.js";
import { inviteUser } from "../../lib/api.js";
import { CLIENT_COLORS } from "../../lib/format.js";
import { Modal, useAction } from "../../ui/feedback.jsx";
import { InviteForm, UserTable } from "../users.jsx";

// "Clientes e acessos" para o nível Operações: cria clientes e convida os utilizadores deles.
// Gestores, desativar clientes e a equipa OPERA continuam só com o admin.
export default function ClientesOperacoes({ me }) {
  const [clientes, setClientes] = useState(null);
  const [aberto, setAberto] = useState(null);
  const [novo, setNovo] = useState(false);
  const [run] = useAction();
  const load = useCallback(() => run(equipaClientes).then((c) => c && setClientes(c)), [run]);
  useEffect(() => { load(); }, [load]);
  const cliente = clientes?.find((c) => c.id === aberto);

  return (
    <>
      <div className="top">
        <div><h1>Clientes e acessos</h1><div className="sub">Clientes da OPERA, gestor atribuído e utilizadores com acesso</div></div>
        <button type="button" className="btn primary" onClick={() => setNovo(true)}>Novo cliente</button>
      </div>
      <div className="tbl" style={{ margin: 0, background: "#fff" }}>
        <table>
          <thead><tr><th>Cliente</th><th>Gestores</th><th className="n">Utilizadores</th><th>Estado</th></tr></thead>
          <tbody>
            {!clientes && <tr><td colSpan={4} className="empty">A carregar…</td></tr>}
            {clientes?.map((c) => (
              <tr key={c.id} className="rowL" tabIndex={0} onClick={() => setAberto(c.id)} onKeyDown={(e) => e.key === "Enter" && setAberto(c.id)}>
                <td><span className="tags"><span className="dot" style={{ background: c.color }}></span><b>{c.name}</b></span></td>
                <td>{c.manager_name || "Sem gestor"}</td>
                <td className="n">{c.users_active}{c.users_invited > 0 && <> <span className="state inv">+{c.users_invited} convite</span></>}</td>
                <td>{c.leads_status === "ativo" ? <span className="state ok">Ativo</span> : <span className="state del">Desativado</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="foot">Quem atribui gestores e desativa clientes é o Fábio.</div>
      {cliente && <Utilizadores cliente={cliente} me={me} onClose={() => setAberto(null)} onChanged={load} />}
      {novo && <NovoCliente onClose={() => setNovo(false)} onCriado={load} />}
    </>
  );
}

function Utilizadores({ cliente: c, me, onClose, onChanged }) {
  const [users, setUsers] = useState(null);
  const [run] = useAction();
  const load = useCallback(() => run(() => equipaClienteUtilizadores(c.id)).then((u) => u && setUsers(u)), [run, c.id]);
  useEffect(() => { load(); }, [load]);
  const mudou = () => { load(); onChanged(); };
  const ativo = c.leads_status === "ativo";
  return (
    <Modal title={c.name} onClose={onClose} wide>
      <h3 style={{ margin: 0, fontSize: 15 }}>Utilizadores</h3>
      {users ? <UserTable users={users} me={me} manage={ativo} soConvites onChange={mudou} /> : <div className="empty">A carregar…</div>}
      {ativo && <InviteForm clientId={c.id} roles={["cliente", "cliente_admin"]} onDone={mudou} />}
      <div className="actions"><button type="button" className="btn primary" onClick={onClose}>Fechar</button></div>
    </Modal>
  );
}

function NovoCliente({ onClose, onCriado }) {
  const [run, busy] = useAction();
  const [form, setForm] = useState({ nome: "", alias: "", cor: CLIENT_COLORS[0], uname: "", uemail: "" });
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    const id = await run(() => equipaCriarCliente(form));
    if (!id) return;
    // O cliente já existe: se o convite falhar, envia-se outra vez a partir da ficha dele.
    await run(() => inviteUser({ name: form.uname, email: form.uemail, role: "cliente_admin", client_id: id }), "Cliente criado e convite enviado");
    onCriado(); onClose();
  };
  return (
    <Modal title="Novo cliente" onClose={onClose}>
      <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div className="g2">
          <label className="f">Nome do cliente *<input required value={form.nome} onChange={set("nome")} /></label>
          <label className="f">Alias do email dos portais *<input required value={form.alias} onChange={set("alias")} placeholder="ex.: joana" /></label>
        </div>
        <div className="f">Cor
          <div className="chips">{CLIENT_COLORS.map((d, i) => (
            <label key={d} className="chip" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <input type="radio" name="cor" value={d} checked={form.cor === d} onChange={set("cor")} style={{ minHeight: 0 }} />
              <span className="dot" style={{ background: d }}></span>Cor {i + 1}</label>))}
          </div>
        </div>
        <div className="panel" style={{ padding: 14 }}>
          <b style={{ fontSize: 14 }}>Primeiro utilizador (admin do cliente)</b>
          <span className="sub" style={{ display: "block", margin: "4px 0 10px", fontSize: 12 }}>Recebe o convite por email e pode convidar o resto da sua equipa.</span>
          <div className="g2">
            <label className="f">Nome *<input required value={form.uname} onChange={set("uname")} /></label>
            <label className="f">Email *<input type="email" required value={form.uemail} onChange={set("uemail")} /></label>
          </div>
        </div>
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn primary" disabled={busy}>Criar cliente e enviar convite</button>
        </div>
      </form>
    </Modal>
  );
}
