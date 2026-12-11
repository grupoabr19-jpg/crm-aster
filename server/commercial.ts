import { getDefaultOrganization, getPool } from "./db";
import { dispatchNpsForOpportunity } from "./lifecycleAutomations";
import { executeConversationBotTrigger } from "./aiStudio";
import { log } from "./_core/logger";

export function opportunityStatusForStage(stageName: string) {
  return ["ganho", "perda", "perdido", "encerrado"].includes(stageName.trim().toLocaleLowerCase("pt-BR")) ? "closed" as const : "open" as const;
}

export async function listPipeline() {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const result = await pool.query(`SELECT p.id pipeline_id,p.name pipeline_name,s.id stage_id,s.name stage_name,s.position,
    o.id,o.title,o.owner_name,o.next_action,o.expected_value,o.status,o.contact_id,o.conversation_id,
    c.display_name contact_name,c.phone contact_phone,c.cnpj contact_cnpj,c.owner_name contact_seller,
    o.source,cv.display_name conversation_name
    FROM crm_pipelines p JOIN crm_pipeline_stages s ON s.pipeline_id=p.id
    LEFT JOIN crm_opportunities o ON o.stage_id=s.id AND o.status IN ('open','closed')
    LEFT JOIN contacts c ON c.id=o.contact_id
    LEFT JOIN crm_conversations cv ON cv.id=o.conversation_id
    ORDER BY p.id,s.position,o.updated_at DESC`);
  return result.rows;
}

export async function createOpportunity(input: { title: string; stageId: string; contactId?: string; conversationId?: string; ownerName?: string; source?: string }) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const organization = await getDefaultOrganization();
  const result = await pool.query(
    `INSERT INTO crm_opportunities(title,stage_id,pipeline_id,contact_id,conversation_id,owner_name,source)
     SELECT $1,s.id,s.pipeline_id,$3,$4,$5,$6 FROM crm_pipeline_stages s
     WHERE s.id=$2 AND ($3::uuid IS NULL OR EXISTS (
       SELECT 1 FROM contacts c WHERE c.id=$3 AND c.organization_id=$7
     )) RETURNING *`,
    [input.title, input.stageId, input.contactId ?? null, input.conversationId ?? null, input.ownerName ?? null, input.source ?? null, organization.id],
  );
  if (!result.rows[0]) throw new Error("Cliente ou etapa não encontrado neste CRM.");
  return result.rows[0];
}

