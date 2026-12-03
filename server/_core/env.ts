export const ENV = {
  get databaseUrl() { return process.env.DATABASE_URL ?? ""; },
  get isProduction() { return process.env.NODE_ENV === "production"; },
  get evolutionApiUrl() { return process.env.EVOLUTION_API_URL ?? ""; },
  get evolutionApiKey() { return process.env.EVOLUTION_API_KEY ?? ""; },
  get evolutionInstanceName() { return process.env.EVOLUTION_INSTANCE_NAME ?? "evolution"; },
  get frontendUrl() { return process.env.FRONTEND_URL ?? ""; },
  get groqBaseUrl() { return process.env.GROQ_BASE_URL ?? "https://api.groq.com/openai/v1"; },
  get groqApiKey() { return process.env.GROQ_API_KEY ?? ""; },
  get groqModel() { return process.env.GROQ_MODEL ?? "openai/gpt-oss-20b"; },
  get deepseekBaseUrl() { return process.env.DEEPSEEK_BASE_URL ?? "https://api.deepseek.com/v1"; },
  get deepseekApiKey() { return process.env.DEEPSEEK_API_KEY ?? ""; },
  get deepseekModel() { return process.env.DEEPSEEK_MODEL ?? "deepseek-v4-pro"; },
};
