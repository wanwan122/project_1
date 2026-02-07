import fs from "node:fs";
import path from "node:path";
import { load } from "js-yaml";

export type ModelConfig = {
  id: string;
  label: string;
  model: string;
  base_url: string;
  api_key: string;
};

type ModelConfigFile = {
  version: number;
  default_model: string;
  models: ModelConfig[];
};

const CONFIG_PATH = path.join(process.cwd(), "config", "models.yaml");

let cached:
  | {
      config: ModelConfigFile;
      map: Map<string, ModelConfig>;
    }
  | null = null;
let cachedError: string | null = null;

function requireString(value: unknown, field: string) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`模型配置字段无效：${field}`);
  }
  return value.trim();
}

function loadConfigOnce() {
  if (cached || cachedError) return;
  try {
    const raw = fs.readFileSync(CONFIG_PATH, "utf8");
    const data = load(raw);
    if (!data || typeof data !== "object") {
      throw new Error("模型配置格式错误");
    }
    const config = data as any;
    const version = Number(config.version || 0);
    if (version !== 1) {
      throw new Error("模型配置 version 仅支持 1");
    }

    const defaultModel = requireString(config.default_model, "default_model");
    const models = Array.isArray(config.models) ? config.models : [];
    if (models.length === 0) {
      throw new Error("模型配置 models 不能为空");
    }

    const map = new Map<string, ModelConfig>();
    const normalized: ModelConfig[] = [];

    for (const item of models) {
      const id = requireString(item?.id, "models.id");
      if (map.has(id)) {
        throw new Error(`模型配置 id 重复：${id}`);
      }
      const modelConfig: ModelConfig = {
        id,
        label: requireString(item?.label || id, "models.label"),
        model: requireString(item?.model, "models.model"),
        base_url: requireString(item?.base_url, "models.base_url"),
        api_key: requireString(item?.api_key, "models.api_key"),
      };
      map.set(id, modelConfig);
      normalized.push(modelConfig);
    }

    const resolvedDefaultModel = map.has(defaultModel)
      ? defaultModel
      : normalized[0].id;
    if (!map.has(defaultModel)) {
      console.warn(
        `默认模型不存在：${defaultModel}，已回退为：${resolvedDefaultModel}`
      );
    }

    cached = {
      config: { version, default_model: resolvedDefaultModel, models: normalized },
      map,
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "模型配置加载失败";
    cachedError = message;
    console.warn(`模型配置加载失败：${message}`);
  }
}

export function getModelConfig(modelId: string): ModelConfig | null {
  loadConfigOnce();
  if (!cached) return null;
  return cached.map.get(modelId) || null;
}

export function listModelConfigs(): ModelConfig[] {
  loadConfigOnce();
  if (!cached) return [];
  return [...cached.map.values()];
}

export function getDefaultModelId(): string | null {
  loadConfigOnce();
  if (!cached) return null;
  return cached.config.default_model;
}
