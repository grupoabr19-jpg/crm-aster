import { useState } from "react";
import { trpc } from "@/lib/trpc";
import CustomerActions from "./CustomerActions";
import WorkbookSettings from "./WorkbookSettings";
import { useAuth } from "@/_core/hooks/useAuth";

const formatCurrency = (value: string) =>
  Number(value).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export default function ContactList() {
  const [search, setSearch] = useState("");
  const [name, setName] = useState("");
  const query = trpc.crm.contacts.useQuery(
    { search: search || undefined },
    { refetchInterval: 10000 }
  );
  const create = trpc.crm.createContact.useMutation({
    onSuccess: () => {
      setName("");
      void query.refetch();
    },
  });
  const { user } = useAuth();
  const [showImporter, setShowImporter] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [customerId, setCustomerId] = useState<string | null>(null);
  const history = trpc.crm.importHistory.useQuery(undefined, {
    enabled: showHistory,
  });
  const profile = trpc.crm.customerProfile.useQuery(
    { id: customerId ?? "" },
    { enabled: Boolean(customerId) }
  );
  return (
    <section className={`service-content ${showImporter ? "contact-import-open" : ""}`}>
      <div className="service-hero">
        <div>
          <span className="service-kicker">CARTEIRA COMERCIAL</span>
          <h2>Clientes</h2>
          <p>
            Cadastro, histórico comercial, faturamento e oportunidades do
            cliente.
          </p>
        </div>
      </div>
      <div className="contact-toolbar">
        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Buscar nome, código, CNPJ ou cidade"
        />
        <input
          value={name}
          onChange={e => setName(e.target.value)}
          placeholder="Nome do novo cliente"
        />
        <button
          className="service-primary"
          disabled={!name.trim()}
          onClick={() => create.mutate({ displayName: name.trim() })}
        >
          Adicionar
        </button>
        <>
          {user?.role === "admin" && (
            <button
              className="service-secondary"
              onClick={() => setShowImporter(!showImporter)}
            >
              {showImporter ? "Fechar importação" : "Importar planilha"}
            </button>
          )}
        </>
        <button
          className="service-secondary"
          onClick={() => setShowHistory(!showHistory)}
        >
          Histórico de importações
        </button>
      </div>
      {showImporter && user?.role === "admin" && <WorkbookSettings />}
      {showHistory && (
        <section>
          <h3>Histórico de importações</h3>
          {history.isError && <p role="alert">{history.error.message}</p>}
          {history.data?.length === 0 && <p>Nenhuma importação registrada.</p>}
          <ul>
            {history.data?.map(batch => (
              <li key={batch.id}>
                {batch.source_name} ·{" "}
                {new Date(batch.created_at).toLocaleString("pt-BR")} ·{" "}
                {batch.imported_rows} clientes processados · {batch.error_rows}{" "}
                linhas rejeitadas
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="contact-grid">
        {query.data?.map((contact: any) => (
          <article className="contact-card" key={contact.id}>
            <strong>{contact.displayName}</strong>
            <span>
              {contact.legalName || contact.phone || "Telefone não informado"}
            </span>
            <small>
              {contact.cnpj ? `CNPJ: ${contact.cnpj} · ` : ""}
              {[contact.city, contact.state].filter(Boolean).join(" / ") ||
                "Localização não informada"}
            </small>
            <button
              className="service-secondary"
              onClick={() => setCustomerId(contact.id)}
            >
              Abrir perfil
            </button>
          </article>
        ))}
      </div>
      {customerId && (
        <div className="customer-profile-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setCustomerId(null); }}>
        <section className="customer-profile" role="dialog" aria-modal="true" aria-label="Perfil do cliente">
          <button
            className="service-secondary"
            onClick={() => setCustomerId(null)}
          >
            Fechar perfil
          </button>
          {profile.isLoading && <p>Carregando perfil…</p>}
          {profile.isError && <p role="alert">{profile.error.message}</p>}
          {profile.data && (
            <>
              <h3>{profile.data.contact.display_name}</h3>
              <p>
                {[
                  profile.data.contact.legal_name,
                  profile.data.contact.cnpj,
                  profile.data.contact.phone,
                  profile.data.contact.email,
                  profile.data.contact.owner_name,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <div className="profile-facts">
                <span><strong>Canal</strong>{profile.data.contact.sales_channel === "retail" ? "Varejo" : "Atacado"}</span>
                <span><strong>Território</strong>{profile.data.contact.commercial_region_name || profile.data.contact.region_name || "Não definido"}</span>
                <span><strong>Vendedor externo</strong>{profile.data.contact.external_seller || "Não definido"}</span>
                <span><strong>Vendedor da carteira</strong>{profile.data.contact.owner_name || "Não definido"}</span>
                <span><strong>Status</strong>{profile.data.contact.status || "Não informado"}</span>
                <span><strong>Endereço</strong>{[profile.data.contact.address, profile.data.contact.city, profile.data.contact.state].filter(Boolean).join(" · ") || "Não informado"}</span>
              </div>
              <CustomerActions
                key={customerId}
                id={customerId}
                contact={profile.data.contact}
                phone={profile.data.contact.phone}
                opportunities={profile.data.opportunities}
              />
              <h4>Indicadores de compra</h4>
              <dl className="profile-metrics">
                <dt>Última compra faturada</dt>
                <dd>
                  {profile.data.metrics.last_purchase_at
                    ? new Date(
                        profile.data.metrics.last_purchase_at
                      ).toLocaleDateString("pt-BR")
                    : "Sem registro"}
                </dd>
                <dt>Ticket médio faturado</dt>
                <dd>
                  {profile.data.metrics.average_ticket === null
                    ? "Sem registro"
                    : formatCurrency(
                        String(profile.data.metrics.average_ticket)
                      )}
                </dd>
                <dt>Intervalo médio entre faturamentos</dt>
                <dd>
                  {profile.data.metrics.average_days === null
                    ? "Histórico insuficiente"
                    : `${profile.data.metrics.average_days.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} dias`}
                </dd>
                <dt>Compras identificadas</dt>
                <dd>{profile.data.metrics.purchase_count.toLocaleString("pt-BR")}</dd>
                <dt>Faturamento histórico</dt>
                <dd>{formatCurrency(String(profile.data.metrics.lifetime_value))}</dd>
                <dt>Limite de crédito</dt>
                <dd>{profile.data.contact.credit_limit == null ? "Sem registro" : formatCurrency(String(profile.data.contact.credit_limit))}</dd>
              </dl>
              <h4>Histórico de WhatsApp</h4>
              {profile.data.messages.length === 0 && (
                <p>Nenhuma mensagem disponível em conversas vinculadas.</p>
              )}
              <ul>
                {profile.data.messages.map(message => (
                  <li key={message.id}>
                    <time dateTime={new Date(message.createdAt).toISOString()}>
                      {new Date(message.createdAt).toLocaleString("pt-BR")}
                    </time>{" "}
                    ·{" "}
                    {message.direction === "outbound" ? "Enviada" : "Recebida"}{" "}
                    ·{" "}
                    {message.reactionEmoji ||
                      message.body ||
                      "Mensagem de mídia"}
                  </li>
                ))}
              </ul>
              <h4>Linha do tempo comercial</h4>
              {profile.data.timeline.length === 0 && (
                <p>Nenhum evento registrado.</p>
              )}
              <ul className="profile-timeline">
                {profile.data.timeline.map(event => (
                  <li key={event.key}>
                    <time>{event.date && new Date(event.date).toLocaleString("pt-BR")}</time>
                    <span><strong>{event.label}</strong>{event.detail && <small>{event.detail}</small>}</span>
                  </li>
                ))}
              </ul>
              <h4>Cotações</h4>
              <ul>
                {profile.data.quotes.map(
                  (quote: {
                    id: string;
                    title: string;
                    version: number;
                    status: string;
                    total: string;
                  }) => (
                    <li key={quote.id}>
                      {quote.title} · versão {quote.version} ·{" "}
                      {formatCurrency(quote.total)}
                    </li>
                  )
                )}
              </ul>
              <h4>Pedidos do funil</h4>
              <ul>
                {profile.data.commercialOrders.map(
                  (order: {
                    id: string;
                    external_number: string | null;
                    total: string;
                    invoiced_at: Date | null;
                    delivered_at: Date | null;
                  }) => (
                    <li key={order.id}>
                      {order.external_number || order.id.slice(0, 8)} ·{" "}
                      {formatCurrency(order.total)}
                      {order.invoiced_at && (
                        <>
                          {" "}
                          · Faturado em{" "}
                          {new Date(order.invoiced_at).toLocaleDateString(
                            "pt-BR"
                          )}
                        </>
                      )}
                      {order.delivered_at && (
                        <>
                          {" "}
                          · Entregue em{" "}
                          {new Date(order.delivered_at).toLocaleDateString(
                            "pt-BR"
                          )}
                        </>
                      )}
                    </li>
                  )
                )}
              </ul>
              <h4>Pedidos importados</h4>
              <ul>
                {profile.data.orders.map((order: { order_number: string }) => (
                  <li key={order.order_number}>{order.order_number}</li>
                ))}
              </ul>
              <h4>Oportunidades</h4>
              <ul>
                {profile.data.opportunities.map(
                  (opportunity: {
                    id: string;
                    title: string;
                    stage_name: string;
                  }) => (
                    <li key={opportunity.id}>
                      {opportunity.title} · {opportunity.stage_name}
                    </li>
                  )
                )}
              </ul>
              <h4>Produtos mais consumidos</h4>
              <ul>
                {profile.data.topProducts.map(product => (
                  <li key={product.name}>
                    {product.name} · {product.count}
                  </li>
                ))}
              </ul>
              <h4>Recomendações</h4>
              <ul>
                {profile.data.recommendations.map(item => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </>
          )}
        </section>
        </div>
      )}
    </section>
  );
}
