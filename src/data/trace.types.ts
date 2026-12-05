// Shared contract from SDS §4.5 (Batch 0). Types only — data arrives in Phase 3.
export interface TraceEvent {
  id: string;
  screen: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
  title: { zh: string; en: string };
  tool: string;
  at: string; // ISO 8601
  hashPrefix?: string; // SHA-256 前 8 位
  redactedSnippet: string; // ≤600 字符，超长截断加 '…'
}
