type TraceRecord = {
  ts: string;
  event: string;
  data?: unknown;
};

function traceEnabled() {
  if (process.env.GAME_TRACE) {
    return process.env.GAME_TRACE !== "0";
  }
  return process.env.NODE_ENV !== "production";
}

export function traceLog(event: string, data?: unknown) {
  if (!traceEnabled()) return;
  const record: TraceRecord = {
    ts: new Date().toISOString(),
    event,
    data,
  };
  try {
    console.log(`[GAME_TRACE] ${JSON.stringify(record)}`);
  } catch {
    console.log(`[GAME_TRACE] ${event}`);
  }
}

