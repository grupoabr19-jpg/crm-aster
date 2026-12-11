import { getDefaultOrganization, getPool } from "./db";

export type OrderDraftItemInput = {
  productCode?: string;
  description: string;
  specification?: string;
  quantity: number;
  unit: string;
  weightKg?: number | null;
  unitPrice: number;
};

export type OrderDraftInput = {
  id?: string;
  contactId: string;
  opportunityId?: string | null;
  unitName?: string;
  deliveryMode: "delivery" | "pickup";
  address: { street?: string; number?: string; complement?: string; neighborhood?: string; city?: string; state?: string; postalCode?: string };
  paymentTerms?: string;
  discount: number;
  freight: number;
  notes?: string;
  items: OrderDraftItemInput[];
};

type Actor = { id: number; role: string };

function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON * Math.max(1, Math.abs(value)) * 2) * 100) / 100;
}

export function calculateOrderDraftTotals(items: OrderDraftItemInput[], discountAmount: number, freightAmount: number) {
  const lineTotals = items.map(item => roundMoney(item.quantity * item.unitPrice));
  const subtotal = roundMoney(lineTotals.reduce((sum, value) => sum + value, 0));
  const discount = roundMoney(discountAmount);
  const freight = roundMoney(freightAmount);
  if (discount > subtotal) throw new Error("O desconto não pode ser maior que o subtotal dos itens.");
  return { lineTotals, subtotal, discount, freight, total: roundMoney(Math.max(0, subtotal - discount + freight)) };
}

async function assertOpportunityContact(client: any, opportunityId: string | null | undefined, contactId: string) {
  if (!opportunityId) return;
  const result = await client.query(
    `SELECT o.id,o.contact_id FROM crm_opportunities o WHERE o.id=$1 FOR UPDATE`,
    [opportunityId],
  );
  const opportunity = result.rows[0];
  if (!opportunity) throw new Error("Negociação não encontrada neste CRM.");
  if (opportunity.contact_id && opportunity.contact_id !== contactId) {
    throw new Error("O cliente selecionado difere do cliente vinculado à negociação. Revise o vínculo antes de criar o pedido.");
  }
  if (!opportunity.contact_id) {
    await client.query("UPDATE crm_opportunities SET contact_id=$2,updated_at=now() WHERE id=$1", [opportunityId, contactId]);
  }
}

export async function listOpportunityOrderDrafts(opportunityId: string) {
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponível.");
  const organization = await getDefaultOrganization();
  const result = await pool.query(
    `SELECT d.id,d.crm_reference AS "crmReference",d.status,d.integration_status AS "integrationStatus",
       d.external_order_number AS "externalOrderNumber",d.integration_error AS "integrationError",
       d.total,d.unit_name AS "unitName",d.delivery_mode AS "deliveryMode",d.updated_at AS "updatedAt",
       coalesce(c.display_name,c.legal_name,'Cliente') AS "customerName",c.external_code AS "customerCode",
       o.title AS "opportunityTitle",
       (SELECT count(*)::int FROM crm_order_draft_items i WHERE i.order_id=d.id) AS "itemCount"
     FROM crm_order_drafts d
     JOIN contacts c ON c.id=d.contact_id AND c.organization_id=d.organization_id
     LEFT JOIN crm_opportunities o ON o.id=d.opportunity_id
     WHERE d.organization_id=$1 AND d.opportunity_id=$2
     ORDER BY d.updated_at DESC LIMIT 100`,
    [organization.id, opportunityId],
  );
  const legacy = await pool.query(
    `SELECT o.id::text AS id,coalesce(o.external_number,o.id::text) AS "crmReference",o.status,
       'legacy_unverified'::text AS "integrationStatus",o.external_number AS "externalOrderNumber",
       NULL::text AS "integrationError",o.total,o.updated_at AS "updatedAt",
       coalesce(c.display_name,c.legal_name,'Cliente') AS "customerName",c.external_code AS "customerCode",
       op.title AS "opportunityTitle",0::int AS "itemCount",'existing'::text AS "recordType"
     FROM crm_orders o JOIN crm_opportunities op ON op.id=o.opportunity_id
     LEFT JOIN contacts c ON c.id=op.contact_id
     WHERE op.id=$1 ORDER BY o.updated_at DESC LIMIT 100`,
    [opportunityId],
  );
  return [
    ...result.rows.map((row: any) => ({ ...row, recordType: "draft" })),
    ...legacy.rows,
  ].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()).slice(0, 100);
}

