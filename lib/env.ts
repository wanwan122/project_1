export const ENV = {
  SESSION_SECRET: process.env.SESSION_SECRET || "dev_session_secret",
  AUTH_USERS: process.env.AUTH_USERS || "",
  ADMIN_USERS: process.env.ADMIN_USERS || "",
  OPENAI_API_KEY: process.env.OPENAI_API_KEY || "",
  OPENAI_BASE_URL: process.env.OPENAI_BASE_URL || "https://api.openai.com/v1",
  OPENAI_MODEL_DEFAULT: process.env.OPENAI_MODEL_DEFAULT || "gpt-4o-mini",
  NODE_ENV: process.env.NODE_ENV || "development",
};
