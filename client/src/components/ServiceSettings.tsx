import { trpc } from "@/lib/trpc";
import { useEffect, useMemo, useState } from "react";
import { AlertCircle, Bot, BriefcaseBusiness, Building2, Check, Clock3, KeyRound, MessageSquareText, QrCode, RefreshCw, Search, Settings2, ShieldCheck, Tags, Target, Trash2, UserRound, UsersRound, Waypoints } from "lucide-react";
import WorkbookSettings from "./WorkbookSettings";
import UserRoles from "./UserRoles";
import SalesTargetsSettings from "./SalesTargetsSettings";
import "../service-settings.css";

type Section = "profile" | "preferences" | "attendants" | "departments" | "channels" | "evolution" | "hours" | "tags" | "groups" | "aiSecrets" | "import" | "security" | "targets";
type Kind = "department" | "channel" | "businessHour" | "tag" | "group";

const navigation: Array<{ group: string; items: Array<[Section, string, any]> }> = [
  { group: "MINHA CONTA", items: [["profile", "Perfil", UserRound], ["preferences", "Preferências pessoais", Settings2]] },
  { group: "ATENDIMENTO", items: [["attendants", "Atendentes", BriefcaseBusiness], ["departments", "Setores", UsersRound], ["channels", "Canais de atendimento", MessageSquareText], ["evolution", "WhatsApp / Evolution", MessageSquareText], ["hours", "Horários", Clock3], ["tags", "Etiquetas", Tags], ["groups", "Grupos", Waypoints]] },
  { group: "COMERCIAL", items: [["targets", "Metas Comerciais", Target]] },
  { group: "SISTEMA", items: [["aiSecrets", "Credenciais de IA", KeyRound], ["import", "Importação de planilhas", Building2], ["security", "Credenciais de acesso", ShieldCheck]] },
];

export default function ServiceSettings() {
  const [section, setSection] = useState<Section>("profile");
  const [search, setSearch] = useState("");
  const snapshot = trpc.admin.serviceAdministration.useQuery(undefined, { refetchInterval: 30_000 });
  const me = trpc.auth.me.useQuery().data;
  const visible = navigation.map(group => ({ ...group, items: group.items.filter(([value,label]) => (value !== "security" || me?.role === "admin") && (value !== "targets" || me?.role === "admin" || me?.role === "supervisor") && label.toLowerCase().includes(search.toLowerCase())) })).filter(group => group.items.length);
  return <section className={`service-settings ${section === "import" ? "is-import" : ""}`}>
    <aside className="service-settings-nav">
      <div className="settings-search"><Search size={17}/><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Pesquisar configurações"/></div>
      <div className="settings-navigation-scroll">
        {visible.map(group => <div className="settings-navigation-group" key={group.group}><strong>{group.group}</strong>{group.items.map(([value,label,Icon]) => <button key={value} className={section===value?"active":""} onClick={()=>setSection(value)}><Icon size={18}/><span>{label}</span></button>)}</div>)}
      </div>
    </aside>
    <main className="service-settings-main">
      {snapshot.isLoading ? <SettingsEmpty title="Carregando configurações..."/> : snapshot.error ? <SettingsEmpty title="Não foi possível carregar" text={snapshot.error.message}/> : <SettingsSection section={section} data={snapshot.data} me={me} refresh={()=>void snapshot.refetch()}/>} 
    </main>
  </section>;
}

function Header({ title, text, action }: { title:string; text:string; action?:React.ReactNode }) {
  return <header className="settings-page-header"><div><span>Configurações</span><h2>{title}</h2><p>{text}</p></div>{action}</header>;
}

