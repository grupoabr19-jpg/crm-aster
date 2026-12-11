import { getPool } from "./db";
import { createHash } from "node:crypto";
import { executeConversationBotTrigger, executeInboundBot } from "./aiStudio";
import { activatePublishedAgent } from "./aiAgents";
import { evolutionApi } from "./evolution";
import { log } from "./_core/logger";
import { recordLifecycleReply, sendDeliveryDetailsPrompt, updateLifecycleMessageStatus } from "./lifecycleAutomations";
import { authorizeAutomationMessage, classifyEvolutionMessage, recordAIAuthorization, setConversationAutomationState } from "./aiAuthorization";

export type ConversationStatus = "open" | "waiting" | "closed";

export async function assertConversationAccess(
  conversationId: string,
  actor: { id?: number; email?: string | null; role?: string | null },
) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const result = await pool.query(
    `SELECT id FROM crm_conversations
     WHERE id=$1 AND ($3::boolean OR evolution_owner_user_id=$2::int OR EXISTS (
       SELECT 1 FROM crm_department_members dm JOIN users u ON u.id=dm.user_id
       WHERE dm.department_id=crm_conversations.assigned_department_id AND dm.user_id=$2::int
         AND (crm_conversations.assigned_to IS NULL OR lower(crm_conversations.assigned_to)=lower(u.email))
     ))`,
    [conversationId, actor.id ?? null, actor.role === "admin" || actor.role === "supervisor"],
  );
  if (!result.rows[0]) throw new Error("Conversa nÃ£o encontrada ou sem permissÃ£o de acesso.");
  return true;
}

function profilePictureUrl(value: unknown) {
  if (!value || typeof value !== "object") return null;
  const data = value as Record<string, any>;
  const candidate = data.profilePictureUrl ?? data.picture ?? data.url ?? data.data?.profilePictureUrl;
  return typeof candidate === "string" && /^https?:\/\//i.test(candidate) ? candidate : null;
}

async function updateConversationProfilePicture(id: string, phone: string, instanceName: string) {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 10) return false;
  const picture = profilePictureUrl(await evolutionApi.fetchProfilePicture(instanceName, digits));
  if (!picture) return false;
  const pool = await getPool();
  if (!pool) return false;
  await pool.query("UPDATE crm_conversations SET profile_picture_url=$2 WHERE id=$1", [id, picture]);
  return true;
}

export function messageEventTime(data: any, payload: any) {
  const raw = data?.messageTimestamp ?? data?.timestamp ?? payload?.date_time;
  if (raw === undefined || raw === null) return new Date();
  const numeric = Number(raw);
  const parsed = Number.isFinite(numeric)
    ? new Date(numeric < 100_000_000_000 ? numeric * 1000 : numeric)
    : new Date(String(raw));
  if (Number.isNaN(parsed.getTime()) || parsed.getTime() > Date.now() + 10 * 60_000) return new Date();
  return parsed;
}

export function formatPhoneIdentifier(value: string) {
  const digits = value.replace(/\D/g, "");
  if (!digits) return value;
  if (digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) {
    const area = digits.slice(2, 4);
    const local = digits.slice(4);
    return `+55 (${area}) ${local.length === 9 ? `${local.slice(0, 5)}-${local.slice(5)}` : `${local.slice(0, 4)}-${local.slice(4)}`}`;
  }
  return `+${digits}`;
}

function validWhatsAppProfileName(value: unknown, ownerName?: unknown, ownerEmail?: unknown) {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name) return "";
  const normalized = name.toLocaleLowerCase("pt-BR");
  if ([ownerName, ownerEmail].some(owner => typeof owner === "string" && owner.trim().toLocaleLowerCase("pt-BR") === normalized)) {
    return "";
  }
  return name;
}

export function chooseContactDisplayName(input: {
  isGroup: boolean;
  groupName?: string | null;
  crmContactName?: string | null;
  profileName?: string | null;
  ownerName?: string | null;
  ownerEmail?: string | null;
  phone: string;
}) {
  if (input.isGroup) return input.groupName?.trim() || `Grupo ${input.phone}`;
  const profileName = validWhatsAppProfileName(input.profileName, input.ownerName, input.ownerEmail);
  return input.crmContactName?.trim() || profileName || formatPhoneIdentifier(input.phone);
}

