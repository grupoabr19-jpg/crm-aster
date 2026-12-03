import { getDefaultOrganization, getPool } from "./db";

export async function scheduleCustomerVisit(input: {
  contactId: string;
  appointmentAt: string;
  durationMinutes: number;
  notes?: string;
  actor: { name: string | null; email: string | null };
}) {
  const pool = await getPool();
  if (!pool) throw new Error("Banco de dados indisponível.");
  const org = await getDefaultOrganization();
  const result = await pool.query(
    `WITH route AS (
       INSERT INTO radar_routes (organization_id, name, route_date, seller_name, status, created_by)
       SELECT organization_id, 'Visita a ' || display_name,
              ($2::timestamptz AT TIME ZONE 'America/Sao_Paulo')::date,
              COALESCE(NULLIF(trim(owner_name), ''), $3), 'ready', $4
       FROM contacts WHERE id = $1 AND organization_id = $5
       RETURNING id
     )
     INSERT INTO radar_route_stops (route_id, contact_id, sequence_number, appointment_at, planned_duration_minutes, notes)
     SELECT id, $1, 1, $2::timestamptz, $6, $7 FROM route
     RETURNING id`,
    [input.contactId, input.appointmentAt, input.actor.name || input.actor.email,
      input.actor.email, org.id, input.durationMinutes, input.notes || null],
  );
  if (!result.rows[0]) throw new Error("Cliente não encontrado.");
  return { id: String(result.rows[0].id) };
}
export async function radarOverview(){const pool=await getPool();if(!pool)throw new Error("Database is not available");const [contacts,routes,visits]=await Promise.all([pool.query(`SELECT count(*)::int AS total,count(*) FILTER(WHERE latitude IS NOT NULL AND longitude IS NOT NULL)::int AS geolocated FROM contacts`),pool.query(`SELECT count(*)::int AS total,count(*) FILTER(WHERE route_date=current_date)::int AS today FROM radar_routes`),pool.query(`SELECT count(*)::int AS total,count(*) FILTER(WHERE visited_at>=date_trunc('month',now()))::int AS month FROM radar_visits`)]);return {contacts:contacts.rows[0],routes:routes.rows[0],visits:visits.rows[0]}}
export async function radarRoutes(){const pool=await getPool();if(!pool)throw new Error("Database is not available");const r=await pool.query(`SELECT r.*,count(s.id)::int AS stops FROM radar_routes r LEFT JOIN radar_route_stops s ON s.route_id=r.id GROUP BY r.id ORDER BY r.route_date DESC,r.created_at DESC LIMIT 100`);return r.rows}
export async function radarCustomers(){const pool=await getPool();if(!pool)throw new Error("Database is not available");const r=await pool.query(`SELECT id,display_name,cnpj,city,state,latitude,longitude FROM contacts WHERE latitude IS NOT NULL AND longitude IS NOT NULL ORDER BY display_name LIMIT 1000`);return r.rows}
export async function createRadarRoute(input:{name:string;routeDate:string;sellerName?:string;contactIds:string[];createdBy?:string}){const pool=await getPool();if(!pool)throw new Error("Database is not available");if(!input.contactIds.length)throw new Error("Selecione ao menos um cliente");const client=await pool.connect();try{await client.query("BEGIN");const org=await client.query(`SELECT id FROM organizations ORDER BY created_at LIMIT 1`);const route=await client.query(`INSERT INTO radar_routes(organization_id,name,route_date,seller_name,status,created_by) VALUES($1,$2,$3,$4,'ready',$5) RETURNING id`,[org.rows[0].id,input.name,input.routeDate,input.sellerName||null,input.createdBy||null]);for(const [i,id] of input.contactIds.entries())await client.query(`INSERT INTO radar_route_stops(route_id,contact_id,sequence_number) VALUES($1,$2,$3)`,[route.rows[0].id,id,i+1]);await client.query("COMMIT");return route.rows[0]}catch(e){await client.query("ROLLBACK");throw e}finally{client.release()}}
