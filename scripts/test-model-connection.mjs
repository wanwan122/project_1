#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";
import dns from "node:dns/promises";
import { load } from "js-yaml";

function parseArgs(argv) {
  const args = {
    config: "config/models.yaml",
    modelId: "",
    message: "ping",
    timeoutMs: 15000,
    attempts: 2,
  };
  for (let i = 2; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--config" && argv[i + 1]) {
      args.config = argv[++i];
      continue;
    }
    if (token === "--model" && argv[i + 1]) {
      args.modelId = argv[++i];
      continue;
    }
    if (token === "--message" && argv[i + 1]) {
      args.message = argv[++i];
      continue;
    }
    if (token === "--timeout" && argv[i + 1]) {
      args.timeoutMs = Number(argv[++i]) || args.timeoutMs;
      continue;
    }
    if (token === "--attempts" && argv[i + 1]) {
      args.attempts = Math.max(1, Number(argv[++i]) || args.attempts);
      continue;
    }
  }
  return args;
}

function maskKey(key) {
  if (!key) return "<empty>";
  if (key.length <= 8) return `${"*".repeat(key.length)}`;
  return `${key.slice(0, 4)}...${key.slice(-4)}`;
}

function clip(text, max = 400) {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}...[truncated:${text.length - max}]`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function loadModelConfig(configPath, requestedModelId) {
  const absolute = path.isAbsolute(configPath)
    ? configPath
    : path.join(process.cwd(), configPath);
  const raw = await fs.readFile(absolute, "utf8");
  const doc = load(raw);
  if (!doc || typeof doc !== "object") {
    throw new Error("models.yaml 格式错误");
  }
  const config = doc;
  const models = Array.isArray(config.models) ? config.models : [];
  if (models.length === 0) {
    throw new Error("models.yaml 未配置 models");
  }

  const modelId = requestedModelId || config.default_model || models[0]?.id;
  const selected = models.find((item) => item?.id === modelId);
  if (!selected) {
    const all = models.map((item) => item?.id).filter(Boolean).join(", ");
    throw new Error(`模型不存在：${modelId}（可选：${all}）`);
  }
  return {
    modelId,
    modelName: String(selected.model || ""),
    baseUrl: String(selected.base_url || "").replace(/\/+$/, ""),
    apiKey: String(selected.api_key || ""),
  };
}

async function probeDns(baseUrl) {
  const host = new URL(baseUrl).hostname;
  const records = await dns.lookup(host, { all: true });
  return { host, records };
}

async function callModel({ baseUrl, apiKey, modelName, message, timeoutMs }) {
  const url = `${baseUrl}/chat/completions`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: modelName,
        messages: [{ role: "user", content: message }],
        temperature: 0.2,
        stream: false,
      }),
      signal: controller.signal,
    });
    const elapsedMs = Date.now() - started;
    const bodyText = await response.text();
    let bodyJson = null;
    try {
      bodyJson = JSON.parse(bodyText);
    } catch {
      bodyJson = null;
    }
    return {
      ok: response.ok,
      status: response.status,
      statusText: response.statusText,
      elapsedMs,
      url,
      bodyText,
      bodyJson,
    };
  } catch (error) {
    const elapsedMs = Date.now() - started;
    return {
      ok: false,
      status: 0,
      statusText: "FETCH_EXCEPTION",
      elapsedMs,
      url,
      error:
        error instanceof Error
          ? {
              name: error.name,
              message: error.message,
              cause: error.cause ? String(error.cause) : "",
            }
          : { name: "UnknownError", message: String(error), cause: "" },
    };
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const args = parseArgs(process.argv);
  const selected = await loadModelConfig(args.config, args.modelId);

  console.log("=== Model Connection Test ===");
  console.log(`config: ${args.config}`);
  console.log(`model_id: ${selected.modelId}`);
  console.log(`model_name: ${selected.modelName}`);
  console.log(`base_url: ${selected.baseUrl}`);
  console.log(`api_key: ${maskKey(selected.apiKey)}`);
  console.log(`timeout_ms: ${args.timeoutMs}`);
  console.log(`attempts: ${args.attempts}`);

  try {
    const dnsInfo = await probeDns(selected.baseUrl);
    console.log(
      `dns: ${dnsInfo.host} -> ${dnsInfo.records
        .map((record) => `${record.address}/${record.family}`)
        .join(", ")}`
    );
  } catch (error) {
    console.log(
      `dns: failed (${error instanceof Error ? error.message : String(error)})`
    );
  }

  for (let i = 1; i <= args.attempts; i += 1) {
    console.log(`\n--- attempt ${i}/${args.attempts} ---`);
    const result = await callModel({
      baseUrl: selected.baseUrl,
      apiKey: selected.apiKey,
      modelName: selected.modelName,
      message: args.message,
      timeoutMs: args.timeoutMs,
    });
    console.log(
      `request: POST ${result.url} (${result.elapsedMs}ms) -> ${result.status} ${result.statusText}`
    );

    if ("error" in result && result.error) {
      console.log(`error: ${result.error.name}: ${result.error.message}`);
      if (result.error.cause) {
        console.log(`error.cause: ${result.error.cause}`);
      }
    } else if (result.bodyJson) {
      if (result.ok) {
        const content =
          result.bodyJson?.choices?.[0]?.message?.content ?? "<empty>";
        console.log(`assistant: ${clip(String(content))}`);
        console.log(`usage: ${JSON.stringify(result.bodyJson?.usage || {})}`);
      } else {
        console.log(`error_body: ${clip(JSON.stringify(result.bodyJson))}`);
      }
    } else {
      console.log(`body: ${clip(result.bodyText || "")}`);
    }

    if (result.ok) {
      console.log("\nPASS: 模型连通性正常。");
      process.exit(0);
    }
    if (i < args.attempts) {
      await sleep(800);
    }
  }

  console.error("\nFAIL: 所有尝试均失败。");
  process.exit(1);
}

main().catch((error) => {
  console.error(
    `fatal: ${error instanceof Error ? error.message : String(error)}`
  );
  process.exit(1);
});