export async function listCustomerMessages(
  contactId: string,
  email?: string | null,
  userId?: number,
  canManage = false
) {
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponÃ­vel.");
  const result = await pool.query(
    `SELECT m.id, m.direction, m.body, m.message_type AS "messageType",
            m.reaction_emoji AS "reactionEmoji", m.created_at AS "createdAt"
     FROM crm_messages m
     JOIN crm_conversations c
       ON c.external_key = m.external_key
      AND c.evolution_instance_name = m.evolution_instance_name
      WHERE ($3::boolean OR c.evolution_owner_user_id=$2::int)
       AND EXISTS (
         SELECT 1 FROM crm_opportunities o
         WHERE o.contact_id = $1 AND o.conversation_id = c.id
       )
       AND (trim(m.body) <> '' OR m.message_type <> 'text' OR m.reaction_emoji IS NOT NULL OR m.media_url IS NOT NULL)
     ORDER BY m.created_at DESC, m.id DESC LIMIT 100`,
    [contactId, userId ?? null, canManage]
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
  const deliveryStatus = await updateLifecycleMessageStatus(payload);
  if (deliveryStatus.handled) return { received: true, deliveryStatusesUpdated: deliveryStatus.updated };
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const data = payload?.data ?? payload;
  const instanceName = String(payload?.instance ?? data?.instance ?? "").trim();
  if (!instanceName) return { ignored: true, reason: "event_without_instance" };
  const owner = (await pool.query(
    `SELECT i.user_id AS "userId",u.email,u.name AS "ownerName"
     FROM crm_evolution_user_instances i JOIN users u ON u.id=i.user_id
     WHERE i.instance_name=$1`,
    [instanceName]
  )).rows[0];
  if (!owner) {
    return { ignored: true, reason: "unknown_instance" };
  }
  const eventType = String(payload?.event ?? payload?.type ?? payload?.eventName ?? "").toUpperCase().replace(/[._-]/g, "");
  if (eventType.includes("CONTACT")) {
    const eventData = payload?.data ?? data?.data ?? data;
    const candidates = Array.isArray(eventData) ? eventData : Array.isArray(eventData?.contacts) ? eventData.contacts : [eventData];
    let saved = 0;
    for (const contact of candidates) {
      const externalId = String(contact?.id ?? contact?.remoteJid ?? contact?.jid ?? "").trim();
      const phone = externalId.replace(/@.*$/, "").replace(/\D/g, "");
      if (!externalId || phone.length < 7 || externalId.endsWith("@g.us")) continue;
      const name = contact?.name ?? contact?.pushName ?? contact?.notify ?? contact?.verifiedName ?? null;
      await pool.query(
        `INSERT INTO crm_evolution_contacts(evolution_instance_name,external_id,phone,display_name,is_business,raw_data,last_seen_at)
         VALUES($1,$2,$3,$4,$5,$6,now())
         ON CONFLICT(evolution_instance_name,external_id) DO UPDATE SET phone=excluded.phone,
         display_name=coalesce(nullif(excluded.display_name,''),crm_evolution_contacts.display_name),
         is_business=excluded.is_business,raw_data=excluded.raw_data,last_seen_at=now()`,
        [instanceName, externalId, phone, name, Boolean(contact?.isBusiness), JSON.stringify(contact)]
      );
      saved++;
    }
    if (saved) await pool.query(
      `INSERT INTO crm_evolution_contact_sync_state(evolution_instance_name,last_contact_webhook_at,updated_at)
       VALUES($1,now(),now()) ON CONFLICT(evolution_instance_name) DO UPDATE SET last_contact_webhook_at=now(),updated_at=now()`,
      [instanceName],
    );
    return { received: true, contactsUpserted: saved };
  }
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
  const intentMessage = data?.message ?? {};
  const intentText = String(intentMessage?.conversation ?? intentMessage?.extendedTextMessage?.text
    ?? intentMessage?.imageMessage?.caption ?? intentMessage?.videoMessage?.caption ?? data?.text ?? "").trim();
  const priorMessage = (await pool.query(
    `SELECT raw_data->>'source' AS source FROM crm_messages
     WHERE evolution_instance_name=$1 AND external_id=$2 LIMIT 1`, [instanceName, key],
  )).rows[0];
  const pendingIntent = data?.key?.fromMe === true && intentText ? (await pool.query(
    `SELECT id,source_message_id FROM crm_ai_outbound_intents WHERE instance_name=$1
       AND (external_key=ANY($2::text[]) OR recipient_phone=ANY($4::text[]))
       AND body_hash=$3 AND status='sending' AND created_at>now()-interval '2 minutes'
     ORDER BY created_at DESC LIMIT 1`,
    [instanceName, [...new Set([technicalRemote, rawRemote])], createHash("sha256").update(intentText).digest("hex"),
      [...new Set([technicalRemote.replace(/\D/g, ""), rawRemote.replace(/\D/g, "")].filter(Boolean))]],
  )).rows[0] : undefined;
  if (pendingIntent) await pool.query(
    `UPDATE crm_ai_outbound_intents SET status='observed',updated_at=now() WHERE id=$1 AND status='sending'`,
    [pendingIntent.id],
  );
  const intentOrigin = pendingIntent?.source_message_id?.includes(":bot:") ? "bot" : pendingIntent ? "ai-agent" : null;
  const identity = classifyEvolutionMessage(payload, priorMessage?.source ?? intentOrigin);
  if (!["individual", "group"].includes(identity.conversationKind))
    return { ignored: true, reason: `unsupported_conversation_kind_${identity.conversationKind}` };
  const isGroup = identity.conversationKind === "group";
  const conversationKey = isGroup ? technicalRemote : rawRemote;
  const remote = rawRemote
    .replace(/@s\.whatsapp\.net$/, "")
    .replace(/@c\.us$/, "")
    .replace(/@g\.us$/, "");
  if (!conversationKey) return { ignored: true };
  const direction = data?.key?.fromMe === true || eventType.includes("SENDMESSAGE")
    ? "outbound" : data?.key?.fromMe === false ? "inbound" : "unknown";
  const remoteDigits = remote.replace(/\D/g, "");
  const participant = String(
    data?.key?.participant ?? data?.participant ?? data?.sender ?? ""
  )
    .replace(/@s\.whatsapp\.net$/, "")
    .replace(/@c\.us$/, "");
  const profileName = direction === "inbound" && !isGroup
    ? validWhatsAppProfileName(data?.pushName, owner.ownerName, owner.email)
    : "";
  const matchedContact = !isGroup && remoteDigits
    ? (await pool.query(
      `SELECT coalesce(nullif(trim(display_name),''),nullif(trim(legal_name),'')) AS name
       FROM contacts
       WHERE organization_id=(SELECT id FROM organizations ORDER BY created_at LIMIT 1)
         AND regexp_replace(coalesce(phone,''),'\\D','','g')=$1
       ORDER BY updated_at DESC LIMIT 1`,
      [remoteDigits],
    )).rows[0]
    : undefined;
  const crmContactName = String(matchedContact?.name ?? "").trim() || null;
  const name = chooseContactDisplayName({
    isGroup,
    groupName: String(data?.groupSubject ?? data?.subject ?? data?.groupName ?? `Grupo ${remote}`),
    crmContactName,
    profileName,
    ownerName: owner.ownerName ?? null,
    ownerEmail: owner.email ?? null,
    phone: remoteDigits || remote,
  });
  if (!isGroup && remoteDigits.length >= 7 && !/@(?:g\.us|lid)$/i.test(rawRemote)) {
    await pool.query(
      `INSERT INTO crm_evolution_contacts(evolution_instance_name,external_id,phone,display_name,last_seen_at)
       VALUES($1,$2,$3,$4,now()) ON CONFLICT(evolution_instance_name,external_id) DO NOTHING`,
      [instanceName, rawRemote || remoteDigits, remoteDigits, name || null],
    );
  }
  const eventTime = messageEventTime(data, payload);
  const message = data?.message ?? {};
  const reaction =
    message?.reactionMessage?.text ?? message?.reactionMessage?.emoji;
  const media =
    message?.imageMessage ??
    message?.videoMessage ??
    message?.documentMessage ??
    message?.audioMessage;
  const sticker = message?.stickerMessage ? "[Figurinha recebida]" : "";
  const suppliedMessageType = String(data?.messageType ?? "").toLowerCase().replace(/message$/, "");
  const messageType = message?.stickerMessage ? "sticker"
    : message?.imageMessage ? "image"
    : message?.videoMessage ? "video"
    : message?.audioMessage ? "audio"
    : message?.documentMessage ? "document"
    : reaction ? "reaction"
    : ["image", "video", "audio", "document", "sticker"].includes(suppliedMessageType) ? suppliedMessageType
    : "text";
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
        ? `[${message?.imageMessage ? "Imagem" : message?.videoMessage ? "VÃ­deo" : message?.audioMessage ? "Ãudio" : "Documento"}]`
        : "")
  ).trim();
  if (!text && !mediaUrl && !reaction)
    return { ignored: true, reason: "event_without_message" };
  const createAutomationEligibility = direction === "inbound" && !isGroup ? (await pool.query(
    `SELECT
       EXISTS (SELECT 1 FROM crm_ai_profile_assignments x JOIN crm_ai_agents a ON a.id=x.agent_id
         WHERE x.user_id=$1 AND x.enabled=true AND a.enabled=true AND a.status='published'
           AND a.agent_type='triage' AND a.activation->>'newMessage'='true') AS has_agent,
       EXISTS (SELECT 1 FROM contacts ct WHERE regexp_replace(coalesce(ct.phone,''),'\\D','','g')=$2) AS has_contact`,
    [owner.userId, remoteDigits],
  )).rows[0] : undefined;
  const canStartAutomation = Boolean(createAutomationEligibility?.has_agent && createAutomationEligibility?.has_contact);
  const profilePicture =
    data?.profilePicUrl ??
    data?.profilePictureUrl ??
    data?.sender?.profilePicUrl ??
    null;
  const client = await pool.connect();
  let savedConversationId: string | undefined;
  let isNewLeadEvent = false;
  try {
    await client.query("BEGIN");
    if (direction === "inbound" && !isGroup) {
      const previous = (await client.query(`SELECT status,closed_at FROM crm_conversations WHERE evolution_instance_name=$1 AND external_key=$2 FOR UPDATE`, [instanceName, conversationKey])).rows[0];
      isNewLeadEvent = !previous || previous.status === "closed" || Boolean(previous.closed_at);
    }
    const conversation = await client.query(
      `INSERT INTO crm_conversations (evolution_instance_name,evolution_owner_user_id,assigned_to,external_key,phone,display_name,profile_picture_url,status,waiting_since,conversation_type,group_jid,last_participant_phone,unread_count,last_message_at,last_message_text,ai_mode,automation_state,automation_authorized)
       VALUES ($1,$2,$3,$4::text,$5,$6,$7,'open',CASE WHEN $10='inbound' THEN $12::timestamptz ELSE NULL END,$9::varchar(16),CASE WHEN $9::varchar(16)='group' THEN $4::text ELSE NULL END,$8,CASE WHEN $10='inbound' THEN 1 ELSE 0 END,$12::timestamptz,$11,$17,$18,$19)
       ON CONFLICT (evolution_instance_name,external_key) DO UPDATE SET
       last_message_at=GREATEST(crm_conversations.last_message_at,EXCLUDED.last_message_at),
       last_message_text=CASE WHEN EXCLUDED.last_message_at>=crm_conversations.last_message_at THEN EXCLUDED.last_message_text ELSE crm_conversations.last_message_text END,
       display_name=CASE
         WHEN $13::text IS NOT NULL THEN $13
         WHEN $10='inbound' AND $14::text IS NOT NULL THEN $6
         WHEN crm_conversations.display_name LIKE '%@%' OR crm_conversations.display_name=crm_conversations.phone
           OR lower(crm_conversations.display_name)=lower(coalesce($15::text,''))
           OR lower(crm_conversations.display_name)=lower(coalesce($16::text,''))
           THEN $6
         ELSE crm_conversations.display_name END,
       phone=CASE WHEN EXCLUDED.phone NOT LIKE '%@%' THEN EXCLUDED.phone ELSE crm_conversations.phone END,
       profile_picture_url=COALESCE(EXCLUDED.profile_picture_url,crm_conversations.profile_picture_url),
       last_participant_phone=COALESCE(EXCLUDED.last_participant_phone,crm_conversations.last_participant_phone),
       assigned_to=COALESCE(crm_conversations.assigned_to,EXCLUDED.assigned_to),
       evolution_owner_user_id=COALESCE(crm_conversations.evolution_owner_user_id,EXCLUDED.evolution_owner_user_id),
       unread_count=CASE WHEN $10='inbound' THEN crm_conversations.unread_count+1 ELSE 0 END,
       waiting_since=CASE WHEN $10='inbound' AND crm_conversations.status IN ('open','waiting') THEN COALESCE(crm_conversations.waiting_since,$12::timestamptz) ELSE crm_conversations.waiting_since END
       RETURNING id`,
      [
        instanceName,
        owner?.userId ?? null,
        owner?.email ?? null,
        conversationKey,
        remote,
        name,
        profilePicture,
        participant || null,
        isGroup ? "group" : "individual",
        direction,
        text,
        eventTime,
        crmContactName,
        profileName || null,
        owner.ownerName ?? null,
        owner.email ?? null,
        canStartAutomation ? "assist" : "manual",
        canStartAutomation ? "ai_active" : "automation_paused",
        canStartAutomation,
      ]
    );
    savedConversationId = conversation.rows[0]?.id;
    if (direction === "inbound") {
      await client.query(
        `UPDATE crm_conversations SET status='open',closed_at=NULL,waiting_since=coalesce(waiting_since,now()),
         first_response_due_at=CASE WHEN first_responded_at IS NULL THEN coalesce(first_response_due_at,now()+(CASE priority WHEN 'urgent' THEN interval '5 minutes' WHEN 'high' THEN interval '15 minutes' WHEN 'low' THEN interval '60 minutes' ELSE interval '30 minutes' END)) ELSE first_response_due_at END,
         resolution_due_at=coalesce(resolution_due_at,now()+(CASE priority WHEN 'urgent' THEN interval '2 hours' WHEN 'high' THEN interval '4 hours' WHEN 'low' THEN interval '24 hours' ELSE interval '8 hours' END))
         WHERE evolution_instance_name=$1 AND external_key=$2`,
        [instanceName, conversationKey]
      );
    } else {
      await client.query(
        `UPDATE crm_conversations SET waiting_since=NULL,first_responded_at=coalesce(first_responded_at,now()) WHERE evolution_instance_name=$1 AND external_key=$2`,
        [instanceName, conversationKey]
      );
    }
    const inserted = await client.query(
      `INSERT INTO crm_messages (evolution_instance_name,external_id,external_key,direction,body,raw_data,message_type,media_url,reaction_emoji,created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::timestamptz)
       ON CONFLICT (evolution_instance_name,external_id) DO NOTHING RETURNING external_id`,
      [
        instanceName,
        key,
        conversationKey,
        direction,
        text,
        JSON.stringify(payload),
        messageType,
        mediaUrl,
        reaction || null,
        eventTime,
      ]
    );
    if (!inserted.rows[0]) {
      await client.query("ROLLBACK");
      return { received: true, duplicate: true, externalKey: remote, instanceName };
    }
    if (direction === "outbound" && identity.origin !== "ai" && identity.origin !== "bot") {
      await client.query(
        `UPDATE crm_conversations SET automation_state='human_active',automation_authorized=false,
         ai_mode='manual',automation_version=automation_version+1,automation_updated_at=now()
         WHERE id=$1 AND automation_state NOT IN ('blocked','finished')`,
        [savedConversationId],
      );
      await recordAIAuthorization(client, {
        conversationId: savedConversationId, messageId: key, instanceName, origin: identity.origin,
        state: "human_active", responsible: owner.email ?? null, decision: "blocked",
        reason: identity.origin === "human" ? "human_outbound_from_crm" : "unidentified_self_sent_message",
      });
    } else if (direction === "outbound" && (identity.origin === "ai" || identity.origin === "bot")) {
      await recordAIAuthorization(client, {
        conversationId: savedConversationId, messageId: key, instanceName, origin: identity.origin,
        decision: "sent", reason: identity.origin === "bot" ? "matched_precommitted_bot_outbound_intent" : "matched_precommitted_ai_outbound_intent",
      });
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  const conversationId = savedConversationId;
  if (!isGroup && !profilePicture && !remote.includes("@") && conversationId) {
    void updateConversationProfilePicture(conversationId, remote, instanceName).catch(() => undefined);
  }
  if (direction === "inbound") {
    if (!conversationId || !identity.sourceMessageId || identity.conversationKind !== "individual") {
      await recordAIAuthorization(pool, {
        conversationId: conversationId ?? null, messageId: identity.sourceMessageId || key,
        instanceName, origin: identity.origin, decision: "blocked",
        reason: `ineligible_${identity.conversationKind}`,
      });
      return { received: true, externalKey: remote, instanceName, automation: "blocked" };
    }
    const authorization = await authorizeAutomationMessage(pool, {
      conversationId, instanceName, sourceMessageId: identity.sourceMessageId, identity,
    });
    if (!authorization.allowed) {
      const resumedBot = await executeInboundBot(conversationId, instanceName, conversationKey, remote, text, key, authorization.version, false, true, messageType);
      if (resumedBot.executed) return { received: true, externalKey: remote, instanceName, automation: "explicit_bot_resumed" };
      if (isNewLeadEvent) {
        const leadBot = await executeConversationBotTrigger(conversationId, "new_lead", key);
        if (leadBot.triggered) return { received: true, externalKey: remote, instanceName, automation: "new_lead_bot" };
      }
      return { received: true, externalKey: remote, instanceName, automation: authorization.reason };
    }
    if (conversationId) {
      const automationReply = await recordLifecycleReply(conversationId, text);
      if (automationReply.handled) {
        if ("askForDetails" in automationReply && automationReply.askForDetails) {
          try {
            await sendDeliveryDetailsPrompt(conversationId);
          } catch (error) {
            log("error", "lifecycle_automation.delivery_details_prompt_failed", { conversationId, error });
          }
        }
        return { received: true, externalKey: remote, instanceName, automationReply: automationReply.kind };
      }
    }
    if (!isGroup) {
      const bot = conversationId
        ? await executeInboundBot(conversationId, instanceName, conversationKey, remote, text, key, authorization.version, isNewLeadEvent, false, messageType)
        : { executed: 0 };
      if (bot.executed === 0) {
        if (conversationId)
          await activatePublishedAgent(
            conversationId,
            instanceName,
            conversationKey,
            remote,
            text,
            key
          );
      }
    }
  }
  if (direction === "unknown") {
    await recordAIAuthorization(pool, {
      conversationId: conversationId ?? null, messageId: identity.sourceMessageId || key,
      instanceName, origin: "unknown", decision: "blocked", reason: "event_direction_unknown",
    });
  }
  return { received: true, externalKey: remote, instanceName };
}

export async function listConversations(
  status: ConversationStatus,
  assignedTo?: string,
  ownerUserId?: number,
  includeTeam = false,
  instanceName?: string,
  sortOrder: "newest" | "oldest" = "newest",
  includeDepartmentQueues = false,
) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const result = await pool.query(
    `SELECT c.id,c.external_key AS "externalKey",c.evolution_instance_name AS "instanceName",
       c.phone,coalesce(nullif(linked.display_name,''),c.display_name) AS "displayName",c.profile_picture_url AS "profilePictureUrl",
       c.conversation_type AS "conversationType",c.group_jid AS "groupJid",
       c.last_participant_phone AS "lastParticipantPhone",c.assigned_to AS "assignedTo",
       c.unread_count AS "unreadCount",c.waiting_since AS "waitingSince",c.status,c.priority,
       c.ai_mode AS "aiMode",c.ai_last_decision_at AS "aiLastDecisionAt",
       c.automation_state AS "automationState",c.automation_authorized AS "automationAuthorized",
       c.first_response_due_at AS "firstResponseDueAt",c.resolution_due_at AS "resolutionDueAt",
       c.first_responded_at AS "firstRespondedAt",d.name AS "departmentName",
       linked.id AS "contactId",linked.display_name AS "contactName",
       linked.external_code AS "customerCode",linked.city AS "contactCity",linked.state AS "contactState",
       COALESCE(tags.items,'[]') AS tags,
       CASE WHEN c.status<>'closed' AND ((c.first_responded_at IS NULL AND c.first_response_due_at<now()) OR c.resolution_due_at<now()) THEN 'overdue'
         WHEN c.status<>'closed' AND coalesce(CASE WHEN c.first_responded_at IS NULL THEN c.first_response_due_at END,c.resolution_due_at)<now()+interval '15 minutes' THEN 'due_soon'
         ELSE 'on_time' END AS "slaState",
       c.last_message_text AS "lastMessageText",c.last_message_at AS "lastMessageAt"
     FROM crm_conversations c
     LEFT JOIN crm_departments d ON d.id=c.assigned_department_id
     LEFT JOIN LATERAL (
       SELECT ct.id,ct.display_name,ct.external_code,ct.city,ct.state FROM contacts ct
       WHERE ct.id=(SELECT o.contact_id FROM crm_opportunities o WHERE o.conversation_id=c.id AND o.contact_id IS NOT NULL ORDER BY o.updated_at DESC LIMIT 1)
          OR regexp_replace(coalesce(ct.phone,''),'\\D','','g')=regexp_replace(coalesce(c.phone,''),'\\D','','g')
       ORDER BY CASE WHEN ct.id=(SELECT o.contact_id FROM crm_opportunities o WHERE o.conversation_id=c.id AND o.contact_id IS NOT NULL ORDER BY o.updated_at DESC LIMIT 1) THEN 0 ELSE 1 END,ct.updated_at DESC LIMIT 1
     ) linked ON true
     LEFT JOIN LATERAL (
       SELECT json_agg(json_build_object('id',t.id,'name',t.name,'color',t.color) ORDER BY t.name) items
       FROM crm_conversation_tags x JOIN crm_service_tags t ON t.id=x.tag_id WHERE x.conversation_id=c.id
     ) tags ON true
      WHERE c.status=$1 AND ($3::boolean OR $5::boolean AND c.assigned_to IS NULL AND c.assigned_department_id IS NOT NULL OR c.evolution_owner_user_id=$2::int OR EXISTS (
          SELECT 1 FROM crm_department_members dm JOIN users u ON u.id=dm.user_id
          WHERE dm.department_id=c.assigned_department_id AND dm.user_id=$2::int
            AND (c.assigned_to IS NULL OR lower(c.assigned_to)=lower(u.email))
        ))
        AND ($4='' OR c.evolution_instance_name=$4)
     ORDER BY c.last_message_at ${sortOrder === "oldest" ? "ASC" : "DESC"},c.id
     LIMIT 200`,
    [status, ownerUserId ?? null, includeTeam, instanceName ?? "", includeDepartmentQueues]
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
    if (!exists.rows[0]) throw new Error("Etiqueta ou conversa nÃ£o encontrada.");
  }
  if (result.rows[0]) {
    const tag = (await pool.query(`SELECT name FROM crm_service_tags WHERE id=$1`, [tagId])).rows[0];
    try { await executeConversationBotTrigger(conversationId, "conversation_tagged", `${conversationId}:${tagId}:${Date.now()}`, { tagId, tagName: tag?.name ?? "" }); }
    catch (error) { log("error", "bot.trigger.conversation_tagged_failed", { conversationId, tagId, error }); }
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
    if (!organization) throw new Error("OrganizaÃ§Ã£o nÃ£o configurada.");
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

export async function refreshConversationProfilePictures(
  limit = 20,
  email?: string | null,
  userId?: number,
  canManage = false
) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const rows = (await pool.query(
    `SELECT id,phone,evolution_instance_name AS "instanceName" FROM crm_conversations
    WHERE coalesce(profile_picture_url,'')='' AND phone !~ '@'
      AND length(regexp_replace(phone,'\\D','','g'))>=10
      AND ($3::boolean OR evolution_owner_user_id=$2::int)
     ORDER BY last_message_at DESC LIMIT $1`,
    [limit, userId ?? null, canManage]
  )).rows;
  let updated = 0;
  for (let index = 0; index < rows.length; index += 3) {
    const batch = rows.slice(index, index + 3);
    const results = await Promise.allSettled(batch.map((row: { id: string; phone: string; instanceName: string }) => updateConversationProfilePicture(row.id, row.phone, row.instanceName)));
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
    `UPDATE crm_conversations c SET unread_count=0 WHERE id=$1 AND ($3::boolean OR c.evolution_owner_user_id=(SELECT id FROM users WHERE lower(email)=lower($2)) OR EXISTS (
       SELECT 1 FROM crm_department_members dm JOIN users u ON u.id=dm.user_id
       WHERE dm.department_id=c.assigned_department_id AND lower(u.email)=lower($2)
         AND (c.assigned_to IS NULL OR lower(c.assigned_to)=lower(u.email))
     )) RETURNING id,unread_count AS "unreadCount"`,
    [id, email ?? "", canManage]
  );
  return r.rows[0];
}
export async function deleteConversation(id: string) {
  return deleteConversations([id]);
}
export async function deleteConversations(ids: string[]) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const rows = await client.query(
      `SELECT id,evolution_instance_name,external_key FROM crm_conversations WHERE id=ANY($1::uuid[]) FOR UPDATE`,
      [ids],
    );
    if (!rows.rowCount) { await client.query("COMMIT"); return { deleted: 0 }; }
    await client.query(
      `DELETE FROM crm_messages m USING crm_conversations c
       WHERE c.id=ANY($1::uuid[]) AND m.external_key=c.external_key
         AND m.evolution_instance_name=c.evolution_instance_name`, [ids],
    );
    await client.query(`DELETE FROM crm_ai_outbound_intents WHERE conversation_id=ANY($1::uuid[])`, [ids]);
    await client.query(
      `DELETE FROM crm_bot_executions e USING crm_conversations c
       WHERE c.id=ANY($1::uuid[]) AND e.external_key=c.evolution_instance_name||':'||c.external_key`, [ids],
    );
    const removed = await client.query(`DELETE FROM crm_conversations WHERE id=ANY($1::uuid[]) RETURNING id`, [ids]);
    await client.query("COMMIT");
    return { deleted: removed.rowCount ?? 0 };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}