export async function listContactOrderDrafts(contactId: string) {
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponível.");
  const organization = await getDefaultOrganization();
  const result = await pool.query(
    `SELECT d.id,d.crm_reference AS "crmReference",d.status,d.integration_status AS "integrationStatus",
       d.external_order_number AS "externalOrderNumber",d.integration_error AS "integrationError",
       d.total,d.unit_name AS "unitName",d.delivery_mode AS "deliveryMode",d.updated_at AS "updatedAt",
       o.title AS "opportunityTitle",
       (SELECT count(*)::int FROM crm_order_draft_items i WHERE i.order_id=d.id) AS "itemCount"
     FROM crm_order_drafts d LEFT JOIN crm_opportunities o ON o.id=d.opportunity_id
     WHERE d.organization_id=$1 AND d.contact_id=$2
     ORDER BY d.updated_at DESC LIMIT 100`,
    [organization.id, contactId],
  );
  const legacy = await pool.query(
    `SELECT o.id::text AS id,coalesce(o.external_number,o.id::text) AS "crmReference",o.status,
       'legacy_unverified'::text AS "integrationStatus",o.external_number AS "externalOrderNumber",
       NULL::text AS "integrationError",o.total,o.updated_at AS "updatedAt",op.title AS "opportunityTitle",
       0::int AS "itemCount",'existing'::text AS "recordType"
     FROM crm_orders o JOIN crm_opportunities op ON op.id=o.opportunity_id
     WHERE op.contact_id=$1 ORDER BY o.updated_at DESC LIMIT 100`,
    [contactId],
  );
  return [
    ...result.rows.map((row: any) => ({ ...row, recordType: "draft" })),
    ...legacy.rows,
  ].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()).slice(0, 100);
}

export async function listOrderDraftSummaries() {
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponível.");
  const organization = await getDefaultOrganization();
  const result = await pool.query(
    `SELECT d.opportunity_id AS "opportunityId",count(*)::int AS count,
       (array_agg(d.status ORDER BY d.updated_at DESC))[1] AS "latestStatus",
       (array_agg(d.updated_at ORDER BY d.updated_at DESC))[1] AS "latestUpdatedAt",
       (array_agg(d.total ORDER BY d.updated_at DESC))[1] AS "latestTotal",
       (array_agg(d.external_order_number ORDER BY d.updated_at DESC))[1] AS "latestExternalNumber"
     FROM crm_order_drafts d
     WHERE d.organization_id=$1 AND d.opportunity_id IS NOT NULL
     GROUP BY d.opportunity_id`,
    [organization.id],
  );
  const legacy = await pool.query(
    `SELECT opportunity_id AS "opportunityId",count(*)::int AS count,
       (array_agg(status ORDER BY updated_at DESC))[1] AS "latestStatus",
       (array_agg(updated_at ORDER BY updated_at DESC))[1] AS "latestUpdatedAt",
       (array_agg(total ORDER BY updated_at DESC))[1] AS "latestTotal",
       (array_agg(external_number ORDER BY updated_at DESC))[1] AS "latestExternalNumber"
     FROM crm_orders WHERE opportunity_id IS NOT NULL GROUP BY opportunity_id`,
  );
  const byOpportunity = new Map<string, any>();
  for (const row of [...legacy.rows, ...result.rows]) {
    const previous = byOpportunity.get(row.opportunityId);
    if (!previous) byOpportunity.set(row.opportunityId, { ...row });
    else {
      previous.count += row.count;
      if (new Date(row.latestUpdatedAt).getTime() > new Date(previous.latestUpdatedAt).getTime()) Object.assign(previous, row, { count: previous.count });
    }
  }
  return [...byOpportunity.values()];
}