function SettingsSection({section,data,me,refresh}:{section:Section;data:any;me:any;refresh:()=>void}) {
  if(section==="evolution") return <EvolutionSettings/>;
  if(section==="profile") return <Profile data={data.users.find((u:any)=>u.id===me?.id)} refresh={refresh}/>;
  if(section==="preferences") return <Preferences data={data.users.find((u:any)=>u.id===me?.id)} refresh={refresh}/>;
  if(section==="attendants") return <Attendants rows={data.users} refresh={refresh} isAdmin={me?.role==="admin"}/>;
  if(section==="departments") return <Entities kind="department" title="Setores" text="Organize as filas, membros e estratégia de distribuição dos atendimentos." rows={data.departments} users={data.users} refresh={refresh}/>;
  if(section==="channels") return <Entities kind="channel" title="Canais de atendimento" text="Centralize os números e canais usados pela equipe e direcione cada um para um setor." rows={data.channels} departments={data.departments} hours={data.businessHours} refresh={refresh}/>;
  if(section==="hours") return <Entities kind="businessHour" title="Horários de atendimento" text="Defina quando cada canal e equipe está disponível para responder clientes." rows={data.businessHours} refresh={refresh}/>;
  if(section==="tags") return <Entities kind="tag" title="Etiquetas" text="Classifique conversas e clientes para filtros, automações e relatórios." rows={data.tags} refresh={refresh}/>;
  if(section==="groups") return <Entities kind="group" title="Grupos" text="Agrupe atendentes para campanhas, permissões e distribuição de trabalho." rows={data.groups} users={data.users} refresh={refresh}/>;
  if(section==="aiSecrets") return <AICredentials rows={data.providers} refresh={refresh}/>;
  if(section==="targets") return <SalesTargetsSettings/>;
  if(section==="import") return <div className="settings-import"><Header title="Importação de dados" text="Atualize a base única do CRM usada por Clientes, Funil e Radar Comercial."/><WorkbookSettings/></div>;
  return <div><Header title="Credenciais de acesso" text="Crie contas para a equipe e defina o nível de acesso adequado a cada pessoa."/><div className="settings-security-card"><ShieldCheck size={30}/><div><strong>Controle por função</strong><p>Administradores configuram a plataforma; supervisores acompanham equipes; operadores atendem as próprias filas.</p></div></div><UserRoles/></div>;
}

