import { getDefaultOrganization, getPool } from "./db";
import { canTransitionOrder } from "./orderLifecycle";
import { dispatchDeliveryConfirmation } from "./lifecycleAutomations";
import { executeConversationBotTrigger } from "./aiStudio";
import { log } from "./_core/logger";

export async function createFollowup(input: { contactId: string; dueAt: string; notes: string }) {
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponível.");
  const org = await getDefaultOrganization();
  const result = await pool.query(
    `INSERT INTO crm_followups (contact_id, due_at, notes)
     SELECT id, $2, $3 FROM contacts WHERE id = $1 AND organization_id = $4
     RETURNING id`,
    [input.contactId, input.dueAt, input.notes, org.id],
  );
  if (!result.rows[0]) throw new Error("Cliente não encontrado.");
  return { id: String(result.rows[0].id) };
}
import { evolutionApi } from "./evolution";
import { saveOutgoingMessage } from "./conversations";
import { getEvolutionInstanceForOwner } from "./evolutionInstances";

export async function listCampaigns() { const pool=await getPool(); if(!pool) throw new Error("Database is not available"); const r=await pool.query(`SELECT * FROM crm_campaigns ORDER BY updated_at DESC LIMIT 200`); return r.rows; }
export async function createCampaign(input:{name:string;message:string;scheduledAt?:string}) { const pool=await getPool(); if(!pool) throw new Error("Database is not available"); const r=await pool.query(`INSERT INTO crm_campaigns(name,message,scheduled_at) VALUES($1,$2,$3) RETURNING *`,[input.name,input.message,input.scheduledAt??null]); return r.rows[0]; }
export async function updateCampaignStatus(id:string,status:"draft"|"scheduled"|"running"|"paused"|"completed") { const pool=await getPool(); if(!pool) throw new Error("Database is not available"); const r=await pool.query(`UPDATE crm_campaigns SET status=$2,updated_at=NOW() WHERE id=$1 RETURNING *`,[id,status]); return r.rows[0]; }
export async function dispatchCampaign(id: string) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const campaign = await pool.query(`SELECT * FROM crm_campaigns WHERE id=$1`, [id]);
  if (!campaign.rows[0]) throw new Error("Campanha não encontrada");
  const current = campaign.rows[0];
  if (current.status === "completed") throw new Error("Campanha já concluída");
  await pool.query(`UPDATE crm_campaigns SET status='running',updated_at=NOW() WHERE id=$1`, [id]);
  const contacts = await pool.query(
    `SELECT id,phone,display_name,owner_name FROM contacts
     WHERE phone IS NOT NULL AND trim(phone)<>'' AND reactivation_status IN ('queued','contacted')
     ORDER BY last_purchase_at LIMIT 500`
  );
  let sent = 0;
  let failed = 0;
  let skipped = 0;
  for (const contact of contacts.rows) {
    const recipient = String(contact.phone).replace(/\D/g, "");
    if (recipient.length < 10) {
      skipped++;
      continue;
    }
    if ((await pool.query(
      "SELECT 1 FROM crm_campaign_dispatches WHERE campaign_id=$1 AND contact_id=$2 AND status='sent'",
      [id, contact.id]
    )).rows[0]) {
      skipped++;
      continue;
    }
    const message = String(current.message).replaceAll("{nome}", String(contact.display_name));
    const dispatch = (await pool.query(
      "INSERT INTO crm_campaign_dispatches(campaign_id,contact_id,recipient,message) VALUES($1,$2,$3,$4) RETURNING id",
      [id, contact.id, recipient, message]
    )).rows[0];
    try {
      const owner = await getEvolutionInstanceForOwner(contact.owner_name);
      if (!owner) throw new Error(`O contato "${contact.display_name}" não tem responsável com instância Evolution vinculada.`);
      const result: any = await evolutionApi.sendText(owner.instanceName, recipient, message);
      const externalId = result?.key?.id ?? result?.data?.key?.id ?? result?.message?.key?.id ?? null;
      await saveOutgoingMessage({
        instanceName: owner.instanceName,
        ownerUserId: owner.userId,
        assignedTo: owner.email,
        phone: recipient,
        body: message,
        providedExternalId: externalId ?? undefined,
      });
      await pool.query(
        "UPDATE crm_campaign_dispatches SET status='sent',external_id=$2,sent_at=now() WHERE id=$1",
        [dispatch.id, externalId]
      );
      await pool.query(
        "UPDATE contacts SET reactivation_last_contact_at=now(),reactivation_status='contacted',updated_at=now() WHERE id=$1",
        [contact.id]
      );
      sent++;
    } catch (error) {
      failed++;
      await pool.query(
        "UPDATE crm_campaign_dispatches SET status='failed',error_message=$2 WHERE id=$1",
        [dispatch.id, error instanceof Error ? error.message.slice(0, 1000) : "Falha no envio"]
      );
    }
  }
  await pool.query(`UPDATE crm_campaigns SET status='completed',updated_at=NOW() WHERE id=$1`, [id]);
  return { campaignId: id, sent, failed, skipped, total: contacts.rows.length };
}
export async function listFollowups(status?:string) { const pool=await getPool(); if(!pool) throw new Error("Database is not available"); const r=await pool.query(`SELECT f.*,c.display_name,c.phone,c.owner_name,c.last_purchase_at,c.reactivation_status FROM crm_followups f JOIN contacts c ON c.id=f.contact_id ${status?"WHERE f.status=$1":""} ORDER BY f.due_at ASC LIMIT 500`,status?[status]:[]); return r.rows; }
export async function runReactivation(days=60) { const pool=await getPool(); if(!pool) throw new Error("Database is not available"); const r=await pool.query(`WITH candidates AS (UPDATE contacts c SET reactivation_status='queued' WHERE c.last_purchase_at IS NOT NULL AND c.last_purchase_at < NOW() - ($1::text || ' days')::interval AND c.reactivation_status IN ('inactive','queued') AND crm_import_key(c.status) NOT IN ('ativoforadabase','ativoforabase','activeoutsidebase','activeoffbase') AND crm_import_key(c.raw_data->>'status') NOT IN ('ativoforadabase','ativoforabase','activeoutsidebase','activeoffbase') AND coalesce(c.raw_data->>'activeOutsideBase','false') <> 'true' AND coalesce(c.raw_data->>'active_outside_base','false') <> 'true' RETURNING c.id,c.display_name,c.owner_name) INSERT INTO crm_followups(contact_id,due_at,notes,message) SELECT x.id,NOW(),'Reativação automática após inatividade','Olá, '||x.display_name||'. Sentimos sua falta! '||CASE WHEN x.owner_name IS NOT NULL THEN 'Seu vendedor '||x.owner_name||' está à disposição. ' ELSE '' END||'Podemos preparar uma nova cotação para você?' FROM candidates x WHERE NOT EXISTS (SELECT 1 FROM crm_followups f WHERE f.contact_id=x.id AND f.status='pending') RETURNING *`,[days]); return {queued:r.rowCount??0}; }

