import { trpc } from "@/lib/trpc";
import { useState } from "react";
export default function CreateCardDialog({
  conversation,
  onClose,
}: {
  conversation: any;
  onClose: () => void;
}) {
  const [displayName, setDisplayName] = useState(
    conversation.displayName?.includes("@")
      ? ""
      : conversation.displayName || ""
  );
  const [legalName, setLegalName] = useState("");
  const [cnpj, setCnpj] = useState("");
  const [email, setEmail] = useState("");
  const [title, setTitle] = useState(
    `Cotação - ${conversation.displayName || conversation.phone}`
  );
  const create = trpc.commercial.createFromConversation.useMutation({
    onSuccess: () => {
      window.alert("Card criado e vinculado à conversa.");
      onClose();
    },
  });
  return (
    <div className="card-dialog-backdrop">
      <section className="card-dialog">
        <h2>Criar card de cotação</h2>
        <p>
          Telefone identificado: <strong>{conversation.phone}</strong>
        </p>
        <label>
          Nome do cliente
          <input
            value={displayName}
            onChange={e => setDisplayName(e.target.value)}
            placeholder="Nome ou nome fantasia"
          />
        </label>
        <label>
          Razão social
          <input
            value={legalName}
            onChange={e => setLegalName(e.target.value)}
          />
        </label>
        <label>
          CNPJ
          <input value={cnpj} onChange={e => setCnpj(e.target.value)} />
        </label>
        <label>
          E-mail
          <input value={email} onChange={e => setEmail(e.target.value)} />
        </label>
        <label>
          Assunto do card
          <input value={title} onChange={e => setTitle(e.target.value)} />
        </label>
        <footer>
          <button className="service-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button
            className="service-primary"
            disabled={!title.trim()}
            onClick={() =>
              create.mutate({
                conversationId: conversation.id,
                title,
                displayName: displayName || undefined,
                legalName: legalName || undefined,
                cnpj: cnpj || undefined,
                phone: conversation.phone,
                email: email || undefined,
              })
            }
          >
            Criar e vincular
          </button>
        </footer>
      </section>
    </div>
  );
}