function EvolutionSettings() {
  const instance = trpc.evolution.myInstance.useQuery(undefined, { refetchOnWindowFocus: true });
  const status = trpc.evolution.status.useQuery(undefined, { refetchInterval: 15000, refetchOnWindowFocus: true });
  const utils = trpc.useUtils();
  const connect = trpc.evolution.connectInstance.useMutation();
  const remove = trpc.evolution.deleteInstance.useMutation();
  const syncWebhook = trpc.evolution.syncWebhook.useMutation();
  const [qrImage, setQrImage] = useState<string | null>(null);
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const instanceName = instance.data?.instanceName ?? null;
  const exists = status.data?.exists ?? false;
  const connectionState = evolutionConnectionState(status.data?.state);
  const stateKey = connectionState?.toLowerCase();
  const connected = stateKey === "open" || stateKey === "connected" || stateKey === "online";
  const connecting = stateKey === "connecting";
  const connectionLabel = connected ? "Conectado" : connecting ? "Conectando" : !instanceName ? "Não configurada" : exists ? "Desconectado" : "Instância não encontrada";
  const connectionClass = connected ? "online" : status.error ? "error" : "offline";
  const busy = connect.isPending || remove.isPending || syncWebhook.isPending;

  const refresh = async () => {
    await Promise.all([utils.evolution.status.invalidate(), utils.evolution.myInstance.invalidate()]);
  };
  const startConnection = async () => {
    setActionError(null);
    setNotice(null);
    setQrImage(null);
    setPairingCode(null);
    try {
      const response = await connect.mutateAsync();
      await refresh();
      await instance.refetch();
      const qr = evolutionQRCode(response);
      setQrImage(qr.image);
      setPairingCode(qr.code);
      setNotice(qr.image || qr.code ? "Leia o QR code com o WhatsApp para concluir a conexão." : "A API respondeu, mas não retornou um QR code. Atualize o status ou tente novamente.");
      await refresh();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Não foi possível iniciar a conexão.");
    }
  };
  const deleteInstance = async () => {
    if (!window.confirm(`Excluir a instância "${instanceName}" e desconectar o WhatsApp?`)) return;
    setActionError(null);
    setNotice(null);
    try {
      await remove.mutateAsync();
      setQrImage(null);
      setPairingCode(null);
      setNotice("Instância excluída. Gere um novo QR code para reconectar.");
      await refresh();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Não foi possível excluir a instância.");
    }
  };
  const updateWebhook = async () => {
    setActionError(null);
    setNotice(null);
    try {
      await syncWebhook.mutateAsync();
      setNotice("Eventos de mensagens configurados. Entrega e leitura serão registradas quando a Evolution os disponibilizar.");
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Não foi possível atualizar o webhook.");
    }
  };

  useEffect(() => {
    if (connected) {
      setQrImage(null);
      setPairingCode(null);
      setNotice("WhatsApp conectado.");
    }
  }, [connected]);

  return <div className="evolution-settings">
    <Header title="Meu WhatsApp / Evolution" text="Cada perfil CRM tem uma instância própria. Conecte seu número com o QR code e suas conversas serão isoladas das demais contas."/>
    <section className="evolution-card">
      <div className="evolution-card-heading">
        <div><strong>{instanceName ? `Sua instância ${instanceName}` : "Sua instância ainda não foi criada"}</strong><p>O status é atualizado automaticamente a cada 5 segundos.</p></div>
        <span className={`status-pill ${status.error ? "error" : status.isLoading ? "" : "online"}`}>{status.error ? "API sem resposta" : status.isLoading ? "Verificando API..." : "API respondendo"}</span>
      </div>
      <div className="evolution-status-row">
        <strong>Status do WhatsApp</strong>
        <span className={`status-pill ${connectionClass}`}>{status.isLoading || instance.isLoading ? "Consultando..." : connectionLabel}</span>
      </div>
      {instance.error && <p className="evolution-message error" role="alert"><AlertCircle size={16}/>{instance.error.message}</p>}
      {status.error && <p className="evolution-message error" role="alert"><AlertCircle size={16}/>{status.error.message}</p>}
      {actionError && <p className="evolution-message error" role="alert"><AlertCircle size={16}/>{actionError}</p>}
      {notice && <p className="evolution-message">{notice}</p>}
      <p className="evolution-message">Se o celular não conseguir conectar pelo QR code, exclua a instância e faça uma nova conexão. Gere o QR code apenas uma vez e leia-o imediatamente pelo WhatsApp.</p>
      <div className="evolution-actions">
        <button className="service-primary" onClick={() => void startConnection()} disabled={busy || instance.isLoading || status.isLoading}>
          <QrCode size={16}/>{exists ? "Gerar QR code / reconectar" : "Criar minha instância e gerar QR code"}
        </button>
        <button className="service-secondary" onClick={() => void refresh()} disabled={busy}>
          <RefreshCw size={16}/>Atualizar status
        </button>
        {instanceName && exists && <button className="service-secondary" onClick={() => void updateWebhook()} disabled={busy}>
          <RefreshCw size={16}/>Atualizar eventos do webhook
        </button>}
        {instanceName && exists && <button className="entity-action danger" onClick={() => void deleteInstance()} disabled={busy}>
          <Trash2 size={16}/>Excluir instância
        </button>}
      </div>
      {(qrImage || pairingCode) && <div className="evolution-qr">
        {qrImage ? <img src={qrImage} alt={`QR code para conectar a instância ${instanceName}`} /> : null}
        {pairingCode && <p>Código de pareamento: <code>{pairingCode}</code></p>}
      </div>}
    </section>
  </div>;
}

