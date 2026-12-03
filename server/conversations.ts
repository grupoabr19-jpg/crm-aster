import { getPool } from "./db";
import { executeInboundBot } from "./aiStudio";
import { activatePublishedAgent } from "./aiAgents";
import { evolutionApi } from "./evolution";

export type ConversationStatus = "open" | "waiting" | "closed";

function profilePictureUrl(value: unknown) {
  if (!value || typeof value !== "object") return null;
  const data = value as Record<string, any>;
  const candidate = data.profilePictureUrl ?? data.picture ?? data.url ?? data.data?.profilePictureUrl;
  return typeof candidate === "string" && /^https?:\/\//i.test(candidate) ? candidate : null;
}

function connectionIsOpen(value: unknown) {
  if (!value || typeof value !== "object") return false;
  const data = value as Record<string, any>;
  return data.instance?.state === "open" || data.state === "open" || data.connectionStatus === "open";
}

async function updateConversationProfilePicture(id: string, phone: string) {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 10) return false;
  const picture = profilePictureUrl(await evolutionApi.fetchProfilePicture(digits));
  if (!picture) return false;
  const pool = await getPool();
  if (!pool) return false;
  await pool.query("UPDATE crm_conversations SET profile_picture_url=$2 WHERE id=$1", [id, picture]);
  return true;
}

export async function listCustomerMessages(
  contactId: string,
  email?: string | null
) {
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponível.");
  const result = await pool.query(
    `SELECT m.id, m.direction, m.body, m.message_type AS "messageType",
            m.reaction_emoji AS "reactionEmoji", m.created_at AS "createdAt"
     FROM crm_messages m
     JOIN crm_conversations c ON c.external_key = m.external_key
     WHERE (c.assigned_to IS NULL OR lower(c.assigned_to) = lower($2))
       AND EXISTS (
         SELECT 1 FROM crm_opportunities o
         WHERE o.contact_id = $1 AND o.conversation_id = c.id
       )
       AND (trim(m.body) <> '' OR m.message_type <> 'text' OR m.reaction_emoji IS NOT NULL OR m.media_url IS NOT NULL)
     ORDER BY m.created_at DESC, m.id DESC LIMIT 100`,
    [contactId, email ?? null]
  );
  return result.rows as {
    id: string;
    direction: string;
    body: string;
    messageType: string;
    reactionEmoji: string | null;
    createdAt: Date;
  }[];
}