export async function listMessages(
  conversationId: string,
  email?: string | null,
  userId?: number,
  canManage = false
) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const result = await pool.query(
    `SELECT m.id,m.external_id AS "externalId",m.direction,m.body,
       m.message_type AS "messageType",m.media_url AS "mediaUrl",
       m.reaction_emoji AS "reactionEmoji",m.created_at AS "createdAt"
     FROM crm_messages m JOIN crm_conversations c
       ON c.id=$1 AND c.external_key=m.external_key
      AND c.evolution_instance_name=m.evolution_instance_name
     WHERE ($3::boolean OR c.evolution_owner_user_id=$2::int OR EXISTS (
       SELECT 1 FROM crm_department_members dm JOIN users u ON u.id=dm.user_id
       WHERE dm.department_id=c.assigned_department_id AND dm.user_id=$2::int
         AND (c.assigned_to IS NULL OR lower(c.assigned_to)=lower(u.email))
     ))
       AND (coalesce(trim(m.body),'')<>'' OR coalesce(m.message_type,'text')<>'text'
         OR m.reaction_emoji IS NOT NULL OR m.media_url IS NOT NULL)
     ORDER BY m.created_at ASC LIMIT 500`,
    [conversationId, userId ?? null, canManage]
  );
  return result.rows;
}
export async function getConversationMedia(conversationId: string, messageId: string) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const row = (await pool.query(
    `SELECT m.raw_data,m.media_url AS "mediaUrl",m.message_type AS "messageType",c.evolution_instance_name AS "instanceName"
     FROM crm_messages m JOIN crm_conversations c ON c.id=$1 AND c.external_key=m.external_key
       AND c.evolution_instance_name=m.evolution_instance_name
     WHERE m.id=$2 AND m.message_type IN ('image','video','audio','document','sticker') LIMIT 1`,
    [conversationId, messageId],
  )).rows[0];
  if (!row) throw new Error("Media not found in this conversation.");
  const raw = typeof row.raw_data === "string" ? JSON.parse(row.raw_data) : row.raw_data ?? {};
  const eventData = raw?.data ?? raw;
  const nestedMessage = eventData?.message ?? {};
  const mediaPayload = nestedMessage?.imageMessage ?? nestedMessage?.videoMessage ?? nestedMessage?.audioMessage ?? nestedMessage?.documentMessage ?? nestedMessage?.stickerMessage ?? {};
  const directBase64 = nestedMessage?.base64 ?? mediaPayload?.base64 ?? eventData?.base64;
  const directUrl = typeof row.mediaUrl === "string" ? row.mediaUrl : "";
  if (directUrl.startsWith("data:")) return { src: directUrl, mimeType: directUrl.slice(5, directUrl.indexOf(";")), fileName: null };
  if (directBase64) {
    const mimeType = String(mediaPayload.mimetype ?? mediaPayload.mimeType ?? "application/octet-stream");
    const encoded = String(directBase64).replace(/^data:[^,]+,/, "");
    return { src: String(directBase64).startsWith("data:") ? directBase64 : `data:${mimeType};base64,${encoded}`, mimeType, fileName: mediaPayload.fileName ?? null };
  }
  try {
    const response: any = await evolutionApi.getBase64FromMediaMessage(String(row.instanceName), eventData);
    const media = response?.data ?? response;
    const base64 = typeof media === "string" ? media : media?.base64 ?? media?.data;
    if (typeof base64 === "string" && base64.length) {
      const mimeType = String(media?.mimetype ?? media?.mimeType ?? "application/octet-stream");
      const encoded = base64.replace(/^data:[^,]+,/, "");
      return { src: base64.startsWith("data:") ? base64 : `data:${mimeType};base64,${encoded}`, mimeType, fileName: media?.fileName ?? null };
    }
  } catch (error) {
    if (!directUrl.startsWith("https://") && !directUrl.startsWith("http://")) throw error;
  }
  if (directUrl.startsWith("https://") || directUrl.startsWith("http://"))
    return { src: directUrl, mimeType: "application/octet-stream", fileName: null };
  throw new Error("Evolution did not return the media file for this message.");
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
export async function saveOutgoingMessage(input: {
  instanceName: string;
  phone: string;
  body: string;
  providedExternalId?: string;
  conversationId?: string;
  ownerUserId: number;
  assignedTo?: string | null;
  humanTakeover?: boolean;
  humanActorEmail?: string | null;
}) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const normalized = input.phone.replace(/@s\.whatsapp\.net$|@c\.us$/i, "");
  const existing = input.conversationId
    ? await pool.query(
        `SELECT id,external_key FROM crm_conversations
         WHERE id=$1 AND evolution_instance_name=$2`,
        [input.conversationId, input.instanceName]
      )
    : await pool.query(
        `SELECT id,external_key FROM crm_conversations
         WHERE evolution_instance_name=$1
           AND (phone::text=$2::text OR external_key::text=$2::text
             OR phone::text=$3::text OR external_key::text=$3::text)
         ORDER BY last_message_at DESC LIMIT 1`,
        [input.instanceName, input.phone, normalized]
      );
  if (input.conversationId && !existing.rows[0]) {
    throw new Error("A conversa nÃ£o pertence Ã  instÃ¢ncia de origem.");
  }
  const key = existing.rows[0]?.external_key ?? normalized;
  const externalId =
    input.providedExternalId ||
    `crm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  let conversationId = existing.rows[0]?.id as string | undefined;
  if (!conversationId) {
    const inserted = await pool.query(
      `INSERT INTO crm_conversations
       (evolution_instance_name,evolution_owner_user_id,assigned_to,external_key,phone,display_name,status,last_message_at,last_message_text,first_responded_at,ai_mode,automation_state,automation_authorized)
       VALUES($1,$2,$3,$4,$5::varchar(40),$5::text,'open',NOW(),$6,NOW(),'manual',CASE WHEN $7::boolean THEN 'human_active' ELSE 'automation_paused' END,false)
       ON CONFLICT(evolution_instance_name,external_key) DO UPDATE SET
         last_message_at=NOW(),last_message_text=EXCLUDED.last_message_text,
         waiting_since=NULL,first_responded_at=coalesce(crm_conversations.first_responded_at,NOW()),
         ai_mode=CASE WHEN $7::boolean THEN 'manual' ELSE crm_conversations.ai_mode END,
         automation_state=CASE WHEN $7::boolean AND crm_conversations.automation_state NOT IN ('blocked','finished') THEN 'human_active' ELSE crm_conversations.automation_state END,
         automation_authorized=CASE WHEN $7::boolean THEN false ELSE crm_conversations.automation_authorized END,
         automation_version=automation_version+CASE WHEN $7::boolean THEN 1 ELSE 0 END,
         automation_updated_at=CASE WHEN $7::boolean THEN now() ELSE automation_updated_at END
       RETURNING id`,
      [input.instanceName, input.ownerUserId, input.assignedTo ?? null, key, input.phone, input.body, input.humanTakeover === true]
    );
    conversationId = inserted.rows[0]?.id;
  } else {
    const previous = input.humanTakeover === true
      ? (await pool.query(
          `SELECT c.ai_mode,c.assigned_to,c.assigned_department_id,
             u.availability_status,u.last_seen_at
           FROM crm_conversations c
           LEFT JOIN users u ON lower(u.email)=lower($2)
           WHERE c.id=$1`,
          [conversationId, input.assignedTo ?? ""],
        )).rows[0]
      : undefined;
    await pool.query(
      `UPDATE crm_conversations SET last_message_at=NOW(),last_message_text=$2,
       waiting_since=NULL,first_responded_at=coalesce(first_responded_at,NOW()),
       ai_mode=CASE WHEN $4::boolean THEN 'manual' ELSE ai_mode END,
       automation_state=CASE WHEN $4::boolean AND automation_state NOT IN ('blocked','finished') THEN 'human_active' ELSE automation_state END,
       automation_authorized=CASE WHEN $4::boolean THEN false ELSE automation_authorized END,
       automation_version=automation_version+CASE WHEN $4::boolean THEN 1 ELSE 0 END,
       automation_updated_at=CASE WHEN $4::boolean THEN now() ELSE automation_updated_at END,
       assigned_to=CASE WHEN $4::boolean THEN $3 ELSE assigned_to END
       WHERE id=$1`,
      [conversationId, input.body, input.assignedTo ?? null, input.humanTakeover === true]
    );
    if (input.humanTakeover === true && input.assignedTo && previous
      && (previous.ai_mode !== "manual" || String(previous.assigned_to ?? "").toLowerCase() !== input.assignedTo.toLowerCase())) {
      const availability = previous.availability_status === "unavailable"
        ? "unavailable"
        : previous.availability_status === "available" && previous.last_seen_at
          && new Date(previous.last_seen_at).getTime() >= Date.now() - 120_000
          ? "available"
          : "offline";
      await pool.query(
        `INSERT INTO crm_conversation_transfers(conversation_id,from_assignee,to_assignee,department_id,reason,
           transferred_by,transfer_kind,availability_at_transfer,transfer_result)
         VALUES($1,$2,$3,$4,'Atendimento assumido manualmente',$3,'manual',$5,'assigned')`,
        [conversationId, previous.assigned_to ?? null, input.assignedTo, previous.assigned_department_id ?? null, availability],
      );
    }
  }
  await pool.query(
    `INSERT INTO crm_messages (evolution_instance_name,external_id,external_key,direction,body,raw_data,message_type)
     VALUES($1,$2,$3,'outbound',$4,$5,'text')
     ON CONFLICT(evolution_instance_name,external_id) DO NOTHING`,
    [input.instanceName, externalId, key, input.body, JSON.stringify({ source: "crm", actorEmail: input.humanActorEmail ?? null })]
  );
  return { externalId };
}

export async function sendConversationMessage(
  conversationId: string,
  body: string,
  actor: { id: number; email: string | null; role: string }
) {
  const pool = await getPool();
  if (!pool) throw new Error("Database is not available");
  const canManage = actor.role === "admin" || actor.role === "supervisor";
  const conversation = (await pool.query(
    `SELECT id,external_key,phone,conversation_type,evolution_instance_name AS "instanceName",
       evolution_owner_user_id AS "ownerUserId",assigned_to AS "assignedTo"
     FROM crm_conversations
     WHERE id=$1 AND ($3::boolean OR evolution_owner_user_id=$2::int OR EXISTS (
       SELECT 1 FROM crm_department_members dm JOIN users u ON u.id=dm.user_id
       WHERE dm.department_id=crm_conversations.assigned_department_id AND dm.user_id=$2::int
         AND (crm_conversations.assigned_to IS NULL OR lower(crm_conversations.assigned_to)=lower(u.email))
     ))`,
    [conversationId, actor.id, canManage]
  )).rows[0];
  if (!conversation) throw new Error("Conversa nÃ£o encontrada ou sem permissÃ£o de acesso.");
  if (!conversation.instanceName) throw new Error("A conversa nÃ£o estÃ¡ vinculada a uma instÃ¢ncia Evolution.");
  await setConversationAutomationState(pool, conversationId, "human_active", actor);
  const recipient = conversation.conversation_type === "group"
    ? conversation.external_key
    : conversation.phone;
  const result = await evolutionApi.sendText(conversation.instanceName, recipient, body);
  const response = result && typeof result === "object" ? result as Record<string, any> : {};
  const externalId = response.key?.id ?? response.data?.key?.id ?? response.message?.key?.id;
  await saveOutgoingMessage({
    instanceName: conversation.instanceName,
    phone: recipient,
    body,
    providedExternalId: typeof externalId === "string" ? externalId : undefined,
    conversationId,
    ownerUserId: conversation.ownerUserId ?? actor.id,
    assignedTo: actor.email,
    humanTakeover: true,
    humanActorEmail: actor.email,
  });
  return result;
}
