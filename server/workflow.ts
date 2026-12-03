import { getPool } from "./db";

type Actor = { email?: string | null; role?: string | null };
export const canManageAll = (actor: Actor) => actor.role === "admin" || actor.role === "supervisor";

export async function updateConversationStatus(id: string, status: "open" | "waiting" | "closed", actor: Actor) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const result = await pool.query(
    `UPDATE crm_conversations SET status=$2,waiting_since=CASE WHEN $2='waiting' THEN now() ELSE NULL END,
       closed_at=CASE WHEN $2='closed' THEN now() ELSE NULL END,last_status_changed_at=now(),last_message_at=now()
     WHERE id=$1 AND ($4::boolean OR assigned_to IS NULL OR lower(assigned_to)=lower($3))
     RETURNING id,status,waiting_since,closed_at`,
    [id, status, actor.email ?? "", canManageAll(actor)],
  );
  if (!result.rows[0]) throw new Error("Conversa não encontrada ou atribuída a outro operador.");
  return result.rows[0];
}

export async function setConversationPriority(id: string, priority: "low" | "normal" | "high" | "urgent", actor: Actor) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const firstMinutes = { low: 60, normal: 30, high: 15, urgent: 5 }[priority];
  const resolutionHours = { low: 24, normal: 8, high: 4, urgent: 2 }[priority];
  const result = await pool.query(
    `UPDATE crm_conversations SET priority=$2,
       first_response_due_at=CASE WHEN first_responded_at IS NULL THEN now()+($5::text||' minutes')::interval ELSE first_response_due_at END,
       resolution_due_at=now()+($6::text||' hours')::interval
     WHERE id=$1 AND ($4::boolean OR assigned_to IS NULL OR lower(assigned_to)=lower($3))
     RETURNING id,priority,first_response_due_at,resolution_due_at`,
    [id, priority, actor.email ?? "", canManageAll(actor), firstMinutes, resolutionHours],
  );
  if (!result.rows[0]) throw new Error("Conversa não encontrada ou atribuída a outro operador.");
  return result.rows[0];
}

export async function transferConversation(id: string, assignedTo: string, reason: string | undefined, actor: Actor) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const target = (await client.query(
      `SELECT u.email,m.department_id FROM users u LEFT JOIN crm_department_members m ON m.user_id=u.id
       WHERE lower(u.email)=lower($1) ORDER BY m.department_id NULLS LAST LIMIT 1`, [assignedTo])).rows[0];
    if (!target?.email) throw new Error("Operador de destino não encontrado.");
    const current = (await client.query(
      `SELECT assigned_to FROM crm_conversations WHERE id=$1 AND ($3::boolean OR assigned_to IS NULL OR lower(assigned_to)=lower($2)) FOR UPDATE`,
      [id, actor.email ?? "", canManageAll(actor)])).rows[0];
    if (!current) throw new Error("Conversa não encontrada ou atribuída a outro operador.");
    const updated = (await client.query(
      `UPDATE crm_conversations SET assigned_to=$2,assigned_department_id=$3,transferred_at=now(),transfer_reason=$4,
         status='open',waiting_since=NULL,last_status_changed_at=now() WHERE id=$1
       RETURNING id,assigned_to,assigned_department_id,transferred_at,status`,
      [id, target.email, target.department_id ?? null, reason ?? null])).rows[0];
    await client.query(
      `INSERT INTO crm_conversation_transfers(conversation_id,from_assignee,to_assignee,department_id,reason,transferred_by)
       VALUES($1,$2,$3,$4,$5,$6)`, [id, current.assigned_to, target.email, target.department_id ?? null, reason ?? null, actor.email ?? null]);
    await client.query("COMMIT");
    return updated;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}
