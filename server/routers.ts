import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { publicProcedure, router } from "./_core/trpc";
import { adminProcedure, protectedProcedure } from "./_core/trpc";
import { evolutionApi } from "./evolution";
import { createContact, getUserByEmail, listContacts } from "./db";
import { setLocalSession, verifyPassword } from "./_core/localAuth";
import * as XLSX from "xlsx";
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { aiProviderStatus, listAIDecisions, previewAgent, processConversationWithAI, setConversationAIMode, specialistReply, triageLead } from "./aiAgents";
import { addConversationNote, assignConversationTag, createAndAssignConversationTag, deleteConversation, listAvailableConversationTags, listConversationNotes, listConversations, listMessages, markConversationRead, refreshConversationProfilePictures, removeConversationTag, saveOutgoingMessage } from "./conversations";
import { createOpportunity, createOpportunityFromConversation, listPipeline, moveOpportunity, updateOpportunity } from "./commercial";
import { setConversationPriority, transferConversation, updateConversationStatus } from "./workflow";
import { addQuoteItem, createQuote, listOrders, listQuoteItems, listQuotes } from "./sales";
import { createRadarRoute, radarCustomers, radarOverview, radarRoutes, scheduleCustomerVisit } from "./radar";
import { customerProfile } from "./customerProfile";
import { listWorkbookImports, previewDataSource } from "./importSpreadsheet";
import { spreadsheetImporter, runInput, chunkInput } from "./spreadsheetImport";
import { completeFollowup, createCampaign, dispatchCampaign, dispatchFollowup, getSettings, listAIAgents, listCampaigns, listDepartments, listTeamDirectory, createFollowup, listFollowups, listReports, listUsers, runReactivation, saveSettings, updateAIAgent, updateCampaignStatus, updateOrderStatus, updateUserRole } from "./operations";
import { detailedReports } from "./reports";
import { syncCommercialTerritories } from "./territorySync";
import { assertLoginAllowed, clearLoginFailures, recordLoginFailure } from "./_core/loginRateLimit";
import { createAttendantCredentials, deleteAIProviderCredential, deleteServiceEntity, DuplicateUserEmailError, saveAIProviderCredential, saveServiceEntity, serviceAdministrationSnapshot, setAttendantActive, testAIProviderCredential, updateAttendantProfile } from "./serviceAdministration";
import { addKnowledgeSource, aiStudioSnapshot, deleteBotFlow, deleteKnowledgeSource, deleteStudioAgent, saveBotFlow, saveKnowledgeBase, saveStudioAgent } from "./aiStudio";

