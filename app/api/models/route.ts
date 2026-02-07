import { getDefaultModelId, listModelConfigs } from "@/lib/model-config";

export async function GET() {
  const defaultModelId = getDefaultModelId();
  const models = listModelConfigs();
  if (!defaultModelId || models.length === 0) {
    return Response.json({ ok: false, error: "模型配置未加载" }, { status: 500 });
  }
  return Response.json({
    ok: true,
    defaultModelId,
    models: models.map((model) => ({
      id: model.id,
      label: model.label,
      baseUrl: model.base_url,
    })),
  });
}