function Profile({data,refresh}:{data:any;refresh:()=>void}) {
  const [form,setForm]=useState<any>({}); useEffect(()=>setForm(data||{}),[data]);
  const mutation=trpc.admin.updateMyProfile.useMutation({onSuccess:refresh});
  if(!data)return <SettingsEmpty title="Perfil não encontrado"/>;
  return <div><Header title="Perfil do atendente" text="Dados exibidos nas conversas, transferências e assinaturas de atendimento."/>
    <div className="profile-settings-grid"><div className="profile-avatar-card">{form.avatarUrl?<img src={form.avatarUrl} alt=""/>:<span>{initials(form.name)}</span>}<strong>{form.name}</strong><small>{form.email}</small><em>{roleLabel(form.role)}</em></div>
    <SettingsForm onSubmit={()=>mutation.mutate({name:form.name,jobTitle:form.jobTitle||"",phone:form.phone||"",avatarUrl:form.avatarUrl||"",signature:form.signature||""})} pending={mutation.isPending}>
      <Field label="Nome"><input value={form.name||""} onChange={e=>setForm({...form,name:e.target.value})}/></Field>
      <Field label="Cargo / função"><input value={form.jobTitle||""} onChange={e=>setForm({...form,jobTitle:e.target.value})} placeholder="Ex.: Atendimento comercial"/></Field>
      <Field label="Telefone"><input value={form.phone||""} onChange={e=>setForm({...form,phone:e.target.value})}/></Field>
      <Field label="URL da foto"><input value={form.avatarUrl||""} onChange={e=>setForm({...form,avatarUrl:e.target.value})}/></Field>
      <Field label="Assinatura"><textarea value={form.signature||""} onChange={e=>setForm({...form,signature:e.target.value})} placeholder="Mensagem adicionada ao atendimento"/></Field>
    </SettingsForm></div></div>;
}

function Preferences({data,refresh}:{data:any;refresh:()=>void}) {
  const base={enterToSend:true,notifications:"background",sound:true,privateOnSend:false,showSignature:true,...(data?.preferences||{})};
  const [preferences,setPreferences]=useState<any>(base); useEffect(()=>setPreferences(base),[data]);
  const mutation=trpc.admin.updateMyProfile.useMutation({onSuccess:refresh});
  const toggle=(key:string)=><button type="button" className={`settings-toggle ${preferences[key]?"on":""}`} onClick={()=>setPreferences({...preferences,[key]:!preferences[key]})}><span/></button>;
  return <div><Header title="Preferências pessoais" text="Ajuste como a caixa de atendimento funciona para você."/><div className="preference-grid">
    <Preference title="Enter ao digitar" text="Enviar a mensagem ao pressionar Enter" control={toggle("enterToSend")}/>
    <Preference title="Assinatura" text="Incluir sua assinatura nas mensagens" control={toggle("showSignature")}/>
    <Preference title="Som de mensagens" text="Avisar ao enviar ou receber mensagens" control={toggle("sound")}/>
    <Preference title="Privar ao enviar" text="Assumir automaticamente a conversa" control={toggle("privateOnSend")}/>
    <div className="preference-card wide"><div><strong>Notificações do aplicativo</strong><p>Escolha quando exibir alertas de novas conversas.</p></div><select value={preferences.notifications} onChange={e=>setPreferences({...preferences,notifications:e.target.value})}><option value="always">Mostrar sempre</option><option value="background">Somente em segundo plano</option><option value="never">Nunca mostrar</option></select></div>
  </div><button className="service-primary settings-save" onClick={()=>mutation.mutate({name:data.name,jobTitle:data.jobTitle||"",phone:data.phone||"",avatarUrl:data.avatarUrl||"",signature:data.signature||"",preferences})}><Check size={17}/>Salvar preferências</button></div>;
}

