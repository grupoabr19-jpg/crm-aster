declare module "pg" {
  interface QueryConnection {
    query<Row = Record<string, any>>(sql: string, values?: unknown[]): Promise<{ rows: Row[] }>;
  }

  interface PoolClient extends QueryConnection {
    release(): void;
  }

  export class Pool {
    constructor(config?: Record<string, unknown>);
    query: QueryConnection["query"];
    connect(): Promise<PoolClient>;
    end(): Promise<void>;
  }
}