export async function getOrderDraft(id: string, actor: Actor) {
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponível.");
  const organization = await getDefaultOrganization();
  const order = (await pool.query(
    `SELECT d.id,d.crm_reference AS "crmReference",d.organization_id AS "organizationId",
       d.opportunity_id AS "opportunityId",d.contact_id AS "contactId",d.created_by AS "createdBy",
       d.status,d.integration_status AS "integrationStatus",d.external_order_id AS "externalOrderId",
       d.external_order_number AS "externalOrderNumber",d.raw_external_status AS "rawExternalStatus",
       d.integration_error AS "integrationError",d.unit_name AS "unitName",d.delivery_mode AS "deliveryMode",
       d.contact_snapshot AS "contactSnapshot",d.address_snapshot AS "addressSnapshot",
       d.payment_terms AS "paymentTerms",d.discount,d.freight,d.notes,d.subtotal,d.total,
       d.submitted_at AS "submittedAt",d.last_sync_at AS "lastSyncAt",d.created_at AS "createdAt",d.updated_at AS "updatedAt",
       c.display_name AS "contactName",c.legal_name AS "legalName",c.external_code AS "contactCode",
       o.title AS "opportunityTitle"
     FROM crm_order_drafts d JOIN contacts c ON c.id=d.contact_id
     LEFT JOIN crm_opportunities o ON o.id=d.opportunity_id
     WHERE d.id=$1 AND d.organization_id=$2 AND c.organization_id=$2`,
    [id, organization.id],
  )).rows[0];
  if (!order) throw new Error("Pedido não encontrado neste CRM.");
  if (order.createdBy !== actor.id && actor.role !== "admin" && actor.role !== "supervisor") {
    throw new Error("Você não tem permissão para consultar este rascunho.");
  }
  const items = await pool.query(
    `SELECT id,position,product_code AS "productCode",description,specification,quantity,unit,
       weight_kg AS "weightKg",unit_price AS "unitPrice",total,price_source AS "priceSource",stock_status AS "stockStatus"
     FROM crm_order_draft_items WHERE order_id=$1 ORDER BY position,id`,
    [id],
  );
  return { ...order, items: items.rows };
}

