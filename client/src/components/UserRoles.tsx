import { useState, type FormEvent } from "react";
import { KeyRound, UserPlus } from "lucide-react";
import { trpc } from "@/lib/trpc";
import "../service-access.css";

type UserRole = "admin" | "supervisor" | "operator";
type User = {
  id: number;
  name: string | null;
  email: string | null;
  role: UserRole;
  active: boolean;
};

const roleLabels: Record<UserRole, string> = {
  admin: "Administrador",
  supervisor: "Supervisor",
  operator: "Operador",
};

export default function UserRoles() {
  const [form, setForm] = useState({ name: "", email: "", password: "", role: "operator" as UserRole });
  const [notice, setNotice] = useState("");
  const q = trpc.admin.users.useQuery();
  const create = trpc.admin.createUser.useMutation({
    onSuccess: async user => {
      await q.refetch();
      setForm({ name: "", email: "", password: "", role: "operator" });
      setNotice(`Credencial criada para ${user.email}.`);
    },
  });
  const update = trpc.admin.updateRole.useMutation({ onSuccess: () => void q.refetch() });

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setNotice("");
    create.mutate(form);
  };

  return (
    <div className="access-management">
      <form className="settings-detail-form access-create-form" onSubmit={submit}>
        <div className="entity-editor-grid">
          <label className="settings-field">
            <span>Nome completo</span>
            <input
              autoComplete="name"
              maxLength={160}
              minLength={2}
              required
              value={form.name}
              onChange={event => setForm({ ...form, name: event.target.value })}
            />
          </label>
          <label className="settings-field">
            <span>E-mail de acesso</span>
            <input
              autoComplete="username"
              maxLength={320}
              required
              type="email"
              value={form.email}
              onChange={event => setForm({ ...form, email: event.target.value })}
            />
          </label>
          <label className="settings-field">
            <span>Senha inicial</span>
            <input
              autoComplete="new-password"
              maxLength={128}
              minLength={12}
              required
              type="password"
              value={form.password}
              onChange={event => setForm({ ...form, password: event.target.value })}
            />
          </label>
          <label className="settings-field">
            <span>Nível de acesso</span>
            <select value={form.role} onChange={event => setForm({ ...form, role: event.target.value as UserRole })}>
              {Object.entries(roleLabels).map(([role, label]) => <option key={role} value={role}>{label}</option>)}
            </select>
          </label>
        </div>
        <div className="access-form-footer">
          <p>A senha deve ter ao menos 12 caracteres. O usuário poderá entrar com este e-mail e senha.</p>
          <button className="service-primary" type="submit" disabled={create.isPending}>
            <UserPlus size={16} />{create.isPending ? "Criando..." : "Criar credencial"}
          </button>
        </div>
        {create.error && <p className="access-feedback error" role="alert">{create.error.message}</p>}
        {notice && <p className="access-feedback success" role="status">{notice}</p>}
      </form>

      <div className="settings-table access-users-table">
        <div className="settings-table-head"><span>USUÁRIO</span><span>NÍVEL DE ACESSO</span><span>STATUS</span></div>
        {q.isLoading && <div className="settings-table-row"><span>Carregando usuários...</span></div>}
        {q.error && <div className="settings-table-row"><span className="access-feedback error" role="alert">{q.error.message}</span></div>}
        {q.data?.map((user: User) => (
          <div className="settings-table-row" key={user.id}>
            <div className="settings-user">
              <span>{(user.name || user.email || "?").trim().slice(0, 1).toUpperCase()}</span>
              <div><strong>{user.name || user.email}</strong><small>{user.email}</small></div>
            </div>
            <select
              aria-label={`Nível de acesso de ${user.name || user.email}`}
              value={user.role || "operator"}
              onChange={event => update.mutate({ id: user.id, role: event.target.value as UserRole })}
              disabled={update.isPending}
            >
              {Object.entries(roleLabels).map(([role, label]) => <option key={role} value={role}>{label}</option>)}
            </select>
            <span className={`status-pill ${user.active ? "online" : "offline"}`}>{user.active ? "Ativo" : "Desativado"}</span>
          </div>
        ))}
        {!q.isLoading && !q.error && !q.data?.length && <div className="settings-table-row"><span>Nenhum usuário cadastrado.</span></div>}
      </div>
      {update.error && <p className="access-feedback error" role="alert">{update.error.message}</p>}
      <div className="access-password-note"><KeyRound size={16} /><span>As senhas são armazenadas com hash seguro e nunca ficam visíveis nesta lista.</span></div>
    </div>
  );
}