export async function dispatchFollowup(id: string, actor: string) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const item = (await pool.query(
    `SELECT f.*,c.phone,c.display_name,c.owner_name
     FROM crm_followups f JOIN contacts c ON c.id=f.contact_id
     WHERE f.id=$1 AND f.status='pending'`,
    [id]
  )).rows[0];
  if (!item) throw new Error("Follow-up pendente não encontrado");
  const recipient = String(item.phone ?? "").replace(/\D/g, "");
  if (recipient.length < 10) throw new Error("Cliente sem WhatsApp válido");
  if (item.sent_at) throw new Error("Este follow-up já foi enviado");
  const owner = await getEvolutionInstanceForOwner(item.owner_name);
  if (!owner) throw new Error(`O contato "${item.display_name}" não tem responsável com instância Evolution vinculada.`);
  const message = String(item.message || item.notes);
  const dispatch = (await pool.query(
    "INSERT INTO crm_campaign_dispatches(followup_id,contact_id,recipient,message) VALUES($1,$2,$3,$4) RETURNING id",
    [id, item.contact_id, recipient, message]
  )).rows[0];
  try {
    const result: any = await evolutionApi.sendText(owner.instanceName, recipient, message);
    const externalId = result?.key?.id ?? result?.data?.key?.id ?? result?.message?.key?.id ?? null;
    await saveOutgoingMessage({
      instanceName: owner.instanceName,
      ownerUserId: owner.userId,
      assignedTo: owner.email,
      phone: recipient,
      body: message,
      providedExternalId: externalId ?? undefined,
    });
    await pool.query(
      "UPDATE crm_campaign_dispatches SET status='sent',external_id=$2,sent_at=now() WHERE id=$1",
      [dispatch.id, externalId]
    );
    await pool.query("UPDATE crm_followups SET sent_at=now(),sent_by=$2 WHERE id=$1", [id, actor]);
    await pool.query(
      "UPDATE contacts SET reactivation_last_contact_at=now(),reactivation_status='contacted',updated_at=now() WHERE id=$1",
      [item.contact_id]
    );
    return { id, status: "sent" };
  } catch (error) {
    await pool.query(
      "UPDATE crm_campaign_dispatches SET status='failed',error_message=$2 WHERE id=$1",
      [dispatch.id, error instanceof Error ? error.message.slice(0, 1000) : "Falha no envio"]
    );
    throw error;
  }
}