function Attendants({rows,refresh,isAdmin}:{rows:any[];refresh:()=>void;isAdmin:boolean}) {
  const activeMutation=trpc.admin.setAttendantActive.useMutation({onSuccess:refresh});
  const roleMutation=trpc.admin.updateRole.useMutation({onSuccess:refresh});
  const agents=trpc.ai.studio.useQuery(undefined,{enabled:isAdmin});
  const assignments=trpc.ai.assignments.useQuery(undefined,{enabled:isAdmin});
  const [assignmentError,setAssignmentError]=useState<string|null>(null);
  const assign=trpc.ai.assignAgent.useMutation({
    onSuccess:async()=>{
      setAssignmentError(null);
      await Promise.all([assignments.refetch(),refresh()]);
    },
    onError:error=>setAssignmentError(error.message),
  });
  const availableAgents=agents.data?.agents.filter((agent:any)=>
    agent.agentType==="triage"&&agent.status==="published"&&agent.enabled
  )??[];
  const assignmentByUser=new Map<number,any>(
    (assignments.data??[]).map((assignment:any):[number,any]=>[assignment.userId,assignment])
  );
  return <div>
    <Header title="Atendentes" text="Gerencie funções, agentes de IA e permissões de atendimento."/>
    <p className="settings-assignment-description">
      Vincule um agente publicado de triagem a cada atendente. Após atribuir ou trocar o agente, a automação deve ser ativada em Conversas.
    </p>
    {isAdmin&&agents.data&&!availableAgents.length&&<p className="settings-assignment-hint">Nenhum agente de triagem publicado e ativo. Publique um em Agentes de IA para habilitar a seleção.</p>}
    {(assignmentError||assignments.error||agents.error)&&<p className="settings-assignment-error" role="alert">
      {assignmentError||assignments.error?.message||agents.error?.message}
    </p>}
    <div className="settings-table">
      <div className="settings-table-head">
        <span>ATENDENTE</span><span>FUNÇÃO</span><span>AGENTE DE IA</span><span>ÚLTIMO ACESSO</span><span>STATUS</span>
      </div>
      {rows.map((row:any)=>{
        const assignment=assignmentByUser.get(row.id);
        const selectedAgent=agents.data?.agents.find((agent:any)=>agent.id===assignment?.agentId);
        const selectedAvailable=availableAgents.some((agent:any)=>agent.id===assignment?.agentId);
        return <div className="settings-table-row" key={row.id}>
          <div className="settings-user"><span>{initials(row.name||row.email)}</span><div><strong>{row.name||row.email}</strong><small>{row.email}</small></div></div>
          <select value={row.role} disabled={!isAdmin||roleMutation.isPending} onChange={e=>roleMutation.mutate({id:row.id,role:e.target.value as any})}>
            <option value="admin">Administrador</option><option value="supervisor">Supervisor</option><option value="operator">Operador</option>
          </select>
          {isAdmin?<select
            aria-label={`Agente de IA para ${row.name||row.email}`}
            value={assignment?.agentId||""}
            disabled={!row.active||assign.isPending||assignments.isLoading||agents.isLoading||Boolean(assignments.error)||Boolean(agents.error)||(!availableAgents.length&&!assignment?.agentId)}
            onChange={e=>{setAssignmentError(null);assign.mutate({userId:row.id,agentId:e.target.value||null});}}
          >
            <option value="">{assignments.isLoading?"Carregando...":"Sem agente"}</option>
            {selectedAgent&&!selectedAvailable&&<option value={selectedAgent.id} disabled>{selectedAgent.name} · indisponível</option>}
            {availableAgents.map((agent:any)=><option value={agent.id} key={agent.id}>{agent.name}</option>)}
          </select>:<span>—</span>}
          <span>{row.lastSignedIn?new Date(row.lastSignedIn).toLocaleString("pt-BR"):"Nunca"}</span>
          <button className={`status-pill ${row.active?"online":"offline"}`} disabled={!isAdmin||activeMutation.isPending} onClick={()=>activeMutation.mutate({userId:row.id,active:!row.active})}>{row.active?"Ativo":"Desativado"}</button>
        </div>;
      })}
    </div>
  </div>;
}

function Entities({kind,title,text,rows,users=[],departments=[],hours=[],refresh}:{kind:Kind;title:string;text:string;rows:any[];users?:any[];departments?:any[];hours?:any[];refresh:()=>void}) {
  const [editing,setEditing]=useState<any|null>(null); const save=trpc.admin.saveServiceEntity.useMutation({onSuccess:()=>{setEditing(null);refresh();}}); const remove=trpc.admin.deleteServiceEntity.useMutation({onSuccess:refresh});
  const label={department:"setor",channel:"canal",businessHour:"horário",tag:"etiqueta",group:"grupo"}[kind];
  return <div><Header title={title} text={text} action={<button className="service-primary" onClick={()=>setEditing(newEntity(kind))}>+ Novo {label}</button>}/>{editing&&<EntityForm kind={kind} value={editing} setValue={setEditing} users={users} departments={departments} hours={hours} pending={save.isPending} onCancel={()=>setEditing(null)} onSave={()=>save.mutate({kind,data:editing})}/>}<div className="entity-list">{rows.map(row=><article key={row.id}><span className="entity-color" style={{background:row.color||channelColor(row.status)}}/><div><strong>{row.name}</strong><p>{entityDescription(kind,row)}</p>{row.members?.length?<small>{row.members.map((member:any)=>member.name).join(", ")}</small>:null}</div><span className={`status-pill ${row.active!==false?"online":"offline"}`}>{row.active!==false?row.status||"Ativo":"Desativado"}</span><button className="entity-action" onClick={()=>setEditing({...row,memberIds:row.members?.map((member:any)=>member.id)||[]})}>Editar</button><button className="entity-action danger" onClick={()=>window.confirm(`Excluir ${label}?`)&&remove.mutate({kind,id:row.id})}>Excluir</button></article>)}{!rows.length&&<SettingsEmpty title={`Nenhum ${label} cadastrado`} text={`Crie o primeiro ${label} para organizar o atendimento.`}/>}</div></div>;
}