export async function createOpportunityFromConversation(input: { conversationId: string; title?: string; contactId?: string; displayName?: string; legalName?: string; cnpj?: string; phone?: string; email?: string }) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const organization = await getDefaultOrganization();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const conversation = await client.query("SELECT phone,display_name FROM crm_conversations WHERE id=$1", [input.conversationId]);
    if (!conversation.rows[0]) throw new Error("Conversa não encontrada");
    let contactId = input.contactId ?? null;
    const phone = input.phone ?? String(conversation.rows[0].phone || "").replace(/@lid$/i, "");
    if (contactId) {
      const selected = await client.query("SELECT id FROM contacts WHERE id=$1 AND organization_id=$2", [contactId, organization.id]);
      if (!selected.rows[0]) throw new Error("Cliente não encontrado neste CRM.");
    }
    if (!contactId) {
      const found = await client.query(
        `SELECT id FROM contacts WHERE organization_id=$1
         AND (phone=$2 OR cnpj=$3 OR lower(email)=lower($4)) LIMIT 1`,
        [organization.id, phone, input.cnpj ?? null, input.email ?? null],
      );
      contactId = found.rows[0]?.id ?? null;
    }
    if (!contactId && (input.displayName || input.legalName)) {
      const created = await client.query(
        `INSERT INTO contacts(display_name,legal_name,cnpj,phone,email,organization_id)
         VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,
        [input.displayName || input.legalName, input.legalName ?? input.displayName ?? null, input.cnpj ?? null, phone || null, input.email ?? null, organization.id],
      );
      contactId = created.rows[0]?.id ?? null;
    }
    const title = input.title || `Cotação - ${input.displayName || input.legalName || conversation.rows[0].display_name || phone}`;
    const created = await client.query(
      `INSERT INTO crm_opportunities(title,stage_id,pipeline_id,contact_id,conversation_id,source)
       SELECT $1,s.id,s.pipeline_id,$2,$3,'whatsapp' FROM crm_pipeline_stages s
       WHERE s.position=1 ORDER BY s.pipeline_id LIMIT 1 RETURNING *`,
      [title, contactId, input.conversationId],
    );
    await client.query("COMMIT");
    return created.rows[0];
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function moveOpportunity(
  id: string,
  stageId: string,
  actor: { id: number; name?: string | null; email?: string | null; role: string },
) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const client = await pool.connect();
  let opportunity: any;
  let npsEventId: string | null = null;
  let stageEvent: { conversationId: string; fromStageId: string; stageId: string; stageName: string; opportunityId: string } | null = null;
  try {
    await client.query("BEGIN");
    const stage = await client.query(
      `SELECT s.name,p.kind AS pipeline_kind
       FROM crm_pipeline_stages s JOIN crm_pipelines p ON p.id=s.pipeline_id
       WHERE s.id=$1`,
      [stageId],
    );
    if (!stage.rows[0]) throw new Error("Etapa não encontrada.");
    const current = await client.query(
      `SELECT o.id,o.stage_id,o.owner_name,o.conversation_id,c.evolution_owner_user_id
       FROM crm_opportunities o LEFT JOIN crm_conversations c ON c.id=o.conversation_id
       WHERE o.id=$1 FOR UPDATE OF o`,
      [id],
    );
    if (!current.rows[0]) throw new Error("Card não encontrado.");
    if (
      stage.rows[0].pipeline_kind === "after_sales" &&
      stage.rows[0].name.trim().toLocaleLowerCase("pt-BR") === "encerrado" &&
      actor.role !== "admin" &&
      actor.role !== "supervisor"
    ) {
      const ownerName = String(current.rows[0].owner_name ?? "").trim().toLocaleLowerCase("pt-BR");
      const actorNames = [actor.name, actor.email].filter(Boolean).map(value => String(value).trim().toLocaleLowerCase("pt-BR"));
      if (current.rows[0].evolution_owner_user_id !== actor.id && !actorNames.includes(ownerName)) {
        throw new Error("Somente o vendedor responsável ou um gestor pode encerrar este atendimento.");
      }
    }
    const nextStatus = opportunityStatusForStage(stage.rows[0].name);
    const result = await client.query(
      `UPDATE crm_opportunities SET stage_id=$2,updated_at=NOW(),
       status=$3
       WHERE id=$1 AND EXISTS (SELECT 1 FROM crm_pipeline_stages s WHERE s.id=$2 AND s.pipeline_id=crm_opportunities.pipeline_id)
       RETURNING *`,
      [id, stageId, nextStatus],
    );
    if (!result.rows[0]) throw new Error("Card ou etapa indisponível neste funil.");
    if (stage.rows[0].name.trim().toLocaleLowerCase("pt-BR") === "ganho") {
      await client.query(
        `INSERT INTO crm_orders(opportunity_id,status,total)
         SELECT $1,'pending',COALESCE(expected_value,0) FROM crm_opportunities WHERE id=$1
         AND NOT EXISTS (SELECT 1 FROM crm_orders WHERE opportunity_id=$1)`,
        [id],
      );
    }
    opportunity = result.rows[0];
    if (current.rows[0].stage_id !== stageId && current.rows[0].conversation_id)
      stageEvent = { conversationId: current.rows[0].conversation_id, fromStageId: current.rows[0].stage_id, stageId, stageName: stage.rows[0].name, opportunityId: id };
    if (
      stage.rows[0].pipeline_kind === "after_sales" &&
      stage.rows[0].name.trim().toLocaleLowerCase("pt-BR") === "encerrado" &&
      current.rows[0].stage_id !== stageId
    ) {
      npsEventId = `${id}:${current.rows[0].stage_id}:${stageId}:${String(opportunity.updated_at)}`;
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  if (stageEvent) {
    try { await executeConversationBotTrigger(stageEvent.conversationId, "opportunity_stage_changed", `${id}:${stageEvent.fromStageId}:${stageId}:${String(opportunity.updated_at)}`, stageEvent); }
    catch (error) { log("error", "bot.trigger.opportunity_stage_changed_failed", { opportunityId: id, error }); }
  }
  if (npsEventId) {
    try {
      opportunity.lifecycleAutomation = await dispatchNpsForOpportunity(id, npsEventId);
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Falha inesperada ao preparar a pesquisa NPS.";
      opportunity.lifecycleAutomation = { dispatched: false, reason };
      log("error", "lifecycle_automation.nps_dispatch_failed", { opportunityId: id, error });
    }
  }
  return opportunity;
}

export async function updateOpportunity(input: {
  id: string;
  title: string;
  contactId: string | null;
  ownerName: string;
  nextAction: string;
  expectedValue: number | null;
}) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const organization = await getDefaultOrganization();
  const result = await pool.query(
    `UPDATE crm_opportunities o
     SET title=$2,contact_id=$3::uuid,owner_name=$4,next_action=$5,expected_value=$6,updated_at=now()
     WHERE o.id=$1 AND ($3::uuid IS NULL OR EXISTS (
       SELECT 1 FROM contacts c WHERE c.id=$3::uuid AND c.organization_id=$7
     ))
     RETURNING o.*`,
    [
      input.id,
      input.title.trim(),
      input.contactId,
      input.ownerName.trim() || null,
      input.nextAction.trim() || null,
      input.expectedValue,
      organization.id,
    ],
  );
  if (!result.rows[0]) throw new Error("Oportunidade ou cliente não encontrado neste CRM.");
  return result.rows[0];
}