export async function completeFollowup(id: string, response: string, positive: boolean, _actor: string) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const followup = (
      await client.query("SELECT * FROM crm_followups WHERE id=$1 FOR UPDATE", [id])
    ).rows[0];
    if (!followup) throw new Error("Follow-up não encontrado");
    await client.query(
      "UPDATE crm_followups SET status='completed',response=$2,response_at=now(),completed_at=now(),opportunity_id=NULL WHERE id=$1",
      [id, response],
    );
    await client.query(
      "UPDATE contacts SET reactivation_status=$2,reactivation_response=$3,updated_at=now() WHERE id=$1",
      [followup.contact_id, positive ? "responded" : "no_interest", response],
    );
    await client.query("COMMIT");
    return { id, opportunityId: null };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
export async function listReports() { const pool=await getPool(); if(!pool) throw new Error("Database is not available"); const r=await pool.query(`SELECT (SELECT count(*) FROM crm_conversations WHERE status='open')::int open_conversations,(SELECT count(*) FROM crm_conversations WHERE status='waiting')::int waiting_conversations,(SELECT count(*) FROM crm_conversations WHERE status='closed')::int closed_conversations,(SELECT count(*) FROM contacts WHERE status='active')::int active_contacts,(SELECT count(*) FROM crm_opportunities WHERE status='open')::int open_opportunities,(SELECT count(*) FROM crm_opportunities WHERE status='closed' AND lower((SELECT name FROM crm_pipeline_stages s WHERE s.id=crm_opportunities.stage_id))='ganho')::int won_opportunities,(SELECT count(*) FROM crm_orders WHERE status NOT IN ('delivered','lost'))::int active_orders,(SELECT coalesce(sum(total),0) FROM crm_orders WHERE status='delivered')::numeric delivered_revenue`); return r.rows[0]; }
export async function updateOrderStatus(
  input: {
    id: string;
    status: "pending" | "invoiced" | "shipped" | "delivered" | "lost";
    note?: string;
    invoiceNumber?: string;
    shipmentTracking?: string;
    expectedDelivery?: string;
    deliveryNotes?: string;
  },
  actor: { id: number; role: string },
) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const client = await pool.connect();
  let order: Record<string, unknown> | undefined;
  let deliveryEventId: string | null = null;
  let deliveryConversationId: string | null = null;
  try {
    await client.query("BEGIN");
    const old = await client.query(
      `SELECT o.*,op.contact_id,op.owner_name,op.conversation_id
       FROM crm_orders o
       LEFT JOIN crm_opportunities op ON op.id=o.opportunity_id
       WHERE o.id=$1 FOR UPDATE OF o`,
      [input.id],
    );
    if (!old.rows[0]) throw new Error("Pedido não encontrado");
    if (!canTransitionOrder(old.rows[0].status, input.status)) {
      throw new Error(`Transição inválida de ${old.rows[0].status} para ${input.status}`);
    }
    if (input.status === "invoiced" && !input.invoiceNumber?.trim()) {
      throw new Error("Informe o número da nota fiscal");
    }
    if (input.status === "delivered" && actor.role !== "admin" && actor.role !== "supervisor") {
      const membership = await client.query(
        `SELECT 1 FROM crm_department_members m
         JOIN crm_departments d ON d.id=m.department_id
         WHERE m.user_id=$1 AND lower(d.name) IN ('expedição','expedicao','logística','logistica')
         LIMIT 1`,
        [actor.id],
      );
      if (!membership.rows[0]) {
        throw new Error("Somente a equipe de Expedição/Logística ou um gestor pode confirmar a entrega.");
      }
    }
    const updated = await client.query(
      `UPDATE crm_orders
       SET status=$2,
           invoice_number=coalesce($3,invoice_number),
           invoice_issued_at=CASE WHEN $2='invoiced' THEN COALESCE(invoice_issued_at,NOW()) ELSE invoice_issued_at END,
           invoiced_at=CASE WHEN $2='invoiced' THEN COALESCE(invoiced_at,NOW()) ELSE invoiced_at END,
           shipment_tracking=coalesce($4,shipment_tracking),
           shipped_at=CASE WHEN $2='shipped' THEN COALESCE(shipped_at,NOW()) ELSE shipped_at END,
           expected_delivery=coalesce($5::date,expected_delivery),
           delivered_at=CASE WHEN $2='delivered' THEN COALESCE(delivered_at,NOW()) ELSE delivered_at END,
           delivery_notes=coalesce($6,delivery_notes),updated_at=NOW()
       WHERE id=$1 RETURNING *`,
      [
        input.id,
        input.status,
        input.invoiceNumber?.trim() || null,
        input.shipmentTracking?.trim() || null,
        input.expectedDelivery || null,
        input.deliveryNotes?.trim() || null,
      ],
    );
    const event = await client.query(
      `INSERT INTO crm_order_events(order_id,from_status,to_status,note)
       VALUES($1,$2,$3,$4) RETURNING id`,
      [input.id, old.rows[0].status, input.status, input.note ?? null],
    );
    if (old.rows[0].opportunity_id && input.status === "delivered") {
      deliveryConversationId = old.rows[0].conversation_id ? String(old.rows[0].conversation_id) : null;
      await client.query(
        `UPDATE crm_opportunities
         SET stage_id=(
           SELECT s.id FROM crm_pipeline_stages s
           WHERE s.pipeline_id=crm_opportunities.pipeline_id
             AND lower(s.name) IN ('ganho','pós-venda','pos-venda')
           ORDER BY CASE WHEN lower(s.name)='ganho' THEN 1 ELSE 2 END LIMIT 1
         ),updated_at=NOW()
         WHERE id=$1`,
        [old.rows[0].opportunity_id],
      );
      if (old.rows[0].contact_id) {
        await client.query(
          `INSERT INTO crm_followups(contact_id,opportunity_id,due_at,notes,message)
           VALUES($1,$2,now()+interval '7 days','Pós-venda após entrega','Olá! Seu pedido foi entregue corretamente? Conte com a equipe Grupo ABR.')
           ON CONFLICT (contact_id) WHERE status='pending' DO NOTHING`,
          [old.rows[0].contact_id, old.rows[0].opportunity_id],
        );
      }
      deliveryEventId = String(event.rows[0].id);
    }
    order = updated.rows[0];
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  if (deliveryEventId) {
    try {
      const deliveredBot = deliveryConversationId
        ? await executeConversationBotTrigger(deliveryConversationId, "delivery_confirmed", input.id, { order: String(order?.external_number || input.id) })
        : { triggered: false, flows: 0 };
      const automation = deliveredBot.triggered
        ? { dispatched: true, reason: "published_delivery_satisfaction_flow" }
        : await dispatchDeliveryConfirmation(input.id, deliveryEventId);
      order = { ...order, lifecycleAutomation: automation };
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Falha inesperada ao preparar a confirmação.";
      order = { ...order, lifecycleAutomation: { dispatched: false, reason } };
      log("error", "lifecycle_automation.delivery_dispatch_failed", { orderId: input.id, error });
    }
  }
  return order;
}
export async function getSettings(key:string){const pool=await getPool();if(!pool)throw new Error("Database is not available");const r=await pool.query(`SELECT setting_value FROM crm_settings WHERE setting_key=$1 ORDER BY updated_at DESC LIMIT 1`,[key]);return r.rows[0]?.setting_value??{notifications:true,confirmClose:true};}
export async function saveSettings(key:string,value:Record<string,unknown>){const pool=await getPool();if(!pool)throw new Error("Database is not available");const r=await pool.query(`INSERT INTO crm_settings(organization_id,setting_key,setting_value) SELECT id,$1,$2 FROM organizations ORDER BY created_at LIMIT 1 ON CONFLICT(organization_id,setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=NOW() RETURNING setting_value`,[key,JSON.stringify(value)]);return r.rows[0]?.setting_value;}
export async function listUsers(){const pool=await getPool();if(!pool)throw new Error("Database is not available");const r=await pool.query(`SELECT id,open_id AS "openId",name,email,role,active,last_signed_in AS "lastSignedIn" FROM users ORDER BY name NULLS LAST,email`);return r.rows;}
export async function updateUserRole(id:number,role:"admin"|"supervisor"|"operator"){const pool=await getPool();if(!pool)throw new Error("Database is not available");const r=await pool.query(`UPDATE users SET role=$2,updated_at=NOW() WHERE id=$1 RETURNING id,name,email,role`,[id,role]);return r.rows[0];}
export async function listAIAgents(){const pool=await getPool();if(!pool)throw new Error("Database is not available");const r=await pool.query(`SELECT id,name,agent_type AS "agentType",provider,model,objective,instructions,knowledge_context AS "knowledgeContext",temperature,enabled FROM crm_ai_agents ORDER BY id`);return r.rows;}
export async function updateAIAgent(id:string,input:{objective:string;instructions:string;knowledgeContext:string;temperature:number;enabled:boolean}){const pool=await getPool();if(!pool)throw new Error("Database is not available");const r=await pool.query(`UPDATE crm_ai_agents SET objective=$2,instructions=$3,knowledge_context=$4,temperature=$5,enabled=$6,updated_at=NOW() WHERE id=$1 RETURNING id,name,agent_type AS "agentType",provider,model,objective,instructions,knowledge_context AS "knowledgeContext",temperature,enabled`,[id,input.objective,input.instructions,input.knowledgeContext,input.temperature,input.enabled]);return r.rows[0];}
export async function listDepartments(){const pool=await getPool();if(!pool)throw new Error("Database is not available");const r=await pool.query(`SELECT d.id,d.name,COALESCE(json_agg(json_build_object('id',u.id,'name',COALESCE(u.name,u.email),'email',u.email,'role',u.role) ORDER BY u.name,u.email) FILTER (WHERE u.id IS NOT NULL),'[]') AS members FROM crm_departments d LEFT JOIN crm_department_members m ON m.department_id=d.id LEFT JOIN users u ON u.id=m.user_id GROUP BY d.id,d.name ORDER BY d.name`);return r.rows;}
export async function listTeamDirectory(){
  const pool=await getPool();
  if(!pool)throw new Error("Database is not available");
  const departments=await pool.query(`SELECT d.id,d.name,
    COALESCE(json_agg(json_build_object('id',u.id,'name',COALESCE(u.name,u.email),'email',u.email,'phone',u.phone,'role',u.role,'instanceName',ei.instance_name) ORDER BY u.name,u.email) FILTER (WHERE u.id IS NOT NULL),'[]') AS members
    FROM crm_departments d
    LEFT JOIN crm_department_members m ON m.department_id=d.id
    LEFT JOIN users u ON u.id=m.user_id AND u.active=true
    LEFT JOIN crm_evolution_user_instances ei ON ei.user_id=u.id
      AND (lower(d.name)<>'geral' OR NOT EXISTS (
        SELECT 1 FROM crm_department_members specific
        JOIN crm_departments specific_department ON specific_department.id=specific.department_id
        WHERE specific.user_id=u.id AND lower(specific_department.name)<>'geral'
      ))
    GROUP BY d.id,d.name ORDER BY lower(d.name)`);
  const unassigned=await pool.query(`SELECT u.id,COALESCE(u.name,u.email) AS name,u.email,u.phone,u.role,ei.instance_name AS "instanceName"
    FROM users u LEFT JOIN crm_evolution_user_instances ei ON ei.user_id=u.id WHERE u.active=true
      AND NOT EXISTS (SELECT 1 FROM crm_department_members m WHERE m.user_id=u.id)
    ORDER BY u.name NULLS LAST,u.email`);
  return [
    ...departments.rows,
    ...(unassigned.rows.length ? [{id:"unassigned",name:"Sem departamento",members:unassigned.rows}] : []),
  ];
}