function EntityForm({kind,value,setValue,users,departments,hours,pending,onCancel,onSave}:{kind:Kind;value:any;setValue:(v:any)=>void;users:any[];departments:any[];hours:any[];pending:boolean;onCancel:()=>void;onSave:()=>void}) {
  const field=(key:string,val:any)=>setValue({...value,[key]:val});
  return <div className="entity-editor"><div className="entity-editor-grid"><Field label="Nome"><input value={value.name||""} onChange={e=>field("name",e.target.value)} autoFocus/></Field>
    {kind!=="businessHour"&&kind!=="channel"&&<Field label="Descrição"><input value={value.description||""} onChange={e=>field("description",e.target.value)}/></Field>}
    {(kind==="department"||kind==="tag"||kind==="group")&&<Field label="Cor"><input type="color" value={value.color||"#5278e9"} onChange={e=>field("color",e.target.value)}/></Field>}
    {kind==="department"&&<Field label="Distribuição"><select value={value.routingStrategy||"manual"} onChange={e=>field("routingStrategy",e.target.value)}><option value="manual">Manual</option><option value="round_robin">Rodízio</option><option value="least_busy">Menor fila</option></select></Field>}
    {kind==="channel"&&<><Field label="Tipo"><select value={value.channelType||"whatsapp"} onChange={e=>field("channelType",e.target.value)}><option value="whatsapp">WhatsApp</option><option value="instagram">Instagram</option><option value="email">E-mail</option><option value="webchat">Webchat</option></select></Field><Field label="Identificador / instância"><input value={value.externalKey||""} onChange={e=>field("externalKey",e.target.value)}/></Field><Field label="Telefone"><input value={value.phone||""} onChange={e=>field("phone",e.target.value)}/></Field><Field label="Setor"><select value={value.departmentId||""} onChange={e=>field("departmentId",e.target.value)}><option value="">Fila geral</option>{departments.map(d=><option value={d.id} key={d.id}>{d.name}</option>)}</select></Field><Field label="Horário"><select value={value.businessHoursId||""} onChange={e=>field("businessHoursId",e.target.value)}><option value="">Sem restrição</option>{hours.map(h=><option value={h.id} key={h.id}>{h.name}</option>)}</select></Field></>}
    {kind==="businessHour"&&<ScheduleEditor schedule={value.schedule||defaultSchedule()} onChange={schedule=>field("schedule",schedule)}/>} 
  </div>{(kind==="department"||kind==="group")&&<MemberPicker users={users} selected={value.memberIds||[]} onChange={memberIds=>field("memberIds",memberIds)}/>}<label className="active-check"><input type="checkbox" checked={value.active!==false} onChange={e=>field("active",e.target.checked)}/> Cadastro ativo</label><div className="editor-actions"><button className="service-secondary" onClick={onCancel}>Cancelar</button><button className="service-primary" disabled={!value.name?.trim()||pending} onClick={onSave}>{pending?"Salvando...":"Salvar"}</button></div></div>;
}