export async function saveEvolutionEvent(payload: any) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const data = payload?.data ?? payload;
  const key = String(
    data?.key?.id ??
      data?.messageId ??
      data?.id ??
      `${Date.now()}-${Math.random()}`
  );
  const technicalRemote = String(
    data?.key?.remoteJid ?? data?.remoteJid ?? data?.sender ?? ""
  );
  const rawRemote = String(
    data?.key?.remoteJidAlt ?? data?.remoteJidAlt ?? technicalRemote
  );
  const isGroup =
    technicalRemote.endsWith("@g.us") || rawRemote.endsWith("@g.us");
  const conversationKey = isGroup ? technicalRemote : rawRemote;
  const remote = rawRemote
    .replace(/@s\.whatsapp\.net$/, "")
    .replace(/@c\.us$/, "")
    .replace(/@g\.us$/, "");
  if (!conversationKey) return { ignored: true };
  const participant = String(
    data?.key?.participant ?? data?.participant ?? data?.sender ?? ""
  )
    .replace(/@s\.whatsapp\.net$/, "")
    .replace(/@c\.us$/, "");
  const name = String(
    isGroup
      ? (data?.groupSubject ??
          data?.subject ??
          data?.groupName ??
          `Grupo ${remote}`)
      : (data?.pushName ?? data?.name ?? remote)
  );
  const message = data?.message ?? {};
  const reaction =
    message?.reactionMessage?.text ?? message?.reactionMessage?.emoji;
  const media =
    message?.imageMessage ??
    message?.videoMessage ??
    message?.documentMessage ??
    message?.audioMessage;
  const sticker = message?.stickerMessage ? "[Figurinha recebida]" : "";
  const messageType =
    data?.messageType ??
    (message?.stickerMessage
      ? "sticker"
      : message?.imageMessage
        ? "image"
        : message?.videoMessage
          ? "video"
          : message?.audioMessage
            ? "audio"
            : message?.documentMessage
              ? "document"
              : reaction
                ? "reaction"
                : "text");
  const mediaUrl =
    media?.url ?? message?.stickerMessage?.url ?? data?.mediaUrl ?? null;
  const text = String(
    message?.conversation ??
      message?.extendedTextMessage?.text ??
      media?.caption ??
      reaction ??
      sticker ??
      data?.text ??
      (media
        ? `[${message?.imageMessage ? "Imagem" : message?.videoMessage ? "Vídeo" : message?.audioMessage ? "Áudio" : "Documento"}]`
        : "")
  ).trim();
  if (!text && !mediaUrl && !reaction)
    return { ignored: true, reason: "event_without_message" };
  const direction = data?.key?.fromMe ? "outbound" : "inbound";
  const profilePicture =
    data?.profilePicUrl ??
    data?.profilePictureUrl ??
    data?.sender?.profilePicUrl ??
    null;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO crm_conversations (external_key, phone, display_name, profile_picture_url, status, waiting_since, conversation_type, group_jid, last_participant_phone, unread_count, last_message_at, last_message_text) VALUES ($1::text,$2,$3,$4,'open',CASE WHEN $7='inbound' THEN NOW() ELSE NULL END,$6::varchar(16),CASE WHEN $6::varchar(16)='group' THEN $1::text ELSE NULL END,$5,CASE WHEN $7='inbound' THEN 1 ELSE 0 END,NOW(),$8) ON CONFLICT (external_key) DO UPDATE SET last_message_at=NOW(), last_message_text=EXCLUDED.last_message_text, display_name=CASE WHEN EXCLUDED.display_name NOT LIKE '%@%' AND (crm_conversations.display_name LIKE '%@%' OR crm_conversations.display_name=crm_conversations.phone) THEN EXCLUDED.display_name ELSE crm_conversations.display_name END, phone=CASE WHEN EXCLUDED.phone NOT LIKE '%@%' THEN EXCLUDED.phone ELSE crm_conversations.phone END, profile_picture_url=COALESCE(EXCLUDED.profile_picture_url,crm_conversations.profile_picture_url), last_participant_phone=COALESCE(EXCLUDED.last_participant_phone,crm_conversations.last_participant_phone), unread_count=CASE WHEN $7='inbound' THEN crm_conversations.unread_count+1 ELSE 0 END, waiting_since=CASE WHEN $7='inbound' AND crm_conversations.status IN ('open','waiting') THEN COALESCE(crm_conversations.waiting_since,NOW()) ELSE crm_conversations.waiting_since END`,
      [
        conversationKey,
        remote,
        name,
        profilePicture,
        participant || null,
        isGroup ? "group" : "individual",
        direction,
        text,
      ]
    );
    if (direction === "inbound") {
      await client.query(
        `UPDATE crm_conversations SET status='open',closed_at=NULL,waiting_since=coalesce(waiting_since,now()),
         first_response_due_at=CASE WHEN first_responded_at IS NULL THEN coalesce(first_response_due_at,now()+(CASE priority WHEN 'urgent' THEN interval '5 minutes' WHEN 'high' THEN interval '15 minutes' WHEN 'low' THEN interval '60 minutes' ELSE interval '30 minutes' END)) ELSE first_response_due_at END,
         resolution_due_at=coalesce(resolution_due_at,now()+(CASE priority WHEN 'urgent' THEN interval '2 hours' WHEN 'high' THEN interval '4 hours' WHEN 'low' THEN interval '24 hours' ELSE interval '8 hours' END))
         WHERE external_key=$1`,
        [conversationKey]
      );
    } else {
      await client.query(
        `UPDATE crm_conversations SET waiting_since=NULL,first_responded_at=coalesce(first_responded_at,now()) WHERE external_key=$1`,
        [conversationKey]
      );
    }
    const inserted = await client.query(
      `INSERT INTO crm_messages (external_id, external_key, direction, body, raw_data, message_type, media_url, reaction_emoji) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (external_id) DO NOTHING RETURNING external_id`,
      [
        key,
        conversationKey,
        direction,
        text,
        JSON.stringify(payload),
        messageType,
        mediaUrl,
        reaction || null,
      ]
    );
    if (!inserted.rows[0]) {
      await client.query("ROLLBACK");
      return { received: true, duplicate: true, externalKey: remote };
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  if (!isGroup && !profilePicture && !remote.includes("@")) {
    const conversationId = (await pool.query("SELECT id FROM crm_conversations WHERE external_key=$1", [conversationKey])).rows[0]?.id;
    if (conversationId) void updateConversationProfilePicture(conversationId, remote).catch(() => undefined);
  }
  if (direction === "inbound") {
    if (!isGroup) {
      const bot = await executeInboundBot(conversationKey, remote, text, key);
      if (bot.executed === 0) {
        const conversationId = (await pool.query(
          `SELECT id FROM crm_conversations WHERE external_key=$1`,
          [conversationKey]
        )).rows[0]?.id;
        if (conversationId)
          await activatePublishedAgent(
            conversationId,
            conversationKey,
            remote,
            text,
            key
          );
      }
    }
  }
  return { received: true, externalKey: remote };
}

export async function listConversations(
  status: ConversationStatus,
  assignedTo?: string,
  includeTeam = false
) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const result = await pool.query(
    `SELECT c.id, c.external_key AS "externalKey", c.phone, c.display_name AS "displayName", c.profile_picture_url AS "profilePictureUrl", c.conversation_type AS "conversationType", c.group_jid AS "groupJid", c.last_participant_phone AS "lastParticipantPhone", c.assigned_to AS "assignedTo", c.unread_count AS "unreadCount", c.waiting_since AS "waitingSince", c.status, c.priority, c.ai_mode AS "aiMode", c.ai_last_decision_at AS "aiLastDecisionAt", c.first_response_due_at AS "firstResponseDueAt", c.resolution_due_at AS "resolutionDueAt", c.first_responded_at AS "firstRespondedAt", d.name AS "departmentName", linked.id AS "contactId", linked.display_name AS "contactName", linked.external_code AS "customerCode", linked.city AS "contactCity", linked.state AS "contactState", COALESCE(tags.items,'[]') AS tags, CASE WHEN c.status<>'closed' AND ((c.first_responded_at IS NULL AND c.first_response_due_at<now()) OR c.resolution_due_at<now()) THEN 'overdue' WHEN c.status<>'closed' AND coalesce(CASE WHEN c.first_responded_at IS NULL THEN c.first_response_due_at END,c.resolution_due_at)<now()+interval '15 minutes' THEN 'due_soon' ELSE 'on_time' END AS "slaState", c.last_message_text AS "lastMessageText", c.last_message_at AS "lastMessageAt" FROM crm_conversations c LEFT JOIN crm_departments d ON d.id=c.assigned_department_id LEFT JOIN LATERAL (SELECT ct.id,ct.display_name,ct.external_code,ct.city,ct.state FROM contacts ct WHERE ct.id=(SELECT o.contact_id FROM crm_opportunities o WHERE o.conversation_id=c.id AND o.contact_id IS NOT NULL ORDER BY o.updated_at DESC LIMIT 1) OR regexp_replace(coalesce(ct.phone,''),'\\D','','g')=regexp_replace(coalesce(c.phone,''),'\\D','','g') ORDER BY CASE WHEN ct.id=(SELECT o.contact_id FROM crm_opportunities o WHERE o.conversation_id=c.id AND o.contact_id IS NOT NULL ORDER BY o.updated_at DESC LIMIT 1) THEN 0 ELSE 1 END,ct.updated_at DESC LIMIT 1) linked ON true LEFT JOIN LATERAL (SELECT json_agg(json_build_object('id',t.id,'name',t.name,'color',t.color) ORDER BY t.name) items FROM crm_conversation_tags x JOIN crm_service_tags t ON t.id=x.tag_id WHERE x.conversation_id=c.id) tags ON true WHERE c.status=$1 AND ($3::boolean OR $2::text IS NULL OR c.assigned_to IS NULL OR lower(c.assigned_to)=lower($2)) ORDER BY CASE c.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END, CASE WHEN c.first_responded_at IS NULL THEN c.first_response_due_at ELSE c.resolution_due_at END NULLS LAST,c.last_message_at DESC LIMIT 200`,
    [status, assignedTo ?? null, includeTeam]
  );
  return result.rows;
}

export async function listAvailableConversationTags() {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const result = await pool.query(
    `SELECT id,name,color FROM crm_service_tags WHERE active=true ORDER BY name`
  );
  return result.rows;
}

export async function assignConversationTag(conversationId: string, tagId: string) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const result = await pool.query(
    `INSERT INTO crm_conversation_tags(conversation_id,tag_id)
     SELECT $1,t.id FROM crm_service_tags t WHERE t.id=$2 AND t.active=true
     ON CONFLICT DO NOTHING RETURNING conversation_id AS "conversationId",tag_id AS "tagId"`,
    [conversationId, tagId]
  );
  if (!result.rows[0]) {
    const exists = await pool.query("SELECT 1 FROM crm_conversation_tags WHERE conversation_id=$1 AND tag_id=$2", [conversationId, tagId]);
    if (!exists.rows[0]) throw new Error("Etiqueta ou conversa não encontrada.");
  }
  return { conversationId, tagId };
}

export async function createAndAssignConversationTag(conversationId: string, name: string, color: string) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const organization = (await client.query("SELECT id FROM organizations ORDER BY created_at LIMIT 1")).rows[0];
    if (!organization) throw new Error("Organização não configurada.");
    const tag = (await client.query(
      `INSERT INTO crm_service_tags(organization_id,name,color,active) VALUES($1,$2,$3,true)
       ON CONFLICT(organization_id,name) DO UPDATE SET active=true,color=EXCLUDED.color,updated_at=now()
       RETURNING id,name,color`,
      [organization.id, name.trim(), color]
    )).rows[0];
    await client.query(
      "INSERT INTO crm_conversation_tags(conversation_id,tag_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
      [conversationId, tag.id]
    );
    await client.query("COMMIT");
    return tag;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function removeConversationTag(conversationId: string, tagId: string) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  await pool.query("DELETE FROM crm_conversation_tags WHERE conversation_id=$1 AND tag_id=$2", [conversationId, tagId]);
  return { conversationId, tagId };
}

export async function refreshConversationProfilePictures(limit = 20) {
  const state = await evolutionApi.connectionState();
  if (!connectionIsOpen(state)) return { updated: 0, skipped: true, reason: "evolution_disconnected" };
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const rows = (await pool.query(
    `SELECT id,phone FROM crm_conversations
     WHERE coalesce(profile_picture_url,'')='' AND phone !~ '@' AND length(regexp_replace(phone,'\\D','','g'))>=10
     ORDER BY last_message_at DESC LIMIT $1`,
    [limit]
  )).rows;
  let updated = 0;
  for (let index = 0; index < rows.length; index += 3) {
    const batch = rows.slice(index, index + 3);
    const results = await Promise.allSettled(batch.map((row: { id: string; phone: string }) => updateConversationProfilePicture(row.id, row.phone)));
    updated += results.filter(result => result.status === "fulfilled" && result.value).length;
  }
  return { updated, skipped: false, attempted: rows.length };
}
export async function markConversationRead(
  id: string,
  email?: string | null,
  canManage = false
) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const r = await pool.query(
    `UPDATE crm_conversations SET unread_count=0 WHERE id=$1 AND ($3::boolean OR assigned_to IS NULL OR lower(assigned_to)=lower($2)) RETURNING id,unread_count AS "unreadCount"`,
    [id, email ?? "", canManage]
  );
  return r.rows[0];
}
export async function deleteConversation(id: string) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  await pool.query(
    `DELETE FROM crm_messages WHERE external_key=(SELECT external_key FROM crm_conversations WHERE id=$1)`,
    [id]
  );
  const r = await pool.query(
    `DELETE FROM crm_conversations WHERE id=$1 RETURNING id`,
    [id]
  );
  return { deleted: Boolean(r.rows[0]) };
}
export async function listMessages(
  externalKey: string,
  email?: string | null,
  canManage = false
) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const result = await pool.query(
    `SELECT m.id, m.external_id AS "externalId", m.direction, m.body, m.message_type AS "messageType", m.media_url AS "mediaUrl", m.reaction_emoji AS "reactionEmoji", m.created_at AS "createdAt" FROM crm_messages m WHERE (m.external_key=$1 OR m.external_key=(SELECT phone FROM crm_conversations WHERE external_key=$1 LIMIT 1)) AND EXISTS(SELECT 1 FROM crm_conversations c WHERE c.external_key=$1 AND ($3::boolean OR c.assigned_to IS NULL OR lower(c.assigned_to)=lower($2))) AND (coalesce(trim(m.body),'')<>'' OR coalesce(m.message_type,'text')<>'text' OR m.reaction_emoji IS NOT NULL OR m.media_url IS NOT NULL) ORDER BY m.created_at ASC LIMIT 500`,
    [externalKey, email ?? "", canManage]
  );
  return result.rows;
}
export async function listConversationNotes(conversationId: string) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const r = await pool.query(
    `SELECT id,author_name AS "authorName",body,created_at AS "createdAt" FROM crm_conversation_notes WHERE conversation_id=$1 ORDER BY created_at DESC`,
    [conversationId]
  );
  return r.rows;
}
export async function addConversationNote(
  conversationId: string,
  body: string,
  authorName?: string
) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const r = await pool.query(
    `INSERT INTO crm_conversation_notes(conversation_id,body,author_name) VALUES($1,$2,$3) RETURNING id,author_name AS "authorName",body,created_at AS "createdAt"`,
    [conversationId, body, authorName ?? null]
  );
  return r.rows[0];
}
export async function saveOutgoingMessage(
  phone: string,
  body: string,
  providedExternalId?: string
) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const normalized = phone.replace(/@s\.whatsapp\.net$|@c\.us$/i, "");
  const existing = await pool.query(
    `SELECT external_key FROM crm_conversations WHERE phone::text=$1::text OR external_key::text=$1::text OR phone::text=$2::text OR external_key::text=$2::text LIMIT 1`,
    [phone, normalized]
  );
  const key = existing.rows[0]?.external_key ?? normalized;
  const externalId =
    providedExternalId ||
    `crm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await pool.query(
    `INSERT INTO crm_conversations (external_key,phone,display_name,status,last_message_at,last_message_text,first_responded_at) VALUES ($1,$2::varchar(40),$3::text,'open',NOW(),$4,NOW()) ON CONFLICT (external_key) DO UPDATE SET last_message_at=NOW(),last_message_text=EXCLUDED.last_message_text,waiting_since=NULL,first_responded_at=coalesce(crm_conversations.first_responded_at,NOW())`,
    [key, phone, phone, body]
  );
  await pool.query(
    `INSERT INTO crm_messages (external_id,external_key,direction,body,raw_data,message_type) VALUES ($1,$2,'outbound',$3,$4,'text') ON CONFLICT(external_id) DO NOTHING`,
    [externalId, key, body, JSON.stringify({ source: "crm" })]
  );
  return { externalId };
}
