import { boolean, date, integer, jsonb, numeric, pgTable, serial, text, timestamp, uuid, varchar } from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: serial("id").primaryKey(), openId: varchar("open_id", { length: 64 }).notNull().unique(),
  name: text("name"), email: varchar("email", { length: 320 }), loginMethod: varchar("login_method", { length: 64 }),
  role: varchar("role", { length: 32 }).notNull().default("user"),
  availabilityStatus: varchar("availability_status", { length: 16 }).notNull().default("available"),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
  passwordHash: text("password_hash"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  lastSignedIn: timestamp("last_signed_in", { withTimezone: true }).defaultNow().notNull(),
});
export const organizations = pgTable("organizations", { id: uuid("id").defaultRandom().primaryKey(), name: text("name").notNull(), createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull() });
export const commercialRegions = pgTable("commercial_regions", {
  id: uuid("id").defaultRandom().primaryKey(), organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  name: text("name").notNull(), active: boolean("active").notNull().default(true), channel: varchar("channel", { length: 24 }).notNull().default("retail"),
  hubCity: text("hub_city"), hubState: varchar("hub_state", { length: 2 }), hubLatitude: numeric("hub_latitude", { precision: 10, scale: 7 }), hubLongitude: numeric("hub_longitude", { precision: 10, scale: 7 }),
  sellerName: text("seller_name"), specialistName: text("specialist_name"), corporateContact: text("corporate_contact"), constructionContact: text("construction_contact"), sourceLabel: text("source_label"),
});
export const commercialRegionCities = pgTable("commercial_region_cities", {
  id: uuid("id").defaultRandom().primaryKey(), regionId: uuid("region_id").notNull().references(() => commercialRegions.id, { onDelete: "cascade" }),
  cityKey: text("city_key").notNull(), city: text("city").notNull(), state: varchar("state", { length: 2 }).notNull(),
  latitude: numeric("latitude", { precision: 10, scale: 7 }), longitude: numeric("longitude", { precision: 10, scale: 7 }), ddd: integer("ddd"),
  coverageType: varchar("coverage_type", { length: 24 }).notNull().default("current"), sourceName: text("source_name"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(), updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
export const importBatches = pgTable("import_batches", { id: uuid("id").defaultRandom().primaryKey(), organizationId: uuid("organization_id").notNull().references(() => organizations.id), sourceType: varchar("source_type", { length: 32 }).notNull(), sourceName: text("source_name").notNull(), status: varchar("status", { length: 24 }).notNull().default("processing"), totalRows: integer("total_rows").notNull().default(0), importedRows: integer("imported_rows").notNull().default(0), errorRows: integer("error_rows").notNull().default(0), createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(), completedAt: timestamp("completed_at", { withTimezone: true }) });
export const contacts = pgTable("contacts", { id: uuid("id").defaultRandom().primaryKey(), organizationId: uuid("organization_id").notNull().references(() => organizations.id), externalCode: varchar("external_code", { length: 80 }), displayName: text("display_name").notNull(), legalName: text("legal_name"), cnpj: varchar("cnpj", { length: 32 }), city: text("city"), state: varchar("state", { length: 2 }), phone: varchar("phone", { length: 32 }), email: varchar("email", { length: 320 }), status: varchar("status", { length: 24 }).notNull().default("active"), ownerName: text("owner_name"), regionName: text("region_name"), salesChannel: varchar("sales_channel", { length: 24 }), commercialRegionId: uuid("commercial_region_id").references(() => commercialRegions.id, { onDelete: "set null" }), creditLimit: numeric("credit_limit", { precision: 14, scale: 2 }), lastPurchaseBand: text("last_purchase_band"), lastPurchaseAt: timestamp("last_purchase_at", { withTimezone: true }), inactiveSince: timestamp("inactive_since", { withTimezone: true }), sourceKind: varchar("source_kind", { length: 40 }), sourceBatchId: uuid("source_batch_id").references(() => importBatches.id), rawData: jsonb("raw_data"), createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(), updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull() });
export const productionOrders = pgTable("production_orders", { id: uuid("id").defaultRandom().primaryKey(), organizationId: uuid("organization_id").notNull().references(() => organizations.id), orderNumber: varchar("order_number", { length: 80 }).notNull(), orderDate: date("order_date"), approvalDate: date("approval_date"), channel: text("channel"), sellerName: text("seller_name"), regionName: text("region_name"), unitName: text("unit_name"), customerName: text("customer_name"), city: text("city"), state: varchar("state", { length: 2 }), sourceBatchId: uuid("source_batch_id").references(() => importBatches.id), rawData: jsonb("raw_data"), createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull() });
export const importErrors = pgTable("import_errors", { id: serial("id").primaryKey(), batchId: uuid("batch_id").notNull().references(() => importBatches.id), rowNumber: integer("row_number").notNull(), message: text("message").notNull(), rawData: jsonb("raw_data") });
export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