function AICredentials({rows,refresh}:{rows:any[];refresh:()=>void}) {
  const [editing,setEditing]=useState<any|null>(null); const save=trpc.admin.saveAIProviderCredential.useMutation({onSuccess:()=>{setEditing(null);refresh();}}); const test=trpc.admin.testAIProviderCredential.useMutation({onSuccess:result=>{window.alert(result.message);refresh();}}); const remove=trpc.admin.deleteAIProviderCredential.useMutation({onSuccess:refresh});
  return <div><Header title="Credenciais de IA" text="Gerencie as chaves usadas pelos agentes. Os secrets são criptografados no servidor e nunca retornam ao navegador." action={<button className="service-primary" onClick={()=>setEditing({provider:"groq",label:"Groq principal",baseUrl:"https://api.groq.com/openai/v1",defaultModel:"openai/gpt-oss-20b",secret:"",enabled:true})}>+ Nova credencial</button>}/>{editing&&<div className="entity-editor"><div className="entity-editor-grid"><Field label="Provedor"><select value={editing.provider} onChange={e=>setEditing({...editing,provider:e.target.value})}><option value="groq">Groq</option><option value="deepseek">DeepSeek</option><option value="openai">OpenAI</option><option value="anthropic">Anthropic</option><option value="google">Google Gemini</option></select></Field><Field label="Nome"><input value={editing.label||""} onChange={e=>setEditing({...editing,label:e.target.value})}/></Field><Field label="URL da API"><input value={editing.baseUrl||""} onChange={e=>setEditing({...editing,baseUrl:e.target.value})}/></Field><Field label="Modelo padrão"><input value={editing.defaultModel||""} onChange={e=>setEditing({...editing,defaultModel:e.target.value})}/></Field><Field label={editing.id?"Nova chave (deixe vazio para manter)":"Chave da API"}><input type="password" autoComplete="new-password" value={editing.secret||""} onChange={e=>setEditing({...editing,secret:e.target.value})}/></Field></div><div className="editor-actions"><button className="service-secondary" onClick={()=>setEditing(null)}>Cancelar</button><button className="service-primary" disabled={save.isPending||!editing.label} onClick={()=>save.mutate(editing)}>Salvar com segurança</button></div></div>}<div className="entity-list">{rows.map(row=><article key={row.id}><span className="provider-mark"><Bot size={20}/></span><div><strong>{row.label}</strong><p>{row.provider} · {row.defaultModel||"Modelo não definido"}</p><small>{row.secretMask} {row.lastTestMessage?`· ${row.lastTestMessage}`:""}</small></div><span className={`status-pill ${row.lastTestStatus==="error"?"error":row.enabled?"online":"offline"}`}>{row.lastTestStatus==="success"?"Validada":row.enabled?"Configurada":"Desativada"}</span><button className="entity-action" onClick={()=>test.mutate({id:row.id})}>Testar</button><button className="entity-action" onClick={()=>setEditing({...row,secret:""})}>Editar</button><button className="entity-action danger" onClick={()=>window.confirm("Remover esta credencial?")&&remove.mutate({id:row.id})}>Excluir</button></article>)}</div></div>;
}

