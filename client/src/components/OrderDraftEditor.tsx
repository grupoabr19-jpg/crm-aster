import React from "react";
import { Plus, Trash2 } from "lucide-react";
import { trpc } from "@/lib/trpc";

type Contact = { id: string; displayName: string; legalName?: string | null; externalCode?: string | null; cnpj?: string | null; city?: string | null; state?: string | null; phone?: string | null; email?: string | null };
type Opportunity = { id: string; title: string };
type Item = { productCode: string; description: string; specification: string; quantity: string; unit: string; weightKg: string; unitPrice: string };
const blankItem = (): Item => ({ productCode: "", description: "", specification: "", quantity: "1", unit: "un", weightKg: "", unitPrice: "0" });
const statusNames: Record<string, string> = { draft: "Rascunho salvo no CRM", waiting_integration: "Aguardando integração", sending: "Enviando", reconciliation: "Aguardando confirmação", accepted: "Aceito pelo ERP", rejected: "Rejeitado pelo ERP", invoiced: "Faturado", cancelled: "Cancelado" };

export default function OrderDraftEditor({ initialContact, initialOpportunity, opportunities = [], draftId, onClose, onSaved }: {
  initialContact?: Contact | null;
  initialOpportunity?: Opportunity | null;
  opportunities?: Opportunity[];
  draftId?: string;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const [selectedContact, setSelectedContact] = React.useState<Contact | null>(initialContact ?? null);
  const [contactSearch, setContactSearch] = React.useState(initialContact?.displayName ?? "");
  const [opportunityId, setOpportunityId] = React.useState(initialOpportunity?.id ?? "");
  const [unitName, setUnitName] = React.useState("");
  const [deliveryMode, setDeliveryMode] = React.useState<"delivery" | "pickup">("delivery");
  const [address, setAddress] = React.useState({ street: "", number: "", complement: "", neighborhood: "", city: initialContact?.city ?? "", state: initialContact?.state ?? "", postalCode: "" });
  const [paymentTerms, setPaymentTerms] = React.useState("");
  const [discount, setDiscount] = React.useState("0");
  const [freight, setFreight] = React.useState("0");
  const [notes, setNotes] = React.useState("");
  const [items, setItems] = React.useState<Item[]>([blankItem()]);
  const [savedId, setSavedId] = React.useState(draftId ?? "");
  const [message, setMessage] = React.useState("");
  const [loaded, setLoaded] = React.useState(false);
  const deferredSearch = React.useDeferredValue(contactSearch.trim());
  const contacts = trpc.crm.contacts.useQuery({ search: deferredSearch }, { enabled: !selectedContact && deferredSearch.length >= 2, staleTime: 30_000 });
  const draft = trpc.commercial.orderDraft.useQuery({ id: draftId || savedId }, { enabled: Boolean(draftId || savedId), staleTime: 0 });
  const utils = trpc.useUtils();
  const save = trpc.commercial.saveOrderDraft.useMutation({
    onSuccess: async result => {
      setSavedId(result.id);
      setMessage(`Rascunho ${result.crmReference} salvo no CRM. Nenhum pedido foi enviado ao Aster.`);
      await Promise.all([
        utils.commercial.opportunityOrderDrafts.invalidate(),
        utils.commercial.contactOrderDrafts.invalidate(),
        utils.commercial.orderDraftSummaries.invalidate(),
        utils.commercial.orderDraft.invalidate({ id: result.id }),
        utils.crm.customerProfile.invalidate(),
      ]);
      onSaved(result.id);
    },
    onError: error => setMessage(error.message),
  });

  React.useEffect(() => {
    if (!draft.data || loaded) return;
    const row = draft.data;
    setSelectedContact({ id: row.contactId, displayName: row.contactName, legalName: row.legalName, externalCode: row.contactCode });
    setContactSearch(row.contactName || "");
    setOpportunityId(row.opportunityId || "");
    setUnitName(row.unitName || "");
    setDeliveryMode(row.deliveryMode === "pickup" ? "pickup" : "delivery");
    setAddress({ street: "", number: "", complement: "", neighborhood: "", city: "", state: "", postalCode: "", ...(row.addressSnapshot || {}) });
    setPaymentTerms(row.paymentTerms || "");
    setDiscount(String(row.discount ?? 0));
    setFreight(String(row.freight ?? 0));
    setNotes(row.notes || "");
    setItems(row.items.length ? row.items.map((item: any) => ({ productCode: item.productCode || "", description: item.description, specification: item.specification || "", quantity: String(item.quantity), unit: item.unit || "un", weightKg: item.weightKg == null ? "" : String(item.weightKg), unitPrice: String(item.unitPrice ?? 0) })) : [blankItem()]);
    setLoaded(true);
  }, [draft.data, loaded]);

  const currentStatus = draft.data?.status ?? "draft";
  const editable = currentStatus === "draft";
  const subtotal = items.reduce((sum, item) => sum + (Number(item.quantity) || 0) * (Number(item.unitPrice) || 0), 0);
  const total = Math.max(0, subtotal - (Number(discount) || 0) + (Number(freight) || 0));
  const setItem = (index: number, key: keyof Item, value: string) => setItems(current => current.map((item, at) => at === index ? { ...item, [key]: value } : item));
  const saveDraft = () => {
    if (!selectedContact || save.isPending) return;
    setMessage("");
    save.mutate({
      id: savedId || undefined,
      contactId: selectedContact.id,
      opportunityId: opportunityId || null,
      unitName: unitName.trim() || undefined,
      deliveryMode,
      address,
      paymentTerms: paymentTerms.trim() || undefined,
      discount: Number(discount) || 0,
      freight: Number(freight) || 0,
      notes: notes.trim() || undefined,
      items: items.map(item => ({ productCode: item.productCode.trim() || undefined, description: item.description.trim(), specification: item.specification.trim() || undefined, quantity: Number(item.quantity), unit: item.unit, weightKg: item.weightKg.trim() ? Number(item.weightKg) : null, unitPrice: Number(item.unitPrice) })),
    });
  };

  return <div className="opportunity-editor-backdrop order-draft-backdrop">
    <section className="opportunity-editor order-draft-editor" role="dialog" aria-modal="true" aria-label="Pedido comercial">
      <header><div><span className="service-kicker">PEDIDO NO CRM</span><h2>{draftId ? "Continuar rascunho" : "Novo pedido"}</h2></div><button type="button" className="service-secondary" onClick={onClose}>Fechar</button></header>
      {draft.isLoading && draftId ? <p>Carregando rascunho…</p> : <>
        {draft.data && <div className="order-draft-status"><strong>{statusNames[currentStatus] || currentStatus}</strong><span>Referência CRM {draft.data.crmReference}</span>{draft.data.externalOrderNumber && <span>Pedido Aster {draft.data.externalOrderNumber}</span>}{draft.data.integrationError && <span>{draft.data.integrationError}</span>}</div>}
        <div className="order-draft-grid">
          <label>Cliente CRM
            <input value={contactSearch} disabled={Boolean(draftId) || !editable} onChange={event => { setContactSearch(event.target.value); setSelectedContact(null); }} placeholder="Buscar nome, código, CPF/CNPJ, telefone ou cidade" />
          </label>
          {selectedContact && <div className="order-draft-contact"><strong>{selectedContact.displayName}</strong><span>{selectedContact.externalCode ? `Código informado: ${selectedContact.externalCode} · ` : ""}{selectedContact.cnpj ? `CNPJ ${selectedContact.cnpj}` : "Sem documento no cadastro"}</span><small>Vínculo comercial com Aster: não verificado</small></div>}
          {!selectedContact && deferredSearch.length >= 2 && <div className="pipeline-contact-results order-draft-contact-results">{contacts.isFetching && <span className="pipeline-contact-empty">Buscando cadastros…</span>}{!contacts.isFetching && contacts.data?.slice(0, 20).map((contact: any) => <button type="button" key={contact.id} onClick={() => { setSelectedContact(contact); setContactSearch(contact.displayName); setAddress(current => ({ ...current, city: current.city || contact.city || "", state: current.state || contact.state || "" })); }}><strong>{contact.displayName}</strong><small>{[contact.externalCode && `Código ${contact.externalCode}`, contact.cnpj && `CNPJ ${contact.cnpj}`, contact.phone && `Tel. ${contact.phone}`, [contact.city, contact.state].filter(Boolean).join("/")].filter(Boolean).join(" · ")}</small></button>)}</div>}
          <label>Negociação<select value={opportunityId} disabled={!editable} onChange={event => setOpportunityId(event.target.value)}><option value="">Sem negociação vinculada</option>{opportunities.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
          <label>Unidade responsável<input value={unitName} disabled={!editable} onChange={event => setUnitName(event.target.value)} maxLength={160} placeholder="Informar unidade — não sincronizada com Aster" /></label>
          <label>Modalidade<select value={deliveryMode} disabled={!editable} onChange={event => setDeliveryMode(event.target.value as "delivery" | "pickup")}><option value="delivery">Entrega</option><option value="pickup">Retirada</option></select></label>
          {deliveryMode === "delivery" && <>
            <label>Rua<input value={address.street} disabled={!editable} onChange={event => setAddress({ ...address, street: event.target.value })} maxLength={240} /></label>
            <label>Número<input value={address.number} disabled={!editable} onChange={event => setAddress({ ...address, number: event.target.value })} maxLength={40} /></label>
            <label>Complemento<input value={address.complement} disabled={!editable} onChange={event => setAddress({ ...address, complement: event.target.value })} maxLength={160} /></label>
            <label>Bairro<input value={address.neighborhood} disabled={!editable} onChange={event => setAddress({ ...address, neighborhood: event.target.value })} maxLength={160} /></label>
            <label>Cidade<input value={address.city} disabled={!editable} onChange={event => setAddress({ ...address, city: event.target.value })} maxLength={160} /></label>
            <label>Estado<input value={address.state} disabled={!editable} onChange={event => setAddress({ ...address, state: event.target.value.toUpperCase().slice(0, 2) })} maxLength={2} /></label>
            <label>CEP<input value={address.postalCode} disabled={!editable} onChange={event => setAddress({ ...address, postalCode: event.target.value })} maxLength={20} /></label>
          </>}
          <label>Condição de pagamento<input value={paymentTerms} disabled={!editable} onChange={event => setPaymentTerms(event.target.value)} maxLength={500} /></label>
        </div>
        <div className="order-draft-items-heading"><div><h3>Itens</h3><p>Catálogo, preço e estoque ainda não estão conectados. Os dados digitados ficam marcados como não verificados.</p></div>{editable && <button type="button" className="service-secondary" onClick={() => setItems(current => [...current, blankItem()])}><Plus size={15} /> Item</button>}</div>
        <div className="order-draft-items">{items.map((item, index) => <fieldset key={index} disabled={!editable}>
          <legend>Item {index + 1}</legend><button type="button" className="order-draft-remove" disabled={!editable || items.length <= 1} aria-label={`Remover item ${index + 1}`} onClick={() => setItems(current => current.filter((_, at) => at !== index))}><Trash2 size={15} /></button>
          <label>Código informado<input value={item.productCode} onChange={event => setItem(index, "productCode", event.target.value)} maxLength={120} /></label>
          <label>Descrição<input value={item.description} onChange={event => setItem(index, "description", event.target.value)} maxLength={500} required /></label>
          <label>Especificação<input value={item.specification} onChange={event => setItem(index, "specification", event.target.value)} maxLength={1000} /></label>
          <label>Quantidade comercial<input type="number" min="0.001" step="0.001" value={item.quantity} onChange={event => setItem(index, "quantity", event.target.value)} required /></label>
          <label>Unidade<select value={item.unit} onChange={event => setItem(index, "unit", event.target.value)}>{["un", "pc", "barra", "kg", "m", "m²", "outro"].map(unit => <option key={unit} value={unit}>{unit}</option>)}</select></label>
          <label>Peso (kg), se conhecido<input type="number" min="0" step="0.001" value={item.weightKg} onChange={event => setItem(index, "weightKg", event.target.value)} /></label>
          <label>Preço unitário informado<input type="number" min="0" step="0.0001" value={item.unitPrice} onChange={event => setItem(index, "unitPrice", event.target.value)} required /></label>
          <strong className="order-draft-line-total">Total do item: {(Number(item.quantity || 0) * Number(item.unitPrice || 0)).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</strong>
        </fieldset>)}</div>
        <div className="order-draft-grid order-draft-totals"><label>Desconto informado<input type="number" min="0" step="0.01" value={discount} disabled={!editable} onChange={event => setDiscount(event.target.value)} /></label><label>Frete informado<input type="number" min="0" step="0.01" value={freight} disabled={!editable} onChange={event => setFreight(event.target.value)} /></label><div><span>Subtotal · Total estimado</span><strong>{subtotal.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} · {total.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</strong></div><label className="order-draft-notes">Observações<textarea value={notes} disabled={!editable} onChange={event => setNotes(event.target.value)} maxLength={4000} /></label></div>
        <div className="order-draft-integration"><strong>Envio ao Aster indisponível</strong><span>A documentação configurada cobre o Portal do Cliente, sem contrato de vendas, catálogo, preço, estoque ou criação de pedidos. Este pedido permanece um rascunho do CRM.</span><button type="button" disabled title="Aguardando contrato comercial e homologação do ERP">Enviar ao Aster</button></div>
        {message && <p className="order-draft-message" role="status">{message}</p>}
        {draft.error && <p className="opportunity-editor-error" role="alert">{draft.error.message}</p>}
        <footer><button type="button" className="service-secondary" onClick={onClose}>Fechar</button>{editable && <button type="button" className="service-primary" disabled={!selectedContact || items.some(item => !item.description.trim()) || save.isPending} onClick={saveDraft}>{save.isPending ? "Salvando…" : "Salvar rascunho"}</button>}</footer>
      </>}
    </section>
  </div>;
}
