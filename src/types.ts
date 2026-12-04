export interface BridgeRequest { text: string; local_result: string; session_id?: string; }
export interface BridgeResponse { ok: boolean; route: "local" | "openai"; spoken_text: string; request_id: string; }
export interface OpenAIResponsesPayload { model: string; input: Array<{ role: "system" | "user"; content: string }>; max_output_tokens: number; }