function ScheduleEditor({schedule,onChange}:{schedule:any;onChange:(value:any)=>void}) { const days=[["mon","Segunda"],["tue","Terça"],["wed","Quarta"],["thu","Quinta"],["fri","Sexta"],["sat","Sábado"],["sun","Domingo"]]; return <div className="schedule-editor">{days.map(([key,label])=>{const day=schedule[key]||{enabled:false,start:"08:00",end:"18:00"};return <div key={key}><label><input type="checkbox" checked={day.enabled} onChange={e=>onChange({...schedule,[key]:{...day,enabled:e.target.checked}})}/>{label}</label><input type="time" value={day.start} disabled={!day.enabled} onChange={e=>onChange({...schedule,[key]:{...day,start:e.target.value}})}/><span>até</span><input type="time" value={day.end} disabled={!day.enabled} onChange={e=>onChange({...schedule,[key]:{...day,end:e.target.value}})}/></div>})}</div>; }
function MemberPicker({users,selected,onChange}:{users:any[];selected:number[];onChange:(ids:number[])=>void}) { return <div className="member-picker"><strong>Membros</strong>{users.map(user=><label key={user.id}><input type="checkbox" checked={selected.includes(user.id)} onChange={e=>onChange(e.target.checked?[...selected,user.id]:selected.filter(id=>id!==user.id))}/><span>{user.name||user.email}<small>{roleLabel(user.role)}</small></span></label>)}</div>; }
function SettingsForm({children,onSubmit,pending}:{children:React.ReactNode;onSubmit:()=>void;pending:boolean}) { return <div className="settings-detail-form">{children}<button className="service-primary" disabled={pending} onClick={onSubmit}><Check size={17}/>{pending?"Salvando...":"Salvar alterações"}</button></div>; }
function Field({label,children}:{label:string;children:React.ReactNode}) { return <label className="settings-field"><span>{label}</span>{children}</label>; }
function Preference({title,text,control}:{title:string;text:string;control:React.ReactNode}) { return <article className="preference-card"><div><strong>{title}</strong><p>{text}</p></div>{control}</article>; }
function SettingsEmpty({title,text}:{title:string;text?:string}) { return <div className="settings-empty"><Settings2 size={32}/><strong>{title}</strong>{text&&<p>{text}</p>}</div>; }
function initials(value:string="") { return value.split(/\s+/).slice(0,2).map(part=>part[0]).join("").toUpperCase()||"AB"; }
function roleLabel(role:string) { return role==="admin"?"Administrador":role==="supervisor"?"Supervisor":"Operador"; }
function channelColor(status:string) { return status==="online"?"#28a56b":"#a3adbd"; }
function asRecord(value:unknown):Record<string,unknown>{return typeof value==="object"&&value!==null&&!Array.isArray(value)?value as Record<string,unknown>:{};}
function firstString(...values:unknown[]):string|null{return values.find((value):value is string=>typeof value==="string"&&value.length>0)??null;}
function evolutionConnectionState(value:unknown):string|null{
  const root=asRecord(value),instance=asRecord(root.instance),data=asRecord(root.data);
  return firstString(instance.state,instance.connectionStatus,root.state,root.connectionStatus,data.state);
}
function evolutionQRCode(value:unknown):{image:string|null;code:string|null}{
  const root=asRecord(value),qr=asRecord(root.qrcode),qrCode=asRecord(root.qrCode),data=asRecord(root.data);
  const encoded=firstString(root.base64,qr.base64,qrCode.base64,data.base64);
  const image=encoded?encoded.startsWith("data:image/")||encoded.startsWith("https://")||encoded.startsWith("http://")?encoded:`data:image/png;base64,${encoded}`:null;
  return {image,code:firstString(root.pairingCode,root.pairing_code,qr.pairingCode,data.pairingCode)};
}
function newEntity(kind:Kind) { if(kind==="businessHour")return{name:"",timezone:"America/Sao_Paulo",schedule:defaultSchedule(),active:true}; if(kind==="channel")return{name:"",channelType:"whatsapp",provider:"evolution",status:"offline",active:true}; return{name:"",description:"",color:kind==="group"?"#253575":"#5278e9",memberIds:[],active:true}; }
function defaultSchedule(){return{mon:{enabled:true,start:"08:00",end:"18:00"},tue:{enabled:true,start:"08:00",end:"18:00"},wed:{enabled:true,start:"08:00",end:"18:00"},thu:{enabled:true,start:"08:00",end:"18:00"},fri:{enabled:true,start:"08:00",end:"18:00"},sat:{enabled:false,start:"08:00",end:"12:00"},sun:{enabled:false,start:"08:00",end:"12:00"}};}
function entityDescription(kind:Kind,row:any){if(kind==="department")return`${row.members?.length||0} atendentes · ${row.routingStrategy==="round_robin"?"Rodízio":row.routingStrategy==="least_busy"?"Menor fila":"Distribuição manual"}`;if(kind==="channel")return`${row.channelType} · ${row.phone||row.externalKey||"Não conectado"}${row.departmentName?` · ${row.departmentName}`:""}`;if(kind==="businessHour")return`${row.timezone} · ${Object.values(row.schedule||{}).filter((day:any)=>day.enabled).length} dias ativos`;return row.description||"Sem descrição";}