export const appRouter = router({
  radar: router({
    overview: protectedProcedure.query(() => radarOverview()),
    routes: protectedProcedure.query(() => radarRoutes()),
    scheduleVisit: protectedProcedure.input(z.object({
      contactId: z.string().uuid(),
      appointmentAt: z.string().datetime().refine(value => Date.parse(value) > Date.now(), "Escolha um horário futuro."),
      durationMinutes: z.number().int().min(5).max(480),
      notes: z.string().trim().max(2000).optional(),
    })).mutation(({ input, ctx }) => scheduleCustomerVisit({
      ...input, actor: { name: ctx.user.name, email: ctx.user.email },
    })),
    customers: protectedProcedure.query(() => radarCustomers()),
    createRoute: protectedProcedure.input(z.object({ name:z.string().min(2), routeDate:z.string(), sellerName:z.string().optional(), contactIds:z.array(z.string().uuid()).min(1) })).mutation(({input,ctx})=>createRadarRoute({...input,createdBy:ctx.user.email??undefined})),
  }),
    // if you need to use socket.io, read and register route in server/_core/index.ts, all api should start with '/api/' so that the gateway can route correctly
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user ? publicUser(opts.ctx.user) : null),
    login: publicProcedure.input(z.object({ email: z.string().email(), password: z.string().min(1) })).mutation(async ({ input, ctx }) => {
      assertLoginAllowed(ctx.req, input.email);
      const user = await getUserByEmail(input.email);
      if (!user || !verifyPassword(input.password, user.passwordHash)) { recordLoginFailure(ctx.req, input.email); throw new TRPCError({ code: "UNAUTHORIZED", message: "E-mail ou senha inválidos" }); }
      clearLoginFailures(ctx.req, input.email);
      setLocalSession(ctx.res, ctx.req, user.openId);
      return publicUser(user);
    }),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, cookieOptions);
      return {
        success: true,
      } as const;
    }),
  }),
  evolution: router({
    config: adminProcedure.query(() => ({ instanceName: evolutionApi.instanceName() })),
    status: protectedProcedure.query(async () => evolutionApi.connectionState()),
    instances: adminProcedure.query(async () => evolutionApi.listInstances()),
    connectInstance: adminProcedure.input(z.object({ instanceName: z.string().min(3).max(40).regex(/^[a-zA-Z0-9_-]+$/) })).mutation(({ input }) => evolutionApi.connectInstance(input.instanceName)),
    deleteInstance: adminProcedure.input(z.object({ instanceName: z.string().min(3).max(40).regex(/^[a-zA-Z0-9_-]+$/) })).mutation(({ input }) => evolutionApi.deleteInstance(input.instanceName)),
    createInstance: adminProcedure.input(z.object({ instanceName: z.string().min(3).max(40).regex(/^[a-zA-Z0-9_-]+$/) })).mutation(({ input }) => evolutionApi.createInstance(input.instanceName)),
    sendText: protectedProcedure.input(z.object({ number: z.string().min(8), text: z.string().min(1).max(4000) })).mutation(async ({ input }) => { const result:any = await evolutionApi.sendText(input.number, input.text); const externalId=result?.key?.id??result?.data?.key?.id??result?.message?.key?.id; await saveOutgoingMessage(input.number, input.text, externalId); return result; }),
  }),
  ai: router({
    agents: protectedProcedure.query(() => listAIAgents()),
    providerStatus: protectedProcedure.query(() => aiProviderStatus()),
    updateAgent: adminProcedure.input(z.object({ id: z.string().uuid(), objective: z.string().max(5000), instructions: z.string().max(10000), knowledgeContext: z.string().max(30000), temperature: z.number().min(0).max(2), enabled: z.boolean() })).mutation(({ input }) => updateAIAgent(input.id,input)),
    triage: protectedProcedure.input(z.object({ message: z.string().min(1).max(12000), context: z.string().max(12000).optional() })).mutation(({ input }) => triageLead(input.message, input.context)),
    specialist: protectedProcedure.input(z.object({ message: z.string().min(1).max(12000), context: z.string().max(12000).optional() })).mutation(({ input }) => specialistReply(input.message, input.context)),
    previewAgent: protectedProcedure.input(z.object({
      agentType: z.enum(["triage","specialist"]),
      provider: z.string().min(1).max(40),
      model: z.string().min(1).max(120),
      objective: z.string().max(5000),
      instructions: z.string().max(10000),
      knowledgeContext: z.string().max(30000),
      temperature: z.number().min(0).max(2),
      identity: z.record(z.string(),z.union([z.string().max(500),z.boolean(),z.number()])),
      behavior: z.record(z.string(),z.union([z.string().max(500),z.boolean(),z.number()])),
      skills: z.array(z.string().max(100)).max(30),
      conversationFlow: z.array(z.object({name:z.string().max(120),objective:z.string().max(1000).optional()})).max(30),
      knowledgeBaseIds: z.array(z.string().uuid()).max(20),
      message: z.string().min(1).max(12000),
    })).mutation(({ input }) => previewAgent(input)),
    processConversation: protectedProcedure.input(z.object({ conversationId: z.string().uuid() })).mutation(({ input, ctx }) => processConversationWithAI(input.conversationId, ctx.user.name ?? ctx.user.email ?? String(ctx.user.id))),
    decisions: protectedProcedure.input(z.object({ conversationId: z.string().uuid().optional() }).optional()).query(({ input }) => listAIDecisions(input?.conversationId)),
    setConversationMode: protectedProcedure.input(z.object({ conversationId: z.string().uuid(), mode: z.enum(["assist", "manual"]) })).mutation(({ input, ctx }) => setConversationAIMode(input.conversationId, input.mode, ctx.user.email ?? String(ctx.user.id))),
    studio: protectedProcedure.query(()=>aiStudioSnapshot()),
    saveStudioAgent: adminProcedure.input(z.object({id:z.string().uuid().optional(),name:z.string().trim().min(2).max(120),agentType:z.enum(["triage","specialist"]).default("triage"),provider:z.string().max(40),model:z.string().max(160),objective:z.string().max(5000),description:z.string().max(2000).optional(),instructions:z.string().max(12000),knowledgeContext:z.string().max(30000),temperature:z.number().min(0).max(2),enabled:z.boolean(),identity:z.record(z.string(),z.unknown()),behavior:z.record(z.string(),z.unknown()),skills:z.array(z.unknown()),conversationFlow:z.array(z.unknown()),activation:z.record(z.string(),z.unknown()),status:z.enum(["draft","published","paused"]),knowledgeBaseIds:z.array(z.string().uuid())})).mutation(({input})=>saveStudioAgent(input)),
    deleteStudioAgent: adminProcedure.input(z.object({id:z.string().uuid()})).mutation(({input})=>deleteStudioAgent(input.id)),
    saveKnowledgeBase: adminProcedure.input(z.object({id:z.string().uuid().optional(),name:z.string().trim().min(2).max(160),description:z.string().max(3000).optional(),active:z.boolean()})).mutation(({input})=>saveKnowledgeBase(input)),
    addKnowledgeSource: adminProcedure.input(z.object({knowledgeBaseId:z.string().uuid(),sourceType:z.enum(["website","document","faq","text"]),title:z.string().trim().min(2).max(200),sourceUrl:z.string().url().optional().or(z.literal("")),content:z.string().max(100000).optional(),metadata:z.record(z.string(),z.unknown()).optional()})).mutation(({input})=>addKnowledgeSource(input)),
    deleteKnowledgeSource: adminProcedure.input(z.object({id:z.string().uuid()})).mutation(({input})=>deleteKnowledgeSource(input.id)),
    saveBotFlow: adminProcedure.input(z.object({id:z.string().uuid().optional(),name:z.string().trim().min(2).max(160),description:z.string().max(3000).optional(),triggerType:z.string().max(40),triggerConfig:z.record(z.string(),z.unknown()).optional(),channelId:z.string().uuid().optional().or(z.literal("")),nodes:z.array(z.unknown()),edges:z.array(z.unknown()),status:z.enum(["draft","published","paused"])})).mutation(({input,ctx})=>saveBotFlow(input,ctx.user.email??String(ctx.user.id))),
    deleteBotFlow: adminProcedure.input(z.object({id:z.string().uuid()})).mutation(({input})=>deleteBotFlow(input.id)),
  }),
  conversations: router({
    routingUsers: protectedProcedure.query(() => listUsers()),
    departments: protectedProcedure.query(() => listDepartments()),
    teamDirectory: protectedProcedure.query(() => listTeamDirectory()),
    list: protectedProcedure.input(z.object({ status: z.enum(["open", "waiting", "closed"]), scope:z.enum(["mine","team"]).default("mine") })).query(({ input, ctx }) => listConversations(input.status, ctx.user?.email ?? undefined,input.scope==="team"&&(ctx.user.role==="admin"||ctx.user.role==="supervisor"))),
    messages: protectedProcedure.input(z.object({ externalKey: z.string().min(3) })).query(({ input,ctx }) => listMessages(input.externalKey,ctx.user.email,ctx.user.role==="admin"||ctx.user.role==="supervisor")),
    notes: protectedProcedure.input(z.object({ conversationId: z.string().uuid() })).query(({ input }) => listConversationNotes(input.conversationId)),
    addNote: protectedProcedure.input(z.object({ conversationId: z.string().uuid(), body: z.string().min(1).max(4000), authorName: z.string().optional() })).mutation(({ input }) => addConversationNote(input.conversationId,input.body,input.authorName)),
    availableTags: protectedProcedure.query(() => listAvailableConversationTags()),
    assignTag: protectedProcedure.input(z.object({ conversationId:z.string().uuid(),tagId:z.string().uuid() })).mutation(({input})=>assignConversationTag(input.conversationId,input.tagId)),
    createAndAssignTag: protectedProcedure.input(z.object({ conversationId:z.string().uuid(),name:z.string().trim().min(1).max(80),color:z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#5278e9") })).mutation(({input})=>createAndAssignConversationTag(input.conversationId,input.name,input.color)),
    removeTag: protectedProcedure.input(z.object({ conversationId:z.string().uuid(),tagId:z.string().uuid() })).mutation(({input})=>removeConversationTag(input.conversationId,input.tagId)),
    refreshProfilePictures: protectedProcedure.input(z.object({limit:z.number().int().min(1).max(50).default(20)}).optional()).mutation(({input})=>refreshConversationProfilePictures(input?.limit??20)),
    markRead: protectedProcedure.input(z.object({ id: z.string().uuid() })).mutation(({ input,ctx }) => markConversationRead(input.id,ctx.user.email,ctx.user.role==="admin"||ctx.user.role==="supervisor")),
    delete: adminProcedure.input(z.object({ id: z.string().uuid() })).mutation(({ input }) => deleteConversation(input.id)),
    setStatus: protectedProcedure.input(z.object({ id: z.string().uuid(), status: z.enum(["open", "waiting", "closed"]) })).mutation(({ input, ctx }) => updateConversationStatus(input.id, input.status, ctx.user)),
    setPriority: protectedProcedure.input(z.object({ id: z.string().uuid(), priority: z.enum(["low", "normal", "high", "urgent"]) })).mutation(({ input, ctx }) => setConversationPriority(input.id, input.priority, ctx.user)),
    transfer: protectedProcedure.input(z.object({ id: z.string().uuid(), assignedTo: z.string().email(), reason: z.string().trim().min(3).max(500) })).mutation(({ input, ctx }) => transferConversation(input.id, input.assignedTo, input.reason, ctx.user)),
  }),
  commercial: router({
    pipeline: protectedProcedure.query(() => listPipeline()),
    createOpportunity: protectedProcedure.input(z.object({ title: z.string().min(2), stageId: z.string().uuid(), contactId: z.string().uuid().optional(), conversationId: z.string().uuid().optional(), ownerName: z.string().optional(), source: z.string().optional() })).mutation(({ input }) => createOpportunity(input)),
    createFromConversation: protectedProcedure.input(z.object({ conversationId: z.string().uuid(), title: z.string().optional(), contactId: z.string().uuid().optional(), displayName: z.string().optional(), legalName: z.string().optional(), cnpj: z.string().optional(), phone: z.string().optional(), email: z.string().email().optional() })).mutation(({ input }) => createOpportunityFromConversation(input)),
    moveOpportunity: protectedProcedure.input(z.object({ id: z.string().uuid(), stageId: z.string().uuid() })).mutation(({ input }) => moveOpportunity(input.id, input.stageId)),
    updateOpportunity: protectedProcedure.input(z.object({ id: z.string().uuid(), title: z.string().trim().min(2).max(200), contactId: z.string().uuid().nullable(), ownerName: z.string().max(160), nextAction: z.string().max(2000), expectedValue: z.number().nonnegative().nullable() })).mutation(({ input }) => updateOpportunity(input)),
    quotes: protectedProcedure.input(z.object({ opportunityId: z.string().uuid() })).query(({ input }) => listQuotes(input.opportunityId)),
    createQuote: protectedProcedure.input(z.object({ opportunityId: z.string().uuid(), paymentTerms: z.string().optional(), deliveryTerms: z.string().optional() })).mutation(({ input }) => createQuote(input)),
    quoteItems: protectedProcedure.input(z.object({ quoteId: z.string().uuid() })).query(({ input }) => listQuoteItems(input.quoteId)),
    addQuoteItem: protectedProcedure.input(z.object({ quoteId: z.string().uuid(), description: z.string().min(1), quantity: z.number().positive(), unitPrice: z.number().nonnegative() })).mutation(({ input }) => addQuoteItem(input)),
    orders: protectedProcedure.input(z.object({ status: z.string().optional() }).optional()).query(({ input }) => listOrders(input?.status)),
    updateOrderStatus: protectedProcedure.input(z.object({ id: z.string().uuid(), status: z.enum(["pending","invoiced","shipped","delivered","lost"]), note: z.string().max(500).optional(), invoiceNumber:z.string().max(100).optional(),shipmentTracking:z.string().max(200).optional(),expectedDelivery:z.string().date().optional(),deliveryNotes:z.string().max(1000).optional() })).mutation(({ input }) => updateOrderStatus(input)),
  }),
  operations: router({
    campaigns: protectedProcedure.query(() => listCampaigns()),
    createCampaign: protectedProcedure.input(z.object({ name: z.string().min(2), message: z.string().min(1), scheduledAt: z.string().optional() })).mutation(({ input }) => createCampaign(input)),
    updateCampaignStatus: protectedProcedure.input(z.object({ id: z.string().uuid(), status: z.enum(["draft","scheduled","running","paused","completed"]) })).mutation(({ input }) => updateCampaignStatus(input.id,input.status)),
    dispatchCampaign: adminProcedure.input(z.object({ id: z.string().uuid() })).mutation(({ input }) => dispatchCampaign(input.id)),
    followups: protectedProcedure.input(z.object({ status: z.string().optional() }).optional()).query(({ input }) => listFollowups(input?.status)),
    createFollowup: protectedProcedure.input(z.object({
      contactId: z.string().uuid(),
      dueAt: z.string().datetime(),
      notes: z.string().trim().min(1).max(2000),
    })).mutation(({ input }) => createFollowup(input)),
    reports: protectedProcedure.query(() => listReports()),
    detailedReports: protectedProcedure.input(z.object({ days: z.enum(["7","30","90","365"]).transform(Number) })).query(({ input }) => detailedReports(input.days)),
    runReactivation: protectedProcedure.input(z.object({ days: z.number().int().min(1).max(365).default(60) })).mutation(({ input }) => runReactivation(input.days)),
    dispatchFollowup: protectedProcedure.input(z.object({ id:z.string().uuid() })).mutation(({input,ctx})=>dispatchFollowup(input.id,ctx.user.email??String(ctx.user.id))),
    completeFollowup: protectedProcedure.input(z.object({ id:z.string().uuid(),response:z.string().trim().min(2).max(2000),positive:z.boolean() })).mutation(({input,ctx})=>completeFollowup(input.id,input.response,input.positive,ctx.user.name??ctx.user.email??String(ctx.user.id))),
    settings: protectedProcedure.input(z.object({ key: z.string().min(2) })).query(({ input }) => getSettings(input.key)),
    saveSettings: adminProcedure.input(z.object({ key: z.string().min(2), value: z.record(z.string(), z.unknown()) })).mutation(({ input }) => saveSettings(input.key,input.value)),
  }),
  admin: router({
    users: adminProcedure.query(() => listUsers()),
    updateRole: adminProcedure.input(z.object({ id: z.number().int(), role: z.enum(["admin","supervisor","operator"]) })).mutation(({ input }) => updateUserRole(input.id,input.role)),
    createUser: adminProcedure.input(z.object({
      name: z.string().trim().min(2).max(160),
      email: z.string().trim().email().max(320).transform(value => value.toLowerCase()),
      password: z.string().min(12).max(128),
      role: z.enum(["admin","supervisor","operator"]),
    })).mutation(async ({ input }) => {
      try {
        return await createAttendantCredentials(input);
      } catch (error) {
        if (error instanceof DuplicateUserEmailError) {
          throw new TRPCError({ code: "CONFLICT", message: error.message });
        }
        throw error;
      }
    }),
    serviceAdministration: protectedProcedure.query(() => serviceAdministrationSnapshot()),
    updateMyProfile: protectedProcedure.input(z.object({ name:z.string().trim().min(2).max(160),jobTitle:z.string().max(160).optional(),phone:z.string().max(32).optional(),avatarUrl:z.string().url().or(z.literal("")).optional(),signature:z.string().max(2000).optional(),preferences:z.record(z.string(),z.unknown()).optional() })).mutation(({input,ctx})=>updateAttendantProfile(ctx.user.id,input)),
    updateAttendantProfile: adminProcedure.input(z.object({ userId:z.number().int(),name:z.string().trim().min(2).max(160),jobTitle:z.string().max(160).optional(),phone:z.string().max(32).optional(),avatarUrl:z.string().url().or(z.literal("")).optional(),signature:z.string().max(2000).optional(),preferences:z.record(z.string(),z.unknown()).optional() })).mutation(({input})=>updateAttendantProfile(input.userId,input)),
    setAttendantActive: adminProcedure.input(z.object({userId:z.number().int(),active:z.boolean()})).mutation(({input})=>setAttendantActive(input.userId,input.active)),
    saveServiceEntity: adminProcedure.input(z.object({kind:z.enum(["department","channel","businessHour","tag","group"]),data:z.record(z.string(),z.unknown())})).mutation(({input})=>saveServiceEntity(input.kind,input.data)),
    deleteServiceEntity: adminProcedure.input(z.object({kind:z.enum(["department","channel","businessHour","tag","group"]),id:z.string().uuid()})).mutation(({input})=>deleteServiceEntity(input.kind,input.id)),
    saveAIProviderCredential: adminProcedure.input(z.object({id:z.string().uuid().optional(),provider:z.enum(["groq","deepseek","openai","anthropic","google"]),label:z.string().trim().min(2).max(120),baseUrl:z.string().url().optional().or(z.literal("")),defaultModel:z.string().max(160).optional(),secret:z.string().max(500).optional(),enabled:z.boolean()})).mutation(({input,ctx})=>saveAIProviderCredential(input,ctx.user.email??String(ctx.user.id))),
    testAIProviderCredential: adminProcedure.input(z.object({id:z.string().uuid()})).mutation(({input})=>testAIProviderCredential(input.id)),
    deleteAIProviderCredential: adminProcedure.input(z.object({id:z.string().uuid()})).mutation(({input})=>deleteAIProviderCredential(input.id)),
  }),
  crm: router({
    syncCommercialTerritories: adminProcedure.mutation(() => syncCommercialTerritories()),
    startSpreadsheetImport: adminProcedure.input(runInput).mutation(async ({ input, ctx }) => (await spreadsheetImporter()).start(input, ctx.user.email ?? String(ctx.user.id))),
    importSpreadsheetChunk: adminProcedure.input(chunkInput).mutation(async ({ input }) => (await spreadsheetImporter()).chunk(input)),
    spreadsheetImportReport: adminProcedure.input(z.object({ id: z.string().uuid() })).query(async ({ input }) => (await spreadsheetImporter()).report(input.id)),
    spreadsheetImportHistory: adminProcedure.query(async () => (await spreadsheetImporter()).history()),
    importHistory: protectedProcedure.query(() => listWorkbookImports()),
    previewDataSource: adminProcedure.input(z.object({
      source: z.enum(["production", "inactive", "routes", "reference"]),
      contentBase64: z.string().min(10).max(30_000_000),
    })).mutation(({ input }) => previewDataSource(input)),
    importCustomerReference: adminProcedure.input(z.object({
      fileName: z.string().trim().min(1).max(255),
      contentBase64: z.string().min(10).max(30_000_000),
    })).mutation(() => { throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Use a importação em lotes em Configurações → Importação de planilhas." }); }),
    previewSpreadsheet: protectedProcedure.input(z.object({ fileName: z.string().min(1), contentBase64: z.string().min(10) })).mutation(({ input }) => { const workbook=XLSX.read(Buffer.from(input.contentBase64,"base64"),{type:"buffer",cellDates:true}); return workbook.SheetNames.map(name=>{const rows=XLSX.utils.sheet_to_json<Record<string,unknown>>(workbook.Sheets[name],{defval:null});return {name,rows:rows.length,headers:rows[0]?Object.keys(rows[0]):[]}}); }),
    importWorkbook: adminProcedure.mutation(() => { throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Atualize a página e use a importação em lotes." }); }),
    contacts: protectedProcedure.input(z.object({ search: z.string().optional() }).optional()).query(({ input }) => listContacts(input?.search)),
    customerProfile: protectedProcedure.input(z.object({ id: z.string().uuid() })).query(({ input, ctx }) => customerProfile(input.id, ctx.user.email)),
    createContact: protectedProcedure.input(z.object({ displayName: z.string().min(2), city: z.string().optional(), state: z.string().max(2).optional(), phone: z.string().optional(), email: z.string().email().optional() })).mutation(({ input }) => createContact(input)),
    importSpreadsheet: adminProcedure.mutation(() => { throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Atualize a página e use a importação em lotes." }); }),
  }),
});

function publicUser(user: NonNullable<import("./_core/context").TrpcContext["user"]>) {
  const { passwordHash: _passwordHash, ...safeUser } = user;
  return safeUser;
}

export type AppRouter = typeof appRouter;