export async function saveOrderDraft(input: OrderDraftInput, actor: Actor) {
  if (!input.items.length || input.items.length > 100) throw new Error("Adicione de 1 a 100 itens ao pedido.");
  if (input.discount < 0 || input.freight < 0) throw new Error("Desconto e frete não podem ser negativos.");
  for (const item of input.items) {
    if (!item.description.trim() || item.quantity <= 0 || item.unitPrice < 0 || !item.unit.trim()) {
      throw new Error("Revise descrição, quantidade, unidade e preço de cada item.");
    }
  }
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponível.");
  const organization = await getDefaultOrganization();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const contact = (await client.query(
      `SELECT id,display_name,legal_name,external_code,cnpj,city,state,phone,email,raw_data
       FROM contacts WHERE id=$1 AND organization_id=$2 FOR SHARE`,
      [input.contactId, organization.id],
    )).rows[0];
    if (!contact) throw new Error("Cliente não encontrado neste CRM.");
    await assertOpportunityContact(client, input.opportunityId, input.contactId);

    let existing: any = null;
    if (input.id) {
      existing = (await client.query(
        `SELECT id,created_by,status FROM crm_order_drafts
         WHERE id=$1 AND organization_id=$2 FOR UPDATE`,
        [input.id, organization.id],
      )).rows[0];
      if (!existing) throw new Error("Rascunho não encontrado neste CRM.");
      if (existing.status !== "draft") throw new Error("Este pedido não está mais editável como rascunho.");
      if (existing.created_by !== actor.id && actor.role !== "admin" && actor.role !== "supervisor") {
        throw new Error("Somente quem criou o rascunho ou um gestor pode alterá-lo.");
      }
    }

    const totals = calculateOrderDraftTotals(input.items, input.discount, input.freight);
    const { subtotal, total } = totals;
    const contactSnapshot = {
      displayName: contact.display_name,
      legalName: contact.legal_name,
      externalCode: contact.external_code,
      cnpj: contact.cnpj,
      phone: contact.phone,
      email: contact.email,
      city: contact.city,
      state: contact.state,
    };
    const address = input.deliveryMode === "pickup" ? {} : {
      street: input.address.street?.trim() || "",
      number: input.address.number?.trim() || "",
      complement: input.address.complement?.trim() || "",
      neighborhood: input.address.neighborhood?.trim() || "",
      city: input.address.city?.trim() || contact.city || "",
      state: input.address.state?.trim().toUpperCase() || contact.state || "",
      postalCode: input.address.postalCode?.replace(/\D/g, "") || "",
    };
    if (input.deliveryMode === "delivery" && (!address.street || !address.city || !address.state)) {
      throw new Error("Para entrega, informe rua, cidade e estado. Para retirada, selecione essa modalidade.");
    }

    const order = existing
      ? (await client.query(
          `UPDATE crm_order_drafts SET opportunity_id=$2,contact_id=$3,updated_by=$4,
             unit_name=$5,delivery_mode=$6,contact_snapshot=$7::jsonb,address_snapshot=$8::jsonb,
             payment_terms=$9,discount=$10,freight=$11,notes=$12,subtotal=$13,total=$14,updated_at=now()
           WHERE id=$1 RETURNING id,crm_reference AS "crmReference",status,integration_status AS "integrationStatus",total`,
          [input.id, input.opportunityId || null, input.contactId, actor.id, input.unitName?.trim() || null,
            input.deliveryMode, JSON.stringify(contactSnapshot), JSON.stringify(address), input.paymentTerms?.trim() || null,
            totals.discount, totals.freight, input.notes?.trim() || null, subtotal, total],
        )).rows[0]
      : (await client.query(
          `INSERT INTO crm_order_drafts
             (organization_id,opportunity_id,contact_id,created_by,updated_by,status,integration_status,
              unit_name,delivery_mode,contact_snapshot,address_snapshot,payment_terms,discount,freight,notes,subtotal,total)
           VALUES($1,$2,$3,$4,$4,'draft','unavailable',$5,$6,$7::jsonb,$8::jsonb,$9,$10,$11,$12,$13,$14)
           RETURNING id,crm_reference AS "crmReference",status,integration_status AS "integrationStatus",total`,
          [organization.id, input.opportunityId || null, input.contactId, actor.id, input.unitName?.trim() || null,
            input.deliveryMode, JSON.stringify(contactSnapshot), JSON.stringify(address), input.paymentTerms?.trim() || null,
            totals.discount, totals.freight, input.notes?.trim() || null, subtotal, total],
        )).rows[0];

    await client.query("DELETE FROM crm_order_draft_items WHERE order_id=$1", [order.id]);
    for (const [position, item] of input.items.entries()) {
      const lineTotal = totals.lineTotals[position];
      await client.query(
        `INSERT INTO crm_order_draft_items(order_id,position,product_code,description,specification,quantity,unit,weight_kg,unit_price,total)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [order.id, position, item.productCode?.trim() || null, item.description.trim(), item.specification?.trim() || null,
          item.quantity, item.unit.trim(), item.weightKg ?? null, item.unitPrice, lineTotal],
      );
    }
    await client.query(
      `INSERT INTO crm_order_draft_events(order_id,actor_id,event_type,details)
       VALUES($1,$2,$3,$4::jsonb)`,
      [order.id, actor.id, existing ? "draft_updated" : "draft_created", JSON.stringify({ items: input.items.length, total })],
    );
    await client.query("COMMIT");
    return { ...order, total, savedAt: new Date() };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function assertDraftEditable(id: string, actor: Actor) {
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponível.");
  const organization = await getDefaultOrganization();
  const result = await pool.query(
    `SELECT d.created_by,d.status FROM crm_order_drafts d WHERE d.id=$1 AND d.organization_id=$2`,
    [id, organization.id],
  );
  const row = result.rows[0];
  if (!row) throw new Error("Pedido não encontrado neste CRM.");
  if (row.status === "draft" && (row.created_by === actor.id || actor.role === "admin" || actor.role === "supervisor")) return true;
  throw new Error("Você não tem permissão para alterar este pedido.");
}
